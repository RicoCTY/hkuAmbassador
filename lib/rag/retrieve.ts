import type { Passage } from "@/lib/prompt";
import { readBundledDocuments } from "@/lib/rag/corpus";
import { chunkText } from "@/lib/rag/chunk";
import { embedText, embedTexts, isEmbeddingConfigured, reciprocalRankFusion } from "@/lib/rag/embed";
import { expandQueryForRetrieval, keywordRetrieve } from "@/lib/rag/keyword";
import { activeVectorStore, invalidateSemanticCache } from "@/lib/rag/store";

let cachedBundledPassages: Passage[] | null = null;

export function bundledPassages(): Passage[] {
  if (cachedBundledPassages) return cachedBundledPassages;
  cachedBundledPassages = readBundledDocuments().flatMap((document) =>
    chunkText(document.content).map((chunk) => ({
      title: document.title,
      sourceUrl: document.sourceUrl,
      content: chunk.content,
      locale: document.locale,
    })),
  );
  return cachedBundledPassages;
}

function mergePools(remote: Passage[], bundled: Passage[]): Passage[] {
  if (remote.length === 0) return bundled;
  const remoteUrls = new Set(remote.map((passage) => passage.sourceUrl));
  return [...remote, ...bundled.filter((passage) => !remoteUrls.has(passage.sourceUrl))];
}

function passageKey(passage: Passage) {
  return `${passage.sourceUrl}::${passage.content.slice(0, 80)}`;
}

/**
 * Production Hybrid RAG Retriever:
 * 1. If Supabase + multilingual embeddings are configured, runs server-side pgvector + FTS + pg_trgm RRF
 *    and fuses with in-memory BM25 over bundled notes via Reciprocal Rank Fusion (avoiding full-table scans).
 * 2. If embeddings are not configured, gracefully falls back to merged remote + bundled BM25 with topic expansion.
 */
export async function retrieve(query: string, limit = 6, precomputedEmbedding?: number[] | null): Promise<Passage[]> {
  const store = activeVectorStore();
  const expanded = expandQueryForRetrieval(query);
  const embedding =
    precomputedEmbedding !== undefined
      ? precomputedEmbedding
      : store && isEmbeddingConfigured()
        ? await embedText(query)
        : null;

  if (store && embedding) {
    try {
      const hybridMatches = await store.queryHybrid(expanded, embedding, limit);
      if (hybridMatches.length > 0) {
        const bundledMatches = keywordRetrieve(expanded, bundledPassages(), Math.min(4, limit));
        const remoteUrls = new Set(hybridMatches.map((item) => item.sourceUrl));
        const extraBundled = bundledMatches.filter((item) => !remoteUrls.has(item.sourceUrl));
        if (extraBundled.length === 0) return hybridMatches.slice(0, limit);
        return reciprocalRankFusion([hybridMatches, extraBundled], passageKey, { limit });
      }
    } catch {
      // Fall through to lexical retrieval when RPC fails.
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
  const vectors = isEmbeddingConfigured()
    ? await embedTexts(chunks.map((chunk) => `${input.title}\n${chunk.content}`))
    : chunks.map(() => null);

  await store.upsert(
    chunks.map((chunk, index) => ({
      title: input.title,
      sourceUrl: input.sourceUrl,
      content: chunk.content,
      locale: input.locale ?? null,
      embedding: vectors[index] ?? null,
    })),
  );

  // Invalidate Layer 1.5 semantic cache whenever the knowledge corpus changes.
  await invalidateSemanticCache();

  return {
    chunks: chunks.length,
    embedded: vectors.some((vector) => vector !== null),
  };
}
