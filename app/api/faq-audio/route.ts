import { NextResponse } from "next/server";
import type { ReplyLanguage } from "@/lib/language";
import { FAQ_AUDIO_BUCKET, faqAudioPath } from "@/lib/speech/faq-audio";
import { readMemoryAudio, writeMemoryAudio } from "@/lib/speech/memory-audio";
import { getSupabaseAdmin } from "@/lib/rag/store";

export const runtime = "nodejs";

const languages = new Set<ReplyLanguage>(["en", "zh-HK", "zh-CN"]);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const slug = url.searchParams.get("slug") ?? "";
  const language = url.searchParams.get("language") ?? "";
  if (!/^[a-z0-9-]+$/.test(slug) || !languages.has(language as ReplyLanguage)) {
    return NextResponse.json({ error: "Unknown preset." }, { status: 400 });
  }

  const version = url.searchParams.get("v") ?? "";
  const memoryKey = `faq:${slug}:${language}:${version}`;
  const remembered = readMemoryAudio(memoryKey);
  if (remembered) {
    return new Response(new Uint8Array(remembered), {
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
        "X-Preset-Voice": slug,
        "X-Audio-Cache": "memory",
      },
    });
  }

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const { data, error } = await admin.storage.from(FAQ_AUDIO_BUCKET).download(faqAudioPath(slug, language as ReplyLanguage));
  if (error || !data) {
    return NextResponse.json({ error: "Preset voice is not ready." }, { status: 404 });
  }

  const bytes = new Uint8Array(await data.arrayBuffer());
  writeMemoryAudio(memoryKey, bytes);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
      "X-Preset-Voice": slug,
    },
  });
}
