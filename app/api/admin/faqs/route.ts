import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { readBundledFaqs, type CampusFaq } from "@/lib/rag/corpus";
import { embedQuery } from "@/lib/rag/embed";
import { deleteRemoteFaq, listRemoteFaqs, upsertRemoteFaq } from "@/lib/rag/store";
import { faqUpsertSchema } from "@/lib/settings/schema";

export const runtime = "nodejs";

function faqEmbeddingText(faq: CampusFaq) {
  return [faq.question_en, faq.question_zh_hk, faq.question_zh_cn, faq.aliases.join(" ")].join("\n");
}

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
        const vector = await embedQuery(faqEmbeddingText(faq)).catch(() => null);
        await upsertRemoteFaq(faq, vector);
        seeded += 1;
      }
      return NextResponse.json({ ok: true, seeded });
    }

    const parsed = faqUpsertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid FAQ payload.", details: parsed.error.flatten() }, { status: 400 });
    }

    const vector = await embedQuery(faqEmbeddingText(parsed.data)).catch(() => null);
    const saved = await upsertRemoteFaq(parsed.data, vector);
    return NextResponse.json({ ok: true, faq: saved, embedded: Boolean(vector) });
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
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Delete failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
