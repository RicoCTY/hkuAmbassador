import { NextResponse } from "next/server";
import { providerStatus } from "@/lib/llm/providers";

export const runtime = "nodejs";

export function GET() {
  return NextResponse.json(providerStatus());
}
