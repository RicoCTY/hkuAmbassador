import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getSupabaseAdmin, listLive2DModels, setActiveLive2DModel } from "@/lib/rag/store";

export const runtime = "nodejs";

export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  const models = await listLive2DModels();
  return NextResponse.json({ models });
}

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    const form = await request.formData();
    const file = form.get("file");
    const nameField = String(form.get("name") ?? "").trim();
    const activate = form.get("activate") === "true";

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing Live2D .zip file." }, { status: 400 });
    }
    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

    const safeName = file.name.replace(/[^a-z0-9._-]+/gi, "-");
    const key = `${Date.now()}-${safeName}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { error: uploadError } = await admin.storage.from("models").upload(key, bytes, {
      upsert: true,
      contentType: file.type || "application/zip",
    });
    if (uploadError) throw new Error(uploadError.message);

    const { data: pub } = admin.storage.from("models").getPublicUrl(key);
    const { data: inserted, error: insertError } = await admin
      .from("live2d_models")
      .insert({
        name: nameField || file.name.replace(/\.zip$/i, ""),
        storage_key: key,
        public_url: pub.publicUrl,
        size_bytes: bytes.byteLength,
        is_active: false,
      })
      .select("id,name,storage_key,public_url,size_bytes,is_active,created_at")
      .single();

    if (insertError || !inserted) throw new Error(insertError?.message || "Could not record model metadata.");
    if (activate) {
      await setActiveLive2DModel(inserted.id);
      inserted.is_active = true;
    }

    return NextResponse.json({ ok: true, model: inserted });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    const body = (await request.json()) as { id?: string };
    if (!body.id) return NextResponse.json({ error: "Missing model id." }, { status: 400 });
    await setActiveLive2DModel(body.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not activate model.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing model id." }, { status: 400 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const { data } = await admin.from("live2d_models").select("storage_key").eq("id", id).maybeSingle();
  if (data?.storage_key) {
    await admin.storage.from("models").remove([data.storage_key]).catch(() => undefined);
  }
  const { error } = await admin.from("live2d_models").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 503 });
  return NextResponse.json({ ok: true });
}
