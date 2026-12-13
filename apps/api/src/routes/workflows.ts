import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  NODE_CATALOG,
  WorkflowDefinitionSchema,
  WorkflowGraphSchema,
  isDefaultTemplate,
  validateWorkflowDag,
} from '@flowpilot/shared';
import { z } from 'zod';
import {
  deleteWorkflowFromStore,
  deleteWorkflowRunFromStore,
  getWorkflowFromStore,
  getWorkflowRunFromStore,
  listWorkflowRunsFromStore,
  listWorkflowsFromStore,
  recordWorkflowRunInStore,
  resolveHitlRunInStore,
  saveWorkflowToStore,
} from '../db/supabase.js';
import { enqueueOrExecuteRun } from '../queue/worker.js';
import { createRateLimitHook } from '../security/rateLimit.js';

const RunRequestSchema = z.object({
  graph: WorkflowGraphSchema.optional(),
  triggerPayload: z.record(z.unknown()).optional().default({}),
});

const HitlApproveSchema = z.object({
  approved: z.boolean(),
  feedback: z.string().optional().default(''),
});

export async function registerWorkflowRoutes(app: FastifyInstance) {
  app.get('/api/catalog', async () => ({ nodes: NODE_CATALOG }));

  app.get('/api/workflows', async () => {
    const workflows = await listWorkflowsFromStore();
    return { workflows };
  });

  app.post('/api/workflows', async (req, reply) => {
    const parsed = WorkflowDefinitionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const validation = validateWorkflowDag(parsed.data.graph);
    if (!validation.valid) {
      return reply.status(400).send({ error: 'Invalid workflow DAG', details: validation.errors });
    }
    const saved = await saveWorkflowToStore(parsed.data);
    return reply.status(201).send({ workflow: parsed.data, validation, ...saved });
  });

  app.delete<{ Params: { id: string } }>('/api/workflows/:id', async (req, reply) => {
    if (isDefaultTemplate(req.params.id)) {
      return reply.status(403).send({ error: 'Default templates cannot be deleted.' });
    }
    return deleteWorkflowFromStore(req.params.id);
  });

  app.post('/api/workflows/validate', async (req, reply) => {
    const parsed = WorkflowGraphSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    return validateWorkflowDag(parsed.data);
  });

  app.post<{ Params: { id: string } }>(
    '/api/workflows/:id/run',
    { preHandler: createRateLimitHook('workflow-run', 30, 3600) },
    async (req, reply) => {
    const parsed = RunRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    const stored = await getWorkflowFromStore(req.params.id);
    const graph = parsed.data.graph ?? stored?.graph;
    if (!graph) {
      return reply.status(404).send({ error: `Workflow "${req.params.id}" not found` });
    }

    const validation = validateWorkflowDag(graph);
    if (!validation.valid) {
      return reply.status(400).send({ error: 'Invalid workflow DAG', details: validation.errors });
    }

    const runId = crypto.randomUUID();
    const outcome = await enqueueOrExecuteRun({
      runId,
      workflowId: req.params.id,
      graph,
      triggerPayload: parsed.data.triggerPayload,
    });

    if (outcome.result) {
      await recordWorkflowRunInStore({
        id: runId,
        workflowId: req.params.id,
        status: outcome.result.status,
        triggerPayload: parsed.data.triggerPayload,
        finalOutput: outcome.result.outputs,
        traceId: outcome.result.traceId,
        totalTokens: outcome.result.totalTokens,
        durationMs: outcome.result.durationMs,
        createdAt: new Date().toISOString(),
        steps: outcome.result.steps,
      });
    }

    return reply.status(outcome.queued ? 202 : 200).send(outcome);
  });

  app.get('/api/runs', async () => {
    const runs = await listWorkflowRunsFromStore(20);
    return { runs };
  });

  app.get<{ Params: { runId: string } }>('/api/runs/:runId', async (req, reply) => {
    const run = await getWorkflowRunFromStore(req.params.runId);
    if (!run) {
      return reply.status(404).send({ error: 'Run not found or still queued' });
    }
    return { run };
  });

  app.post<{ Params: { runId: string } }>('/api/runs/:runId/approve', async (req, reply) => {
    const parsed = HitlApproveSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const updated = await resolveHitlRunInStore(
      req.params.runId,
      parsed.data.approved,
      parsed.data.feedback
    );
    if (!updated) {
      return reply.status(404).send({ error: 'Run not found' });
    }
    return { run: updated };
  });

  app.delete<{ Params: { runId: string } }>('/api/runs/:runId', async (req) => {
    return deleteWorkflowRunFromStore(req.params.runId);
  });
}
