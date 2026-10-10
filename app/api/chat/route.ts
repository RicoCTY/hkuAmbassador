import { streamText } from "ai";
import { NextResponse } from "next/server";
import { chatModel } from "@/lib/llm/providers";
import { buildSystemPrompt, extractiveAnswer } from "@/lib/prompt";
import { retrieve } from "@/lib/rag/retrieve";
import { chatRequestSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";

function sourcesHeader(value: unknown) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const parsed = chatRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid chat request." }, { status: 400 });
    }

    const latest = parsed.data.messages.at(-1);
    const query = [latest?.content, parsed.data.visionNote].filter(Boolean).join("\n");
    const passages = await retrieve(query, parsed.data.settings.embeddingProvider);
    const system = buildSystemPrompt({
      language: parsed.data.language,
      passages,
      visionNote: parsed.data.visionNote,
    });
    const model = chatModel(parsed.data.settings.chatProvider, parsed.data.settings.chatModel);
    const cited = model ? passages : passages.slice(0, 1);
    const headers = {
      "X-Sources": sourcesHeader(cited),
      "Cache-Control": "no-store",
    };

    if (!model) {
      return new Response(extractiveAnswer(parsed.data.language, passages), {
        headers: { ...headers, "Content-Type": "text/plain; charset=utf-8", "X-Generation-Mode": "extractive" },
      });
    }

    const result = streamText({
      model,
      system,
      messages: parsed.data.messages,
    });

    return result.toTextStreamResponse({
      headers: { ...headers, "X-Generation-Mode": "model" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chat failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
