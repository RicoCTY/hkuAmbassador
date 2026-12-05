import { z } from "zod";

export const settingsSchema = z.object({
  hue: z.number().min(0).max(360),
});

export type GuideSettings = z.infer<typeof settingsSchema>;

export const defaultSettings: GuideSettings = {
  hue: 152,
};

export const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(1500),
      }),
    )
    .min(1)
    .max(10),
  language: z.enum(["en", "zh-HK", "zh-CN"]),
});

export const speechRequestSchema = z.object({
  text: z.string().min(1).max(650),
  language: z.enum(["en", "zh-HK", "zh-CN"]),
  format: z.enum(["mp3", "wav", "opus"]).default("mp3"),
  speed: z.number().min(0.5).max(2.0).optional(),
  cacheKey: z.string().max(128).optional(),
});

export const ingestRequestSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  sourceUrl: z.string().url().optional(),
  markdown: z.string().min(1).max(200_000).optional(),
  locale: z.enum(["en", "zh-HK", "zh-CN"]).optional(),
  bundled: z.boolean().optional(),
});

export const faqUpsertSchema = z.object({
  slug: z
    .string()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/),
  category: z.enum(["faq", "poi", "hours", "directions", "event"]).default("faq"),
  aliases: z.array(z.string().min(1).max(80)).default([]),
  question_en: z.string().min(1).max(300),
  question_zh_hk: z.string().min(1).max(300),
  question_zh_cn: z.string().min(1).max(300),
  answer_en: z.string().min(1).max(2000),
  answer_zh_hk: z.string().min(1).max(2000),
  answer_zh_cn: z.string().min(1).max(2000),
  links: z
    .array(
      z.object({
        label: z.string().min(1).max(120),
        url: z.string().url(),
      }),
    )
    .default([]),
  emotion: z.enum(["happy", "pointing", "thinking", "welcome"]).default("happy"),
  motion: z.string().max(60).nullable().optional(),
});

export const feedbackRequestSchema = z.object({
  interactionId: z.string().uuid(),
  vote: z.union([z.literal(1), z.literal(-1)]),
  note: z.string().max(500).optional(),
  routeTier: z.enum(["client_faq", "db_faq", "semantic_cache", "llm_rag", "extractive"]).optional(),
  language: z.enum(["en", "zh-HK", "zh-CN"]).optional(),
  queryText: z.string().max(1000).optional(),
  replyText: z.string().max(2500).optional(),
});

export const telemetryBeaconSchema = z.object({
  routeTier: z.enum(["client_faq"]),
  language: z.enum(["en", "zh-HK", "zh-CN"]),
  latencyMs: z.number().min(0).max(60_000).default(1),
  slug: z.string().max(80).optional(),
});

export const candidateActionSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["approve", "merge_alias", "reject", "reopen"]),
  generateAudio: z.boolean().optional().default(true),
  faq: faqUpsertSchema.optional(),
  targetFaqSlug: z.string().min(2).max(80).optional(),
  aliasesToAdd: z.array(z.string().min(1).max(80)).optional(),
});
