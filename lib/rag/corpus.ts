import fs from "node:fs";
import path from "node:path";
import type { Passage } from "@/lib/prompt";

export type KnowledgeDocument = Passage & {
  file?: string;
};

const knowledgeDir = path.join(process.cwd(), "content/knowledge");
const extraDir = path.join(process.cwd(), ".data/knowledge");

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

function readDir(dir: string): KnowledgeDocument[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .map((file) => parseDocument(fs.readFileSync(path.join(dir, file), "utf8"), file));
}

export function readBundledDocuments(): KnowledgeDocument[] {
  return [...readDir(knowledgeDir), ...readDir(extraDir)];
}

export function writeExtraDocument(fileName: string, markdown: string) {
  fs.mkdirSync(extraDir, { recursive: true });
  const safe = fileName.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-|-$/g, "") || "note";
  const name = safe.endsWith(".md") ? safe : `${safe}.md`;
  fs.writeFileSync(path.join(extraDir, name), markdown);
  return name;
}
