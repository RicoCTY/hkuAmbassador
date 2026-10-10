import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { uploadAsset } from "@/lib/storage/r2";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Missing file." }, { status: 400 });
    const key = `models/${Date.now()}-${file.name.replace(/[^a-z0-9._-]+/gi, "-")}`;
    const url = await uploadAsset(key, new Uint8Array(await file.arrayBuffer()), file.type || "application/octet-stream");
    return NextResponse.json({ key, url });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
