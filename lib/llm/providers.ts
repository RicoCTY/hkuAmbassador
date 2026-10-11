import { createAzure } from "@ai-sdk/azure";
import { createOpenAI } from "@ai-sdk/openai";
import type { EmbeddingModel, LanguageModel } from "ai";
import { speechProvider } from "@/lib/speech/tts";

export const chatProviders = ["azure", "openrouter"] as const;
export type ChatProvider = (typeof chatProviders)[number];

export function chatConfig(): { provider: ChatProvider; model: string } {
  const configured = process.env.CHAT_PROVIDER?.trim();
  const provider: ChatProvider =
    configured === "azure" || configured === "openrouter"
      ? configured
      : process.env.OPENROUTER_API_KEY
        ? "openrouter"
        : "azure";
  const model =
    process.env.CHAT_MODEL?.trim() ||
    (provider === "openrouter" ? "openai/gpt-4o-mini" : "gpt-4o-mini");
  return { provider, model };
}

export function chatModel(provider: ChatProvider, modelId: string): LanguageModel | null {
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
  const chat = chatConfig();
  const speech = speechProvider();
  const azureSpeech = Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION);
  return {
    azure: Boolean(process.env.AZURE_OPENAI_API_KEY && process.env.AZURE_OPENAI_RESOURCE_NAME),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY),
    azureSpeech,
    edgeSpeech: true,
    speechProvider: speech,
    speechReady: speech === "edge" || azureSpeech,
    supabase: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY),
    chatProvider: chat.provider,
    chatModel: chat.model,
    chatReady: Boolean(chatModel(chat.provider, chat.model)),
  };
}
