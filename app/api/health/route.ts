import { NextResponse } from "next/server";
import { providerStatus } from "@/lib/llm/providers";

export const runtime = "nodejs";

/**
 * Public liveness/readiness endpoint for load balancers & uptime monitors.
 * Deliberately exposes only coarse booleans without model names or secrets.
 */
export function GET() {
  const status = providerStatus();
  return NextResponse.json(
    {
      status: "ok",
      timestamp: new Date().toISOString(),
      subsystems: {
        chat: status.chatReady,
        speech: status.speechReady,
        search: status.searchReady,
        storage: status.supabase,
        rateLimit: status.distributedRateLimit ? "supabase" : "memory",
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
