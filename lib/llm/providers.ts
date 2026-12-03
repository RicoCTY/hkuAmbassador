import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { localEmbeddingsEnabled } from "@/lib/rag/embed";
import { fishModelName, isFishConfigured } from "@/lib/speech/tts";

export function chatConfig() {
  return {
    provider: "deepseek" as const,
    model: process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat",
    baseURL: process.env.DEEPSEEK_BASE_URL?.trim() || "https://api.deepseek.com/v1",
  };
}

export function chatModel(): LanguageModel | null {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) return null;
  const config = chatConfig();
  const provider = createOpenAI({
    apiKey,
    baseURL: config.baseURL,
    fetch: async (input, init) => {
      if (init?.body && typeof init.body === "string") {
        try {
          const payload = JSON.parse(init.body) as Record<string, unknown>;
          if (payload && typeof payload === "object" && "messages" in payload) {
            // deepseek-flash otherwise returns an empty reply and hides the answer in reasoning.
            payload.thinking = { type: "disabled" };
            init = { ...init, body: JSON.stringify(payload) };
          }
        } catch {
          // Leave non-JSON requests unchanged.
        }
      }
      return fetch(input, init);
    },
  });
  // Chat Completions understands the thinking switch. The Responses API does not, and flash then streams a blank answer.
  return provider.chat(config.model);
}

export function embeddingConfig() {
  return {
    provider: "local" as const,
    model: "BAAI/bge-m3",
    enabled: localEmbeddingsEnabled(),
  };
}

export function providerStatus() {
  const chat = chatConfig();
  const embed = embeddingConfig();
  const deepseek = Boolean(process.env.DEEPSEEK_API_KEY?.trim());
  const localEmbeddings = embed.enabled;
  const fishAudio = isFishConfigured();
  const supabase = Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_ANON_KEY?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );

  return {
    deepseek,
    localEmbeddings,
    fishAudio,
    supabase,
    chatProvider: chat.provider,
    chatModel: chat.model,
    chatReady: deepseek,
    embeddingModel: embed.model,
    embeddingReady: localEmbeddings,
    speechProvider: "fish-audio",
    speechModel: fishModelName(),
    speechReady: fishAudio,
  };
}
