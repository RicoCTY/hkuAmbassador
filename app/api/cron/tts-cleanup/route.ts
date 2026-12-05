import { NextResponse } from "next/server";
import { logEvent, requestIdFrom } from "@/lib/observability";
import { mineFaqCandidates } from "@/lib/rag/flywheel";
import { sweepTtsCache } from "@/lib/speech/tts-cache-sweep";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      logEvent("error", "cron.tts_cleanup.missing_secret", { requestId });
      return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
    }
  } else if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    logEvent("warn", "cron.tts_cleanup.unauthorized", { requestId });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [sweep, flywheel] = await Promise.all([
    sweepTtsCache(),
    mineFaqCandidates().catch(() => ({ scanned: 0, created: 0 })),
  ]);
  logEvent("info", "cron.nightly.completed", { requestId, ...sweep, flywheel });
  return NextResponse.json({ ok: true, ...sweep, flywheel });
}
