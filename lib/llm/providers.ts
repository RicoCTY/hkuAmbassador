import { createAzure } from "@ai-sdk/azure";
import { createOpenAI } from "@ai-sdk/openai";
import type { EmbeddingModel, LanguageModel } from "ai";
import type { GuideSettings } from "@/lib/settings/schema";

export function chatModel(provider: GuideSettings["chatProvider"], modelId: string): LanguageModel | null {
  if (provider === "azure" && process.env.AZURE_OPENAI_API_KEY && process.env.AZURE_OPENAI_RESOURCE_NAME) {
    return createAzure({
      apiKey: process.env.AZURE_OPENAI_API_KEY,
      resourceName: process.env.AZURE_OPENAI_RESOURCE_NAME,
      apiVersion: process.env.AZURE_OPENAI_API_VERSION,
    })(modelId);
  }
  if (provider === "openrouter" && process.env.OPENROUTER_API_KEY) {
    return createOpenAI({
      apiKey: process.env.OPENROUTER_API_KEY,
      baseURL: "https://openrouter.ai/api/v1",
    })(modelId || "openai/gpt-4o-mini");
  }
  return null;
}

export function embeddingModel(): EmbeddingModel | null {
  if (process.env.AZURE_OPENAI_API_KEY && process.env.AZURE_OPENAI_RESOURCE_NAME) {
    return createAzure({
      apiKey: process.env.AZURE_OPENAI_API_KEY,
      resourceName: process.env.AZURE_OPENAI_RESOURCE_NAME,
      apiVersion: process.env.AZURE_OPENAI_API_VERSION,
    }).embedding(process.env.AZURE_EMBEDDING_DEPLOYMENT || "text-embedding-3-small");
  }
  if (process.env.OPENROUTER_API_KEY) {
    return createOpenAI({
      apiKey: process.env.OPENROUTER_API_KEY,
      baseURL: "https://openrouter.ai/api/v1",
    }).embedding(process.env.OPENROUTER_EMBEDDING_MODEL || "openai/text-embedding-3-small");
  }
  return null;
}

export function providerStatus() {
  return {
    azure: Boolean(process.env.AZURE_OPENAI_API_KEY && process.env.AZURE_OPENAI_RESOURCE_NAME),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY),
    azureSpeech: Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION),
    supabase: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY),
  };
}
