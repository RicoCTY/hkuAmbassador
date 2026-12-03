import type { ReplyLanguage } from "@/lib/language";
import { readBundledFaqs } from "@/lib/rag/corpus";
import { embedQuery } from "@/lib/rag/embed";
import { faqAnswerForLanguage, faqQuestionForLanguage, type AvatarMood, type QuickLink } from "@/lib/rag/faq-utils";
import { matchFaqClient } from "@/lib/rag/keyword";
import { activeVectorStore, type FaqMatchRow } from "@/lib/rag/store";

export { faqAnswerForLanguage, faqQuestionForLanguage };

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
    };

/**
 * Tier 1 server router: decides whether a visitor question can be answered directly
 * from structured Supabase FAQs/POIs (pgvector + pg_trgm hybrid) or needs DeepSeek + RAG.
 */
function chooseFaq(matches: FaqMatchRow[], threshold: number): FaqMatchRow | null {
  const top = matches[0];
  const second = matches[1];
  if (!top || top.hybrid_score < threshold) return null;
  const clearMargin = !second || top.hybrid_score - second.hybrid_score >= 0.06 || top.hybrid_score >= 0.9;
  return clearMargin ? top : null;
}

function faqDecision(match: FaqMatchRow, language: ReplyLanguage): RouteDecision {
  return {
    tier: "db_faq",
    faqId: match.id || null,
    slug: match.slug,
    reply: faqAnswerForLanguage(match, language),
    links: match.links,
    mood: match.emotion,
    motion: match.motion ?? null,
    confidence: match.hybrid_score,
  };
}

export async function routeQuery(input: {
  query: string;
  language: ReplyLanguage;
  turnCount: number;
  hasImage: boolean;
}): Promise<RouteDecision> {
  const complex = input.hasImage || input.turnCount > 3 || input.query.trim().length > 160;
  const store = activeVectorStore();

  // Clear keyword hits skip the local embedding model so speech can start sooner.
  if (!complex && store) {
    try {
      const lexical = await store.matchFaqsHybrid(input.query, null, 3);
      const quick = chooseFaq(lexical, 0.82);
      if (quick) return faqDecision(quick, input.language);

      const queryEmbedding = await embedQuery(input.query).catch(() => null);
      const hybrid = queryEmbedding ? await store.matchFaqsHybrid(input.query, queryEmbedding, 3) : lexical;
      const hit = chooseFaq(hybrid, queryEmbedding ? 0.78 : 0.72);
      if (hit) return faqDecision(hit, input.language);

      const localHit = matchFaqClient(input.query, readBundledFaqs());
      if (localHit) {
        return {
          tier: "db_faq",
          faqId: null,
          slug: localHit.faq.slug,
          reply: faqAnswerForLanguage(localHit.faq, input.language),
          links: localHit.faq.links,
          mood: localHit.faq.emotion,
          motion: localHit.faq.motion ?? null,
          confidence: localHit.confidence,
        };
      }
      return { tier: "llm_rag", queryEmbedding };
    } catch {
      // Fall through to bundled notes or the LLM.
    }
  }

  const queryEmbedding = await embedQuery(input.query).catch(() => null);
  if (!complex) {
    const localHit = matchFaqClient(input.query, readBundledFaqs());
    if (localHit) {
      return {
        tier: "db_faq",
        faqId: null,
        slug: localHit.faq.slug,
        reply: faqAnswerForLanguage(localHit.faq, input.language),
        links: localHit.faq.links,
        mood: localHit.faq.emotion,
        motion: localHit.faq.motion ?? null,
        confidence: localHit.confidence,
      };
    }
  }
  return { tier: "llm_rag", queryEmbedding };
}
