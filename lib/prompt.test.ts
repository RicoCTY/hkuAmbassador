import { describe, expect, it } from "vitest";
import {
  buildSystemPrompt,
  containsInventedPlace,
  extractiveAnswer,
  parseMoodCue,
  replyWithoutInventedPlaces,
  stripSourceCitations,
} from "@/lib/prompt";

const passage = {
  title: "HKU Libraries",
  sourceUrl: "https://lib.hku.hk/",
  content: "Music Library, 11/F, Run Run Shaw Tower.",
};

describe("prompts", () => {
  it("tells the model to stay inside the passages", () => {
    const prompt = buildSystemPrompt({ language: "en", passages: [passage] });
    expect(prompt).toContain("Answer from the passages");
    expect(prompt).toContain("HKU Libraries");
    expect(prompt).toContain("Run Run Shaw Tower");
    expect(prompt).toContain("short follow-up");
    expect(prompt).toContain("Never invent or translate a building name");
    expect(prompt).toContain("open the button below");
    expect(prompt).toContain("do not ask the visitor which building");
    expect(prompt).toContain("English");
    expect(prompt).not.toContain("Cite the source");
    expect(prompt).not.toContain("photo");
  });

  it("quotes the passage when no chat model is configured", () => {
    expect(extractiveAnswer("en", [passage])).toContain("Run Run Shaw Tower");
    expect(extractiveAnswer("en", [passage])).not.toMatch(/Source|來源/);
    expect(extractiveAnswer("zh-HK", [])).toContain("未有");
  });

  it("rejects a building name that is not on campus", () => {
    expect(containsInventedPlace("你可以去潤鱗樓呀。")).toBe(true);
    expect(containsInventedPlace("去總圖書館就行 A2 出口。")).toBe(false);
    expect(containsInventedPlace("的士可以到鈕魯詩樓。")).toBe(false);
    expect(containsInventedPlace("可以去許士芬地質博物館。")).toBe(false);
    expect(containsInventedPlace("去黃克競平台影相。")).toBe(true);
    expect(containsInventedPlace("由馮平山樓地下入。")).toBe(false);
    expect(containsInventedPlace("肚餓可以去飯堂或者香江冰室食嘢。")).toBe(false);
    expect(containsInventedPlace("校園入面有唔少食堂同博物館。")).toBe(false);
  });

  it("drops only the sentence that invents a building", () => {
    expect(replyWithoutInventedPlaces("去總圖書館就行 A2 出口。你可以去潤鱗樓呀。", "zh-HK")).toBe(
      "去總圖書館就行 A2 出口。",
    );
    expect(replyWithoutInventedPlaces("你可以去潤鱗樓呀。", "zh-HK")).toContain("未有確實名稱");
  });

  it("removes source lines before the reply is spoken", () => {
    expect(stripSourceCitations("本部大樓喺大學街。（來源：About HKU）")).toBe("本部大樓喺大學街。");
  });

  it("parses and strips leading mood cues", () => {
    const parsed = parseMoodCue("[mood:pointing] Head to Exit A2.");
    expect(parsed.mood).toBe("pointing");
    expect(parsed.text).toBe("Head to Exit A2.");
  });
});
