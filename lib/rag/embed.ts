import path from "node:path";
import type { FeatureExtractionPipeline, Tensor } from "@huggingface/transformers";

export const EMBEDDING_DIMENSIONS = 1024;
const MODEL_ID = "Xenova/bge-m3";
const BATCH_SIZE = 4;

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;

export function localEmbeddingsEnabled() {
  return process.env.EMBEDDING_LOCAL !== "off" && !process.env.VITEST;
}

async function extractor(): Promise<FeatureExtractionPipeline> {
  if (!localEmbeddingsEnabled()) {
    throw new Error("Local embeddings are disabled.");
  }
  if (!extractorPromise) {
    extractorPromise = loadExtractor().catch((error) => {
      extractorPromise = null;
      throw error;
    });
  }
  return extractorPromise;
}

async function loadExtractor() {
  const { env, pipeline } = await import("@huggingface/transformers");
  env.cacheDir = path.join(process.cwd(), ".cache/transformers");
  env.allowLocalModels = true;
  console.info(`[embeddings] Loading local ${MODEL_ID}. The first run downloads the model into .cache/transformers.`);
  try {
    return await pipeline("feature-extraction", MODEL_ID, { dtype: "q8" });
  } catch (error) {
    console.warn("[embeddings] q8 weights unavailable, loading the default ONNX build.", error);
    return pipeline("feature-extraction", MODEL_ID);
  }
}

function rows(tensor: Tensor, count: number): number[][] {
  const listed = tensor.tolist() as number[] | number[][];
  if (count === 1 && listed.length === EMBEDDING_DIMENSIONS && typeof listed[0] === "number") {
    return [listed as number[]];
  }
  return listed as number[][];
}

export async function embedTexts(values: string[]) {
  if (values.length === 0) return [];
  if (!localEmbeddingsEnabled()) return null;

  const model = await extractor();
  const vectors: number[][] = [];
  for (let index = 0; index < values.length; index += BATCH_SIZE) {
    const batch = values.slice(index, index + BATCH_SIZE);
    const output = await model(batch, { pooling: "cls", normalize: true });
    for (const vector of rows(output, batch.length)) {
      if (vector.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Expected ${EMBEDDING_DIMENSIONS} embedding dimensions from local BAAI/bge-m3, received ${vector.length}.`,
        );
      }
      vectors.push(vector);
    }
  }
  return vectors;
}

export async function embedQuery(value: string) {
  const vectors = await embedTexts([value]);
  return vectors?.[0] ?? null;
}
