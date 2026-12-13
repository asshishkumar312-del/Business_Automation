import type { FastifyInstance } from 'fastify';
import { env } from '../config/env.js';
import { checkSupabaseSchemaReady } from '../db/supabase.js';
import { isRedisConfigured } from '../queue/worker.js';

export async function registerHealthRoutes(app: FastifyInstance) {
  app.get('/', async () => {
    return {
      service: 'nodus-api',
      status: 'running',
      frontendUrl: env.CORS_ORIGIN.split(',')[0]?.trim() || 'http://localhost:3000',
      endpoints: [
        '/health',
        '/api/catalog',
        '/api/workflows',
        '/api/workflows/:id/run',
        '/api/runs',
        '/api/knowledge',
        '/api/knowledge/ingest',
      ],
    };
  });

  app.get('/health', async () => {
    const supabase = await checkSupabaseSchemaReady();
    return {
      ok: true,
      service: 'nodus-api',
      timestamp: new Date().toISOString(),
      integrations: {
        supabaseConfigured: supabase.configured,
        supabaseSchemaReady: supabase.schemaReady,
        supabaseSchemaError: supabase.error,
        redisConfigured: isRedisConfigured(),
        geminiConfigured: Boolean(env.GEMINI_API_KEY),
        groqConfigured: Boolean(env.GROQ_API_KEY),
        emailConfigured: Boolean((env.SMTP_USER && env.SMTP_PASS) || env.RESEND_API_KEY),
        langfuseConfigured: Boolean(env.LANGFUSE_PUBLIC_KEY && env.LANGFUSE_SECRET_KEY),
      },
    };
  });
}
