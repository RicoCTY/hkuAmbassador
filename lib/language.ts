export const locales = ["en", "zh-HK", "zh-CN"] as const;
export type ReplyLanguage = (typeof locales)[number];

const traditionalOnly = "國學門車馬魚頁風會這來對書體廣東灣與為發後臺裡麼門開時個";
const simplifiedOnly = "国学门车马鱼页风会这来对书体广东湾与为发后台里么门开时个";

export function detectLanguage(text: string, fallback: ReplyLanguage = "en"): ReplyLanguage {
  const han = text.match(/\p{Script=Han}/gu);
  if (!han || han.length === 0) {
    if (/[a-z]/i.test(text)) return "en";
    return fallback;
  }

  let traditional = 0;
  let simplified = 0;
  for (const char of han) {
    if (traditionalOnly.includes(char)) traditional += 1;
    if (simplifiedOnly.includes(char)) simplified += 1;
  }

  if (traditional === 0 && simplified === 0) return fallback === "en" ? "zh-HK" : fallback;
  return traditional >= simplified ? "zh-HK" : "zh-CN";
}

export function languageLabel(language: ReplyLanguage) {
  if (language === "zh-HK") return "Cantonese, using Traditional Chinese characters";
  if (language === "zh-CN") return "Mandarin, using Simplified Chinese characters";
  return "English";
}

export function speechLocale(language: ReplyLanguage) {
  if (language === "zh-HK") return "zh-HK";
  if (language === "zh-CN") return "zh-CN";
  return "en-HK";
}

export function azureVoice(language: ReplyLanguage) {
  if (language === "zh-HK") return "zh-HK-HiuMaanNeural";
  if (language === "zh-CN") return "zh-CN-XiaoxiaoNeural";
  return "en-HK-YanNeural";
}

/** Microsoft Edge Read Aloud voices — no API key, good for local testing. */
export function edgeVoice(language: ReplyLanguage) {
  // Default English: Ava (cute / bright). Chinese keeps locale-matched neural voices.
  if (language === "zh-HK") return process.env.EDGE_TTS_VOICE_ZH_HK?.trim() || "zh-HK-HiuMaanNeural";
  if (language === "zh-CN") return process.env.EDGE_TTS_VOICE_ZH_CN?.trim() || "zh-CN-XiaoxiaoNeural";
  return process.env.EDGE_TTS_VOICE?.trim() || "en-US-AvaNeural";
}
