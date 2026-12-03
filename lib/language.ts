export const locales = ["en", "zh-HK", "zh-CN"] as const;
export type ReplyLanguage = (typeof locales)[number];

const cantoneseMarkers = [
  "喺",
  "咗",
  "嘅",
  "唔",
  "咩",
  "邊度",
  "边度",
  "點樣",
  "点样",
  "幾點",
  "係咪",
  "系咪",
  "係唔係",
  "系唔系",
  "嗰",
  "啲",
  "佢",
  "畀",
  "冇",
  "仲",
  "邊個",
  "边个",
  "嚟",
  "點去",
  "点去",
  "點解",
  "点解",
  "好唔好",
  "睇下",
  "睇吓",
  "肚餓",
  "肚饿",
  "搵食",
  "揾食",
  "邊間",
  "边间",
];

const traditionalOnly =
  "國學門車馬魚頁風會這來對書體廣東灣與為發後臺裡麼開時個圖館樓園鐵站應請導設語資萬億區醫藥經術業選報課歷";
const simplifiedOnly =
  "国学门车马鱼页风会这来对书体广东湾与为发后台里么开时个图馆楼园铁站应请导设语资万亿区医药经术业选报课历";

export function normalizeVisitorText(text: string) {
  return text.replace(/紅場/g, "紅牆").replace(/红场/g, "紅牆");
}

export function detectLanguage(text: string, fallback: ReplyLanguage = "en"): ReplyLanguage {
  const han = text.match(/\p{Script=Han}/gu);
  if (!han || han.length === 0) {
    if (/[a-z]/i.test(text)) return "en";
    return fallback;
  }

  for (const marker of cantoneseMarkers) {
    if (text.includes(marker)) return "zh-HK";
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

/**
 * SenseVoice Small's own language id: yue, zh, en.
 * Returns null for auto, empty, or a language this guide does not speak,
 * so the caller can fall through instead of treating the page locale as the verdict.
 */
export function languageFromSenseVoiceTag(tag: string | null | undefined): ReplyLanguage | null {
  if (!tag) return null;
  const normalized = tag.toLowerCase().replace(/[<|!>]/g, "").trim();
  if (!normalized || normalized === "auto" || normalized === "nospeech") return null;
  if (normalized.includes("yue")) return "zh-HK";
  if (normalized === "zh" || normalized.startsWith("zh")) return "zh-CN";
  if (normalized.includes("en")) return "en";
  return null;
}

export function languageLabel(language: ReplyLanguage) {
  if (language === "zh-HK") return "natural Hong Kong Cantonese using Traditional Chinese characters (繁體中文/粵語)";
  if (language === "zh-CN") return "natural Mandarin using Simplified Chinese characters (简体中文)";
  return "English";
}

export function webSpeechLocale(language: ReplyLanguage) {
  if (language === "zh-HK") return "yue-Hant-HK";
  if (language === "zh-CN") return "zh-CN";
  return "en-HK";
}

export function fishVoiceId(language: ReplyLanguage): string | undefined {
  if (language === "zh-HK") return process.env.FISH_VOICE_ZH_HK?.trim() || undefined;
  if (language === "zh-CN") return process.env.FISH_VOICE_ZH_CN?.trim() || undefined;
  return process.env.FISH_VOICE_EN?.trim() || undefined;
}

/**
 * Per Fish Audio docs, regional tags zh-TW / zh-CN / en guide text normalization
 * (dates, numbers, currencies) without overriding voice accent.
 */
export function fishNormalizationLocale(language: ReplyLanguage): string {
  if (language === "zh-HK") return "zh-TW";
  if (language === "zh-CN") return "zh-CN";
  return "en";
}
