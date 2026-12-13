import { validateWorkflowDag, type FlowNode, type WorkflowGraph } from '@flowpilot/shared';
import { runLangGraphAgent } from '../agents/langgraphAgent.js';
import { generateWithRouter } from '../llm/router.js';
import { sendWorkflowEmail } from '../notifications/email.js';
import { searchKnowledgeBase, writeAgentMemory } from '../rag/service.js';
import { isSafePublicUrl } from './ssrf.js';
import { evaluateCondition, resolveTemplate, type ConditionOperator } from './template.js';

export type StepStatus = 'completed' | 'skipped' | 'failed' | 'waiting_approval';

export interface StepTrace {
  nodeId: string;
  nodeType: string;
  label: string;
  status: StepStatus;
  durationMs: number;
  output?: unknown;
  error?: string;
}

export interface DagRunResult {
  status: 'completed' | 'failed' | 'waiting_approval';
  steps: StepTrace[];
  outputs: Record<string, unknown>;
  totalTokens: number;
  durationMs: number;
}

async function executeSingleNode(
  node: FlowNode,
  context: Record<string, unknown>,
  triggerPayload: Record<string, unknown>
): Promise<{ status: StepStatus; output?: unknown; tokens?: number; branchTaken?: 'true' | 'false' }> {
  const cfg = node.data.config ?? {};

  switch (node.type) {
    case 'trigger.manual':
    case 'trigger.webhook':
    case 'trigger.schedule': {
      const sample = (cfg.samplePayload as Record<string, unknown> | undefined) ?? {};
      return { status: 'completed', output: { ...sample, ...triggerPayload, triggeredAt: new Date().toISOString() } };
    }

    case 'action.transform': {
      const mapping = resolveTemplate(cfg.mapping ?? {}, context);
      return { status: 'completed', output: mapping };
    }

    case 'logic.condition': {
      const operator = (cfg.operator as ConditionOperator) ?? 'equals';
      const passed = evaluateCondition(cfg.left, operator, cfg.right, context);
      return {
        status: 'completed',
        branchTaken: passed ? 'true' : 'false',
        output: { branch: passed ? 'true' : 'false', passed },
      };
    }

    case 'logic.hitl_approval': {
      const summary = String(resolveTemplate(cfg.summaryTemplate ?? 'Approval requested', context));
      return {
        status: 'waiting_approval',
        output: { summary, awaitingHumanReview: true },
      };
    }

    case 'action.http': {
      const url = String(resolveTemplate(cfg.url ?? '', context));
      const guard = isSafePublicUrl(url);
      if (!guard.safe) {
        throw new Error(`SSRF protection blocked HTTP node: ${guard.reason}`);
      }
      const method = String(cfg.method ?? 'GET').toUpperCase();
      const timeoutMs = Math.min(Number(cfg.timeoutMs ?? 8000), 10000);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          method,
          headers: { 'User-Agent': 'Nodus/0.1' },
          signal: controller.signal,
        });
        const text = await res.text();
        let body: unknown = text;
        try {
          body = JSON.parse(text);
        } catch {
          body = text.slice(0, 2000);
        }
        return { status: 'completed', output: { status: res.status, ok: res.ok, body } };
      } finally {
        clearTimeout(timer);
      }
    }

    case 'action.notify': {
      let message = String(resolveTemplate(cfg.messageTemplate ?? '', context)).trim();
      if (!message) {
        const latestOutput = Object.values(context).reverse().find((val) => {
          if (!val || typeof val !== 'object') return false;
          const o = val as Record<string, unknown>;
          return typeof o.finalAnswer === 'string' || typeof o.summary === 'string';
        }) as Record<string, unknown> | undefined;
        message = String(latestOutput?.finalAnswer ?? latestOutput?.summary ?? '');
      }
      const channelType = String(cfg.channelType ?? 'discord').toLowerCase();
      const toEmail = String(resolveTemplate(cfg.toEmail ?? '', context)).trim();
      const subject = String(resolveTemplate(cfg.subject ?? 'Nodus Workflow Update', context)).trim();
      const webhookUrl = String(cfg.webhookUrl ?? '').trim();

      if (channelType === 'email' || toEmail) {
        if (!toEmail) {
          return {
            status: 'completed',
            output: { delivered: false, previewOnly: true, channel: 'email', note: 'Enter toEmail in Properties.', message },
          };
        }
        const emailRes = await sendWorkflowEmail({ to: toEmail, subject, text: message });
        return {
          status: 'completed',
          output: { ...emailRes, toEmail, subject, message },
        };
      }

      if (!webhookUrl) {
        return {
          status: 'completed',
          output: { delivered: false, previewOnly: true, message },
        };
      }
      const guard = isSafePublicUrl(webhookUrl);
      if (!guard.safe) {
        throw new Error(`SSRF protection blocked Notify webhook: ${guard.reason}`);
      }
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: message, text: message }),
      });
      return { status: 'completed', output: { delivered: res.ok, statusCode: res.status, message } };
    }

    case 'ai.rag_retrieve': {
      const query = String(resolveTemplate(cfg.queryTemplate ?? '', context));
      const kbId = String(cfg.knowledgeBaseId ?? 'default');
      const topK = Number(cfg.topK ?? 4);
      const minScore = Number(cfg.minScore ?? 0.25);
      const searchRes = await searchKnowledgeBase({ kbId, query, topK, minScore });
      const contextText =
        searchRes.chunks.length > 0
          ? searchRes.chunks.map((c, idx) => `[${idx + 1}] (${c.docName}, score=${c.similarity.toFixed(2)}): ${c.content}`).join('\n\n')
          : `No matching chunks found in knowledge base "${kbId}" for query "${query}".`;
      return {
        status: 'completed',
        output: {
          query,
          kbId,
          storage: searchRes.storage,
          chunks: searchRes.chunks,
          contextText,
        },
      };
    }

    case 'ai.memory_write': {
      const fact = String(resolveTemplate(cfg.factTemplate ?? '', context));
      const namespace = String(cfg.namespace ?? 'default');
      const importance = Number(cfg.importance ?? 3);
      const saved = await writeAgentMemory({ namespace, fact, importance });
      return {
        status: 'completed',
        output: { stored: true, id: saved.id, storage: saved.storage, namespace, fact },
      };
    }

    case 'ai.router': {
      const categories = Array.isArray(cfg.categories) ? cfg.categories.map(String) : ['general'];
      const prompt = String(resolveTemplate(cfg.prompt ?? '', context));
      const res = await generateWithRouter({
        provider: cfg.provider === 'groq' ? 'groq' : 'gemini',
        systemPrompt: `Respond with exactly one category from: ${categories.join(', ')}.`,
        userPrompt: prompt,
      });
      const matched = categories.find((c) => res.text.toLowerCase().includes(c.toLowerCase())) ?? categories[0];
      return {
        status: 'completed',
        tokens: res.totalTokens,
        output: { category: matched, raw: res.text, provider: res.providerUsed },
      };
    }

    case 'ai.agent': {
      const systemPrompt = String(resolveTemplate(cfg.systemPrompt ?? 'You are a helpful AI agent.', context));
      const userPrompt = String(resolveTemplate(cfg.userPrompt ?? '', context));
      const allowedTools = Array.isArray(cfg.allowedTools) ? cfg.allowedTools.map(String) : [];
      const res = await runLangGraphAgent({
        provider: cfg.provider === 'groq' ? 'groq' : 'gemini',
        model: typeof cfg.model === 'string' ? cfg.model : undefined,
        systemPrompt,
        userPrompt,
        allowedTools,
        maxSteps: Number(cfg.maxSteps ?? 5),
        memoryEnabled: Boolean(cfg.memoryEnabled),
        namespace: typeof cfg.namespace === 'string' ? cfg.namespace : 'default',
      });
      return {
        status: 'completed',
        tokens: res.totalTokens,
        output: {
          finalAnswer: res.finalAnswer,
          toolCalls: res.toolCalls,
          stepsUsed: res.stepsUsed,
          provider: res.provider,
          model: res.model,
        },
      };
    }
  }
}

/**
 * Execute a validated DAG workflow in topological order, respecting conditional branches
 * and Human-in-the-Loop pauses.
 */
export async function executeWorkflowDag(
  graph: WorkflowGraph,
  triggerPayload: Record<string, unknown> = {}
): Promise<DagRunResult> {
  const runStart = Date.now();
  const validation = validateWorkflowDag(graph);
  if (!validation.valid) {
    throw new Error(`Invalid workflow DAG: ${validation.errors.join(' ')}`);
  }

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const incomingEdges = new Map<string, typeof graph.edges>();
  for (const n of graph.nodes) incomingEdges.set(n.id, []);
  for (const e of graph.edges) incomingEdges.get(e.target)?.push(e);

  const outputs: Record<string, unknown> = {};
  const skippedNodes = new Set<string>();
  const conditionBranches = new Map<string, 'true' | 'false'>();
  const steps: StepTrace[] = [];
  let totalTokens = 0;

  for (const nodeId of validation.topologicalOrder) {
    const node = nodeMap.get(nodeId)!;
    const incoming = incomingEdges.get(nodeId) ?? [];

    if (incoming.length > 0) {
      const anyActiveParent = incoming.some((edge) => {
        if (skippedNodes.has(edge.source)) return false;
        const parentBranch = conditionBranches.get(edge.source);
        if (parentBranch && edge.sourceHandle && edge.sourceHandle !== parentBranch) {
          return false;
        }
        return true;
      });
      if (!anyActiveParent) {
        skippedNodes.add(nodeId);
        steps.push({
          nodeId,
          nodeType: node.type,
          label: node.data.label,
          status: 'skipped',
          durationMs: 0,
        });
        continue;
      }
    }

    const stepStart = Date.now();
    try {
      const result = await executeSingleNode(node, outputs, triggerPayload);
      const durationMs = Date.now() - stepStart;
      totalTokens += result.tokens ?? 0;
      outputs[nodeId] = result.output;
      if (result.branchTaken) {
        conditionBranches.set(nodeId, result.branchTaken);
      }
      steps.push({
        nodeId,
        nodeType: node.type,
        label: node.data.label,
        status: result.status,
        durationMs,
        output: result.output,
      });

      if (result.status === 'waiting_approval') {
        return {
          status: 'waiting_approval',
          steps,
          outputs,
          totalTokens,
          durationMs: Date.now() - runStart,
        };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      steps.push({
        nodeId,
        nodeType: node.type,
        label: node.data.label,
        status: 'failed',
        durationMs: Date.now() - stepStart,
        error: message,
      });
      return {
        status: 'failed',
        steps,
        outputs,
        totalTokens,
        durationMs: Date.now() - runStart,
      };
    }
  }

  return {
    status: 'completed',
    steps,
    outputs,
    totalTokens,
    durationMs: Date.now() - runStart,
  };
}
