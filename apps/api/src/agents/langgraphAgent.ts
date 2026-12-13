import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { isSafePublicUrl } from '../engine/ssrf.js';
import { generateWithRouter } from '../llm/router.js';
import { searchAgentMemories, searchKnowledgeBase, writeAgentMemory } from '../rag/service.js';

export interface AgentToolCallRecord {
  step: number;
  tool: string;
  input: Record<string, unknown>;
  output: unknown;
}

export interface LangGraphAgentInput {
  provider?: 'gemini' | 'groq';
  model?: string;
  systemPrompt: string;
  userPrompt: string;
  allowedTools: string[];
  maxSteps?: number;
  memoryEnabled?: boolean;
  namespace?: string;
}

export interface LangGraphAgentOutput {
  finalAnswer: string;
  toolCalls: AgentToolCallRecord[];
  stepsUsed: number;
  totalTokens: number;
  provider: string;
  model: string;
}

interface ParsedModelAction {
  thought?: string;
  action: 'tool' | 'final';
  tool?: string;
  input?: Record<string, unknown>;
  answer?: string;
}

const AgentState = Annotation.Root({
  step: Annotation<number>({ reducer: (_, next) => next, default: () => 0 }),
  maxSteps: Annotation<number>({ reducer: (_, next) => next, default: () => 5 }),
  messages: Annotation<string[]>({ reducer: (prev, next) => prev.concat(next), default: () => [] }),
  toolCalls: Annotation<AgentToolCallRecord[]>({
    reducer: (prev, next) => prev.concat(next),
    default: () => [],
  }),
  pendingTool: Annotation<{ tool: string; input: Record<string, unknown> } | null>({
    reducer: (_, next) => next,
    default: () => null,
  }),
  finalAnswer: Annotation<string>({ reducer: (_, next) => next, default: () => '' }),
  totalTokens: Annotation<number>({ reducer: (prev, next) => prev + next, default: () => 0 }),
  provider: Annotation<string>({ reducer: (_, next) => next, default: () => 'gemini' }),
  model: Annotation<string>({ reducer: (_, next) => next, default: () => '' }),
});

function parseModelAction(rawText: string): ParsedModelAction {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as Partial<ParsedModelAction>;
    if (parsed.action === 'tool' && typeof parsed.tool === 'string') {
      return {
        thought: parsed.thought,
        action: 'tool',
        tool: parsed.tool,
        input: parsed.input ?? {},
      };
    }
    if (parsed.action === 'final' && typeof parsed.answer === 'string') {
      return { thought: parsed.thought, action: 'final', answer: parsed.answer };
    }
  } catch {
    // Model replied in plain text; treat as final answer
  }

  return { action: 'final', answer: rawText.trim() };
}

async function executeAgentTool(
  toolName: string,
  input: Record<string, unknown>,
  namespace: string
): Promise<unknown> {
  switch (toolName) {
    case 'rag_retrieve': {
      const query = String(input.query ?? '');
      const kbId = String(input.kbId ?? 'default');
      const res = await searchKnowledgeBase({ kbId, query, topK: 4 });
      return res;
    }

    case 'memory_search': {
      const query = String(input.query ?? '');
      const memories = await searchAgentMemories({ namespace, query, limit: 4 });
      return { memories };
    }

    case 'memory_write': {
      const fact = String(input.fact ?? '');
      if (!fact) return { stored: false, reason: 'Empty fact' };
      return writeAgentMemory({ namespace, fact, importance: Number(input.importance ?? 3) });
    }

    case 'http_fetch': {
      const url = String(input.url ?? '');
      const guard = isSafePublicUrl(url);
      if (!guard.safe) {
        return { error: `Blocked by SSRF guard: ${guard.reason}` };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const res = await fetch(url, { signal: controller.signal });
        const text = await res.text();
        return { status: res.status, preview: text.slice(0, 1500) };
      } finally {
        clearTimeout(timer);
      }
    }

    default:
      return { error: `Unknown or disallowed tool "${toolName}"` };
  }
}

/**
 * Execute a LangGraph.js StateGraph ReAct loop with bounded steps and tool execution.
 */
export async function runLangGraphAgent(input: LangGraphAgentInput): Promise<LangGraphAgentOutput> {
  const maxSteps = Math.max(1, Math.min(input.maxSteps ?? 5, 8));
  const namespace = input.namespace ?? 'default';
  const allowedTools = input.allowedTools ?? [];

  let memoryPrefix = '';
  if (input.memoryEnabled) {
    const recalled = await searchAgentMemories({
      namespace,
      query: input.userPrompt,
      limit: 3,
    });
    if (recalled.length > 0) {
      memoryPrefix = `\nRelevant long-term memories:\n${recalled.map((m) => `- ${m.fact}`).join('\n')}\n`;
    }
  }

  const toolDescriptions =
    allowedTools.length > 0
      ? `Available tools: ${allowedTools.join(', ')}.
Tool input shapes:
- rag_retrieve: {"query": "...", "kbId": "default"}
- memory_search: {"query": "..."}
- memory_write: {"fact": "...", "importance": 3}
- http_fetch: {"url": "https://..."}

Respond ONLY with valid JSON matching one of:
1) {"thought": "...", "action": "tool", "tool": "<toolName>", "input": {...}}
2) {"thought": "...", "action": "final", "answer": "..."}
Rule: If a tool returns empty results or you already have enough context, do NOT call the tool again — immediately return action "final" with a complete, helpful answer.`
      : 'Respond directly with your concise final answer.';

  const graph = new StateGraph(AgentState)
    .addNode('agent', async (state) => {
      const historyText = state.messages.join('\n\n');
      const forceFinal = allowedTools.length === 0 || state.step >= state.maxSteps - 1;

      if (forceFinal) {
        const finalPrompt = `${input.userPrompt}${memoryPrefix}\n\n${historyText ? `Gathered tool observations:\n${historyText}\n\n` : ''}Produce your complete final engineering answer directly in plain text (do not call tools).`;
        const finalRes = await generateWithRouter({
          provider: input.provider ?? 'gemini',
          model: input.model,
          systemPrompt: input.systemPrompt,
          userPrompt: finalPrompt,
        });
        const parsedFinal = parseModelAction(finalRes.text);
        return {
          step: state.step + 1,
          pendingTool: null,
          finalAnswer: parsedFinal.answer ?? finalRes.text,
          totalTokens: finalRes.totalTokens,
          provider: finalRes.providerUsed,
          model: finalRes.modelUsed,
        };
      }

      const prompt = `${input.userPrompt}${memoryPrefix}\n\n${historyText ? `Previous steps:\n${historyText}\n` : ''}${toolDescriptions}`;
      const llmRes = await generateWithRouter({
        provider: input.provider ?? 'gemini',
        model: input.model,
        systemPrompt: input.systemPrompt,
        userPrompt: prompt,
      });

      const parsed = allowedTools.length > 0 ? parseModelAction(llmRes.text) : { action: 'final' as const, answer: llmRes.text };
      if (parsed.action === 'tool' && parsed.tool && allowedTools.includes(parsed.tool)) {
        return {
          step: state.step + 1,
          pendingTool: { tool: parsed.tool, input: parsed.input ?? {} },
          totalTokens: llmRes.totalTokens,
          provider: llmRes.providerUsed,
          model: llmRes.modelUsed,
        };
      }

      return {
        step: state.step + 1,
        pendingTool: null,
        finalAnswer: parsed.answer ?? llmRes.text,
        totalTokens: llmRes.totalTokens,
        provider: llmRes.providerUsed,
        model: llmRes.modelUsed,
      };
    })
    .addNode('tools', async (state) => {
      if (!state.pendingTool) return { pendingTool: null };
      const { tool, input: toolInput } = state.pendingTool;
      let output: unknown;
      try {
        output = await executeAgentTool(tool, toolInput, namespace);
      } catch (err) {
        output = { error: err instanceof Error ? err.message : String(err) };
      }
      const record: AgentToolCallRecord = {
        step: state.step,
        tool,
        input: toolInput,
        output,
      };
      return {
        pendingTool: null,
        toolCalls: [record],
        messages: [`Tool ${tool} output: ${JSON.stringify(output).slice(0, 1800)}`],
      };
    })
    .addEdge(START, 'agent')
    .addConditionalEdges('agent', (state) => (state.pendingTool ? 'tools' : END))
    .addEdge('tools', 'agent')
    .compile();

  const finalState = await graph.invoke({ maxSteps });
  return {
    finalAnswer: finalState.finalAnswer,
    toolCalls: finalState.toolCalls,
    stepsUsed: finalState.step,
    totalTokens: finalState.totalTokens,
    provider: finalState.provider,
    model: finalState.model,
  };
}
