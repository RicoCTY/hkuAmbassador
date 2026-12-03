import type { ReplyLanguage } from "@/lib/language";

export const FAQ_AUDIO_BUCKET = "faq-audio";

export function faqAudioPath(slug: string, language: ReplyLanguage) {
  return `${slug}/${language}.mp3`;
}

export function faqAudioUrl(slug: string, language: ReplyLanguage, version?: string | null) {
  const base = `/api/faq-audio?slug=${encodeURIComponent(slug)}&language=${encodeURIComponent(language)}`;
  return version ? `${base}&v=${encodeURIComponent(version)}` : base;
}
