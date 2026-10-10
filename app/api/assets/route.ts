import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/rag/store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Missing file." }, { status: 400 });
    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

    const key = `${Date.now()}-${file.name.replace(/[^a-z0-9._-]+/gi, "-")}`;
    const { error } = await admin.storage.from("models").upload(key, new Uint8Array(await file.arrayBuffer()), {
      upsert: true,
      contentType: file.type || "application/zip",
    });
    if (error) throw new Error(error.message);
    const { data } = admin.storage.from("models").getPublicUrl(key);
    return NextResponse.json({ key, url: data.publicUrl });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
