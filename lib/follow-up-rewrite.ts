import { generateText } from "ai";
import { isFollowUp, retrievalTextFor } from "@/lib/follow-up";
import { chatModel } from "@/lib/llm/providers";

/**
 * Server-only conversational query rewriter for multi-turn RAG:
 * When the latest turn is a context-dependent follow-up, rewrites it into a standalone
 * search query using recent user + assistant turns so retrieval finds the referenced entity.
 * Falls back deterministically with zero crash if no LLM is configured or rewrite times out.
 */
export async function rewriteFollowUpQuery(
  messages: { role: "user" | "assistant"; content: string }[],
): Promise<{ standaloneQuery: string; isFollowUpTurn: boolean }> {
  const userTurns = messages.filter((m) => m.role === "user");
  const current = userTurns.at(-1)?.content.trim() ?? "";
  const priorUser = userTurns.length >= 2 ? userTurns.at(-2)?.content.trim() : undefined;
  const priorAssistant = [...messages]
    .slice(0, -1)
    .reverse()
    .find((m) => m.role === "assistant")
    ?.content.trim();

  if (!current || messages.length <= 1 || !isFollowUp(current)) {
    return { standaloneQuery: current, isFollowUpTurn: false };
  }

  const deterministic = retrievalTextFor(current, priorUser, priorAssistant);
  const model = chatModel();
  if (!model) {
    return { standaloneQuery: deterministic, isFollowUpTurn: true };
  }

  try {
    const recent = messages
      .slice(-5)
      .map((m) => `${m.role === "user" ? "Visitor" : "Guide"}: ${m.content.slice(0, 260)}`)
      .join("\n");

    const result = await generateText({
      model,
      temperature: 0,
      maxOutputTokens: 60,
      abortSignal: AbortSignal.timeout(2500),
      system:
        "Rewrite the visitor's latest follow-up message into a single self-contained campus search query using entities from the recent conversation. Preserve the visitor's language. Return ONLY the rewritten query text, with no explanation or quotes.",
      prompt: recent,
    });

    const rewritten = result.text.trim().replace(/^["'「『]+|["'」』]+$/g, "");
    if (rewritten.length >= 2 && rewritten.length <= 240) {
      return { standaloneQuery: rewritten, isFollowUpTurn: true };
    }
  } catch {
    // Fall back to deterministic context stitching.
  }

  return { standaloneQuery: deterministic, isFollowUpTurn: true };
}

/**
 * Cross-lingual zero-hit fallback: if a non-English conversational query returns 0 passages
 * (e.g. uncommon Cantonese colloquialism not covered by static synonym rules), translates the
 * search intent into concise English campus keywords so BM25/FTS finds the right campus notes.
 */
export async function translateQueryToEnglishKeywords(query: string): Promise<string | null> {
  if (!/\p{Script=Han}/u.test(query)) return null;
  const model = chatModel();
  if (!model) return null;

  try {
    const result = await generateText({
      model,
      temperature: 0,
      maxOutputTokens: 32,
      abortSignal: AbortSignal.timeout(2200),
      system:
        "Translate the visitor's HKU campus question into 4 to 8 English search keywords (e.g. 'Centennial Campus eateries dining food restaurant' or 'Main Library opening hours'). Return ONLY the English keywords.",
      prompt: query.slice(0, 300),
    });
    const keywords = result.text.trim();
    return keywords.length >= 3 ? keywords : null;
  } catch {
    return null;
  }
}
