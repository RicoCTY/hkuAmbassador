import { foldToSimplified } from "@/lib/chinese-script";
import { isFollowUp, retrievalTextFor } from "@/lib/follow-up";
import type { ReplyLanguage } from "@/lib/language";
import { readBundledFaqs } from "@/lib/rag/corpus";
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
      retrievalText: string;
    };

export function normalizeCacheQuery(text: string): string {
  return foldToSimplified(text.trim())
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function chooseFaq(query: string, matches: FaqMatchRow[]): { match: FaqMatchRow; confidence: number } | null {
  if (matches.length === 0) return null;
  const lexicalRanked = matches
    .map((match) => ({ match, confidence: scoreFaqCandidate(query, match) }))
    .sort((a, b) => b.confidence - a.confidence);
  return pickConfidentMatch(lexicalRanked);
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

  // Layer 1: Curated FAQ / POI fast-path (only standalone queries)
  if (!complex && !followUp && store) {
    try {
      const lexical = await store.matchFaqsHybrid(input.query, null, 5);
      const quick = chooseFaq(input.query, lexical);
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

  // Layer 1.5: TTL-bounded Fuzzy Response Cache (exact normalized + Postgres pg_trgm >= 0.72)
  if (!complex && !followUp && store) {
    const normalized = normalizeCacheQuery(input.query);
    if (normalized.length >= 4) {
      const cacheHit = await lookupSemanticCache({
        normalizedQuery: normalized,
        language: input.language,
        embedding: null,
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

  return { tier: "llm_rag", retrievalText };
}
