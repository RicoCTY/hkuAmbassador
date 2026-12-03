import type { ReplyLanguage } from "@/lib/language";

export type QuickLink = {
  label: string;
  url: string;
};

export type AvatarMood = "happy" | "pointing" | "thinking" | "welcome";

export type CampusFaq = {
  id?: string;
  slug: string;
  category: "faq" | "poi" | "hours" | "directions" | "event";
  aliases: string[];
  question_en: string;
  question_zh_hk: string;
  question_zh_cn: string;
  answer_en: string;
  answer_zh_hk: string;
  answer_zh_cn: string;
  links: QuickLink[];
  emotion: AvatarMood;
  motion?: string | null;
  audioVersion?: string | null;
};

export function faqAnswerForLanguage(faq: CampusFaq, language: ReplyLanguage): string {
  if (language === "zh-HK") return faq.answer_zh_hk;
  if (language === "zh-CN") return faq.answer_zh_cn;
  return faq.answer_en;
}

export function faqQuestionForLanguage(faq: CampusFaq, language: ReplyLanguage): string {
  if (language === "zh-HK") return faq.question_zh_hk;
  if (language === "zh-CN") return faq.question_zh_cn;
  return faq.question_en;
}
