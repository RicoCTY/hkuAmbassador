import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { providerStatus } from "@/lib/llm/providers";

export const runtime = "nodejs";

export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  return NextResponse.json(providerStatus(), {
    headers: { "Cache-Control": "no-store" },
  });
}
