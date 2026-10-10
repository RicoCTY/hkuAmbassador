import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Passage } from "@/lib/prompt";

export type StoredChunk = Passage & {
  embedding: number[] | null;
};

export type DocumentSummary = {
  sourceUrl: string;
  title: string;
  chunks: number;
};

export interface VectorStore {
  upsert(chunks: StoredChunk[]): Promise<void>;
  query(embedding: number[], limit: number): Promise<Passage[]>;
  list(): Promise<DocumentSummary[]>;
  remove(sourceUrl: string): Promise<void>;
  allPassages(): Promise<Passage[]>;
}

let supabase: SupabaseClient | null = null;

export function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  supabase ??= createClient(url, key, { auth: { persistSession: false } });
  return supabase;
}

function group(rows: { source_url: string; title: string }[]): DocumentSummary[] {
  const map = new Map<string, DocumentSummary>();
  for (const row of rows) {
    const current = map.get(row.source_url) ?? { sourceUrl: row.source_url, title: row.title, chunks: 0 };
    current.chunks += 1;
    map.set(row.source_url, current);
  }
  return [...map.values()];
}

export function supabaseStore(): VectorStore | null {
  const client = getSupabaseAdmin();
  if (!client) return null;

  return {
    async upsert(chunks) {
      const sourceUrls = [...new Set(chunks.map((chunk) => chunk.sourceUrl))];
      if (sourceUrls.length) {
        const { error } = await client.from("knowledge_chunks").delete().in("source_url", sourceUrls);
        if (error) throw new Error(error.message);
      }
      const rows = chunks.map((chunk) => ({
        source_url: chunk.sourceUrl,
        title: chunk.title,
        content: chunk.content,
        locale: chunk.locale ?? null,
        embedding: chunk.embedding,
      }));
      const { error } = await client.from("knowledge_chunks").insert(rows);
      if (error) throw new Error(error.message);
    },
    async query(embedding, limit) {
      const { data, error } = await client.rpc("match_knowledge_chunks", {
        query_embedding: embedding,
        match_count: limit,
      });
      if (error) throw new Error(error.message);
      return ((data ?? []) as { title: string; source_url: string; content: string; locale: string | null }[]).map(
        (row) => ({
          title: row.title,
          sourceUrl: row.source_url,
          content: row.content,
          locale: row.locale,
        }),
      );
    },
    async list() {
      const { data, error } = await client.from("knowledge_chunks").select("source_url,title");
      if (error) throw new Error(error.message);
      return group((data ?? []) as { source_url: string; title: string }[]);
    },
    async remove(sourceUrl) {
      const { error } = await client.from("knowledge_chunks").delete().eq("source_url", sourceUrl);
      if (error) throw new Error(error.message);
    },
    async allPassages() {
      const { data, error } = await client.from("knowledge_chunks").select("title,source_url,content,locale").limit(500);
      if (error) throw new Error(error.message);
      return ((data ?? []) as { title: string; source_url: string; content: string; locale: string | null }[]).map(
        (row) => ({
          title: row.title,
          sourceUrl: row.source_url,
          content: row.content,
          locale: row.locale,
        }),
      );
    },
  };
}

export function activeVectorStore() {
  return supabaseStore();
}
