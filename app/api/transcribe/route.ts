import { NextResponse } from "next/server";
import { transcribe } from "@/lib/speech/stt";
import { sttProviders } from "@/lib/settings/schema";
import type { ReplyLanguage } from "@/lib/language";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("audio");
    const provider = String(form.get("provider") ?? "azure");
    const hint = String(form.get("language") ?? "zh-HK") as ReplyLanguage;
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing audio." }, { status: 400 });
    }
    if (!sttProviders.includes(provider as (typeof sttProviders)[number])) {
      return NextResponse.json({ error: "Unknown speech provider." }, { status: 400 });
    }
    const audio = await file.arrayBuffer();
    const transcript = await transcribe(audio, provider as (typeof sttProviders)[number], hint);
    return NextResponse.json(transcript);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Transcription failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
