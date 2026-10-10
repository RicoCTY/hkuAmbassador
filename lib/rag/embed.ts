import { embedMany } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import type { GuideSettings } from "@/lib/settings/schema";

export type EmbeddingKind = GuideSettings["embeddingProvider"];

async function embedOpenAI(values: string[]) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const openai = createOpenAI({ apiKey });
  const model = openai.embedding(process.env.EMBEDDING_MODEL || "text-embedding-3-large");
  const result = await embedMany({ model, values });
  for (const vector of result.embeddings) {
    if (vector.length !== 3072) {
      throw new Error(`Expected 3072 embedding dimensions, received ${vector.length}.`);
    }
  }
  return result.embeddings;
}

async function embedBge(values: string[]) {
  const base = process.env.BGE_BASE_URL;
  if (!base) return null;
  const response = await fetch(`${base.replace(/\/$/, "")}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(process.env.BGE_API_KEY ? { Authorization: `Bearer ${process.env.BGE_API_KEY}` } : {}),
    },
    body: JSON.stringify({
      model: process.env.BGE_MODEL || "bge-m3",
      input: values,
    }),
  });
  if (!response.ok) {
    throw new Error(`BGE embeddings failed (${response.status}).`);
  }
  const json = (await response.json()) as { data?: { embedding: number[] }[] };
  const vectors = (json.data ?? []).map((item) => item.embedding);
  for (const vector of vectors) {
    if (vector.length !== 1024) {
      throw new Error(`Expected 1024 BGE-M3 dimensions, received ${vector.length}.`);
    }
  }
  return vectors;
}

export async function embedTexts(values: string[], kind: EmbeddingKind) {
  if (values.length === 0) return [];
  return kind === "bge-m3" ? embedBge(values) : embedOpenAI(values);
}

export async function embedQuery(value: string, kind: EmbeddingKind) {
  const vectors = await embedTexts([value], kind);
  return vectors?.[0] ?? null;
}
