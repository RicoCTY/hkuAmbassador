import { after, NextResponse } from "next/server";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { sweepTtsCache } from "@/lib/speech/tts-cache-sweep";
import { synthesize } from "@/lib/speech/tts";
import { speechRequestSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const limit = checkRateLimit(`tts:${clientIp(request)}`, 45, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many speech requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  try {
    const parsed = speechRequestSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid speech request." }, { status: 400 });
    }
    const audio = await synthesize(parsed.data);
    after(() => sweepTtsCache());
    return new Response(new Uint8Array(audio.bytes), {
      headers: {
        "Content-Type": audio.contentType,
        "Cache-Control": audio.cached ? "public, max-age=3600, s-maxage=3600" : "no-store",
        "X-Speech-Provider": "fish-audio",
        "X-Speech-Model": audio.model,
        "X-TTS-Cache": audio.cached ? "hit" : "miss",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Speech synthesis failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
