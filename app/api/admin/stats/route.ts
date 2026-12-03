import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getUsageStats } from "@/lib/rag/store";

export const runtime = "nodejs";

export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  const stats = await getUsageStats();
  return NextResponse.json(stats);
}
