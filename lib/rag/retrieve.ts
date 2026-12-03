import type { Passage } from "@/lib/prompt";
import { readBundledDocuments } from "@/lib/rag/corpus";
import { chunkText } from "@/lib/rag/chunk";
import { expandQueryForRetrieval, keywordRetrieve } from "@/lib/rag/keyword";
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

function mergePools(remote: Passage[], bundled: Passage[]): Passage[] {
  if (remote.length === 0) return bundled;
  const remoteUrls = new Set(remote.map((passage) => passage.sourceUrl));
  return [...remote, ...bundled.filter((passage) => !remoteUrls.has(passage.sourceUrl))];
}

export async function retrieve(query: string, limit = 6, precomputedEmbedding?: number[] | null): Promise<Passage[]> {
  const store = activeVectorStore();
  const embedding = precomputedEmbedding ?? null;
  const expanded = expandQueryForRetrieval(query);

  // Only trust direct hybrid RPC results when a real vector embedding exists;
  // without an embedding, Postgres trigram alone misses cross-language Chinese <-> English queries.
  if (store && embedding) {
    try {
      const matches = await store.queryHybrid(expanded, embedding, limit);
      if (matches.length > 0) return matches;
    } catch {
      // Fall through to BM25 keyword search over merged remote + bundled notes.
    }
  }

  const remote = store ? await store.allPassages().catch(() => []) : [];
  const pool = mergePools(remote, bundledPassages());
  return keywordRetrieve(expanded, pool, limit);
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
