import { NextResponse } from "next/server";
import { describeFrame } from "@/lib/vision";
import { visionProviders } from "@/lib/settings/schema";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const frame = form.get("frame");
    const provider = String(form.get("provider") ?? "openai");
    const model = String(form.get("model") ?? "gpt-4o");
    if (!(frame instanceof File)) {
      return NextResponse.json({ error: "Missing camera frame." }, { status: 400 });
    }
    if (!visionProviders.includes(provider as (typeof visionProviders)[number])) {
      return NextResponse.json({ error: "Unknown vision provider." }, { status: 400 });
    }
    const bytes = new Uint8Array(await frame.arrayBuffer());
    const description = await describeFrame({
      bytes,
      mediaType: frame.type || "image/jpeg",
      provider: provider as (typeof visionProviders)[number],
      model,
    });
    return NextResponse.json({ description });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Vision failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
