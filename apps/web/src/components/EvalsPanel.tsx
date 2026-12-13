'use client';

import { useCallback, useEffect, useState } from 'react';
import { Play } from 'lucide-react';

interface GoldenDataset {
  id: string;
  workflowId: string;
  name: string;
  cases: Array<{ id: string; name: string; expectedStatus: string }>;
}

interface EvalCaseResult {
  caseId: string;
  caseName: string;
  runStatus: string;
  traceId: string;
  deterministicPass: boolean;
  assertionFailures: string[];
  judgeScores: {
    faithfulness: number;
    relevance: number;
    completeness: number;
    reason: string;
    judgeProvider: string;
  };
  durationMs: number;
}

interface EvalRunRecord {
  id: string;
  datasetId: string;
  createdAt: string;
  results: EvalCaseResult[];
}

export function EvalsPanel({ apiBase }: { apiBase: string }) {
  const [datasets, setDatasets] = useState<GoldenDataset[]>([]);
  const [evaluations, setEvaluations] = useState<EvalRunRecord[]>([]);
  const [runningId, setRunningId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [dsRes, resRes] = await Promise.all([
      fetch(`${apiBase}/api/evals/datasets`),
      fetch(`${apiBase}/api/evals/results`),
    ]);
    if (dsRes.ok) {
      const dsData = await dsRes.json();
      setDatasets(dsData.datasets ?? []);
    }
    if (resRes.ok) {
      const resData = await resRes.json();
      setEvaluations(resData.evaluations ?? []);
    }
  }, [apiBase]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRunEval = async (datasetId: string) => {
    setRunningId(datasetId);
    try {
      const res = await fetch(`${apiBase}/api/evals/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ datasetId }),
      });
      if (res.ok) {
        await loadData();
      }
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-10">
      <div className="border-b border-zinc-200 pb-5">
        <h2 className="text-xl font-semibold tracking-tight text-zinc-950">Evaluations</h2>
        <p className="mt-1 text-sm text-zinc-600">
          Run practice checks and automatic AI quality grading (1–5) before trusting workflows with real users.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {datasets.map((ds) => (
          <div
            key={ds.id}
            className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_4px_rgba(15,23,42,0.03)]"
          >
            <div>
              <div className="font-mono text-[11px] text-zinc-400">{ds.workflowId}</div>
              <div className="mt-1.5 text-sm font-semibold text-zinc-900">{ds.name}</div>
              <p className="mt-1 text-xs text-zinc-600">{ds.cases.length} test case(s)</p>
            </div>
            <button
              type="button"
              disabled={runningId !== null}
              onClick={() => handleRunEval(ds.id)}
              className="mt-5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
            >
              <Play className="h-3 w-3 fill-current" />
              {runningId === ds.id ? 'Running...' : 'Run Suite'}
            </button>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Scorecards</h3>
        {evaluations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-xs text-zinc-500">
            Select any test set above and click Run Suite to generate a report card.
          </div>
        ) : (
          <div className="space-y-3">
            {evaluations.map((ev) => (
              <div key={ev.id} className="rounded-xl border border-zinc-200 bg-white p-5 text-xs shadow-[0_1px_4px_rgba(15,23,42,0.03)]">
                <div className="mb-3 flex items-center justify-between text-[11px] text-zinc-500">
                  <span className="font-mono font-medium text-zinc-700">{ev.datasetId}</span>
                  <span>{new Date(ev.createdAt).toLocaleTimeString()}</span>
                </div>
                {ev.results.map((r) => (
                  <div key={r.caseId} className="space-y-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-zinc-900">{r.caseName}</span>
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                            r.deterministicPass
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-rose-200 bg-rose-50 text-rose-700'
                          }`}
                        >
                          {r.deterministicPass ? 'PASS' : 'FAIL'}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {r.traceId.slice(0, 12)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-5 border-y border-zinc-200/80 py-2 text-xs text-zinc-700">
                      <span>Faithfulness <strong className="font-mono text-zinc-950">{r.judgeScores.faithfulness}/5</strong></span>
                      <span>Relevance <strong className="font-mono text-zinc-950">{r.judgeScores.relevance}/5</strong></span>
                      <span>Completeness <strong className="font-mono text-zinc-950">{r.judgeScores.completeness}/5</strong></span>
                      <span className="font-mono text-[11px] text-zinc-500">judge: {r.judgeScores.judgeProvider}</span>
                    </div>

                    <p className="text-xs leading-relaxed text-zinc-600">{r.judgeScores.reason}</p>
                    {r.assertionFailures.length > 0 && (
                      <p className="font-mono text-[11px] text-rose-600">{r.assertionFailures.join(' | ')}</p>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
