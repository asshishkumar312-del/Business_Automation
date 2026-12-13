import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { FLAGSHIP_TEMPLATES, isDefaultTemplate, type WorkflowDefinition } from '@flowpilot/shared';
import { env } from '../config/env.js';

export interface StoredRunSummary {
  id: string;
  workflowId: string;
  status: 'queued' | 'running' | 'waiting_approval' | 'completed' | 'failed';
  triggerPayload: Record<string, unknown>;
  finalOutput: unknown;
  traceId?: string;
  totalTokens: number;
  durationMs: number;
  createdAt: string;
  steps?: unknown[];
}

let adminClient: SupabaseClient | null = null;
const memoryWorkflows = new Map<string, WorkflowDefinition>(
  FLAGSHIP_TEMPLATES.map((tpl) => [tpl.id, tpl])
);
const memoryRuns = new Map<string, StoredRunSummary>();

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  if (!adminClient) {
    adminClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return adminClient;
}

export async function checkSupabaseSchemaReady(): Promise<{
  configured: boolean;
  schemaReady: boolean;
  error?: string;
}> {
  const sb = getSupabaseAdmin();
  if (!sb) return { configured: false, schemaReady: false };

  const { error } = await sb.from('workflows').select('id').limit(1);
  if (error) {
    return { configured: true, schemaReady: false, error: error.message };
  }
  return { configured: true, schemaReady: true };
}

export async function listWorkflowsFromStore(): Promise<WorkflowDefinition[]> {
  const merged = new Map<string, WorkflowDefinition>(memoryWorkflows);
  const sb = getSupabaseAdmin();
  if (!sb) return Array.from(merged.values());

  const { data, error } = await sb
    .from('workflows')
    .select('id, name, description, is_active, graph_json')
    .order('updated_at', { ascending: false });

  if (!error && data) {
    for (const row of data) {
      merged.set(String(row.id), {
        id: String(row.id),
        name: String(row.name),
        description: String(row.description ?? ''),
        isActive: Boolean(row.is_active),
        graph: row.graph_json as WorkflowDefinition['graph'],
      });
    }
  }

  return Array.from(merged.values());
}

export async function deleteWorkflowFromStore(id: string): Promise<{ deleted: boolean; reason?: string }> {
  if (isDefaultTemplate(id)) {
    return { deleted: false, reason: 'Default templates cannot be deleted.' };
  }
  memoryWorkflows.delete(id);
  const sb = getSupabaseAdmin();
  if (sb) {
    await sb.from('workflows').delete().eq('id', id);
  }
  return { deleted: true };
}

export async function getWorkflowFromStore(id: string): Promise<WorkflowDefinition | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('workflows')
      .select('id, name, description, is_active, graph_json')
      .eq('id', id)
      .maybeSingle();

    if (!error && data) {
      return {
        id: String(data.id),
        name: String(data.name),
        description: String(data.description ?? ''),
        isActive: Boolean(data.is_active),
        graph: data.graph_json as WorkflowDefinition['graph'],
      };
    }
  }
  return memoryWorkflows.get(id) ?? null;
}

export async function saveWorkflowToStore(wf: WorkflowDefinition): Promise<{ persistedToSupabase: boolean }> {
  memoryWorkflows.set(wf.id, wf);
  const sb = getSupabaseAdmin();
  if (!sb) return { persistedToSupabase: false };

  const triggerNode = wf.graph.nodes.find((n) => n.type.startsWith('trigger.'));
  const { error } = await sb.from('workflows').upsert({
    id: wf.id,
    name: wf.name,
    description: wf.description,
    graph_json: wf.graph,
    is_active: wf.isActive,
    trigger_type: triggerNode?.type ?? 'manual',
    updated_at: new Date().toISOString(),
  });

  return { persistedToSupabase: !error };
}

export async function recordWorkflowRunInStore(run: StoredRunSummary): Promise<{ persistedToSupabase: boolean }> {
  memoryRuns.set(run.id, run);
  const sb = getSupabaseAdmin();
  if (!sb) return { persistedToSupabase: false };

  // Ensure workflow exists in DB when running a built-in template for the first time
  const existingWf = memoryWorkflows.get(run.workflowId);
  if (existingWf) {
    await saveWorkflowToStore(existingWf);
  }

  const { error: runErr } = await sb.from('workflow_runs').upsert({
    id: run.id,
    workflow_id: run.workflowId,
    status: run.status,
    trigger_payload: run.triggerPayload,
    final_output: run.finalOutput,
    trace_id: run.traceId ?? null,
    total_tokens: run.totalTokens,
    duration_ms: run.durationMs,
    created_at: run.createdAt,
    completed_at: run.status === 'completed' || run.status === 'failed' ? new Date().toISOString() : null,
  });

  if (runErr) return { persistedToSupabase: false };

  if (Array.isArray(run.steps) && run.steps.length > 0) {
    const rows = run.steps.map((s) => {
      const step = s as {
        nodeId: string;
        nodeType: string;
        status: string;
        output?: unknown;
        error?: string;
        durationMs: number;
      };
      return {
        run_id: run.id,
        node_id: step.nodeId,
        node_type: step.nodeType,
        status: step.status,
        output_json: step.output ?? null,
        error_message: step.error ?? null,
        duration_ms: step.durationMs,
      };
    });
    await sb.from('step_executions').insert(rows);
  }

  return { persistedToSupabase: true };
}

export async function listWorkflowRunsFromStore(limit = 20): Promise<StoredRunSummary[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('workflow_runs')
      .select('id, workflow_id, status, trigger_payload, final_output, trace_id, total_tokens, duration_ms, created_at')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (!error && data) {
      return data.map((r) => ({
        id: String(r.id),
        workflowId: String(r.workflow_id),
        status: r.status as StoredRunSummary['status'],
        triggerPayload: (r.trigger_payload as Record<string, unknown>) ?? {},
        finalOutput: r.final_output,
        traceId: r.trace_id ? String(r.trace_id) : undefined,
        totalTokens: Number(r.total_tokens ?? 0),
        durationMs: Number(r.duration_ms ?? 0),
        createdAt: String(r.created_at),
      }));
    }
  }

  return Array.from(memoryRuns.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export async function getWorkflowRunFromStore(runId: string): Promise<StoredRunSummary | null> {
  const cached = memoryRuns.get(runId);
  if (cached) return cached;

  const sb = getSupabaseAdmin();
  if (!sb) return null;

  const { data, error } = await sb
    .from('workflow_runs')
    .select('id, workflow_id, status, trigger_payload, final_output, trace_id, total_tokens, duration_ms, created_at')
    .eq('id', runId)
    .maybeSingle();

  if (error || !data) return null;

  return {
    id: String(data.id),
    workflowId: String(data.workflow_id),
    status: data.status as StoredRunSummary['status'],
    triggerPayload: (data.trigger_payload as Record<string, unknown>) ?? {},
    finalOutput: data.final_output,
    traceId: data.trace_id ? String(data.trace_id) : undefined,
    totalTokens: Number(data.total_tokens ?? 0),
    durationMs: Number(data.duration_ms ?? 0),
    createdAt: String(data.created_at),
  };
}

export async function resolveHitlRunInStore(
  runId: string,
  approved: boolean,
  feedback: string
): Promise<StoredRunSummary | null> {
  const run = await getWorkflowRunFromStore(runId);
  if (!run) return null;

  const updated: StoredRunSummary = {
    ...run,
    status: approved ? 'completed' : 'failed',
    finalOutput: {
      ...(typeof run.finalOutput === 'object' && run.finalOutput !== null ? run.finalOutput : {}),
      hitlDecision: { approved, feedback, reviewedAt: new Date().toISOString() },
    },
  };
  memoryRuns.set(runId, updated);

  const sb = getSupabaseAdmin();
  if (sb) {
    await sb
      .from('workflow_runs')
      .update({
        status: updated.status,
        final_output: updated.finalOutput,
        completed_at: new Date().toISOString(),
      })
      .eq('id', runId);
  }

  return updated;
}

export async function deleteWorkflowRunFromStore(runId: string): Promise<{ deleted: boolean }> {
  memoryRuns.delete(runId);
  const sb = getSupabaseAdmin();
  if (sb) {
    await sb.from('workflow_runs').delete().eq('id', runId);
  }
  return { deleted: true };
}
