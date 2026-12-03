import { retrievalTextFor } from "@/lib/follow-up";
import type { ReplyLanguage } from "@/lib/language";
import { readBundledFaqs } from "@/lib/rag/corpus";
import { embedQuery } from "@/lib/rag/embed";
import { faqAnswerForLanguage, faqQuestionForLanguage, type AvatarMood, type QuickLink } from "@/lib/rag/faq-utils";
import { matchFaqClient, scoreFaqCandidate } from "@/lib/rag/keyword";
import { activeVectorStore, type FaqMatchRow } from "@/lib/rag/store";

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
      tier: "llm_rag";
      queryEmbedding: number[] | null;
      retrievalText: string;
    };

/**
 * Tier 1 server router: decides whether a visitor question can be answered directly
 * from structured Supabase FAQs/POIs (pgvector + pg_trgm hybrid) or needs DeepSeek + RAG.
 */
function chooseFaq(query: string, matches: FaqMatchRow[]): FaqMatchRow | null {
  const ranked = matches
    .map((match) => ({ match, confidence: scoreFaqCandidate(query, match) }))
    .sort((a, b) => b.confidence - a.confidence);
  const top = ranked[0];
  const second = ranked[1];
  if (!top || top.confidence < 0.78) return null;
  if (second && top.confidence - second.confidence < 0.08 && top.confidence < 0.92) return null;
  return top.match;
}

function faqDecision(match: FaqMatchRow, language: ReplyLanguage, query: string): RouteDecision {
  return {
    tier: "db_faq",
    faqId: match.id || null,
    slug: match.slug,
    reply: faqAnswerForLanguage(match, language),
    links: match.links,
    mood: match.emotion,
    motion: match.motion ?? null,
    confidence: scoreFaqCandidate(query, match),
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
}): Promise<RouteDecision> {
  const retrievalText = retrievalTextFor(input.query, input.priorQuery);
  const followUp = retrievalText !== input.query.trim();
  if (followUp) {
    const queryEmbedding = await embedQuery(retrievalText).catch(() => null);
    return { tier: "llm_rag", queryEmbedding, retrievalText };
  }

  const complex = input.query.trim().length > 160;
  const store = activeVectorStore();

  // Clear FAQ hits skip the local embedding model so speech can start sooner.
  if (!complex && store) {
    try {
      const lexical = await store.matchFaqsHybrid(input.query, null, 5);
      const quick = chooseFaq(input.query, lexical);
      if (quick) return faqDecision(quick, input.language, input.query);

      const queryEmbedding = await embedQuery(input.query).catch(() => null);
      const hybrid = queryEmbedding ? await store.matchFaqsHybrid(input.query, queryEmbedding, 5) : lexical;
      const hit = chooseFaq(input.query, hybrid);
      if (hit) return faqDecision(hit, input.language, input.query);

      return bundledFaqDecision(input.query, input.language) ?? { tier: "llm_rag", queryEmbedding, retrievalText };
    } catch {
      // Fall through to bundled notes or the LLM.
    }
  }

  const queryEmbedding = await embedQuery(retrievalText).catch(() => null);
  if (!complex) {
    const bundled = bundledFaqDecision(input.query, input.language);
    if (bundled) return bundled;
  }
  return { tier: "llm_rag", queryEmbedding, retrievalText };
}
