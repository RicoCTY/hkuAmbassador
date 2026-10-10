import { describe, expect, it } from "vitest";
import { detectLanguage } from "@/lib/language";

describe("detectLanguage", () => {
  it("chooses English, Cantonese, or Mandarin from the text", () => {
    expect(detectLanguage("Where is the Music Library?")).toBe("en");
    expect(detectLanguage("圖書館喺邊度")).toBe("zh-HK");
    expect(detectLanguage("图书馆在哪里")).toBe("zh-CN");
  });
});
