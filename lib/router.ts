import { foldToSimplified } from "@/lib/chinese-script";
import { isFollowUp, retrievalTextFor } from "@/lib/follow-up";
import type { ReplyLanguage } from "@/lib/language";
import { readBundledFaqs } from "@/lib/rag/corpus";
import { embedText, isEmbeddingConfigured } from "@/lib/rag/embed";
import { faqAnswerForLanguage, faqQuestionForLanguage, type AvatarMood, type QuickLink } from "@/lib/rag/faq-utils";
import { matchFaqClient, pickConfidentMatch, scoreFaqCandidate } from "@/lib/rag/keyword";
import { activeVectorStore, lookupSemanticCache, type FaqMatchRow } from "@/lib/rag/store";

export { faqAnswerForLanguage, faqQuestionForLanguage };
export { isFollowUp, retrievalTextFor } from "@/lib/follow-up";

export type RouteDecision =
  | {
      tier: "db_faq";
      faqId: string | null;
      slug: string;
      reply: string;
      links: QuickLink[];
      mood: AvatarMood;
      motion: string | null;
      confidence: number;
    }
  | {
      tier: "semantic_cache";
      cacheId: string;
      reply: string;
      links: QuickLink[];
      mood: AvatarMood;
      similarity: number;
    }
  | {
      tier: "llm_rag";
      queryEmbedding: number[] | null;
      retrievalText: string;
    };

export function normalizeCacheQuery(text: string): string {
  return foldToSimplified(text.trim())
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Tier 1 server router: combines dense vector similarity (when embeddings are enabled)
 * with strict lexical candidate scoring to decide if a curated FAQ safely covers the query.
 */
function chooseFaq(query: string, matches: FaqMatchRow[]): { match: FaqMatchRow; confidence: number } | null {
  if (matches.length === 0) return null;

  // 1. Strict lexical + alias scoring (highest precision)
  const lexicalRanked = matches
    .map((match) => ({ match, confidence: scoreFaqCandidate(query, match) }))
    .sort((a, b) => b.confidence - a.confidence);
  const lexicalHit = pickConfidentMatch(lexicalRanked);
  if (lexicalHit) return lexicalHit;

  // 2. High-confidence multilingual vector match (catches paraphrases & colloquial Cantonese)
  const vectorRanked = matches
    .filter((m) => m.vector_score > 0)
    .map((match) => ({
      match,
      confidence: 0.8 * match.vector_score + 0.2 * Math.max(match.lexical_score, scoreFaqCandidate(query, match)),
      vector: match.vector_score,
    }))
    .sort((a, b) => b.confidence - a.confidence);

  const top = vectorRanked[0];
  const second = vectorRanked[1];
  if (top && top.vector >= 0.85) {
    const margin = second ? top.confidence - second.confidence : 1;
    if (top.vector >= 0.91 || margin >= 0.05) {
      return { match: top.match, confidence: top.confidence };
    }
  }

  return null;
}

function faqDecision(match: FaqMatchRow, language: ReplyLanguage, confidence: number): RouteDecision {
  return {
    tier: "db_faq",
    faqId: match.id || null,
    slug: match.slug,
    reply: faqAnswerForLanguage(match, language),
    links: match.links,
    mood: match.emotion,
    motion: match.motion ?? null,
    confidence,
  };
}

function bundledFaqDecision(query: string, language: ReplyLanguage): RouteDecision | null {
  const localHit = matchFaqClient(query, readBundledFaqs());
  if (!localHit) return null;
  return {
    tier: "db_faq",
    faqId: null,
    slug: localHit.faq.slug,
    reply: faqAnswerForLanguage(localHit.faq, language),
    links: localHit.faq.links,
    mood: localHit.faq.emotion,
    motion: localHit.faq.motion ?? null,
    confidence: localHit.confidence,
  };
}

export async function routeQuery(input: {
  query: string;
  language: ReplyLanguage;
  priorQuery?: string;
  standaloneQuery?: string;
  isFollowUpTurn?: boolean;
}): Promise<RouteDecision> {
  const followUp = input.isFollowUpTurn ?? (Boolean(input.priorQuery) && isFollowUp(input.query));
  const retrievalText = input.standaloneQuery?.trim() || retrievalTextFor(input.query, input.priorQuery);
  const effectiveQuery = followUp ? retrievalText : input.query;
  const complex = effectiveQuery.trim().length > 160;
  const store = activeVectorStore();

  // Compute multilingual embedding once and reuse across Layer 1, Layer 1.5, and Layer 2.
  const queryEmbedding = store && isEmbeddingConfigured() ? await embedText(effectiveQuery) : null;

  // Layer 1: Curated FAQ / POI fast-path (only for standalone queries, never hijack ambiguous follow-ups)
  if (!complex && !followUp && store) {
    try {
      const hybrid = await store.matchFaqsHybrid(input.query, queryEmbedding, 5);
      const quick = chooseFaq(input.query, hybrid);
      if (quick) return faqDecision(quick.match, input.language, quick.confidence);
      const bundled = bundledFaqDecision(input.query, input.language);
      if (bundled) return bundled;
    } catch {
      // Fall through to bundled FAQs, Layer 1.5, or Layer 2.
    }
  } else if (!complex && !followUp) {
    const bundled = bundledFaqDecision(input.query, input.language);
    if (bundled) return bundled;
  }

  // Layer 1.5: TTL-bounded Semantic Cache (only standalone queries, verified grounded answers)
  if (!complex && !followUp && store) {
    const normalized = normalizeCacheQuery(input.query);
    if (normalized.length >= 4) {
      const cacheHit = await lookupSemanticCache({
        normalizedQuery: normalized,
        language: input.language,
        embedding: queryEmbedding,
        minSimilarity: 0.94,
      });
      if (cacheHit) {
        return {
          tier: "semantic_cache",
          cacheId: cacheHit.id,
          reply: cacheHit.reply,
          links: cacheHit.links,
          mood: cacheHit.mood,
          similarity: cacheHit.similarity,
        };
      }
    }
  }

  return { tier: "llm_rag", queryEmbedding, retrievalText };
}
