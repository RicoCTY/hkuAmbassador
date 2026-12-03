import { readFileSync } from "node:fs";
import { readBundledDocuments, readBundledFaqs, type CampusFaq } from "../lib/rag/corpus";
import { embedQuery } from "../lib/rag/embed";
import { ingestDocument } from "../lib/rag/retrieve";
import { getSupabaseAdmin, upsertRemoteFaq } from "../lib/rag/store";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
  if (!line || line.startsWith("#") || !line.includes("=")) continue;
  const index = line.indexOf("=");
  const key = line.slice(0, index);
  const value = line.slice(index + 1);
  if (!process.env[key]) process.env[key] = value;
}

function faqText(faq: CampusFaq) {
  return [faq.question_en, faq.question_zh_hk, faq.question_zh_cn, faq.aliases.join(" ")].join("\n");
}

async function main() {
  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new Error("Supabase service role is not configured.");
  }

  for (const bucket of [
    { name: "models", public: true },
    { name: "tts-cache", public: false },
    { name: "knowledge", public: false },
  ]) {
    const { error } = await admin.storage.createBucket(bucket.name, { public: bucket.public });
    if (error && !/already exists/i.test(error.message)) {
      throw new Error(`Bucket ${bucket.name}: ${error.message}`);
    }
    console.log(`bucket ${bucket.name}: ready`);
  }

  const retiredSources = ["https://www.hku.hk/en/academics/faculties"];
  const { error: retireError } = await admin.from("knowledge_chunks").delete().in("source_url", retiredSources);
  if (retireError) throw new Error(retireError.message);

  for (const document of readBundledDocuments()) {
    const result = await ingestDocument({
      title: document.title,
      sourceUrl: document.sourceUrl,
      markdown: document.content,
      locale: document.locale ?? "en",
    });
    console.log(`knowledge ${document.title}: ${result.chunks} chunks, embedded=${result.embedded}`);
  }

  for (const faq of readBundledFaqs()) {
    const vector = await embedQuery(faqText(faq));
    await upsertRemoteFaq(faq, vector);
    console.log(`faq ${faq.slug}: embedded=${Boolean(vector)}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
