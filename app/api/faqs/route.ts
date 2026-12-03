import { NextResponse } from "next/server";
import { readBundledFaqs } from "@/lib/rag/corpus";
import { listRemoteFaqs } from "@/lib/rag/store";

export const runtime = "nodejs";

export async function GET() {
  const remote = await listRemoteFaqs().catch(() => []);
  const bundled = readBundledFaqs();
  const bySlug = new Map(bundled.map((faq) => [faq.slug, faq]));
  for (const item of remote) {
    bySlug.set(item.slug, item);
  }

  return NextResponse.json(
    { faqs: [...bySlug.values()] },
    {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
      },
    },
  );
}
