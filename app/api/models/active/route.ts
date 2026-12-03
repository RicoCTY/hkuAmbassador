import { NextResponse } from "next/server";
import { getActiveLive2DModel } from "@/lib/rag/store";

export const runtime = "nodejs";

export async function GET() {
  const active = await getActiveLive2DModel().catch(() => null);
  return NextResponse.json(
    { model: active },
    {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=600",
      },
    },
  );
}
