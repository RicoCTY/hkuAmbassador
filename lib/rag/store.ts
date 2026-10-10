import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Passage } from "@/lib/prompt";
import type { EmbeddingKind } from "@/lib/rag/embed";

export type StoredChunk = Passage & {
  embedding: number[] | null;
  kind: EmbeddingKind;
};

export type DocumentSummary = {
  sourceUrl: string;
  title: string;
  chunks: number;
};

export interface VectorStore {
  upsert(chunks: StoredChunk[]): Promise<void>;
  query(embedding: number[], kind: EmbeddingKind, limit: number): Promise<Passage[]>;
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
        embedding: chunk.kind === "openai" ? chunk.embedding : null,
        embedding_bge: chunk.kind === "bge-m3" ? chunk.embedding : null,
      }));
      const { error } = await client.from("knowledge_chunks").insert(rows);
      if (error) throw new Error(error.message);
    },
    async query(embedding, kind, limit) {
      const rpc = kind === "bge-m3" ? "match_knowledge_chunks_bge" : "match_knowledge_chunks";
      const { data, error } = await client.rpc(rpc, {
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

export function pineconeStore(): VectorStore | null {
  const apiKey = process.env.PINECONE_API_KEY;
  const host = process.env.PINECONE_INDEX_HOST;
  if (!apiKey || !host || process.env.VECTOR_STORE !== "pinecone") return null;
  const endpoint = host.replace(/\/$/, "");
  const headers = { "Content-Type": "application/json", "Api-Key": apiKey };

  return {
    async upsert(chunks) {
      await fetch(`${endpoint}/vectors/delete`, {
        method: "POST",
        headers,
        body: JSON.stringify({ filter: { source_url: { $in: [...new Set(chunks.map((chunk) => chunk.sourceUrl))] } } }),
      });
      const response = await fetch(`${endpoint}/vectors/upsert`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          vectors: chunks.map((chunk, index) => ({
            id: `${chunk.sourceUrl}#${index}`,
            values: chunk.embedding ?? [],
            metadata: {
              title: chunk.title,
              source_url: chunk.sourceUrl,
              content: chunk.content,
              locale: chunk.locale ?? "",
            },
          })),
        }),
      });
      if (!response.ok) throw new Error(`Pinecone upsert failed (${response.status}).`);
    },
    async query(embedding, _kind, limit) {
      const response = await fetch(`${endpoint}/query`, {
        method: "POST",
        headers,
        body: JSON.stringify({ vector: embedding, topK: limit, includeMetadata: true }),
      });
      if (!response.ok) throw new Error(`Pinecone query failed (${response.status}).`);
      const json = (await response.json()) as {
        matches?: { metadata?: { title?: string; source_url?: string; content?: string; locale?: string } }[];
      };
      return (json.matches ?? []).map((match) => ({
        title: match.metadata?.title ?? "Note",
        sourceUrl: match.metadata?.source_url ?? "",
        content: match.metadata?.content ?? "",
        locale: match.metadata?.locale,
      }));
    },
    async list() {
      return [];
    },
    async remove(sourceUrl) {
      await fetch(`${endpoint}/vectors/delete`, {
        method: "POST",
        headers,
        body: JSON.stringify({ filter: { source_url: sourceUrl } }),
      });
    },
    async allPassages() {
      return [];
    },
  };
}

export function chromaStore(): VectorStore | null {
  const base = process.env.CHROMA_URL;
  if (!base || process.env.VECTOR_STORE !== "chroma") return null;
  const collection = process.env.CHROMA_COLLECTION || "hku-campus";
  const root = `${base.replace(/\/$/, "")}/api/v1/collections/${collection}`;

  return {
    async upsert(chunks) {
      const response = await fetch(`${root}/upsert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: chunks.map((chunk, index) => `${chunk.sourceUrl}#${index}`),
          embeddings: chunks.map((chunk) => chunk.embedding ?? []),
          documents: chunks.map((chunk) => chunk.content),
          metadatas: chunks.map((chunk) => ({
            title: chunk.title,
            source_url: chunk.sourceUrl,
            locale: chunk.locale ?? "",
          })),
        }),
      });
      if (!response.ok) throw new Error(`Chroma upsert failed (${response.status}).`);
    },
    async query(embedding, _kind, limit) {
      const response = await fetch(`${root}/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query_embeddings: [embedding], n_results: limit }),
      });
      if (!response.ok) throw new Error(`Chroma query failed (${response.status}).`);
      const json = (await response.json()) as {
        documents?: string[][];
        metadatas?: { title?: string; source_url?: string; locale?: string }[][];
      };
      const documents = json.documents?.[0] ?? [];
      const metas = json.metadatas?.[0] ?? [];
      return documents.map((content, index) => ({
        title: metas[index]?.title ?? "Note",
        sourceUrl: metas[index]?.source_url ?? "",
        content,
        locale: metas[index]?.locale,
      }));
    },
    async list() {
      return [];
    },
    async remove() {
      return;
    },
    async allPassages() {
      return [];
    },
  };
}

export function activeVectorStore() {
  return pineconeStore() ?? chromaStore() ?? supabaseStore();
}
