import { z } from "zod";

export const chatProviders = ["openai", "groq", "deepseek", "azure", "gemini", "ollama"] as const;
export const sttProviders = ["azure", "deepgram", "groq"] as const;
export const ttsProviders = ["azure", "elevenlabs", "cartesia", "minimax"] as const;
export const embeddingProviders = ["openai", "bge-m3"] as const;
export const visionProviders = ["openai", "anthropic", "google"] as const;
export const renderers = ["live2d", "vrm"] as const;

export const settingsSchema = z.object({
  hue: z.number().min(0).max(360),
  chatProvider: z.enum(chatProviders),
  chatModel: z.string().min(1).max(120),
  sttProvider: z.enum(sttProviders),
  ttsProvider: z.enum(ttsProviders),
  embeddingProvider: z.enum(embeddingProviders),
  visionProvider: z.enum(visionProviders),
  visionModel: z.string().min(1).max(120),
  renderer: z.enum(renderers),
  continuous: z.boolean(),
});

export type GuideSettings = z.infer<typeof settingsSchema>;

export const defaultSettings: GuideSettings = {
  hue: 152,
  chatProvider: "openai",
  chatModel: "gpt-4o-mini",
  sttProvider: "azure",
  ttsProvider: "azure",
  embeddingProvider: "openai",
  visionProvider: "openai",
  visionModel: "gpt-4o",
  renderer: "live2d",
  continuous: false,
};

export const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(8000),
      }),
    )
    .min(1)
    .max(16),
  language: z.enum(["en", "zh-HK", "zh-CN"]),
  visionNote: z.string().max(4000).optional(),
  settings: settingsSchema.pick({
    chatProvider: true,
    chatModel: true,
    embeddingProvider: true,
  }),
});

export const speechRequestSchema = z.object({
  text: z.string().min(1).max(4000),
  language: z.enum(["en", "zh-HK", "zh-CN"]),
  provider: z.enum(ttsProviders),
  format: z.enum(["mp3", "wav"]).default("mp3"),
});

export const ingestRequestSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  sourceUrl: z.string().url().optional(),
  markdown: z.string().min(1).max(200_000).optional(),
  bundled: z.boolean().optional(),
});
