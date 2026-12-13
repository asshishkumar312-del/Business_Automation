# Nodus

> Looking for a plain-English, non-technical overview? Read [GUIDE.md](./GUIDE.md).

**Nodus** is a visual AI Workflow Automation & Agentic AI platform (mini n8n + LangGraph agents) designed to deploy **100% free in production**.

## Architecture (`$0/month`)

- **Frontend:** Next.js App Router + TypeScript + Tailwind CSS + `@xyflow/react` -> **Vercel Hobby**
- **Backend + Worker:** Node.js + Fastify + LangGraph.js + co-located BullMQ Worker -> **Render Free Web Service**
- **Database + Vector Search + Auth:** Supabase PostgreSQL + `pgvector` HNSW -> **Supabase Free Tier**
- **Queue & Rate Limiting:** Upstash Redis (`drainDelay: 45`, `stalledInterval: 300000`) -> **Upstash Free Tier**
- **LLMs & Embeddings:** `@google/genai` (`gemini-3-flash-preview`, `gemini-embedding-2`) + `groq-sdk` automatic fallback
- **Observability & Evals:** OpenTelemetry + Langfuse + Golden Datasets & LLM-as-a-Judge

## Quick Start (Local)

1. Copy `.env.example` to `.env` (and configure `apps/web/.env.local`).
2. Run `supabase/migrations/001_initial_schema.sql` in your Supabase SQL Editor.
3. Install & run:
   ```bash
   npm install
   npm run dev:api
   npm run dev:web
   ```
4. Open `http://localhost:3000` (API health check at `http://localhost:4000/health`).

## Verification

```bash
npm run test
npm run typecheck
npm run build
```

## Free Production Deployment

1. **Supabase:** Create a free project and execute `supabase/migrations/001_initial_schema.sql`.
2. **Backend (Render):** Connect this repo using `render.yaml` (`plan: free`) and set your secret env vars.
3. **Frontend (Vercel):** Import `apps/web` as root directory on Vercel Hobby and set `NEXT_PUBLIC_API_URL` to your Render URL + `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
4. **Keepalive & Cron:** Add `NODUS_API_URL` and `CRON_SHARED_SECRET` to GitHub repository secrets for `.github/workflows/cron-keepalive.yml`.
