import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { deleteKnowledgeBase, ingestDocument, listKnowledgeBases, searchKnowledgeBase } from '../rag/service.js';
import { createRateLimitHook } from '../security/rateLimit.js';

const IngestSchema = z.object({
  kbId: z.string().min(1).default('default'),
  kbName: z.string().optional(),
  docName: z.string().min(1),
  content: z.string().min(1).max(200_000),
});

const SearchSchema = z.object({
  kbId: z.string().min(1).default('default'),
  query: z.string().min(1),
  topK: z.coerce.number().int().min(1).max(10).default(4),
  minScore: z.coerce.number().min(0).max(1).default(0.2),
});

export async function registerKnowledgeRoutes(app: FastifyInstance) {
  app.get('/api/knowledge', async () => {
    const knowledgeBases = await listKnowledgeBases();
    return { knowledgeBases };
  });

  app.post(
    '/api/knowledge/ingest',
    { preHandler: createRateLimitHook('rag-ingest', 25, 3600) },
    async (req, reply) => {
    const parsed = IngestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const result = await ingestDocument(parsed.data);
    return reply.status(201).send(result);
  });

  app.post('/api/knowledge/search', async (req, reply) => {
    const parsed = SearchSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const result = await searchKnowledgeBase(parsed.data);
    return result;
  });

  app.delete<{ Params: { kbId: string } }>('/api/knowledge/:kbId', async (req) => {
    return deleteKnowledgeBase(req.params.kbId);
  });
}
