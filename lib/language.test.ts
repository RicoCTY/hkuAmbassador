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

  it("uses SenseVoice's language id instead of the page locale", () => {
    expect(parseSenseVoiceOutput("图书馆在哪里", "zh-CN", { lang: "yue" }).language).toBe("zh-HK");
    expect(parseSenseVoiceOutput("你喺边度", "zh-HK", { lang: "zh" }).language).toBe("zh-CN");
    expect(parseSenseVoiceOutput("Where is the library?", "zh-HK", { lang: "en" }).language).toBe("en");
    expect(parseSenseVoiceOutput("<|zh|><|NEUTRAL|><|Speech|><|withitn|>总图书馆几点开", "zh-HK").language).toBe("zh-CN");
    expect(parseSenseVoiceOutput("Where is the library?", "zh-HK", { lang: "en", emotion: "HAPPY" })).toMatchObject({
      language: "en",
      emotion: "happy",
      text: "Where is the library?",
    });
    expect(parseSenseVoiceOutput("我好肚饿可唔可以推荐啲餐厅", "zh-HK", { lang: "yue" })).toMatchObject({
      language: "zh-HK",
      text: "我好肚餓可唔可以推薦啲餐廳",
    });
  });
});
