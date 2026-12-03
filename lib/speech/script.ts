import { Converter } from "opencc-js";
import type { ReplyLanguage } from "@/lib/language";

const toSimplified = Converter({ from: "hk", to: "cn" });
const toTraditional = Converter({ from: "cn", to: "hk" });

/**
 * Fish Audio picks Cantonese or Mandarin from the characters it is given.
 * Traditional text is spoken as Cantonese. Simplified text is spoken as Mandarin.
 */
export function spokenTextForLanguage(text: string, language: ReplyLanguage) {
  if (language === "zh-HK") return toTraditional(text);
  if (language === "zh-CN") return toSimplified(text).replace(/[啦囉咯喎]/g, "了");
  return text;
}
