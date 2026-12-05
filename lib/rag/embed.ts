import type { CampusFaq } from "@/lib/rag/faq-utils";

const DEFAULT_BASE_URL = "https://api.siliconflow.cn/v1";
const DEFAULT_MODEL = "BAAI/bge-m3";
export const EMBEDDING_DIMENSIONS = 1024;

const MAX_CACHE_ENTRIES = 256;
const queryCache = new Map<string, number[]>();

export function embeddingConfig() {
  const apiKey = process.env.EMBEDDING_API_KEY?.trim() || "";
  const baseURL = (process.env.EMBEDDING_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const model = process.env.EMBEDDING_MODEL?.trim() || DEFAULT_MODEL;
  return { apiKey, baseURL, model, dimensions: EMBEDDING_DIMENSIONS };
}

export function isEmbeddingConfigured(): boolean {
  return Boolean(embeddingConfig().apiKey);
}

function readCached(key: string): number[] | null {
  const hit = queryCache.get(key);
  if (!hit) return null;
  queryCache.delete(key);
  queryCache.set(key, hit);
  return hit;
}

function writeCached(key: string, vector: number[]) {
  if (queryCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = queryCache.keys().next().value;
    if (oldest) queryCache.delete(oldest);
  }
  queryCache.set(key, vector);
}

function normalizeVector(values: number[]): number[] | null {
  if (!Array.isArray(values) || values.length !== EMBEDDING_DIMENSIONS) return null;
  let normSq = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) return null;
    normSq += v * v;
  }
  if (normSq === 0) return null;
  const inv = 1 / Math.sqrt(normSq);
  return values.map((v) => v * inv);
}

/**
 * Generates normalized 1024-d multilingual embeddings via any OpenAI-compatible /embeddings API
 * (e.g. SiliconFlow BAAI/bge-m3, OpenAI text-embedding-3-small with dimensions=1024, or Gemini OpenAI endpoint).
 */
export async function embedTexts(texts: string[]): Promise<(number[] | null)[]> {
  const config = embeddingConfig();
  if (!config.apiKey || texts.length === 0) return texts.map(() => null);

  const results: (number[] | null)[] = new Array(texts.length).fill(null);
  const batchSize = 32;

  for (let offset = 0; offset < texts.length; offset += batchSize) {
    const slice = texts.slice(offset, offset + batchSize).map((text) => text.trim().slice(0, 6000) || " ");
    try {
      const payload: Record<string, unknown> = {
        model: config.model,
        input: slice,
      };
      // OpenAI text-embedding-3-* and Gemini endpoints support explicit dimension truncation to 1024.
      if (/text-embedding-3|gemini-embedding/i.test(config.model)) {
        payload.dimensions = config.dimensions;
      }

      const response = await fetch(`${config.baseURL}/embeddings`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8_000),
      });

      if (!response.ok) continue;
      const json = (await response.json()) as {
        data?: { index?: number; embedding?: number[] }[];
      };

      for (const item of json.data ?? []) {
        const idx = typeof item.index === "number" ? item.index : -1;
        if (idx >= 0 && idx < slice.length && Array.isArray(item.embedding)) {
          results[offset + idx] = normalizeVector(item.embedding);
        }
      }
    } catch {
      // Degrade gracefully to lexical retrieval when embedding upstream fails or times out.
    }
  }

  return results;
}

export async function embedText(text: string): Promise<number[] | null> {
  const normalized = text.trim();
  if (!normalized || !isEmbeddingConfigured()) return null;

  const cacheKey = `${embeddingConfig().model}:${normalized}`;
  const cached = readCached(cacheKey);
  if (cached) return cached;

  const [vector] = await embedTexts([normalized]);
  if (vector) writeCached(cacheKey, vector);
  return vector ?? null;
}

export function faqEmbeddingText(faq: Pick<CampusFaq, "question_en" | "question_zh_hk" | "question_zh_cn" | "aliases">): string {
  return [faq.question_en, faq.question_zh_hk, faq.question_zh_cn, ...faq.aliases]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" | ");
}

/**
 * Reciprocal Rank Fusion (RRF) helper for merging multiple ranked passage lists.
 */
export function reciprocalRankFusion<T>(
  lists: T[][],
  getKey: (item: T) => string,
  options: { k?: number; limit?: number } = {},
): T[] {
  const k = options.k ?? 60;
  const limit = options.limit ?? 6;
  const scores = new Map<string, { item: T; score: number }>();

  for (const list of lists) {
    list.forEach((item, rank) => {
      const key = getKey(item);
      const contribution = 1 / (k + rank + 1);
      const current = scores.get(key);
      if (current) {
        current.score += contribution;
      } else {
        scores.set(key, { item, score: contribution });
      }
    });
  }

  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}
