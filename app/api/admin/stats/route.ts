import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getUsageStats, type StatsRange } from "@/lib/rag/store";

export const runtime = "nodejs";

const VALID_RANGES = new Set<StatsRange>(["6h", "24h", "7d", "30d"]);

export async function GET(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const rawRange = new URL(request.url).searchParams.get("range") ?? "24h";
  const range: StatsRange = VALID_RANGES.has(rawRange as StatsRange) ? (rawRange as StatsRange) : "24h";
  const stats = await getUsageStats(range);
  return NextResponse.json(stats, { headers: { "Cache-Control": "no-store" } });
}
