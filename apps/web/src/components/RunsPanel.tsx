'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw, Trash2, X } from 'lucide-react';

interface RunRow {
  id: string;
  workflowId: string;
  status: string;
  traceId?: string;
  totalTokens: number;
  durationMs: number;
  createdAt: string;
  finalOutput?: unknown;
}

const STATUS_CHIP: Record<string, string> = {
  completed: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  waiting_approval: 'text-amber-700 bg-amber-50 border-amber-200',
  failed: 'text-rose-700 bg-rose-50 border-rose-200',
  running: 'text-blue-700 bg-blue-50 border-blue-200',
  queued: 'text-zinc-600 bg-zinc-100 border-zinc-200',
};

export function RunsPanel({ apiBase }: { apiBase: string }) {
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [loading, setLoading] = useState(false);

  const loadRuns = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/runs`);
      const data = await res.json();
      setRuns(data.runs ?? []);
    } finally {
      setLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    loadRuns();
  }, [loadRuns]);

  const handleDecision = async (runId: string, approved: boolean) => {
    await fetch(`${apiBase}/api/runs/${runId}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        approved,
        feedback: approved ? 'Approved in Studio' : 'Rejected in Studio',
      }),
    });
    await loadRuns();
  };

  const handleDeleteRun = async (runId: string) => {
    await fetch(`${apiBase}/api/runs/${runId}`, { method: 'DELETE' });
    await loadRuns();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-950">Execution Runs</h2>
          <p className="mt-1 text-sm text-zinc-600">
            Persisted workflow runs with activity trace IDs and Human-in-the-Loop approval controls.
          </p>
        </div>
        <button
          type="button"
          onClick={loadRuns}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-sm transition hover:bg-zinc-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-zinc-500 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {runs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center text-xs text-zinc-500">
          No runs recorded yet. Open Studio and click Run.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-[0_1px_4px_rgba(15,23,42,0.03)]">
          <div className="divide-y divide-zinc-100">
            {runs.map((run) => (
              <div key={run.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-zinc-900">{run.workflowId}</span>
                    <span className="font-mono text-[11px] text-zinc-400">{run.id.slice(0, 8)}</span>
                    {run.traceId && (
                      <span className="font-mono text-[11px] text-zinc-500">
                        trace:{run.traceId.slice(0, 10)}
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500">
                    {run.durationMs}ms · {run.totalTokens} tokens · {new Date(run.createdAt).toLocaleTimeString()}
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <span
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                      STATUS_CHIP[run.status] ?? STATUS_CHIP.queued
                    }`}
                  >
                    {run.status}
                  </span>
                  {run.status === 'waiting_approval' && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDecision(run.id, true)}
                        className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-blue-700"
                      >
                        <Check className="h-3 w-3" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecision(run.id, false)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-600 transition hover:bg-rose-50"
                      >
                        <X className="h-3 w-3" />
                        Reject
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteRun(run.id)}
                    title="Delete run"
                    className="rounded-md p-1 text-zinc-400 transition hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
