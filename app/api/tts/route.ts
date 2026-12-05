import { NextResponse } from "next/server";
import { logEvent, requestIdFrom } from "@/lib/observability";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { checkSafety } from "@/lib/safety";
import { synthesize } from "@/lib/speech/tts";
import { speechRequestSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  const limit = await checkRateLimit(`tts:${clientIp(request)}`, 45, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many speech requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec), "X-Request-Id": requestId } },
    );
  }

  try {
    const parsed = speechRequestSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid speech request." }, { status: 400 });
    }

    // Prevent direct /api/tts abuse from synthesizing adult, violent, or profane speech.
    const safety = checkSafety(parsed.data.text, parsed.data.language);
    if (!safety.safe) {
      logEvent("warn", "tts.blocked_unsafe", { requestId, category: safety.category });
      return NextResponse.json(
        { error: "Content is not allowed for speech synthesis." },
        { status: 400, headers: { "X-Request-Id": requestId } },
      );
    }

    const startedAt = Date.now();
    const audio = await synthesize(parsed.data);
    logEvent("info", "tts.synthesized", {
      requestId,
      language: parsed.data.language,
      chars: parsed.data.text.length,
      cached: audio.cached,
      latencyMs: Date.now() - startedAt,
    });
    return new Response(new Uint8Array(audio.bytes), {
      headers: {
        "Content-Type": audio.contentType,
        "Cache-Control": audio.cached ? "public, max-age=3600, s-maxage=3600" : "no-store",
        "X-Speech-Provider": "fish-audio",
        "X-Speech-Model": audio.model,
        "X-TTS-Cache": audio.cached ? "hit" : "miss",
        "X-Request-Id": requestId,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Speech synthesis failed.";
    const status = /budget reached/i.test(message) ? 429 : 503;
    logEvent("error", "tts.failed", { requestId, error: message });
    return NextResponse.json({ error: message }, { status, headers: { "X-Request-Id": requestId } });
  }
}
