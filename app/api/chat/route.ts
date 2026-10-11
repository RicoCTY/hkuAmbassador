import { streamText, type ModelMessage } from "ai";
import { NextResponse } from "next/server";
import { chatConfig, chatModel } from "@/lib/llm/providers";
import { buildSystemPrompt, extractiveAnswer } from "@/lib/prompt";
import { retrieve } from "@/lib/rag/retrieve";
import { chatRequestSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";

function sourcesHeader(value: unknown) {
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
  try {
    const json = await request.json();
    const parsed = chatRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid chat request." }, { status: 400 });
    }

    const latest = parsed.data.messages.at(-1);
    const passages = await retrieve(latest?.content ?? "");
    const system = buildSystemPrompt({
      language: parsed.data.language,
      passages,
      seeing: Boolean(parsed.data.image),
    });
    const configured = chatConfig();
    const model = chatModel(configured.provider, configured.model);
    if (parsed.data.image && !model) {
      return NextResponse.json(
        { error: "Configure Azure or OpenRouter with a model that can see images." },
        { status: 503 },
      );
    }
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
      messages: messagesWithPhoto(parsed.data.messages, parsed.data.image),
    });

    return result.toTextStreamResponse({
      headers: { ...headers, "X-Generation-Mode": "model" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chat failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
