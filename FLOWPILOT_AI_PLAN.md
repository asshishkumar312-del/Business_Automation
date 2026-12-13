# FlowPilot AI — Production Planning Blueprint ($0/Month Stack)

> **Companion Workbook:** [FlowPilot_AI_Planning_Sheet.xlsx](./FlowPilot_AI_Planning_Sheet.xlsx) (7 structured tabs: `Overview_And_Stack`, `Free_Prod_Architecture`, `Workflow_Nodes_And_Agents`, `Build_Roadmap_Tasks`, `Database_And_RAG_Schema`, `Observability_And_Eval`, `Portfolio_And_Demo_Flows`)

FlowPilot AI is a visual **AI Workflow Automation & Agentic AI Platform** (mini n8n + LangGraph agents) engineered to run **100% free in production** while demonstrating full-stack AI engineering: Next.js, Node.js, React Flow, LangGraph.js, Gemini/Groq model routing, Supabase PostgreSQL + `pgvector` RAG & memory, BullMQ + Upstash Redis, OpenTelemetry + Langfuse observability, and automated LLM-as-a-judge evaluation.

---

## 1. Free Production Architecture (`$0/month`)

```mermaid
flowchart LR
    User["Browser / Webhook / Cron"] --> Web["Next.js + React Flow (Vercel Hobby - $0)"]
    Web -->|"JWT + REST / SSE"| API["Node.js API + Co-located BullMQ Worker (Render Free - $0)"]
    API -->|"SQL + pgvector + Checkpoints"| Supa["Supabase PostgreSQL + Auth (Free - $0)"]
    API -->|"Tuned Queue + Rate Limits"| Redis["Upstash Redis (Free 500k cmds/mo - $0)"]
    API -->|"Primary LLM + Embeddings"| Gemini["Google AI Studio Gemini API (Free - $0)"]
    API -->|"429 Fallback + Fast Judge"| Groq["Groq API (Free 30 RPM / 1k RPD - $0)"]
    API -->|"OpenTelemetry Spans"| Langfuse["Langfuse Cloud Hobby (50k units/mo - $0)"]
    Cron["GitHub Actions / cron-job.org ($0)"] -->|"Keepalive + Scheduled Runs"| API
```

### Critical Free-Tier Engineering Mitigations

| Service | Free Quota | Hidden Trap | FlowPilot AI Mitigation |
| :--- | :--- | :--- | :--- |
| **Vercel Hobby** | 100 GB bandwidth | Serverless API routes time out on long agent loops | Next.js only serves UI & lightweight BFF auth; all workflow/agent runs execute on the Node.js backend |
| **Render Free Web Service** | 750 hrs/mo, 512 MB RAM, no credit card | Sleeps after 15 mins idle; **no native free background workers** | Co-locate the BullMQ Worker inside the Node.js HTTP server process with `/health`; accept 30–50s cold start or ping during active demos |
| **Upstash Redis** | 250 MB, **500,000 cmds/mo** | Default BullMQ polling burns >500k commands/month while idle | Set BullMQ `drainDelay: 45` (seconds), `stalledInterval: 300000` (5 mins), single queue, `concurrency: 2` |
| **Supabase Free** | 500 MB DB, 50k MAU, 1 GB storage | Auto-pauses after **7 days of inactivity** | GitHub Actions cron hits `/health` (runs `SELECT 1`) every 3 days; auto-prune `workflow_runs` older than 30 days |
| **Gemini + Groq APIs** | Free RPM/RPD tiers (no CC) | Agent loops can trigger `429 Too Many Requests` | Redis token-bucket rate limiter + exponential backoff + automatic failover from `@google/genai` to `groq-sdk` |
| **Langfuse Cloud Hobby** | 50,000 units/mo, 30d retention | Logging every streamed token chunk burns units fast | Aggregate streamed chunks and emit 1 OTel generation span per LLM call |

---

## 2. Recommended Monorepo Structure

```text
flowpilot-ai/
├── apps/
│   ├── web/                    # Next.js App Router + Tailwind + shadcn/ui + @xyflow/react
│   │   ├── app/
│   │   │   ├── (auth)/         # Supabase login / signup
│   │   │   ├── workflows/      # Workflow list + visual React Flow canvas [id]
│   │   │   ├── knowledge/      # RAG document upload & chunk inspector
│   │   │   ├── runs/           # Execution history, step logs, Langfuse trace links
│   │   │   └── evals/          # Golden datasets & LLM-as-a-judge scorecards
│   │   └── components/canvas/  # Custom FlowPilot nodes, edge animations, config drawer
│   └── api/                    # Node.js + TypeScript (Fastify/Express) -> Render
│       ├── src/
│       │   ├── routes/         # /workflows, /runs, /hooks/:id, /cron/tick, /evals, /health
│       │   ├── engine/         # DAG topological runner, {{var}} resolver, node executors
│       │   ├── agents/         # LangGraph.js StateGraph, tools, PostgresSaver checkpoints
│       │   ├── llm/            # @google/genai + Groq router, embeddings, rate limiter
│       │   ├── rag/            # Chunker, pgvector HNSW search, agent_memories service
│       │   ├── queue/          # Upstash-tuned BullMQ producer + co-located worker
│       │   ├── telemetry/      # @opentelemetry/sdk-node -> @langfuse/otel exporter
│       │   └── evals/          # Deterministic assertions + LLM judge runner
├── packages/
│   └── shared/                 # Zod schemas for all node types, graph JSON, and API DTOs
└── .github/workflows/
    ├── ci.yml                  # Typecheck, unit tests, deterministic eval checks
    └── cron-tick.yml           # Scheduled workflow trigger + Supabase/Render keepalive
```

---

## 3. Environment Variables Blueprint

### Frontend (`apps/web` — Vercel)
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_API_URL` (Render backend URL)

### Backend (`apps/api` — Render)
- `PORT`, `NODE_ENV`
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`
- `REDIS_URL` (Upstash `rediss://` TLS connection string)
- `GEMINI_API_KEY` (Google AI Studio)
- `GROQ_API_KEY` (Groq Console)
- `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`
- `MASTER_ENCRYPTION_KEY` (32-byte hex key for AES-256-GCM user secret encryption)
- `CRON_SHARED_SECRET` (HMAC/bearer token for `/api/cron/tick`)

---

## 4. Phased Build Order (25 Tasks, ~119 Est. Hours)

1. **Phase 0 — Setup (`FP-001` to `FP-003`):** Monorepo, free cloud provisioning, Vercel + Render CI/CD with `/health`.
2. **Phase 1 — Core DB & Auth (`FP-004` to `FP-006`):** Supabase Postgres + `pgvector` schema, JWT middleware + RLS, Workflow & encrypted Secret CRUD.
3. **Phase 2 — Visual Canvas (`FP-007` to `FP-009`):** `@xyflow/react` drag-and-drop canvas, Zod-driven Node Config Inspector, DAG cycle validation.
4. **Phase 3 — Execution Engine (`FP-010` to `FP-014`):** Topological DAG runner, Upstash-tuned BullMQ worker, SSRF-safe HTTP/Notify nodes, SSE live progress, Webhook & Cron triggers.
5. **Phase 4 — Agentic AI (`FP-015` to `FP-017`):** Unified `@google/genai` + Groq router, LangGraph.js ReAct Agent node with tool caps, Postgres checkpointing + Human-in-the-Loop approval gate.
6. **Phase 5 — RAG & Memory (`FP-018` to `FP-020`):** Document chunker, Gemini `embedContent` + `pgvector` HNSW retrieval, long-term semantic `agent_memories` read/write nodes.
7. **Phase 6 — Observability & Eval (`FP-021` to `FP-023`):** OpenTelemetry + Langfuse trace tree, Golden Dataset assertions, LLM-as-a-Judge rubric & scorecard UI.
8. **Phase 7 — Hardening & Portfolio (`FP-024` to `FP-025`):** Per-user quotas, Supabase keepalive, 3 pre-built 1-click demo workflows (`AI Research & Digest Agent`, `Support Ticket Triage + HITL`, `Scheduled Changelog Monitor`).

---

## 5. First Week Quick-Start Checklist

- [ ] Create Supabase project and run `CREATE EXTENSION IF NOT EXISTS vector;`
- [ ] Create Upstash Redis database (free tier) and copy `rediss://` URL
- [ ] Create Google AI Studio API key + Groq API key + Langfuse Cloud Hobby project
- [ ] Scaffold monorepo (`apps/web`, `apps/api`, `packages/shared`)
- [ ] Deploy "Hello `/health`" to Vercel + Render to verify $0 CI/CD pipeline before building features
