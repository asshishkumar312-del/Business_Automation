import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  executeGoldenDatasetEval,
  listEvalResults,
  listGoldenDatasets,
  saveGoldenDataset,
} from '../evals/evaluator.js';
import { createRateLimitHook } from '../security/rateLimit.js';

const DatasetSchema = z.object({
  id: z.string().min(1),
  workflowId: z.string().min(1),
  name: z.string().min(1),
  cases: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      triggerPayload: z.record(z.unknown()).default({}),
      expectedStatus: z.enum(['completed', 'waiting_approval', 'failed']),
      requiredCompletedNodes: z.array(z.string()).optional(),
      mustInclude: z.array(z.string()).optional(),
    })
  ),
});

export async function registerEvalRoutes(app: FastifyInstance) {
  app.get('/api/evals/datasets', async () => ({
    datasets: listGoldenDatasets(),
  }));

  app.post('/api/evals/datasets', async (req, reply) => {
    const parsed = DatasetSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const saved = saveGoldenDataset(parsed.data);
    return reply.status(201).send({ dataset: saved });
  });

  app.post<{ Body: { datasetId?: string } }>(
    '/api/evals/run',
    { preHandler: createRateLimitHook('eval-run', 20, 3600) },
    async (req, reply) => {
    const datasetId = req.body?.datasetId;
    if (!datasetId) {
      return reply.status(400).send({ error: 'datasetId is required' });
    }
    try {
      const evaluation = await executeGoldenDatasetEval(datasetId);
      return evaluation;
    } catch (err) {
      return reply.status(404).send({
        error: err instanceof Error ? err.message : 'Evaluation failed',
      });
    }
  });

  app.get('/api/evals/results', async () => ({
    evaluations: listEvalResults(),
  }));
}
