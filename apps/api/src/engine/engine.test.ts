import test from 'node:test';
import assert from 'node:assert/strict';
import type { WorkflowGraph } from '@flowpilot/shared';
import { executeWorkflowDag } from './dagRunner.js';
import { evaluateDeterministicCase } from '../evals/evaluator.js';
import { chunkText, cosineSimilarity } from '../rag/service.js';
import { checkRateLimit } from '../security/rateLimit.js';
import { decryptSecret, encryptSecret } from '../security/secrets.js';
import { isSafePublicUrl } from './ssrf.js';
import { evaluateCondition, resolveTemplate } from './template.js';

test('resolveTemplate interpolates nested paths safely', () => {
  const ctx = { trigger_1: { topic: 'RAG', nested: { count: 3 } } };
  assert.equal(resolveTemplate('Topic: {{trigger_1.topic}}', ctx), 'Topic: RAG');
  assert.equal(resolveTemplate('{{trigger_1.nested.count}}', ctx), 3);
});

test('evaluateCondition handles comparisons accurately', () => {
  const ctx = { router_1: { category: 'bug', score: 9 } };
  assert.equal(evaluateCondition('{{router_1.category}}', 'equals', 'bug', ctx), true);
  assert.equal(evaluateCondition('{{router_1.score}}', 'gt', 5, ctx), true);
  assert.equal(evaluateCondition('{{router_1.category}}', 'contains', 'ug', ctx), true);
});

test('isSafePublicUrl blocks localhost, private IPs, and metadata endpoints', () => {
  assert.equal(isSafePublicUrl('https://api.github.com').safe, true);
  assert.equal(isSafePublicUrl('http://localhost:4000').safe, false);
  assert.equal(isSafePublicUrl('http://127.0.0.1/admin').safe, false);
  assert.equal(isSafePublicUrl('http://169.254.169.254/latest/meta-data/').safe, false);
  assert.equal(isSafePublicUrl('http://192.168.1.10').safe, false);
  assert.equal(isSafePublicUrl('file:///etc/passwd').safe, false);
});

test('executeWorkflowDag skips non-matching conditional branches and runs matching path', async () => {
  const graph: WorkflowGraph = {
    nodes: [
      {
        id: 't1',
        type: 'trigger.manual',
        position: { x: 0, y: 0 },
        data: { label: 'Trigger', config: { samplePayload: { kind: 'bug' } } },
      },
      {
        id: 'c1',
        type: 'logic.condition',
        position: { x: 200, y: 0 },
        data: { label: 'Check Bug', config: { left: '{{t1.kind}}', operator: 'equals', right: 'bug' } },
      },
      {
        id: 'ok',
        type: 'action.transform',
        position: { x: 400, y: -50 },
        data: { label: 'Bug Path', config: { mapping: { routed: 'bug-team' } } },
      },
      {
        id: 'no',
        type: 'action.transform',
        position: { x: 400, y: 50 },
        data: { label: 'Other Path', config: { mapping: { routed: 'general' } } },
      },
    ],
    edges: [
      { id: 'e1', source: 't1', target: 'c1' },
      { id: 'e2', source: 'c1', target: 'ok', sourceHandle: 'true' },
      { id: 'e3', source: 'c1', target: 'no', sourceHandle: 'false' },
    ],
  };

  const result = await executeWorkflowDag(graph);
  assert.equal(result.status, 'completed');
  assert.equal(result.steps.find((s) => s.nodeId === 'ok')?.status, 'completed');
  assert.equal(result.steps.find((s) => s.nodeId === 'no')?.status, 'skipped');
  assert.deepEqual(result.outputs.ok, { routed: 'bug-team' });
});

test('chunkText splits long documents with overlap and cosineSimilarity measures vector alignment', () => {
  const doc = 'A'.repeat(900) + 'B'.repeat(400);
  const chunks = chunkText(doc, 800, 150);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].length, 800);
  assert.ok(chunks[1].includes('B'));
  assert.equal(Math.round(cosineSimilarity([1, 0, 0], [1, 0, 0]) * 100), 100);
  assert.equal(cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
});

test('encryptSecret and decryptSecret round-trip AES-256-GCM secrets cleanly', () => {
  const key = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const encrypted = encryptSecret('webhook-secret-token', key);
  assert.notEqual(encrypted.encryptedValue, 'webhook-secret-token');
  assert.equal(decryptSecret(encrypted, key), 'webhook-secret-token');
});

test('evaluateDeterministicCase checks status, required nodes, and substrings', () => {
  const check = evaluateDeterministicCase(
    {
      id: 'c1',
      name: 'Test case',
      triggerPayload: {},
      expectedStatus: 'completed',
      requiredCompletedNodes: ['trigger_1', 'agent_1'],
      mustInclude: ['langgraph'],
    },
    {
      status: 'completed',
      steps: [
        { nodeId: 'trigger_1', status: 'completed' },
        { nodeId: 'agent_1', status: 'completed' },
      ],
      outputs: { agent_1: { finalAnswer: 'LangGraph summary ready' } },
    }
  );
  assert.equal(check.pass, true);
  assert.equal(check.failures.length, 0);
});

test('checkRateLimit enforces fixed-window limits and reports retryAfterSeconds', async () => {
  const key = `test-bucket-${Date.now()}`;
  const r1 = await checkRateLimit(key, 2, 60);
  const r2 = await checkRateLimit(key, 2, 60);
  const r3 = await checkRateLimit(key, 2, 60);
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);
  assert.equal(r3.allowed, false);
  assert.ok(r3.retryAfterSeconds > 0);
});
