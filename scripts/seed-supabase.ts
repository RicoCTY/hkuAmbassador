import { readFileSync } from "node:fs";
import { readBundledDocuments, readBundledFaqs } from "../lib/rag/corpus";
import { embedTexts, faqEmbeddingText, isEmbeddingConfigured } from "../lib/rag/embed";
import { ingestDocument } from "../lib/rag/retrieve";
import { getSupabaseAdmin, upsertRemoteFaq } from "../lib/rag/store";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
  if (!line || line.startsWith("#") || !line.includes("=")) continue;
  const index = line.indexOf("=");
  const key = line.slice(0, index);
  const value = line.slice(index + 1);
  if (!process.env[key]) process.env[key] = value;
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
    console.log(`knowledge ${document.title}: ${result.chunks} chunks (embedded=${result.embedded})`);
  }

  const faqs = readBundledFaqs();
  const faqEmbeddings = isEmbeddingConfigured()
    ? await embedTexts(faqs.map((faq) => faqEmbeddingText(faq)))
    : faqs.map(() => null);

  for (let i = 0; i < faqs.length; i += 1) {
    const faq = faqs[i]!;
    await upsertRemoteFaq(faq, faqEmbeddings[i] ?? null);
    console.log(`faq ${faq.slug}: saved (embedded=${Boolean(faqEmbeddings[i])})`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
