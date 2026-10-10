import { embedMany } from "ai";
import { embeddingModel } from "@/lib/llm/providers";

const dimensions = 1536;

export async function embedTexts(values: string[]) {
  if (values.length === 0) return [];
  const model = embeddingModel();
  if (!model) return null;
  const result = await embedMany({ model, values });
  for (const vector of result.embeddings) {
    if (vector.length !== dimensions) {
      throw new Error(`Expected ${dimensions} embedding dimensions, received ${vector.length}. Use text-embedding-3-small.`);
    }
  }
  return result.embeddings;
}

export async function embedQuery(value: string) {
  const vectors = await embedTexts([value]);
  return vectors?.[0] ?? null;
}
