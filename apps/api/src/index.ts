import cors from '@fastify/cors';
import Fastify from 'fastify';
import { env } from './config/env.js';
import { initQueueAndWorker } from './queue/worker.js';
import { registerEvalRoutes } from './routes/evals.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerKnowledgeRoutes } from './routes/knowledge.js';
import { registerTriggerRoutes } from './routes/triggers.js';
import { registerWorkflowRoutes } from './routes/workflows.js';

async function bootstrap() {
  const app = Fastify({ logger: true });

  await app.register(cors, {
    origin: env.CORS_ORIGIN.split(',').map((s) => s.trim()),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  const queueMode = initQueueAndWorker();
  app.log.info(
    {
      queueMode: queueMode.mode,
      geminiConfigured: Boolean(env.GEMINI_API_KEY),
      groqConfigured: Boolean(env.GROQ_API_KEY),
      supabaseConfigured: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY),
      redisConfigured: Boolean(env.REDIS_URL),
    },
    'Nodus API integrations status'
  );

  await registerHealthRoutes(app);
  await registerWorkflowRoutes(app);
  await registerKnowledgeRoutes(app);
  await registerEvalRoutes(app);
  await registerTriggerRoutes(app);

  await app.listen({ port: env.PORT, host: '0.0.0.0' });
}

bootstrap().catch((err) => {
  console.error('Failed to start FlowPilot API:', err);
  process.exit(1);
});
