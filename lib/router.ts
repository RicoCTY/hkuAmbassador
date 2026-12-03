import type { ReplyLanguage } from "@/lib/language";
import { readBundledFaqs } from "@/lib/rag/corpus";
import { embedQuery } from "@/lib/rag/embed";
import { faqAnswerForLanguage, faqQuestionForLanguage, type AvatarMood, type QuickLink } from "@/lib/rag/faq-utils";
import { matchFaqClient } from "@/lib/rag/keyword";
import { activeVectorStore } from "@/lib/rag/store";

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
export async function routeQuery(input: {
  query: string;
  language: ReplyLanguage;
  turnCount: number;
  hasImage: boolean;
}): Promise<RouteDecision> {
  // Always send vision turns or complex multi-turn follow-ups to LLM + RAG
  if (input.hasImage || input.turnCount > 3 || input.query.trim().length > 160) {
    const queryEmbedding = await embedQuery(input.query).catch(() => null);
    return { tier: "llm_rag", queryEmbedding };
  }

  const store = activeVectorStore();
  const queryEmbedding = await embedQuery(input.query).catch(() => null);

  if (store) {
    try {
      const matches = await store.matchFaqsHybrid(input.query, queryEmbedding, 3);
      const top = matches[0];
      const second = matches[1];
      const threshold = queryEmbedding ? 0.78 : 0.72;
      const clearMargin = !second || top.hybrid_score - second.hybrid_score >= 0.06 || top.hybrid_score >= 0.9;

      if (top && top.hybrid_score >= threshold && clearMargin) {
        return {
          tier: "db_faq",
          faqId: top.id || null,
          slug: top.slug,
          reply: faqAnswerForLanguage(top, input.language),
          links: top.links,
          mood: top.emotion,
          motion: top.motion ?? null,
          confidence: top.hybrid_score,
        };
      }
    } catch {
      // Fall through to local bundled FAQ BM25 check / LLM
    }
  }

  // Fallback when Supabase FAQ table isn't populated yet: check bundled FAQs via BM25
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
}
