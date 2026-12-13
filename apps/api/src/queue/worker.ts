import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { WorkflowGraph } from '@flowpilot/shared';
import { env } from '../config/env.js';
import { recordWorkflowRunInStore } from '../db/supabase.js';
import { executeWorkflowDag, type DagRunResult } from '../engine/dagRunner.js';
import { startWorkflowTrace } from '../telemetry/tracing.js';

export interface WorkflowJobPayload {
  runId: string;
  workflowId: string;
  graph: WorkflowGraph;
  triggerPayload: Record<string, unknown>;
}

const QUEUE_NAME = 'flowpilot-runs';

let redisConnection: Redis | null = null;
let runQueue: Queue<WorkflowJobPayload> | null = null;
let runWorker: Worker<WorkflowJobPayload, DagRunResult> | null = null;

/**
 * Initialize Upstash-safe BullMQ queue & co-located worker when REDIS_URL is configured.
 * Tuned with high drainDelay & stalledInterval to stay well below Upstash's 500k cmds/mo free cap.
 */
export function initQueueAndWorker(): { mode: 'bullmq' | 'direct' } {
  if (!env.REDIS_URL) {
    return { mode: 'direct' };
  }

  redisConnection = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
  redisConnection.on('error', (err) => {
    console.error('[Upstash Redis error]', err.message);
  });

  runQueue = new Queue<WorkflowJobPayload>(QUEUE_NAME, {
    connection: redisConnection,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 50,
      removeOnFail: 50,
    },
  });

  runWorker = new Worker<WorkflowJobPayload, DagRunResult & { traceId?: string }>(
    QUEUE_NAME,
    async (job) => {
      const traceHandle = startWorkflowTrace(job.data.workflowId, job.data.runId, job.data.triggerPayload);
      const result = await executeWorkflowDag(job.data.graph, job.data.triggerPayload);
      for (const s of result.steps) {
        traceHandle.recordNode(s.nodeId, s.nodeType, s.durationMs, s.status, s.output);
      }
      await traceHandle.endRun(result.status, { totalTokens: result.totalTokens });

      await recordWorkflowRunInStore({
        id: job.data.runId,
        workflowId: job.data.workflowId,
        status: result.status,
        triggerPayload: job.data.triggerPayload,
        finalOutput: result.outputs,
        traceId: traceHandle.traceId,
        totalTokens: result.totalTokens,
        durationMs: result.durationMs,
        createdAt: new Date().toISOString(),
        steps: result.steps,
      });
      return { ...result, traceId: traceHandle.traceId };
    },
    {
      connection: redisConnection,
      concurrency: 2,
      drainDelay: 45,
      stalledInterval: 300_000,
    }
  );
  runWorker.on('error', (err) => {
    console.error('[BullMQ worker error]', err.message);
  });

  return { mode: 'bullmq' };
}

export async function enqueueOrExecuteRun(payload: WorkflowJobPayload): Promise<{
  queued: boolean;
  runId: string;
  result?: DagRunResult & { traceId?: string };
}> {
  if (runQueue) {
    await runQueue.add('execute-workflow', payload, { jobId: payload.runId });
    return { queued: true, runId: payload.runId };
  }
  const traceHandle = startWorkflowTrace(payload.workflowId, payload.runId, payload.triggerPayload);
  const result = await executeWorkflowDag(payload.graph, payload.triggerPayload);
  for (const s of result.steps) {
    traceHandle.recordNode(s.nodeId, s.nodeType, s.durationMs, s.status, s.output);
  }
  await traceHandle.endRun(result.status, { totalTokens: result.totalTokens });
  return { queued: false, runId: payload.runId, result: { ...result, traceId: traceHandle.traceId } };
}

export function isRedisConfigured(): boolean {
  return Boolean(redisConnection);
}

export function getRedisClient(): Redis | null {
  return redisConnection;
}
