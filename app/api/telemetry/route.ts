import { NextResponse } from "next/server";
import { recordUsageLog } from "@/lib/rag/store";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { telemetryBeaconSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";

/**
 * Lightweight telemetry beacon for Tier 0 client-side FAQ hits so Admin metrics
 * accurately reflect true Layer 1 hit rates and traffic volume.
 */
export async function POST(request: Request) {
  const limit = await checkRateLimit(`telemetry:${clientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return new Response(null, { status: 204 });
  }

  const parsed = telemetryBeaconSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid telemetry event." }, { status: 400 });
  }

  await recordUsageLog({
    routeTier: parsed.data.routeTier,
    language: parsed.data.language,
    latencyMs: parsed.data.latencyMs,
    ttftMs: parsed.data.latencyMs,
  });

  return new Response(null, { status: 204 });
}
