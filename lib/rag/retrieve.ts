import type { Passage } from "@/lib/prompt";
import { readBundledDocuments } from "@/lib/rag/corpus";
import { chunkText } from "@/lib/rag/chunk";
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

export async function retrieve(query: string, limit = 4, precomputedEmbedding?: number[] | null): Promise<Passage[]> {
  const store = activeVectorStore();
  const embedding = precomputedEmbedding ?? null;

  if (store) {
    try {
      const matches = await store.queryHybrid(query, embedding, limit);
      if (matches.length > 0) return matches;
    } catch {
      // Fall through to BM25 keyword search over remote or bundled notes.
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
}) {
  const store = activeVectorStore();
  if (!store) {
    throw new Error("Connect Supabase before ingesting new documents.");
  }

  const chunks = chunkText(input.markdown);

  await store.upsert(
    chunks.map((chunk) => ({
      title: input.title,
      sourceUrl: input.sourceUrl,
      content: chunk.content,
      locale: input.locale ?? null,
      embedding: null,
    })),
  );

  return { chunks: chunks.length, embedded: false };
}
