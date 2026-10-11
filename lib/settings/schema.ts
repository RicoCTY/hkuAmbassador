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
  format: z.enum(["mp3", "wav"]).default("mp3"),
});

export const ingestRequestSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  sourceUrl: z.string().url().optional(),
  markdown: z.string().min(1).max(200_000).optional(),
  bundled: z.boolean().optional(),
});
