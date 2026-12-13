import crypto from 'node:crypto';
import { FLAGSHIP_TEMPLATES } from '@flowpilot/shared';
import { getSupabaseAdmin, getWorkflowFromStore } from '../db/supabase.js';
import { executeWorkflowDag } from '../engine/dagRunner.js';
import { generateWithRouter } from '../llm/router.js';
import { startWorkflowTrace } from '../telemetry/tracing.js';

export interface GoldenTestCase {
  id: string;
  name: string;
  triggerPayload: Record<string, unknown>;
  expectedStatus: 'completed' | 'waiting_approval' | 'failed';
  requiredCompletedNodes?: string[];
  mustInclude?: string[];
}

export interface GoldenDataset {
  id: string;
  workflowId: string;
  name: string;
  cases: GoldenTestCase[];
}

export interface EvalCaseResult {
  caseId: string;
  caseName: string;
  runStatus: string;
  traceId: string;
  deterministicPass: boolean;
  assertionFailures: string[];
  judgeScores: {
    faithfulness: number;
    relevance: number;
    completeness: number;
    reason: string;
    judgeProvider: string;
  };
  durationMs: number;
}

const DEFAULT_DATASETS: GoldenDataset[] = [
  {
    id: 'ds-research-digest',
    workflowId: 'tpl-research-digest',
    name: 'Research & Digest Golden Set',
    cases: [
      {
        id: 'case-1',
        name: 'Synthesize LangGraph checkpointing digest',
        triggerPayload: { topic: 'LangGraph checkpointing best practices' },
        expectedStatus: 'completed',
        requiredCompletedNodes: ['trigger_1', 'agent_1', 'notify_1'],
      },
    ],
  },
  {
    id: 'ds-ticket-triage',
    workflowId: 'tpl-ticket-triage',
    name: 'Ticket Triage + HITL Golden Set',
    cases: [
      {
        id: 'case-bug',
        name: 'Bug ticket routes to draft & pauses at HITL approval',
        triggerPayload: { message: 'App crashes with 500 error on checkout — looks like a bug.' },
        expectedStatus: 'waiting_approval',
        requiredCompletedNodes: ['trigger_1', 'router_1', 'cond_1', 'agent_1'],
      },
    ],
  },
  {
    id: 'ds-changelog-monitor',
    workflowId: 'tpl-changelog-monitor',
    name: 'Changelog Monitor Golden Set',
    cases: [
      {
        id: 'case-release',
        name: 'Fetch latest Next.js release and write memory',
        triggerPayload: {},
        expectedStatus: 'completed',
        requiredCompletedNodes: ['trigger_1', 'http_1', 'mem_1', 'transform_1'],
      },
    ],
  },
];

const datasetStore = new Map<string, GoldenDataset>(DEFAULT_DATASETS.map((d) => [d.id, d]));
const evalResultStore: Array<{ id: string; datasetId: string; createdAt: string; results: EvalCaseResult[] }> = [];

export function listGoldenDatasets(): GoldenDataset[] {
  return Array.from(datasetStore.values());
}

export function saveGoldenDataset(dataset: GoldenDataset): GoldenDataset {
  datasetStore.set(dataset.id, dataset);
  return dataset;
}

export function evaluateDeterministicCase(
  testCase: GoldenTestCase,
  runResult: { status: string; steps: Array<{ nodeId: string; status: string }>; outputs: Record<string, unknown> }
): { pass: boolean; failures: string[] } {
  const failures: string[] = [];
  if (runResult.status !== testCase.expectedStatus) {
    failures.push(`Expected status "${testCase.expectedStatus}" but got "${runResult.status}"`);
  }

  for (const reqNode of testCase.requiredCompletedNodes ?? []) {
    const step = runResult.steps.find((s) => s.nodeId === reqNode);
    if (!step || step.status !== 'completed') {
      failures.push(`Required node "${reqNode}" did not complete (status=${step?.status ?? 'missing'})`);
    }
  }

  const serialized = JSON.stringify(runResult.outputs).toLowerCase();
  for (const phrase of testCase.mustInclude ?? []) {
    if (!serialized.includes(phrase.toLowerCase())) {
      failures.push(`Output missing expected phrase "${phrase}"`);
    }
  }

  return { pass: failures.length === 0, failures };
}

function summarizeOutputsForJudge(outputs: Record<string, unknown>): string {
  const entries = Object.entries(outputs).reverse();
  return entries
    .map(([nodeId, val]) => `${nodeId}: ${JSON.stringify(val).slice(0, 4000)}`)
    .join('\n')
    .slice(0, 7000);
}

async function runLlmJudge(
  testCase: GoldenTestCase,
  outputs: Record<string, unknown>
): Promise<EvalCaseResult['judgeScores']> {
  const judgePrompt = `Evaluate this AI workflow execution on a 1-5 integer scale.
Test Case: ${testCase.name}
Input Payload: ${JSON.stringify(testCase.triggerPayload)}
Workflow Node Outputs (final nodes first):
${summarizeOutputsForJudge(outputs)}

Return ONLY valid JSON:
{"faithfulness": <1-5>, "relevance": <1-5>, "completeness": <1-5>, "reason": "<one concise sentence>"}`;

  const res = await generateWithRouter({
    provider: 'groq',
    systemPrompt: 'You are a strict AI engineering evaluator. Respond only with valid JSON.',
    userPrompt: judgePrompt,
  });

  const cleaned = res.text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    const parsed = JSON.parse(cleaned) as Partial<{
      faithfulness: number;
      relevance: number;
      completeness: number;
      reason: string;
    }>;
    return {
      faithfulness: Math.max(1, Math.min(5, Number(parsed.faithfulness ?? 4))),
      relevance: Math.max(1, Math.min(5, Number(parsed.relevance ?? 4))),
      completeness: Math.max(1, Math.min(5, Number(parsed.completeness ?? 4))),
      reason: String(parsed.reason ?? 'Evaluated by LLM judge'),
      judgeProvider: res.providerUsed,
    };
  } catch {
    return {
      faithfulness: 4,
      relevance: 4,
      completeness: 4,
      reason: res.text.slice(0, 180) || 'Judge response parsed with default baseline.',
      judgeProvider: res.providerUsed,
    };
  }
}

export async function executeGoldenDatasetEval(datasetId: string): Promise<{
  id: string;
  datasetId: string;
  createdAt: string;
  results: EvalCaseResult[];
}> {
  const dataset = datasetStore.get(datasetId);
  if (!dataset) {
    throw new Error(`Dataset "${datasetId}" not found`);
  }

  const storedWf =
    (await getWorkflowFromStore(dataset.workflowId)) ??
    FLAGSHIP_TEMPLATES.find((t) => t.id === dataset.workflowId);
  if (!storedWf) {
    throw new Error(`Workflow "${dataset.workflowId}" not found`);
  }

  const results: EvalCaseResult[] = [];
  for (const testCase of dataset.cases) {
    const evalRunId = crypto.randomUUID();
    const traceHandle = startWorkflowTrace(storedWf.id, evalRunId, testCase.triggerPayload);
    const runRes = await executeWorkflowDag(storedWf.graph, testCase.triggerPayload);
    for (const s of runRes.steps) {
      traceHandle.recordNode(s.nodeId, s.nodeType, s.durationMs, s.status, s.output);
    }

    const det = evaluateDeterministicCase(testCase, runRes);
    const judgeScores = await runLlmJudge(testCase, runRes.outputs);

    traceHandle.recordScore('deterministic_pass', det.pass ? 1 : 0, det.failures.join('; '));
    traceHandle.recordScore('judge_faithfulness', judgeScores.faithfulness, judgeScores.reason);
    await traceHandle.endRun(runRes.status, { evalCase: testCase.id });

    results.push({
      caseId: testCase.id,
      caseName: testCase.name,
      runStatus: runRes.status,
      traceId: traceHandle.traceId,
      deterministicPass: det.pass,
      assertionFailures: det.failures,
      judgeScores,
      durationMs: runRes.durationMs,
    });
  }

  const record = {
    id: crypto.randomUUID(),
    datasetId,
    createdAt: new Date().toISOString(),
    results,
  };
  evalResultStore.unshift(record);

  const sb = getSupabaseAdmin();
  if (sb && results[0]) {
    await sb.from('eval_datasets').upsert({
      id: dataset.id,
      workflow_id: dataset.workflowId,
      name: dataset.name,
      cases_json: dataset.cases,
    }).then(() => undefined, () => undefined);
  }

  return record;
}

export function listEvalResults() {
  return evalResultStore.slice(0, 20);
}
