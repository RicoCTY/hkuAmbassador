import type { Passage } from "@/lib/prompt";
import type { CampusFaq } from "@/lib/rag/faq-utils";

const stopwords = new Set([
  "the",
  "and",
  "for",
  "are",
  "was",
  "with",
  "this",
  "that",
  "from",
  "where",
  "what",
  "when",
  "how",
  "who",
  "is",
  "of",
  "to",
  "in",
  "on",
  "do",
  "can",
  "i",
  "a",
  "an",
]);

/**
 * CJK-bigram + Latin word tokenizer suitable for English, Traditional/Simplified Chinese, and Cantonese.
 */
export function tokenize(input: string): string[] {
  const lower = input.toLowerCase();
  const words = lower
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !stopwords.has(word) && !/^\p{Script=Han}+$/u.test(word));

  const han = [...lower.matchAll(/\p{Script=Han}/gu)].map((match) => match[0]);
  const bigrams: string[] = [];
  for (let index = 0; index < han.length - 1; index += 1) {
    bigrams.push(han[index] + han[index + 1]);
  }
  return [...words, ...han, ...bigrams];
}

type IndexedDoc<T> = {
  item: T;
  tokens: string[];
  tf: Map<string, number>;
  length: number;
};

/**
 * Pure TypeScript BM25 ranker — runs identically on mobile browsers (Tier 0) and serverless functions.
 */
export function bm25Rank<T>(
  query: string,
  items: T[],
  getText: (item: T) => string,
  options: { k1?: number; b?: number; limit?: number } = {},
): { item: T; score: number }[] {
  const queryTerms = tokenize(query);
  if (queryTerms.length === 0 || items.length === 0) return [];

  const k1 = options.k1 ?? 1.5;
  const b = options.b ?? 0.75;
  const limit = options.limit ?? 5;

  const docs: IndexedDoc<T>[] = items.map((item) => {
    const tokens = tokenize(getText(item));
    const tf = new Map<string, number>();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) ?? 0) + 1);
    }
    return { item, tokens, tf, length: Math.max(1, tokens.length) };
  });

  const avgdl = docs.reduce((sum, doc) => sum + doc.length, 0) / docs.length;
  const uniqueQuery = [...new Set(queryTerms)];
  const df = new Map<string, number>();
  for (const term of uniqueQuery) {
    let count = 0;
    for (const doc of docs) {
      if (doc.tf.has(term)) count += 1;
    }
    df.set(term, count);
  }

  const N = docs.length;
  return docs
    .map((doc) => {
      let score = 0;
      for (const term of uniqueQuery) {
        const freq = doc.tf.get(term) ?? 0;
        if (freq === 0) continue;
        const docFreq = df.get(term) ?? 0;
        const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
        const numerator = freq * (k1 + 1);
        const denominator = freq + k1 * (1 - b + b * (doc.length / avgdl));
        score += idf * (numerator / denominator);
      }
      return { item: doc.item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, bItem) => bItem.score - a.score)
    .slice(0, limit);
}

export function keywordRetrieve(query: string, passages: Passage[], limit = 4): Passage[] {
  return bm25Rank(query, passages, (passage) => `${passage.title}\n${passage.content}`, { limit }).map(
    (entry) => entry.item,
  );
}

export type ClientFaqMatch = {
  faq: CampusFaq;
  confidence: number;
};

/**
 * Tier 0 client-side matcher combining alias hits + CJK-aware BM25.
 * Returns a match only when confidence is high enough to bypass the LLM safely.
 */
export function matchFaqClient(query: string, faqs: CampusFaq[]): ClientFaqMatch | null {
  const normalized = query.trim().toLowerCase();
  if (!normalized || normalized.length > 140 || faqs.length === 0) return null;

  // Score alias & question specificity directly so multi-word aliases beat generic substrings
  const aliasScores = new Map<string, number>();
  for (const faq of faqs) {
    let bestAlias = 0;
    const questions = [faq.question_en, faq.question_zh_hk, faq.question_zh_cn].map((q) => q.toLowerCase());
    if (questions.some((q) => q === normalized)) {
      bestAlias = 1.0;
    }
    for (const alias of faq.aliases) {
      const candidate = alias.trim().toLowerCase();
      if (!candidate) continue;
      if (normalized === candidate) {
        bestAlias = Math.max(bestAlias, 1.0);
      } else if (normalized.includes(candidate) && candidate.length >= 2) {
        const coverage = Math.min(1, candidate.length / Math.max(normalized.length, 6));
        const multiWordBonus = /\s/.test(candidate) || candidate.length >= 4 ? 0.08 : 0;
        const score = Math.min(0.96, 0.68 + coverage * 0.24 + multiWordBonus);
        bestAlias = Math.max(bestAlias, score);
      }
    }
    aliasScores.set(faq.slug, bestAlias);
  }

  const ranked = bm25Rank(
    normalized,
    faqs,
    (faq) =>
      `${faq.question_en} ${faq.question_zh_hk} ${faq.question_zh_cn} ${faq.aliases.join(" ")}`,
    { limit: 3 },
  );

  const combined = faqs
    .map((faq) => {
      const bm25Entry = ranked.find((entry) => entry.item.slug === faq.slug);
      const bm25Norm = bm25Entry ? Math.min(1, bm25Entry.score / 8) : 0;
      const aliasScore = aliasScores.get(faq.slug) ?? 0;
      const confidence = Math.max(aliasScore, 0.55 * aliasScore + 0.65 * bm25Norm);
      return { faq, confidence };
    })
    .sort((a, bItem) => bItem.confidence - a.confidence);

  const top = combined[0];
  const second = combined[1];
  if (!top || top.confidence < 0.78) return null;
  if (second && top.confidence - second.confidence < 0.08 && top.confidence < 0.92) return null;

  return top;
}
