import crypto from "node:crypto";
import { streamText } from "ai";
import { after, NextResponse } from "next/server";
import { checkDailyLlmBudget } from "@/lib/cost-guard";
import { rewriteFollowUpQuery, translateQueryToEnglishKeywords } from "@/lib/follow-up-rewrite";
import { guideLinks, linkReply, shouldShortCircuitToLink } from "@/lib/guide-links";
import { normalizeVisitorText } from "@/lib/language";
import { chatModel } from "@/lib/llm/providers";
import { logEvent, requestIdFrom, scrubPii } from "@/lib/observability";
import {
  buildSystemPrompt,
  extractiveAnswer,
  extractAllowedPlacesFromPassages,
  parseMoodCue,
  stripSourceCitations,
} from "@/lib/prompt";
import { isEligibleForSemanticCache } from "@/lib/rag/flywheel";
import { retrieve } from "@/lib/rag/retrieve";
import {
  getFaqAudioVersion,
  recordChatInteraction,
  recordSemanticCacheHit,
  recordUsageLog,
  saveSemanticCacheEntry,
} from "@/lib/rag/store";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { normalizeCacheQuery, routeQuery } from "@/lib/router";
import { checkSafety } from "@/lib/safety";
import { chatRequestSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_CONCURRENT_LLM_STREAMS = 24;
let activeLlmStreams = 0;

function encodeHeaderJson(value: unknown) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const requestId = requestIdFrom(request);
  const interactionId = crypto.randomUUID();
  const ip = clientIp(request);

  const limit = await checkRateLimit(`chat:${ip}`, 30, 60_000);
  if (!limit.allowed) {
    logEvent("warn", "chat.rate_limited", { requestId, ip, backend: limit.backend });
    return NextResponse.json(
      { error: "Too many requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec), "X-Request-Id": requestId } },
    );
  }

  try {
    const json = await request.json();
    if (json && typeof json === "object" && Array.isArray(json.messages)) {
      json.messages = json.messages
        .filter((message: { content?: unknown }) => typeof message?.content === "string" && message.content.trim().length > 0)
        .slice(-10)
        .map((message: { role?: unknown; content: string }) => ({
          role: message.role,
          content: normalizeVisitorText(message.content.trim().slice(0, 1500)),
        }));
    }
    const parsed = chatRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid chat request." }, { status: 400 });
    }

    const userTurns = parsed.data.messages.filter((message) => message.role === "user");
    const query = userTurns.at(-1)?.content ?? "";

    // Layer 0 Safety Shield: block adult/NSFW, self-harm, violent/illegal, abusive, or jailbreak queries at $0 LLM cost.
    const safety = checkSafety(query, parsed.data.language);
    if (!safety.safe) {
      const latencyMs = Date.now() - startedAt;
      logEvent("warn", "chat.safety_blocked", {
        requestId,
        category: safety.category,
        language: parsed.data.language,
        latencyMs,
      });
      after(() =>
        recordUsageLog({
          routeTier: "extractive",
          language: parsed.data.language,
          latencyMs,
          ttftMs: latencyMs,
        }),
      );
      return new Response(safety.reply, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Request-Id": requestId,
          "X-Interaction-Id": interactionId,
          "X-Route-Tier": "safety",
          "X-Generation-Mode": "safety",
          "X-Safety-Category": safety.category,
          "X-Avatar-Cue": encodeHeaderJson({ mood: safety.mood, motion: null }),
          "X-Quick-Links": encodeHeaderJson(safety.links),
          "X-Sources": encodeHeaderJson([]),
        },
      });
    }

    const priorQuery = userTurns.length >= 2 ? userTurns.at(-2)?.content : undefined;
    const { standaloneQuery, isFollowUpTurn } = await rewriteFollowUpQuery(parsed.data.messages);

    const route = await routeQuery({
      query,
      language: parsed.data.language,
      priorQuery,
      standaloneQuery,
      isFollowUpTurn,
    });

    // Layer 1: Direct curated FAQ / POI hit ($0 LLM)
    if (route.tier === "db_faq") {
      const latencyMs = Date.now() - startedAt;
      after(async () => {
        await Promise.all([
          recordUsageLog({
            routeTier: "db_faq",
            language: parsed.data.language,
            latencyMs,
            ttftMs: latencyMs,
            matchedFaqId: route.faqId,
          }),
          recordChatInteraction({
            id: interactionId,
            requestId,
            routeTier: "db_faq",
            language: parsed.data.language,
            queryText: scrubPii(query),
            standaloneQuery: isFollowUpTurn ? scrubPii(standaloneQuery) : null,
            replyText: route.reply,
            matchedFaqId: route.faqId,
            ttftMs: latencyMs,
            latencyMs,
          }),
        ]);
      });
      logEvent("info", "chat.completed", { requestId, tier: "db_faq", slug: route.slug, latencyMs });
      const presetVersion = await getFaqAudioVersion(route.slug);
      return new Response(route.reply, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Request-Id": requestId,
          "X-Interaction-Id": interactionId,
          "X-Route-Tier": "db_faq",
          "X-Generation-Mode": "faq",
          "X-Preset-Slug": route.slug,
          ...(presetVersion ? { "X-Preset-Version": presetVersion } : {}),
          "X-Avatar-Cue": encodeHeaderJson({ mood: route.mood, motion: route.motion }),
          "X-Quick-Links": encodeHeaderJson(route.links),
          "X-Sources": encodeHeaderJson([]),
        },
      });
    }

    // Layer 1.5: TTL-bounded Semantic Response Cache ($0 LLM, verified standalone reply)
    if (route.tier === "semantic_cache") {
      const latencyMs = Date.now() - startedAt;
      after(async () => {
        await Promise.all([
          recordSemanticCacheHit(route.cacheId),
          recordUsageLog({
            routeTier: "semantic_cache",
            language: parsed.data.language,
            latencyMs,
            ttftMs: latencyMs,
          }),
          recordChatInteraction({
            id: interactionId,
            requestId,
            routeTier: "semantic_cache",
            language: parsed.data.language,
            queryText: scrubPii(query),
            replyText: route.reply,
            ttftMs: latencyMs,
            latencyMs,
          }),
        ]);
      });
      logEvent("info", "chat.completed", {
        requestId,
        tier: "semantic_cache",
        similarity: Number(route.similarity.toFixed(3)),
        latencyMs,
      });
      return new Response(route.reply, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Request-Id": requestId,
          "X-Interaction-Id": interactionId,
          "X-Route-Tier": "semantic_cache",
          "X-Generation-Mode": "cache",
          "X-Avatar-Cue": encodeHeaderJson({ mood: route.mood, motion: null }),
          "X-Quick-Links": encodeHeaderJson(route.links),
          "X-Sources": encodeHeaderJson([]),
        },
      });
    }

    // Layer 2: Hybrid RRF RAG + DeepSeek (with automatic cross-lingual keyword retry if 0 passages hit)
    let passages = await retrieve(route.retrievalText, 6, route.queryEmbedding);
    if (passages.length === 0) {
      const englishKeywords = await translateQueryToEnglishKeywords(route.retrievalText);
      if (englishKeywords) {
        passages = await retrieve(`${route.retrievalText}\n${englishKeywords}`, 6, route.queryEmbedding);
      }
    }
    const links = guideLinks(standaloneQuery || query, passages);
    const allowedPlaces = extractAllowedPlacesFromPassages(passages);

    const headers: Record<string, string> = {
      "X-Request-Id": requestId,
      "X-Interaction-Id": interactionId,
      "X-Quick-Links": encodeHeaderJson(links),
      "X-Allowed-Places": encodeHeaderJson(allowedPlaces),
      "Cache-Control": "no-store",
    };

    if (shouldShortCircuitToLink(standaloneQuery || query, passages) && links.length > 0) {
      const latencyMs = Date.now() - startedAt;
      const reply = linkReply(parsed.data.language);
      after(async () => {
        await Promise.all([
          recordUsageLog({
            routeTier: "extractive",
            language: parsed.data.language,
            latencyMs,
            ttftMs: latencyMs,
          }),
          recordChatInteraction({
            id: interactionId,
            requestId,
            routeTier: "extractive",
            language: parsed.data.language,
            queryText: scrubPii(query),
            standaloneQuery: isFollowUpTurn ? scrubPii(standaloneQuery) : null,
            replyText: reply,
            retrievedSources: passages.map((p) => ({ title: p.title, sourceUrl: p.sourceUrl })),
            ttftMs: latencyMs,
            latencyMs,
          }),
        ]);
      });
      return new Response(reply, {
        headers: {
          ...headers,
          "Content-Type": "text/plain; charset=utf-8",
          "X-Route-Tier": "extractive",
          "X-Generation-Mode": "link",
        },
      });
    }

    const model = chatModel();
    const llmBudget = model ? await checkDailyLlmBudget() : { allowed: false, limit: 0 };
    const llmOverloaded = activeLlmStreams >= MAX_CONCURRENT_LLM_STREAMS;
    if (!model || !llmBudget.allowed || llmOverloaded) {
      const latencyMs = Date.now() - startedAt;
      const reply = extractiveAnswer(parsed.data.language, passages);
      if (model && !llmBudget.allowed) {
        logEvent("warn", "chat.daily_budget_degraded", { requestId, limit: llmBudget.limit });
      } else if (llmOverloaded) {
        logEvent("warn", "chat.concurrency_degraded", { requestId, activeLlmStreams });
      }
      after(() =>
        recordUsageLog({
          routeTier: "extractive",
          language: parsed.data.language,
          latencyMs,
          ttftMs: latencyMs,
        }),
      );
      return new Response(reply, {
        headers: {
          ...headers,
          "Content-Type": "text/plain; charset=utf-8",
          "X-Route-Tier": "extractive",
          "X-Generation-Mode": "extractive",
        },
      });
    }

    const system = buildSystemPrompt({
      language: parsed.data.language,
      passages,
    });

    activeLlmStreams += 1;
    let streamReleased = false;
    const releaseStream = () => {
      if (streamReleased) return;
      streamReleased = true;
      activeLlmStreams = Math.max(0, activeLlmStreams - 1);
    };

    let firstTokenAt: number | null = null;
    const result = streamText({
      model,
      system,
      temperature: 0.3,
      maxOutputTokens: 420,
      abortSignal: AbortSignal.timeout(25_000),
      messages: parsed.data.messages,
      onChunk: () => {
        if (firstTokenAt === null) firstTokenAt = Date.now();
      },
      onError: () => {
        releaseStream();
      },
      onFinish: async ({ text, usage }) => {
        releaseStream();
        const finishedAt = Date.now();
        const totalLatencyMs = finishedAt - startedAt;
        const ttftMs = firstTokenAt !== null ? firstTokenAt - startedAt : totalLatencyMs;
        const promptTokens = usage?.inputTokens ?? 0;
        const completionTokens = usage?.outputTokens ?? 0;
        const parsedReply = parseMoodCue(text);
        const cleanReply = stripSourceCitations(parsedReply.text);

        await Promise.all([
          recordUsageLog({
            routeTier: "llm_rag",
            language: parsed.data.language,
            latencyMs: totalLatencyMs,
            ttftMs,
            promptTokens,
            completionTokens,
          }),
          recordChatInteraction({
            id: interactionId,
            requestId,
            routeTier: "llm_rag",
            language: parsed.data.language,
            queryText: scrubPii(query),
            standaloneQuery: isFollowUpTurn ? scrubPii(standaloneQuery) : null,
            replyText: cleanReply,
            retrievedSources: passages.map((p) => ({ title: p.title, sourceUrl: p.sourceUrl })),
            ttftMs,
            latencyMs: totalLatencyMs,
            promptTokens,
            completionTokens,
          }),
        ]);

        // Populate Layer 1.5 Semantic Cache only if strict safety, groundedness & evergreen gates pass.
        if (
          checkSafety(cleanReply, parsed.data.language).safe &&
          isEligibleForSemanticCache({
            query,
            reply: cleanReply,
            isFollowUpTurn,
            passages,
            allowedPlaces,
          })
        ) {
          await saveSemanticCacheEntry({
            queryText: scrubPii(query),
            normalizedQuery: normalizeCacheQuery(query),
            language: parsed.data.language,
            reply: cleanReply,
            links,
            mood: parsedReply.mood ?? "happy",
            embedding: route.queryEmbedding,
            ttlHours: 72,
          });
        }

        logEvent("info", "chat.completed", {
          requestId,
          tier: "llm_rag",
          ttftMs,
          latencyMs: totalLatencyMs,
          promptTokens,
          completionTokens,
          passages: passages.length,
        });
      },
    });

    return result.toTextStreamResponse({
      headers: {
        ...headers,
        "X-Route-Tier": "llm_rag",
        "X-Generation-Mode": "model",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chat failed.";
    logEvent("error", "chat.failed", { requestId, error: message });
    return NextResponse.json({ error: message }, { status: 500, headers: { "X-Request-Id": requestId } });
  }
}
