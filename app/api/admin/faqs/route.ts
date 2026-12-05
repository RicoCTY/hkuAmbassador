import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { readBundledFaqs } from "@/lib/rag/corpus";
import { deleteRemoteFaq, invalidateSemanticCache, listRemoteFaqs, upsertRemoteFaq } from "@/lib/rag/store";
import { faqUpsertSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  const remote = await listRemoteFaqs();
  return NextResponse.json({ faqs: remote });
}

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    const body = (await request.json()) as { seedBundled?: boolean } & Record<string, unknown>;
    if (body.seedBundled) {
      const bundled = readBundledFaqs();
      let seeded = 0;
      for (const faq of bundled) {
        await upsertRemoteFaq(faq, null);
        seeded += 1;
      }
      await invalidateSemanticCache();
      return NextResponse.json({ ok: true, seeded });
    }

    const parsed = faqUpsertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid FAQ payload.", details: parsed.error.flatten() }, { status: 400 });
    }

    const saved = await upsertRemoteFaq(parsed.data, null);
    await invalidateSemanticCache();
    return NextResponse.json({ ok: true, faq: saved });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save FAQ.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const slug = new URL(request.url).searchParams.get("slug");
  if (!slug) return NextResponse.json({ error: "Missing slug." }, { status: 400 });
  try {
    await deleteRemoteFaq(slug);
    await invalidateSemanticCache();
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Delete failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
