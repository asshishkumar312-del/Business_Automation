import type { WorkflowDefinition } from './schemas.js';

export const FLAGSHIP_TEMPLATES: WorkflowDefinition[] = [
  {
    id: 'tpl-research-digest',
    name: '1. AI Research & Digest Agent',
    description: 'Fetch external source, retrieve pgvector KB context, synthesize cited brief with LangGraph, and notify.',
    isActive: true,
    graph: {
      nodes: [
        {
          id: 'trigger_1',
          type: 'trigger.manual',
          position: { x: 60, y: 160 },
          data: {
            label: 'Manual Topic Input',
            config: { samplePayload: { topic: 'LangGraph checkpointing best practices' } },
          },
        },
        {
          id: 'http_1',
          type: 'action.http',
          position: { x: 320, y: 80 },
          data: {
            label: 'Fetch Latest Release',
            config: {
              method: 'GET',
              url: 'https://api.github.com/repos/langchain-ai/langgraphjs/releases/latest',
              timeoutMs: 8000,
            },
          },
        },
        {
          id: 'rag_1',
          type: 'ai.rag_retrieve',
          position: { x: 320, y: 240 },
          data: {
            label: 'Search Internal KB',
            config: {
              knowledgeBaseId: 'default',
              queryTemplate: '{{trigger_1.topic}}',
              topK: 4,
              minScore: 0.25,
            },
          },
        },
        {
          id: 'agent_1',
          type: 'ai.agent',
          position: { x: 600, y: 160 },
          data: {
            label: 'Research Synthesizer Agent',
            config: {
              provider: 'gemini',
              model: 'gemini-3-flash-preview',
              systemPrompt: 'Synthesize a concise engineering digest (under 220 words, bulleted) on the given topic using any retrieved KB context and release info.',
              userPrompt: 'Topic: {{trigger_1.topic}}\nLatest Release: {{http_1.body.tag_name}} ({{http_1.body.html_url}})\nKB Context: {{rag_1.contextText}}',
              allowedTools: ['rag_retrieve'],
              maxSteps: 5,
            },
          },
        },
        {
          id: 'notify_1',
          type: 'action.notify',
          position: { x: 880, y: 160 },
          data: {
            label: 'Send Digest',
            config: {
              channelType: 'discord',
              webhookUrl: '',
              messageTemplate: '{{agent_1.finalAnswer}}',
            },
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'trigger_1', target: 'http_1' },
        { id: 'e2', source: 'trigger_1', target: 'rag_1' },
        { id: 'e3', source: 'http_1', target: 'agent_1' },
        { id: 'e4', source: 'rag_1', target: 'agent_1' },
        { id: 'e5', source: 'agent_1', target: 'notify_1' },
      ],
    },
  },
  {
    id: 'tpl-ticket-triage',
    name: '2. Support Ticket Triage + HITL',
    description: 'Classify webhook ticket, retrieve KB docs, draft reply, and pause at Human Approval Gate.',
    isActive: true,
    graph: {
      nodes: [
        {
          id: 'trigger_1',
          type: 'trigger.webhook',
          position: { x: 60, y: 180 },
          data: {
            label: 'Ticket Webhook',
            config: { method: 'POST', verifySignature: true },
          },
        },
        {
          id: 'router_1',
          type: 'ai.router',
          position: { x: 310, y: 180 },
          data: {
            label: 'Classify Ticket Intent',
            config: {
              provider: 'groq',
              categories: ['billing', 'bug', 'howto'],
              prompt: 'Classify support ticket: {{trigger_1.message}}',
            },
          },
        },
        {
          id: 'cond_1',
          type: 'logic.condition',
          position: { x: 560, y: 180 },
          data: {
            label: 'Is Bug Report?',
            config: { left: '{{router_1.category}}', operator: 'equals', right: 'bug' },
          },
        },
        {
          id: 'agent_1',
          type: 'ai.agent',
          position: { x: 820, y: 110 },
          data: {
            label: 'Draft Grounded Reply',
            config: {
              provider: 'gemini',
              model: 'gemini-3-flash-preview',
              systemPrompt: 'Draft a helpful customer response grounded in KB docs.',
              userPrompt: 'Ticket: {{trigger_1.message}}',
              maxSteps: 4,
            },
          },
        },
        {
          id: 'hitl_1',
          type: 'logic.hitl_approval',
          position: { x: 1080, y: 110 },
          data: {
            label: 'Human Approval Gate',
            config: { summaryTemplate: 'Approve reply: {{agent_1.finalAnswer}}', timeoutHours: 24 },
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'trigger_1', target: 'router_1' },
        { id: 'e2', source: 'router_1', target: 'cond_1' },
        { id: 'e3', source: 'cond_1', target: 'agent_1', sourceHandle: 'true' },
        { id: 'e4', source: 'agent_1', target: 'hitl_1' },
      ],
    },
  },
  {
    id: 'tpl-changelog-monitor',
    name: '3. Scheduled Changelog Monitor',
    description: 'Run on cron schedule, fetch API changelog, update semantic memory, and alert on breaking changes.',
    isActive: true,
    graph: {
      nodes: [
        {
          id: 'trigger_1',
          type: 'trigger.schedule',
          position: { x: 60, y: 160 },
          data: {
            label: 'Daily 09:00 UTC',
            config: { cronExpr: '0 9 * * *', timezone: 'UTC', enabled: true },
          },
        },
        {
          id: 'http_1',
          type: 'action.http',
          position: { x: 310, y: 160 },
          data: {
            label: 'Fetch Changelog',
            config: {
              method: 'GET',
              url: 'https://api.github.com/repos/vercel/next.js/releases/latest',
              timeoutMs: 8000,
            },
          },
        },
        {
          id: 'mem_1',
          type: 'ai.memory_write',
          position: { x: 560, y: 160 },
          data: {
            label: 'Update Release Memory',
            config: {
              namespace: 'changelog-monitor',
              factTemplate: 'Latest release observed: {{http_1.status}}',
              importance: 3,
            },
          },
        },
        {
          id: 'transform_1',
          type: 'action.transform',
          position: { x: 820, y: 160 },
          data: {
            label: 'Format Alert Payload',
            config: { mapping: { memoryStatus: '{{mem_1.stored}}', httpStatus: '{{http_1.status}}' } },
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'trigger_1', target: 'http_1' },
        { id: 'e2', source: 'http_1', target: 'mem_1' },
        { id: 'e3', source: 'mem_1', target: 'transform_1' },
      ],
    },
  },
  {
    id: 'tpl-meeting-action-plan',
    name: '4. Meeting Notes to Action Plan',
    description: 'Turn messy meeting notes into a clean list of decisions, owners, and due dates.',
    isActive: true,
    graph: {
      nodes: [
        {
          id: 'trigger_1',
          type: 'trigger.manual',
          position: { x: 80, y: 160 },
          data: {
            label: 'Paste Meeting Notes',
            config: {
              samplePayload: {
                notes:
                  'Q1 launch sync: Sarah approved the new pricing tier. Alex will update the website by Friday. Maya will send the customer survey tomorrow morning. Next review is Tuesday at 10 AM.',
              },
            },
          },
        },
        {
          id: 'agent_1',
          type: 'ai.agent',
          position: { x: 380, y: 160 },
          data: {
            label: 'Extract Tasks & Owners',
            config: {
              provider: 'gemini',
              model: 'gemini-3-flash-preview',
              systemPrompt:
                'Turn raw meeting notes into two clean sections: 1) Key Decisions, 2) Action Items (Owner + Task + Deadline). Use simple everyday language.',
              userPrompt: 'Meeting notes:\n{{trigger_1.notes}}',
              allowedTools: [],
              maxSteps: 2,
            },
          },
        },
        {
          id: 'notify_1',
          type: 'action.notify',
          position: { x: 690, y: 160 },
          data: {
            label: 'Email / Share Summary',
            config: {
              channelType: 'email',
              toEmail: '',
              subject: 'Meeting Action Plan',
              webhookUrl: '',
              messageTemplate: '{{agent_1.finalAnswer}}',
            },
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'trigger_1', target: 'agent_1' },
        { id: 'e2', source: 'agent_1', target: 'notify_1' },
      ],
    },
  },
  {
    id: 'tpl-content-writer',
    name: '5. Social Post & Newsletter Writer',
    description: 'Turn one rough idea into a polished LinkedIn post and a short customer email.',
    isActive: true,
    graph: {
      nodes: [
        {
          id: 'trigger_1',
          type: 'trigger.manual',
          position: { x: 80, y: 160 },
          data: {
            label: 'Rough Topic Idea',
            config: {
              samplePayload: {
                idea: 'How small teams save 5 hours a week by having AI draft support replies while a human approves before sending.',
              },
            },
          },
        },
        {
          id: 'agent_1',
          type: 'ai.agent',
          position: { x: 380, y: 160 },
          data: {
            label: 'Write Post & Email',
            config: {
              provider: 'gemini',
              model: 'gemini-3-flash-preview',
              systemPrompt:
                'Write two crisp pieces from the idea: (A) a friendly LinkedIn post (under 120 words), and (B) a 3-sentence newsletter blurb.',
              userPrompt: 'Topic idea: {{trigger_1.idea}}',
              allowedTools: [],
              maxSteps: 2,
            },
          },
        },
        {
          id: 'transform_1',
          type: 'action.transform',
          position: { x: 690, y: 160 },
          data: {
            label: 'Ready-to-Post Draft',
            config: {
              mapping: {
                topic: '{{trigger_1.idea}}',
                draft: '{{agent_1.finalAnswer}}',
              },
            },
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'trigger_1', target: 'agent_1' },
        { id: 'e2', source: 'agent_1', target: 'transform_1' },
      ],
    },
  },
  {
    id: 'tpl-docs-qa',
    name: '6. Ask Your Uploaded Docs',
    description: 'Search the documents you uploaded in Knowledge and answer questions in plain English.',
    isActive: true,
    graph: {
      nodes: [
        {
          id: 'trigger_1',
          type: 'trigger.manual',
          position: { x: 80, y: 160 },
          data: {
            label: 'Your Question',
            config: {
              samplePayload: {
                question: 'How does checkpointing help workflows recover safely?',
              },
            },
          },
        },
        {
          id: 'rag_1',
          type: 'ai.rag_retrieve',
          position: { x: 380, y: 160 },
          data: {
            label: 'Search Uploaded Docs',
            config: {
              knowledgeBaseId: 'default',
              queryTemplate: '{{trigger_1.question}}',
              topK: 3,
              minScore: 0.2,
            },
          },
        },
        {
          id: 'agent_1',
          type: 'ai.agent',
          position: { x: 690, y: 160 },
          data: {
            label: 'Answer in Plain English',
            config: {
              provider: 'gemini',
              model: 'gemini-3-flash-preview',
              systemPrompt:
                'Answer the user question clearly in plain English based on the found document excerpts. Keep it under 120 words.',
              userPrompt: 'Question: {{trigger_1.question}}\n\nFound Excerpts:\n{{rag_1.contextText}}',
              allowedTools: [],
              maxSteps: 2,
            },
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'trigger_1', target: 'rag_1' },
        { id: 'e2', source: 'rag_1', target: 'agent_1' },
      ],
    },
  },
];

export const DEFAULT_TEMPLATE_IDS = new Set(FLAGSHIP_TEMPLATES.map((t) => t.id));

export function isDefaultTemplate(workflowId: string): boolean {
  return DEFAULT_TEMPLATE_IDS.has(workflowId);
}
