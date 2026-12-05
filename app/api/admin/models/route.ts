import JSZip from "jszip";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getSupabaseAdmin, listLive2DModels, setActiveLive2DModel } from "@/lib/rag/store";

export const runtime = "nodejs";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB compressed
const MAX_UNCOMPRESSED_BYTES = 150 * 1024 * 1024; // 150 MB uncompressed (zip-bomb guard)
const MAX_ZIP_ENTRIES = 500;

async function validateLive2DZip(bytes: Uint8Array): Promise<string | null> {
  if (bytes.byteLength < 4 || bytes.byteLength > MAX_UPLOAD_BYTES) {
    return `Live2D .zip must be between 4 bytes and ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`;
  }
  // PKZIP local file header magic bytes (PK\x03\x04)
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    return "File is not a valid ZIP archive.";
  }

  let archive: JSZip;
  try {
    archive = await JSZip.loadAsync(bytes);
  } catch {
    return "Could not read ZIP archive. The file may be corrupted.";
  }

  const entries = Object.values(archive.files);
  if (entries.length === 0 || entries.length > MAX_ZIP_ENTRIES) {
    return `ZIP archive must contain between 1 and ${MAX_ZIP_ENTRIES} entries.`;
  }

  let hasModelJson = false;
  let totalUncompressed = 0;

  for (const entry of entries) {
    const normalized = entry.name.replace(/\\/g, "/");
    if (normalized.startsWith("/") || normalized.split("/").includes("..")) {
      return "ZIP archive contains an unsafe file path.";
    }
    if (!entry.dir && normalized.toLowerCase().endsWith(".model3.json")) {
      hasModelJson = true;
    }
    // JSZip stores uncompressed size on internal _data when available
    const meta = (entry as unknown as { _data?: { uncompressedSize?: number } })._data;
    if (typeof meta?.uncompressedSize === "number" && meta.uncompressedSize > 0) {
      totalUncompressed += meta.uncompressedSize;
      if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
        return "ZIP archive exceeds the maximum allowed uncompressed size.";
      }
    }
  }

  if (!hasModelJson) {
    return "ZIP archive does not contain a Live2D .model3.json file.";
  }

  return null;
}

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
    const nameField = String(form.get("name") ?? "").trim().slice(0, 120);
    const activate = form.get("activate") === "true";

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing Live2D .zip file." }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith(".zip")) {
      return NextResponse.json({ error: "Only .zip Live2D model packs are accepted." }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: `File exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB limit.` },
        { status: 413 },
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

    const safeName = file.name.replace(/[^a-z0-9._-]+/gi, "-");
    const key = `${Date.now()}-${safeName}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const validationError = await validateLive2DZip(bytes);
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 400 });
    }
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
