import type { Passage } from "@/lib/prompt";
import { readBundledDocuments } from "@/lib/rag/corpus";
import { chunkText } from "@/lib/rag/chunk";
import { embedQuery, embedTexts, type EmbeddingKind } from "@/lib/rag/embed";
import { keywordRetrieve } from "@/lib/rag/keyword";
import { activeVectorStore } from "@/lib/rag/store";

export function bundledPassages(): Passage[] {
  return readBundledDocuments().flatMap((document) =>
    chunkText(document.content).map((chunk) => ({
      title: document.title,
      sourceUrl: document.sourceUrl,
      content: chunk.content,
      locale: document.locale,
    })),
  );
}

/**
 * Custom retrieval. LlamaIndex.TS can replace this function later
 * without changing the chat route.
 */
export async function retrieve(query: string, kind: EmbeddingKind, limit = 4): Promise<Passage[]> {
  const store = activeVectorStore();
  const embedding = await embedQuery(query, kind).catch(() => null);

  if (store && embedding) {
    try {
      const matches = await store.query(embedding, kind, limit);
      if (matches.length > 0) return matches;
    } catch {
      // Fall through to keyword search over the same notes.
    }
  }

  const remote = store ? await store.allPassages().catch(() => []) : [];
  const pool = remote.length > 0 ? remote : bundledPassages();
  return keywordRetrieve(query, pool, limit);
}

export async function ingestDocument(input: {
  title: string;
  sourceUrl: string;
  markdown: string;
  locale?: string;
  kind: EmbeddingKind;
}) {
  const store = activeVectorStore();
  if (!store) {
    throw new Error("Connect Supabase, Pinecone, or Chroma before ingesting new documents.");
  }

  const chunks = chunkText(input.markdown);
  const vectors = await embedTexts(
    chunks.map((chunk) => chunk.content),
    input.kind,
  );

  await store.upsert(
    chunks.map((chunk, index) => ({
      title: input.title,
      sourceUrl: input.sourceUrl,
      content: chunk.content,
      locale: input.locale ?? null,
      embedding: vectors?.[index] ?? null,
      kind: input.kind,
    })),
  );

  return { chunks: chunks.length, embedded: Boolean(vectors) };
}
