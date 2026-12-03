import { NextResponse } from "next/server";
import { sweepTtsCache } from "@/lib/speech/tts-cache-sweep";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await sweepTtsCache();
  return NextResponse.json({ ok: true, ...result });
}
