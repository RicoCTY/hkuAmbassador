import fs from "node:fs";
import path from "node:path";
import type { Passage } from "@/lib/prompt";
import bundledFaqsJson from "@/content/knowledge/faqs.json";

export type KnowledgeDocument = Passage & {
  file?: string;
};

import type { AvatarMood, CampusFaq, QuickLink } from "@/lib/rag/faq-utils";
export type { AvatarMood, CampusFaq, QuickLink };

const knowledgeDir = path.join(process.cwd(), "content/knowledge");
let cachedDocuments: KnowledgeDocument[] | null = null;

function parseDocument(raw: string, file: string): KnowledgeDocument {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  const meta: Record<string, string> = {};
  let body = raw.trim();

  if (match) {
    for (const line of match[1].split("\n")) {
      const index = line.indexOf(":");
      if (index > 0) meta[line.slice(0, index).trim()] = line.slice(index + 1).trim();
    }
    body = match[2].trim();
  }

  return {
    title: meta.title || file,
    sourceUrl: meta.source_url || `bundled://${file}`,
    locale: meta.locale || "en",
    content: body,
    file,
  };
}

export function readBundledDocuments(): KnowledgeDocument[] {
  if (cachedDocuments) return cachedDocuments;
  if (!fs.existsSync(knowledgeDir)) return [];
  cachedDocuments = fs
    .readdirSync(knowledgeDir)
    .filter((file) => file.endsWith(".md"))
    .map((file) => parseDocument(fs.readFileSync(path.join(knowledgeDir, file), "utf8"), file));
  return cachedDocuments;
}

export function readBundledFaqs(): CampusFaq[] {
  return bundledFaqsJson as CampusFaq[];
}
