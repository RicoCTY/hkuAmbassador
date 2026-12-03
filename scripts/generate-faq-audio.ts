import { readFileSync } from "node:fs";
import { readBundledFaqs } from "../lib/rag/corpus";
import { embedQuery } from "../lib/rag/embed";
import { faqAnswerForLanguage, type CampusFaq } from "../lib/rag/faq-utils";
import { getSupabaseAdmin } from "../lib/rag/store";
import { FAQ_AUDIO_BUCKET, faqAudioPath } from "../lib/speech/faq-audio";
import { synthesize } from "../lib/speech/tts";
import type { ReplyLanguage } from "../lib/language";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
  if (!line || line.startsWith("#") || !line.includes("=")) continue;
  const index = line.indexOf("=");
  const key = line.slice(0, index);
  if (!process.env[key]) process.env[key] = line.slice(index + 1);
}

const args = process.argv.slice(2);
const langFlag = args.indexOf("--lang");
const onlyLang = langFlag >= 0 ? (args[langFlag + 1] as ReplyLanguage | undefined) : undefined;
const only = args.filter((arg, index) => arg !== "--lang" && index !== langFlag + 1);
const languages: ReplyLanguage[] = onlyLang ? [onlyLang] : ["en", "zh-HK", "zh-CN"];

async function main() {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error("Supabase is not configured.");

  const { error: bucketError } = await admin.storage.createBucket(FAQ_AUDIO_BUCKET, { public: false });
  if (bucketError && !/already exists/i.test(bucketError.message)) {
    throw new Error(bucketError.message);
  }

  for (const faq of readBundledFaqs().filter((item) => only.length === 0 || only.includes(item.slug))) {
    const embedding = onlyLang
      ? null
      : await embedQuery([faq.question_en, faq.question_zh_hk, faq.question_zh_cn, faq.aliases.join(" ")].join("\n"));
    const audio: Record<string, string> = {};
    for (const language of languages) {
      const text = faqAnswerForLanguage(faq as CampusFaq, language);
      const speech = await synthesize({ text, language, format: "mp3", cacheKey: `preset:${faq.slug}:${language}` });
      const path = faqAudioPath(faq.slug, language);
      const { error } = await admin.storage.from(FAQ_AUDIO_BUCKET).upload(path, speech.bytes, {
        upsert: true,
        contentType: "audio/mpeg",
      });
      if (error) throw new Error(`${path}: ${error.message}`);
      audio[language] = path;
      console.log(`voice ${faq.slug} ${language}: ${speech.bytes.byteLength} bytes`);
    }
    const { data: existing } = await admin.from("campus_faqs").select("audio").eq("slug", faq.slug).maybeSingle();
    const previousAudio =
      existing?.audio && typeof existing.audio === "object" ? (existing.audio as Record<string, string>) : {};
    const { error } = await admin.from("campus_faqs").update({
      ...(onlyLang
        ? {}
        : {
            aliases: faq.aliases,
            answer_en: faq.answer_en,
            answer_zh_hk: faq.answer_zh_hk,
            answer_zh_cn: faq.answer_zh_cn,
            embedding,
          }),
      audio: { ...previousAudio, ...audio, version: String(Date.now()) },
    }).eq("slug", faq.slug);
    if (error) throw new Error(`${faq.slug}: ${error.message}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
