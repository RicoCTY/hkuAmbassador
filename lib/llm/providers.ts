import { createAnthropic } from "@ai-sdk/anthropic";
import { createAzure } from "@ai-sdk/azure";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import type { GuideSettings } from "@/lib/settings/schema";

export function chatModel(provider: GuideSettings["chatProvider"], modelId: string): LanguageModel | null {
  if (provider === "openai" && process.env.OPENAI_API_KEY) {
    return createOpenAI({ apiKey: process.env.OPENAI_API_KEY })(modelId);
  }
  if (provider === "groq" && process.env.GROQ_API_KEY) {
    return createGroq({ apiKey: process.env.GROQ_API_KEY })(modelId || "llama-3.3-70b-versatile");
  }
  if (provider === "deepseek" && process.env.DEEPSEEK_API_KEY) {
    return createOpenAI({
      apiKey: process.env.DEEPSEEK_API_KEY,
      baseURL: "https://api.deepseek.com",
    })(modelId || "deepseek-chat");
  }
  if (provider === "azure" && process.env.AZURE_OPENAI_API_KEY && process.env.AZURE_OPENAI_RESOURCE_NAME) {
    return createAzure({
      apiKey: process.env.AZURE_OPENAI_API_KEY,
      resourceName: process.env.AZURE_OPENAI_RESOURCE_NAME,
      apiVersion: process.env.AZURE_OPENAI_API_VERSION,
    })(modelId);
  }
  if (provider === "gemini" && process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return createGoogleGenerativeAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY })(modelId || "gemini-2.0-flash");
  }
  if (provider === "ollama") {
    return createOpenAI({
      apiKey: "ollama",
      baseURL: process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1",
    })(modelId || "llama3.1");
  }
  return null;
}

export function visionModel(provider: GuideSettings["visionProvider"], modelId: string): LanguageModel | null {
  if (provider === "openai" && process.env.OPENAI_API_KEY) {
    return createOpenAI({ apiKey: process.env.OPENAI_API_KEY })(modelId || "gpt-4o");
  }
  if (provider === "anthropic" && process.env.ANTHROPIC_API_KEY) {
    return createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(modelId || "claude-3-5-sonnet-latest");
  }
  if (provider === "google" && process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return createGoogleGenerativeAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY })(
      modelId || "gemini-2.0-flash",
    );
  }
  return null;
}

export function providerStatus() {
  return {
    openai: Boolean(process.env.OPENAI_API_KEY),
    groq: Boolean(process.env.GROQ_API_KEY),
    deepseek: Boolean(process.env.DEEPSEEK_API_KEY),
    azure: Boolean(process.env.AZURE_OPENAI_API_KEY && process.env.AZURE_OPENAI_RESOURCE_NAME),
    gemini: Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY),
    ollama: true,
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
    google: Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY),
    sttAzure: Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION),
    deepgram: Boolean(process.env.DEEPGRAM_API_KEY),
    sttGroq: Boolean(process.env.GROQ_API_KEY),
    ttsAzure: Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION),
    elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
    cartesia: Boolean(process.env.CARTESIA_API_KEY),
    minimax: Boolean(process.env.MINIMAX_API_KEY),
    embeddings: Boolean(process.env.OPENAI_API_KEY),
    bge: Boolean(process.env.BGE_BASE_URL),
    supabase: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
    livekit: Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET),
    r2: Boolean(process.env.R2_ENDPOINT && process.env.R2_ACCESS_KEY_ID && process.env.R2_BUCKET),
  };
}
