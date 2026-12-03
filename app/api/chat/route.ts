import { streamText, type ModelMessage } from "ai";
import { after, NextResponse } from "next/server";
import { normalizeVisitorText } from "@/lib/language";
import { chatModel } from "@/lib/llm/providers";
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

function photoPart(dataUrl: string) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) return null;
  return { mediaType: match[1], data: match[2].replace(/\s/g, "") };
}

function messagesWithPhoto(
  messages: { role: "user" | "assistant"; content: string }[],
  image: string | undefined,
): ModelMessage[] {
  if (!image) return messages;
  const photo = photoPart(image);
  if (!photo) throw new Error("The photo could not be read.");
  return messages.map((message, index) => {
    if (index !== messages.length - 1 || message.role !== "user") return message;
    return {
      role: "user",
      content: [
        { type: "text", text: message.content },
        { type: "file", mediaType: photo.mediaType, data: photo.data },
      ],
    };
  });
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

    const latest = parsed.data.messages.at(-1);
    const query = latest?.content ?? "";
    const route = await routeQuery({
      query,
      language: parsed.data.language,
      turnCount: parsed.data.messages.length,
      hasImage: Boolean(parsed.data.image),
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

    // Tier 2: Hybrid RAG + DeepSeek
    const passages = await retrieve(query, 3, route.queryEmbedding);
    const model = chatModel();
    if (parsed.data.image && !model) {
      return NextResponse.json(
        { error: "Configure DEEPSEEK_API_KEY with a vision-capable model to inspect photos." },
        { status: 503 },
      );
    }

    const headers: Record<string, string> = {
      "X-Quick-Links": encodeHeaderJson([]),
      "Cache-Control": "no-store",
    };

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
      seeing: Boolean(parsed.data.image),
    });

    const result = streamText({
      model,
      system,
      temperature: 0.2,
      maxOutputTokens: 320,
      messages: messagesWithPhoto(parsed.data.messages, parsed.data.image),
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
