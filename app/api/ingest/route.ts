import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { readBundledDocuments } from "@/lib/rag/corpus";
import { ingestDocument } from "@/lib/rag/retrieve";
import { activeVectorStore } from "@/lib/rag/store";
import { ingestRequestSchema } from "@/lib/settings/schema";
import { getSupabaseAdmin } from "@/lib/rag/store";

export const runtime = "nodejs";

async function requireAdmin() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return null;
}

export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  const store = activeVectorStore();
  const remote = store ? await store.list().catch(() => []) : [];
  const bundled = readBundledDocuments().map((document) => ({
    sourceUrl: document.sourceUrl,
    title: document.title,
    chunks: 1,
    bundled: true,
  }));
  return NextResponse.json({ documents: [...bundled, ...remote.map((item) => ({ ...item, bundled: false }))] });
}

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    const parsed = ingestRequestSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid ingest payload." }, { status: 400 });
    const embedding = "openai" as const;

    if (parsed.data.bundled) {
      const documents = readBundledDocuments();
      const results = [];
      for (const document of documents) {
        results.push(
          await ingestDocument({
            title: document.title,
            sourceUrl: document.sourceUrl,
            markdown: document.content,
            locale: document.locale ?? "en",
            kind: embedding,
          }),
        );
      }
      return NextResponse.json({ ok: true, results });
    }

    if (!parsed.data.title || !parsed.data.sourceUrl || !parsed.data.markdown) {
      return NextResponse.json({ error: "Title, source URL, and markdown are required." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    if (supabase) {
      await supabase.storage.from("knowledge").upload(
        `${encodeURIComponent(parsed.data.sourceUrl)}.md`,
        parsed.data.markdown,
        { upsert: true, contentType: "text/markdown" },
      ).catch(() => undefined);
    }

    const result = await ingestDocument({
      title: parsed.data.title,
      sourceUrl: parsed.data.sourceUrl,
      markdown: parsed.data.markdown,
      kind: embedding,
    });
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ingest failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const sourceUrl = new URL(request.url).searchParams.get("sourceUrl");
  if (!sourceUrl) return NextResponse.json({ error: "Missing source URL." }, { status: 400 });
  const store = activeVectorStore();
  if (!store) return NextResponse.json({ error: "No vector store is configured." }, { status: 503 });
  await store.remove(sourceUrl);
  return NextResponse.json({ ok: true });
}
