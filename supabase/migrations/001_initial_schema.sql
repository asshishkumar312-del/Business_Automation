-- FlowPilot AI — Initial Supabase PostgreSQL + pgvector Schema
-- Run this in Supabase SQL Editor on your free-tier project.

create extension if not exists "pgcrypto";
create extension if not exists "vector";

-- 1. User profiles & daily free-tier quota guardrails
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  daily_run_count integer not null default 0,
  last_run_reset date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Saved workflow definitions (React Flow graph JSON)
create table if not exists public.workflows (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  description text not null default '',
  graph_json jsonb not null,
  is_active boolean not null default true,
  trigger_type text not null default 'manual',
  webhook_secret_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_workflows_user_updated on public.workflows(user_id, updated_at desc);

-- 3. Workflow execution runs
create table if not exists public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workflow_id text not null references public.workflows(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  status text not null check (status in ('queued', 'running', 'waiting_approval', 'completed', 'failed')),
  trigger_payload jsonb not null default '{}'::jsonb,
  final_output jsonb,
  trace_id text,
  total_tokens integer not null default 0,
  duration_ms integer,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists idx_workflow_runs_wf_created on public.workflow_runs(workflow_id, created_at desc);
create index if not exists idx_workflow_runs_status on public.workflow_runs(status);

-- 4. Per-node step execution logs
create table if not exists public.step_executions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  node_id text not null,
  node_type text not null,
  status text not null check (status in ('pending', 'running', 'completed', 'skipped', 'failed', 'waiting_approval')),
  input_json jsonb,
  output_json jsonb,
  error_message text,
  duration_ms integer,
  started_at timestamptz not null default now()
);
create index if not exists idx_step_executions_run_started on public.step_executions(run_id, started_at asc);

-- 5. LangGraph durable checkpoints (supports HITL pause/resume)
create table if not exists public.agent_checkpoints (
  thread_id text not null,
  checkpoint_ns text not null default '',
  checkpoint_id text not null,
  parent_checkpoint_id text,
  checkpoint jsonb not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (thread_id, checkpoint_ns, checkpoint_id)
);

-- 6. RAG knowledge bases & document chunks (768-dim default; adjust if using different embedding dimension)
create table if not exists public.knowledge_bases (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  embedding_model text not null default 'gemini-embedding-2',
  chunk_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  kb_id text not null references public.knowledge_bases(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  doc_name text not null,
  chunk_index integer not null,
  content text not null,
  metadata jsonb not null default '{}'::jsonb,
  embedding vector(768) not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_document_chunks_hnsw on public.document_chunks using hnsw (embedding vector_cosine_ops);
create index if not exists idx_document_chunks_meta on public.document_chunks using gin (metadata);

-- 7. Long-term semantic agent memory
create table if not exists public.agent_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  workflow_id text references public.workflows(id) on delete set null,
  namespace text not null default 'default',
  fact text not null,
  embedding vector(768) not null,
  importance smallint not null default 3,
  last_accessed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists idx_agent_memories_hnsw on public.agent_memories using hnsw (embedding vector_cosine_ops);
create index if not exists idx_agent_memories_ns on public.agent_memories(user_id, namespace);

-- 8. Encrypted user API keys / webhook secrets (AES-256-GCM)
create table if not exists public.user_secrets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  encrypted_value text not null,
  iv text not null,
  auth_tag text not null,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

-- 9. Golden evaluation datasets & LLM-as-a-judge results
create table if not exists public.eval_datasets (
  id uuid primary key default gen_random_uuid(),
  workflow_id text not null references public.workflows(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  cases_json jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.eval_results (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null references public.eval_datasets(id) on delete cascade,
  run_id uuid references public.workflow_runs(id) on delete set null,
  deterministic_pass boolean not null,
  faithfulness_score numeric(3,2),
  relevance_score numeric(3,2),
  judge_reason text,
  created_at timestamptz not null default now()
);

-- 10. Row-Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.workflows enable row level security;
alter table public.workflow_runs enable row level security;
alter table public.step_executions enable row level security;
alter table public.knowledge_bases enable row level security;
alter table public.document_chunks enable row level security;
alter table public.agent_memories enable row level security;
alter table public.user_secrets enable row level security;
alter table public.eval_datasets enable row level security;

drop policy if exists "profiles_own" on public.profiles;
create policy "profiles_own" on public.profiles for all using (auth.uid() = id);

drop policy if exists "workflows_own" on public.workflows;
create policy "workflows_own" on public.workflows for all using (auth.uid() = user_id);

drop policy if exists "runs_own" on public.workflow_runs;
create policy "runs_own" on public.workflow_runs for all using (auth.uid() = user_id);

drop policy if exists "steps_own" on public.step_executions;
create policy "steps_own" on public.step_executions for all using (
  exists (select 1 from public.workflow_runs r where r.id = run_id and r.user_id = auth.uid())
);

drop policy if exists "kb_own" on public.knowledge_bases;
create policy "kb_own" on public.knowledge_bases for all using (auth.uid() = user_id);

drop policy if exists "chunks_own" on public.document_chunks;
create policy "chunks_own" on public.document_chunks for all using (auth.uid() = user_id);

drop policy if exists "memories_own" on public.agent_memories;
create policy "memories_own" on public.agent_memories for all using (auth.uid() = user_id);

drop policy if exists "secrets_own" on public.user_secrets;
create policy "secrets_own" on public.user_secrets for all using (auth.uid() = user_id);

drop policy if exists "evals_own" on public.eval_datasets;
create policy "evals_own" on public.eval_datasets for all using (auth.uid() = user_id);

-- 11. Vector similarity RPCs for pgvector RAG & semantic memory
create or replace function public.match_document_chunks(
  query_embedding vector(768),
  match_kb_id text,
  match_count int default 4,
  min_similarity float default 0.35
)
returns table (
  id uuid,
  doc_name text,
  content text,
  metadata jsonb,
  similarity float
)
language sql stable as $$
  select
    dc.id,
    dc.doc_name,
    dc.content,
    dc.metadata,
    1 - (dc.embedding <=> query_embedding) as similarity
  from public.document_chunks dc
  where dc.kb_id = match_kb_id
    and 1 - (dc.embedding <=> query_embedding) >= min_similarity
  order by dc.embedding <=> query_embedding
  limit match_count;
$$;

create or replace function public.match_agent_memories(
  query_embedding vector(768),
  match_namespace text default 'default',
  match_count int default 5
)
returns table (
  id uuid,
  fact text,
  importance smallint,
  similarity float
)
language sql stable as $$
  select
    am.id,
    am.fact,
    am.importance,
    1 - (am.embedding <=> query_embedding) as similarity
  from public.agent_memories am
  where am.namespace = match_namespace
  order by am.embedding <=> query_embedding
  limit match_count;
$$;

-- 12. Role grants for Supabase API keys (service_role & authenticated)
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.match_document_chunks(vector, text, int, float) to authenticated, service_role;
grant execute on function public.match_agent_memories(vector, text, int) to authenticated, service_role;
