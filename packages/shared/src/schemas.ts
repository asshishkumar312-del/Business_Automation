import { z } from 'zod';

export const NODE_TYPES = [
  'trigger.manual',
  'trigger.webhook',
  'trigger.schedule',
  'ai.agent',
  'ai.router',
  'ai.rag_retrieve',
  'ai.memory_write',
  'logic.condition',
  'logic.hitl_approval',
  'action.http',
  'action.notify',
  'action.transform',
] as const;

export type FlowNodeType = (typeof NODE_TYPES)[number];
export type NodeCategory = 'Trigger' | 'Agentic AI' | 'RAG & Memory' | 'Control Flow' | 'Action';

export interface NodeCatalogEntry {
  type: FlowNodeType;
  category: NodeCategory;
  label: string;
  description: string;
  defaultConfig: Record<string, unknown>;
}

export const NODE_CATALOG: NodeCatalogEntry[] = [
  {
    type: 'trigger.manual',
    category: 'Trigger',
    label: 'Manual Trigger',
    description: 'Start workflow from the canvas with a JSON payload.',
    defaultConfig: { samplePayload: { topic: 'Agentic workflows in production' } },
  },
  {
    type: 'trigger.webhook',
    category: 'Trigger',
    label: 'Webhook Trigger',
    description: 'Start workflow when an external service calls your signed webhook URL.',
    defaultConfig: { method: 'POST', verifySignature: true },
  },
  {
    type: 'trigger.schedule',
    category: 'Trigger',
    label: 'Cron Schedule',
    description: 'Run workflow on a recurring cron expression.',
    defaultConfig: { cronExpr: '0 9 * * *', timezone: 'UTC', enabled: true },
  },
  {
    type: 'ai.agent',
    category: 'Agentic AI',
    label: 'LangGraph ReAct Agent',
    description: 'Autonomous agent with tool calling, maxSteps guardrail, and checkpointed state.',
    defaultConfig: {
      provider: 'gemini',
      model: 'gemini-3-flash-preview',
      systemPrompt: 'You are Nodus. Use retrieved context and tools to produce concise, grounded answers.',
      userPrompt: '{{trigger.input}}',
      allowedTools: ['rag_retrieve', 'http_fetch'],
      maxSteps: 6,
      memoryEnabled: true,
    },
  },
  {
    type: 'ai.router',
    category: 'Agentic AI',
    label: 'LLM Intent Router',
    description: 'Classify input into structured categories with low-latency routing.',
    defaultConfig: {
      provider: 'groq',
      categories: ['billing', 'bug', 'howto'],
      prompt: 'Classify this request: {{trigger.body.message}}',
    },
  },
  {
    type: 'ai.rag_retrieve',
    category: 'RAG & Memory',
    label: 'Knowledge Base Search',
    description: 'Query Supabase pgvector HNSW index for grounded context chunks.',
    defaultConfig: {
      knowledgeBaseId: 'default',
      queryTemplate: '{{trigger.input}}',
      topK: 4,
      minScore: 0.65,
    },
  },
  {
    type: 'ai.memory_write',
    category: 'RAG & Memory',
    label: 'Long-Term Memory Write',
    description: 'Store distilled facts into semantic agent memory across runs.',
    defaultConfig: {
      namespace: 'default',
      factTemplate: '{{agent.finalAnswer}}',
      importance: 3,
    },
  },
  {
    type: 'logic.condition',
    category: 'Control Flow',
    label: 'If / Else Branch',
    description: 'Route workflow execution along true or false edges safely.',
    defaultConfig: {
      left: '{{router.category}}',
      operator: 'equals',
      right: 'bug',
    },
  },
  {
    type: 'logic.hitl_approval',
    category: 'Control Flow',
    label: 'Human Approval Gate',
    description: 'Pause LangGraph checkpoint until a human approves or rejects.',
    defaultConfig: {
      summaryTemplate: 'Review draft: {{agent.finalAnswer}}',
      timeoutHours: 24,
    },
  },
  {
    type: 'action.http',
    category: 'Action',
    label: 'HTTP Request',
    description: 'SSRF-guarded outbound HTTP request with 10s timeout.',
    defaultConfig: {
      method: 'GET',
      url: 'https://api.github.com/repos/langchain-ai/langgraphjs/releases/latest',
      timeoutMs: 10000,
    },
  },
  {
    type: 'action.notify',
    category: 'Action',
    label: 'Send Email / Notification',
    description: 'Send formatted summary to Gmail/Email, Slack, or Discord webhook.',
    defaultConfig: {
      channelType: 'email',
      toEmail: '',
      subject: 'Nodus Summary',
      webhookUrl: '',
      messageTemplate: '{{agent_1.finalAnswer}}',
    },
  },
  {
    type: 'action.transform',
    category: 'Action',
    label: 'JSON Transform',
    description: 'Declaratively map fields from upstream node outputs.',
    defaultConfig: {
      mapping: { summary: '{{agent.finalAnswer}}' },
    },
  },
];

export const FlowNodeSchema = z.object({
  id: z.string().min(1),
  type: z.enum(NODE_TYPES),
  position: z.object({
    x: z.number(),
    y: z.number(),
  }),
  data: z.object({
    label: z.string().min(1),
    config: z.record(z.unknown()).default({}),
  }),
});

export const FlowEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  sourceHandle: z.string().optional(),
  targetHandle: z.string().optional(),
});

export const WorkflowGraphSchema = z.object({
  nodes: z.array(FlowNodeSchema).min(1),
  edges: z.array(FlowEdgeSchema),
});

export const WorkflowDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  description: z.string().max(500).default(''),
  isActive: z.boolean().default(true),
  graph: WorkflowGraphSchema,
});

export type FlowNode = z.infer<typeof FlowNodeSchema>;
export type FlowEdge = z.infer<typeof FlowEdgeSchema>;
export type WorkflowGraph = z.infer<typeof WorkflowGraphSchema>;
export type WorkflowDefinition = z.infer<typeof WorkflowDefinitionSchema>;

export interface DagValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  topologicalOrder: string[];
}

/**
 * Validate a workflow graph for duplicate IDs, missing endpoints, triggers, and cycles,
 * returning topological execution order via Kahn's algorithm.
 */
export function validateWorkflowDag(graph: WorkflowGraph): DagValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const nodeIds = new Set<string>();

  for (const node of graph.nodes) {
    if (nodeIds.has(node.id)) {
      errors.push(`Duplicate node id: "${node.id}".`);
    }
    nodeIds.add(node.id);
  }

  const triggerCount = graph.nodes.filter((n) => n.type.startsWith('trigger.')).length;
  if (triggerCount === 0) {
    errors.push('Workflow must include at least one trigger node.');
  }

  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const id of nodeIds) {
    adj.set(id, []);
    inDegree.set(id, 0);
  }

  for (const edge of graph.edges) {
    if (!nodeIds.has(edge.source)) {
      errors.push(`Edge "${edge.id}" references missing source "${edge.source}".`);
      continue;
    }
    if (!nodeIds.has(edge.target)) {
      errors.push(`Edge "${edge.id}" references missing target "${edge.target}".`);
      continue;
    }
    if (edge.source === edge.target) {
      errors.push(`Self-loop detected on node "${edge.source}".`);
      continue;
    }
    adj.get(edge.source)!.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  const topologicalOrder: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    topologicalOrder.push(current);
    for (const next of adj.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  if (topologicalOrder.length !== nodeIds.size) {
    errors.push('Cycle detected in workflow graph; workflows must be acyclic (DAG).');
  }

  for (const node of graph.nodes) {
    if (!node.type.startsWith('trigger.') && (inDegree.get(node.id) ?? 0) === 0 && !graph.edges.some((e) => e.target === node.id)) {
      warnings.push(`Node "${node.data.label}" (${node.id}) has no incoming connection.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    topologicalOrder: errors.length === 0 ? topologicalOrder : [],
  };
}
