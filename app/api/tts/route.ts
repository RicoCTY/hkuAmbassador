import { NextResponse } from "next/server";
import { speechProvider, synthesize } from "@/lib/speech/tts";
import { speechRequestSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const parsed = speechRequestSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid speech request." }, { status: 400 });
    }
    const audio = await synthesize(parsed.data);
    return new Response(new Uint8Array(audio.bytes), {
      headers: {
        "Content-Type": audio.contentType,
        "Cache-Control": "no-store",
        "X-Speech-Provider": speechProvider(),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Speech synthesis failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
