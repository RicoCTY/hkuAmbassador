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
        content: z.string().min(1).max(8000),
      }),
    )
    .min(1)
    .max(16),
  language: z.enum(["en", "zh-HK", "zh-CN"]),
  image: z
    .string()
    .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/, "Photo must be a JPEG, PNG, or WebP data URL.")
    .max(1_800_000)
    .optional(),
});

export const speechRequestSchema = z.object({
  text: z.string().min(1).max(4000),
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
