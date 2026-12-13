import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import { getSupabaseAdmin } from '../db/supabase.js';

const EMBEDDING_MODEL = 'gemini-embedding-2';
const EMBEDDING_DIM = 768;

interface InMemoryChunk {
  id: string;
  kbId: string;
  docName: string;
  chunkIndex: number;
  content: string;
  embedding: number[];
}

interface InMemoryFact {
  id: string;
  namespace: string;
  fact: string;
  importance: number;
  embedding: number[];
  createdAt: string;
}

const memoryChunks: InMemoryChunk[] = [];
const memoryFacts: InMemoryFact[] = [];
let geminiClient: GoogleGenAI | null = null;

function getGemini(): GoogleGenAI | null {
  if (!env.GEMINI_API_KEY) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return geminiClient;
}

/**
 * Split document text into overlapping chunks suitable for vector retrieval.
 */
export function chunkText(text: string, chunkSize = 800, overlap = 150): string[] {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  if (cleaned.length <= chunkSize) return [cleaned];

  const chunks: string[] = [];
  let start = 0;
  const step = Math.max(chunkSize - overlap, 100);
  while (start < cleaned.length) {
    const slice = cleaned.slice(start, start + chunkSize).trim();
    if (slice) chunks.push(slice);
    if (start + chunkSize >= cleaned.length) break;
    start += step;
  }
  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function deterministicFallbackVector(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIM).fill(0);
  const tokens = text.toLowerCase().split(/\W+/).filter(Boolean);
  for (const tok of tokens) {
    let hash = 2166136261;
    for (let i = 0; i < tok.length; i++) {
      hash ^= tok.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % EMBEDDING_DIM;
    vec[idx] += 1;
  }
  return vec;
}

export async function embedText(text: string): Promise<{ values: number[]; model: string }> {
  const client = getGemini();
  if (!client) {
    return { values: deterministicFallbackVector(text), model: 'local-hash-fallback' };
  }

  try {
    const response = await client.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: text,
      config: { outputDimensionality: EMBEDDING_DIM },
    });
    const values = response.embeddings?.[0]?.values;
    if (values && values.length > 0) {
      return { values, model: EMBEDDING_MODEL };
    }
  } catch {
    // Fall back gracefully if model quota/network fails in local dev
  }
  return { values: deterministicFallbackVector(text), model: 'local-hash-fallback' };
}

export async function ingestDocument(params: {
  kbId: string;
  kbName?: string;
  docName: string;
  content: string;
}): Promise<{
  kbId: string;
  docName: string;
  chunksCreated: number;
  embeddingModel: string;
  storage: 'supabase-pgvector' | 'memory';
}> {
  const chunks = chunkText(params.content);
  if (chunks.length === 0) {
    throw new Error('Document content is empty after trimming.');
  }

  let embeddingModel = 'local-hash-fallback';
  const embeddedChunks: Array<{ index: number; content: string; values: number[] }> = [];
  for (let i = 0; i < chunks.length; i++) {
    const emb = await embedText(chunks[i]);
    embeddingModel = emb.model;
    embeddedChunks.push({ index: i, content: chunks[i], values: emb.values });
  }

  const sb = getSupabaseAdmin();
  if (sb) {
    const { error: kbErr } = await sb.from('knowledge_bases').upsert({
      id: params.kbId,
      name: params.kbName || params.kbId,
      embedding_model: embeddingModel,
    });

    if (!kbErr) {
      const rows = embeddedChunks.map((c) => ({
        kb_id: params.kbId,
        doc_name: params.docName,
        chunk_index: c.index,
        content: c.content,
        metadata: { source: params.docName },
        embedding: `[${c.values.join(',')}]`,
      }));
      const { error: insertErr } = await sb.from('document_chunks').insert(rows);
      if (!insertErr) {
        return {
          kbId: params.kbId,
          docName: params.docName,
          chunksCreated: rows.length,
          embeddingModel,
          storage: 'supabase-pgvector',
        };
      }
    }
  }

  for (const c of embeddedChunks) {
    memoryChunks.push({
      id: crypto.randomUUID(),
      kbId: params.kbId,
      docName: params.docName,
      chunkIndex: c.index,
      content: c.content,
      embedding: c.values,
    });
  }

  return {
    kbId: params.kbId,
    docName: params.docName,
    chunksCreated: embeddedChunks.length,
    embeddingModel,
    storage: 'memory',
  };
}

export async function searchKnowledgeBase(params: {
  kbId: string;
  query: string;
  topK?: number;
  minScore?: number;
}): Promise<{
  chunks: Array<{ id: string; docName: string; content: string; similarity: number }>;
  storage: 'supabase-pgvector' | 'memory';
}> {
  const topK = params.topK ?? 4;
  const minScore = params.minScore ?? 0.2;
  const queryEmb = await embedText(params.query);

  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.rpc('match_document_chunks', {
      query_embedding: `[${queryEmb.values.join(',')}]`,
      match_kb_id: params.kbId,
      match_count: topK,
      min_similarity: minScore,
    });
    if (!error && Array.isArray(data)) {
      return {
        chunks: data.map((row: Record<string, unknown>) => ({
          id: String(row.id),
          docName: String(row.doc_name),
          content: String(row.content),
          similarity: Number(row.similarity ?? 0),
        })),
        storage: 'supabase-pgvector',
      };
    }
  }

  const scored = memoryChunks
    .filter((c) => c.kbId === params.kbId)
    .map((c) => ({
      id: c.id,
      docName: c.docName,
      content: c.content,
      similarity: cosineSimilarity(queryEmb.values, c.embedding),
    }))
    .filter((c) => c.similarity >= minScore)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);

  return { chunks: scored, storage: 'memory' };
}

export async function listKnowledgeBases(): Promise<
  Array<{ id: string; name: string; embeddingModel: string; chunkCount: number }>
> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('knowledge_bases')
      .select('id, name, embedding_model, chunk_count')
      .order('created_at', { ascending: false });

    if (!error && data) {
      return data.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        embeddingModel: String(r.embedding_model),
        chunkCount: Number(r.chunk_count ?? 0),
      }));
    }
  }

  const grouped = new Map<string, number>();
  for (const c of memoryChunks) {
    grouped.set(c.kbId, (grouped.get(c.kbId) ?? 0) + 1);
  }
  return Array.from(grouped.entries()).map(([id, count]) => ({
    id,
    name: id,
    embeddingModel: 'memory',
    chunkCount: count,
  }));
}

export async function deleteKnowledgeBase(kbId: string): Promise<{ deleted: boolean }> {
  for (let i = memoryChunks.length - 1; i >= 0; i--) {
    if (memoryChunks[i].kbId === kbId) memoryChunks.splice(i, 1);
  }
  const sb = getSupabaseAdmin();
  if (sb) {
    await sb.from('document_chunks').delete().eq('kb_id', kbId);
    await sb.from('knowledge_bases').delete().eq('id', kbId);
  }
  return { deleted: true };
}

export async function writeAgentMemory(params: {
  namespace: string;
  fact: string;
  importance?: number;
}): Promise<{ id: string; storage: 'supabase-pgvector' | 'memory' }> {
  const emb = await embedText(params.fact);
  const importance = Math.max(1, Math.min(5, params.importance ?? 3));

  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('agent_memories')
      .insert({
        namespace: params.namespace,
        fact: params.fact,
        importance,
        embedding: `[${emb.values.join(',')}]`,
      })
      .select('id')
      .single();

    if (!error && data) {
      return { id: String(data.id), storage: 'supabase-pgvector' };
    }
  }

  const id = crypto.randomUUID();
  memoryFacts.push({
    id,
    namespace: params.namespace,
    fact: params.fact,
    importance,
    embedding: emb.values,
    createdAt: new Date().toISOString(),
  });
  return { id, storage: 'memory' };
}

export async function searchAgentMemories(params: {
  namespace: string;
  query: string;
  limit?: number;
}): Promise<Array<{ id: string; fact: string; importance: number; similarity: number }>> {
  const limit = params.limit ?? 5;
  const queryEmb = await embedText(params.query);

  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.rpc('match_agent_memories', {
      query_embedding: `[${queryEmb.values.join(',')}]`,
      match_namespace: params.namespace,
      match_count: limit,
    });
    if (!error && Array.isArray(data)) {
      return data.map((r: Record<string, unknown>) => ({
        id: String(r.id),
        fact: String(r.fact),
        importance: Number(r.importance ?? 3),
        similarity: Number(r.similarity ?? 0),
      }));
    }
  }

  return memoryFacts
    .filter((f) => f.namespace === params.namespace)
    .map((f) => ({
      id: f.id,
      fact: f.fact,
      importance: f.importance,
      similarity: cosineSimilarity(queryEmb.values, f.embedding),
    }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);
}
