import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWorkflowDag, type WorkflowGraph } from './schemas.js';
import { FLAGSHIP_TEMPLATES, isDefaultTemplate } from './templates.js';

test('all flagship templates validate as acyclic DAGs', () => {
  for (const tpl of FLAGSHIP_TEMPLATES) {
    const result = validateWorkflowDag(tpl.graph);
    assert.equal(result.valid, true, `${tpl.id} failed validation: ${result.errors.join(', ')}`);
    assert.equal(result.topologicalOrder.length, tpl.graph.nodes.length);
  }
});

test('validateWorkflowDag rejects cycles and missing triggers', () => {
  const cyclic: WorkflowGraph = {
    nodes: [
      { id: 'a', type: 'action.transform', position: { x: 0, y: 0 }, data: { label: 'A', config: {} } },
      { id: 'b', type: 'action.transform', position: { x: 100, y: 0 }, data: { label: 'B', config: {} } },
    ],
    edges: [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'a' },
    ],
  };

  const res = validateWorkflowDag(cyclic);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes('trigger')));
  assert.ok(res.errors.some((e) => e.includes('Cycle')));
});

test('isDefaultTemplate protects built-in templates while allowing custom deletions', () => {
  assert.equal(isDefaultTemplate('tpl-research-digest'), true);
  assert.equal(isDefaultTemplate('tpl-meeting-action-plan'), true);
  assert.equal(isDefaultTemplate('wf-custom-123'), false);
});
