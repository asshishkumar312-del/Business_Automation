import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { env } from '../config/env.js';
import { checkSupabaseSchemaReady, getWorkflowFromStore, listWorkflowsFromStore } from '../db/supabase.js';
import { enqueueOrExecuteRun } from '../queue/worker.js';
import { createRateLimitHook } from '../security/rateLimit.js';

export async function registerTriggerRoutes(app: FastifyInstance) {
  /**
   * Public webhook trigger endpoint for workflows containing a trigger.webhook node.
   */
  app.post<{ Params: { workflowId: string } }>(
    '/api/hooks/:workflowId',
    { preHandler: createRateLimitHook('webhook-trigger', 60, 3600) },
    async (req, reply) => {
    const wf = await getWorkflowFromStore(req.params.workflowId);
    if (!wf || !wf.isActive) {
      return reply.status(404).send({ error: 'Active workflow not found' });
    }

    const runId = crypto.randomUUID();
    const triggerPayload =
      typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : { body: req.body };

    const outcome = await enqueueOrExecuteRun({
      runId,
      workflowId: wf.id,
      graph: wf.graph,
      triggerPayload,
    });
    return reply.status(outcome.queued ? 202 : 200).send(outcome);
  });

  /**
   * Signed external cron tick (called by GitHub Actions / cron-job.org).
   * Pings Supabase to prevent 7-day free-tier auto-pause and runs active scheduled workflows.
   */
  app.post('/api/cron/tick', async (req, reply) => {
    const providedSecret = req.headers['x-cron-secret'];
    if (env.CRON_SHARED_SECRET && providedSecret !== env.CRON_SHARED_SECRET) {
      return reply.status(401).send({ error: 'Invalid x-cron-secret' });
    }

    const dbStatus = await checkSupabaseSchemaReady();
    const workflows = await listWorkflowsFromStore();
    const scheduled = workflows.filter(
      (wf) => wf.isActive && wf.graph.nodes.some((n) => n.type === 'trigger.schedule')
    );

    const triggeredRunIds: string[] = [];
    for (const wf of scheduled) {
      const runId = crypto.randomUUID();
      await enqueueOrExecuteRun({
        runId,
        workflowId: wf.id,
        graph: wf.graph,
        triggerPayload: { scheduledAt: new Date().toISOString() },
      });
      triggeredRunIds.push(runId);
    }

    return {
      ok: true,
      supabaseAlive: dbStatus.configured,
      triggeredCount: triggeredRunIds.length,
      triggeredRunIds,
    };
  });
}
