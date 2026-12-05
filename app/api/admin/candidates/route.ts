import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { mineFaqCandidates, reviewFaqCandidate } from "@/lib/rag/flywheel";
import { listFaqCandidates } from "@/lib/rag/store";
import { candidateActionSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const statusParam = new URL(request.url).searchParams.get("status");
  const status =
    statusParam === "pending" || statusParam === "approved" || statusParam === "rejected" || statusParam === "merged_alias"
      ? statusParam
      : undefined;

  const candidates = await listFaqCandidates(status);
  return NextResponse.json({ candidates });
}

export async function POST() {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    const summary = await mineFaqCandidates();
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Candidate mining failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const parsed = candidateActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid review payload.", details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const result = await reviewFaqCandidate(parsed.data);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Candidate review failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
