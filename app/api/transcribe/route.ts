import { NextResponse } from "next/server";
import { transcribe } from "@/lib/speech/stt";
import type { ReplyLanguage } from "@/lib/language";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("audio");
    const hint = String(form.get("language") ?? "zh-HK") as ReplyLanguage;
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing audio." }, { status: 400 });
    }
    const transcript = await transcribe(await file.arrayBuffer(), hint);
    return NextResponse.json(transcript);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Transcription failed.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
