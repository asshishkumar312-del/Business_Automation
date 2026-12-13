'use client';

import { useState, type ChangeEvent } from 'react';
import { Database, Search, Trash2, Upload } from 'lucide-react';

interface SearchHit {
  id: string;
  docName: string;
  content: string;
  similarity: number;
}

export function KnowledgePanel({ apiBase }: { apiBase: string }) {
  const [kbId, setKbId] = useState('default');
  const [docName, setDocName] = useState('langgraph-checkpointing.md');
  const [content, setContent] = useState(
    'LangGraph checkpointing persists graph state at every superstep using PostgresSaver, enabling durable human-in-the-loop pause/resume, time-travel debugging, and fault-tolerant workflow recovery.'
  );
  const [ingestStatus, setIngestStatus] = useState('');
  const [query, setQuery] = useState('How does LangGraph checkpointing work?');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searchStorage, setSearchStorage] = useState('');
  const [busy, setBusy] = useState(false);

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 200_000) {
      setIngestStatus('File too large (max 200 KB for free-tier indexing).');
      return;
    }
    const text = await file.text();
    setDocName(file.name);
    setContent(text);
    setIngestStatus(`Loaded "${file.name}" (${text.length} chars) — click Embed & Index.`);
  };

  const handleIngest = async () => {
    setBusy(true);
    setIngestStatus('Chunking and embedding via Gemini...');
    try {
      const res = await fetch(`${apiBase}/api/knowledge/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kbId, docName, content }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ingest failed');
      setIngestStatus(`Indexed ${data.chunksCreated} chunk(s) · ${data.embeddingModel} · ${data.storage}`);
    } catch (err) {
      setIngestStatus(err instanceof Error ? err.message : 'Ingest error');
    } finally {
      setBusy(false);
    }
  };

  const handleClearKb = async () => {
    setBusy(true);
    try {
      const res = await fetch(`${apiBase}/api/knowledge/${encodeURIComponent(kbId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed');
      setHits([]);
      setIngestStatus(`Cleared knowledge base "${kbId}".`);
    } catch (err) {
      setIngestStatus(err instanceof Error ? err.message : 'Clear error');
    } finally {
      setBusy(false);
    }
  };

  const handleSearch = async () => {
    setBusy(true);
    try {
      const res = await fetch(`${apiBase}/api/knowledge/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kbId, query, topK: 4, minScore: 0.15 }),
      });
      const data = await res.json();
      setHits(data.chunks ?? []);
      setSearchStorage(data.storage ?? '');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-10">
      <div className="border-b border-zinc-200 pb-5">
        <h2 className="text-xl font-semibold tracking-tight text-zinc-950">Knowledge Base</h2>
        <p className="mt-1 text-sm text-zinc-600">
          Upload guides or notes once—Nodus indexes them in Supabase{' '}
          <code className="font-mono text-xs text-zinc-800">pgvector</code> so workflows always find accurate answers.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_4px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <Database className="h-4 w-4 text-blue-600" />
              Ingest Document
            </span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-100">
              <Upload className="h-3 w-3" />
              Upload .md / .txt
              <input
                type="file"
                accept=".txt,.md,.markdown,.json,.csv"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">Knowledge Base ID</label>
              <input
                value={kbId}
                onChange={(e) => setKbId(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs text-zinc-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">Document Name</label>
              <input
                value={docName}
                onChange={(e) => setDocName(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs text-zinc-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-500">Content</label>
            <textarea
              rows={7}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              placeholder="Paste documentation or notes..."
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleIngest}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
              >
                Embed &amp; Index
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleClearKb}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear KB
              </button>
            </div>
            {ingestStatus && <span className="font-mono text-[11px] text-emerald-700">{ingestStatus}</span>}
          </div>
        </section>

        <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_4px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <Search className="h-4 w-4 text-blue-600" />
              Semantic Retrieval
            </span>
            {searchStorage && (
              <span className="font-mono text-[11px] text-zinc-500">{searchStorage}</span>
            )}
          </div>

          <div className="flex gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs text-zinc-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              placeholder="Ask or search your uploaded documents..."
            />
            <button
              type="button"
              disabled={busy}
              onClick={handleSearch}
              className="rounded-lg border border-zinc-200 bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
            >
              Search
            </button>
          </div>

          <div className="space-y-2.5">
            {hits.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50/70 p-6 text-center text-xs text-zinc-500">
                Index a document and run a search to inspect top matching paragraphs.
              </div>
            ) : (
              hits.map((hit) => (
                <div key={hit.id} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 text-xs">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-semibold text-zinc-900">{hit.docName}</span>
                    <span className="font-mono text-[11px] font-medium text-emerald-700">
                      {hit.similarity.toFixed(3)}
                    </span>
                  </div>
                  <p className="leading-relaxed text-zinc-600">{hit.content}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
