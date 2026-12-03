import { streamText } from "ai";
import { after, NextResponse } from "next/server";
import { normalizeVisitorText } from "@/lib/language";
import { chatModel } from "@/lib/llm/providers";
import { guideLinks, linkInsteadOfGuess, linkReply } from "@/lib/guide-links";
import { buildSystemPrompt, extractiveAnswer } from "@/lib/prompt";
import { retrieve } from "@/lib/rag/retrieve";
import { getFaqAudioVersion, recordUsageLog } from "@/lib/rag/store";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { routeQuery } from "@/lib/router";
import { chatRequestSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";
export const maxDuration = 30;

function encodeHeaderJson(value: unknown) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const limit = checkRateLimit(`chat:${clientIp(request)}`, 30, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  try {
    const json = await request.json();
    if (json && typeof json === "object" && Array.isArray(json.messages)) {
      json.messages = json.messages
        .filter((message: { content?: unknown }) => typeof message?.content === "string" && message.content.trim().length > 0)
        .map((message: { role?: unknown; content: string }) => ({
          role: message.role,
          content: normalizeVisitorText(message.content.trim().slice(0, 8000)),
        }));
    }
    const parsed = chatRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid chat request." }, { status: 400 });
    }

    const userTurns = parsed.data.messages.filter((message) => message.role === "user");
    const query = userTurns.at(-1)?.content ?? "";
    const priorQuery = userTurns.length >= 2 ? userTurns.at(-2)?.content : undefined;
    const route = await routeQuery({
      query,
      language: parsed.data.language,
      priorQuery,
    });

    // Tier 1: Direct FAQ / POI hit ($0 LLM)
    if (route.tier === "db_faq") {
      const latencyMs = Date.now() - startedAt;
      after(() =>
        recordUsageLog({
          routeTier: "db_faq",
          language: parsed.data.language,
          latencyMs,
          matchedFaqId: route.faqId,
        }),
      );
      const presetVersion = await getFaqAudioVersion(route.slug);
      return new Response(route.reply, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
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

    // Tier 2: Hybrid RAG + DeepSeek. Follow-ups retrieve with the previous place attached.
    const passages = await retrieve(route.retrievalText, 3, route.queryEmbedding);
    const links = guideLinks(query, passages);

    const headers: Record<string, string> = {
      "X-Quick-Links": encodeHeaderJson(links),
      "Cache-Control": "no-store",
    };

    if (linkInsteadOfGuess(query) && links.length > 0) {
      const latencyMs = Date.now() - startedAt;
      after(() =>
        recordUsageLog({
          routeTier: "extractive",
          language: parsed.data.language,
          latencyMs,
        }),
      );
      return new Response(linkReply(parsed.data.language), {
        headers: {
          ...headers,
          "Content-Type": "text/plain; charset=utf-8",
          "X-Route-Tier": "extractive",
          "X-Generation-Mode": "link",
        },
      });
    }

    const model = chatModel();
    if (!model) {
      const latencyMs = Date.now() - startedAt;
      after(() =>
        recordUsageLog({
          routeTier: "extractive",
          language: parsed.data.language,
          latencyMs,
        }),
      );
      return new Response(extractiveAnswer(parsed.data.language, passages), {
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

    const result = streamText({
      model,
      system,
      temperature: 0.2,
      maxOutputTokens: 320,
      messages: parsed.data.messages,
    });

    const latencyMs = Date.now() - startedAt;
    after(() =>
      recordUsageLog({
        routeTier: "llm_rag",
        language: parsed.data.language,
        latencyMs,
      }),
    );

    return result.toTextStreamResponse({
      headers: {
        ...headers,
        "X-Route-Tier": "llm_rag",
        "X-Generation-Mode": "model",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chat failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
