import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { readBundledFaqs } from "@/lib/rag/corpus";
import { embedText, embedTexts, faqEmbeddingText, isEmbeddingConfigured } from "@/lib/rag/embed";
import { deleteRemoteFaq, invalidateSemanticCache, listRemoteFaqs, upsertRemoteFaq } from "@/lib/rag/store";
import { faqUpsertSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";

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
      const embeddings = isEmbeddingConfigured()
        ? await embedTexts(bundled.map((faq) => faqEmbeddingText(faq)))
        : bundled.map(() => null);
      let seeded = 0;
      for (let i = 0; i < bundled.length; i += 1) {
        await upsertRemoteFaq(bundled[i]!, embeddings[i] ?? null);
        seeded += 1;
      }
      await invalidateSemanticCache();
      return NextResponse.json({
        ok: true,
        seeded,
        embedded: embeddings.some((vector) => vector !== null),
      });
    }

    const parsed = faqUpsertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid FAQ payload.", details: parsed.error.flatten() }, { status: 400 });
    }

    const embedding = isEmbeddingConfigured() ? await embedText(faqEmbeddingText(parsed.data)) : null;
    const saved = await upsertRemoteFaq(parsed.data, embedding);
    await invalidateSemanticCache();
    return NextResponse.json({ ok: true, faq: saved, embedded: Boolean(embedding) });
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
