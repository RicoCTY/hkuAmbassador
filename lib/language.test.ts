import { describe, expect, it } from "vitest";
import { detectLanguage } from "@/lib/language";
import { parseSenseVoiceOutput } from "@/lib/speech/sensevoice";

describe("detectLanguage", () => {
  it("chooses English, Cantonese (zh-HK), or Mandarin (zh-CN) from the text", () => {
    expect(detectLanguage("Where is the Music Library?")).toBe("en");
    expect(detectLanguage("圖書館喺邊度")).toBe("zh-HK");
    expect(detectLanguage("點樣去百周年校園？")).toBe("zh-HK");
    expect(detectLanguage("图书馆在哪里")).toBe("zh-CN");
    expect(detectLanguage("怎么去百周年校园")).toBe("zh-CN");
  });
});

describe("parseSenseVoiceOutput", () => {
  it("extracts language tag, emotion tag, and clean text", () => {
    const parsed = parseSenseVoiceOutput("<|yue|><|HAPPY|><|Speech|><|withitn|>總圖書館幾點開", "en");
    expect(parsed.language).toBe("zh-HK");
    expect(parsed.emotion).toBe("happy");
    expect(parsed.text).toBe("總圖書館幾點開");
  });
});
