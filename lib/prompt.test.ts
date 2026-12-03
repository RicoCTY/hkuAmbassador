import { describe, expect, it } from "vitest";
import { buildSystemPrompt, containsInventedPlace, extractiveAnswer, parseMoodCue, stripSourceCitations } from "@/lib/prompt";

const passage = {
  title: "HKU Libraries",
  sourceUrl: "https://lib.hku.hk/",
  content: "Music Library, 11/F, Run Run Shaw Tower.",
};

describe("prompts", () => {
  it("tells the model to stay inside the passages", () => {
    const prompt = buildSystemPrompt({ language: "en", passages: [passage] });
    expect(prompt).toContain("Answer from the passages");
    expect(prompt).toContain("Run Run Shaw Tower");
    expect(prompt).toContain("Never invent or translate a building name");
    expect(prompt).toContain("English");
    expect(prompt).not.toContain("Cite the source");
  });

  it("lets the model look at a photo and still cite the notes", () => {
    const prompt = buildSystemPrompt({ language: "en", passages: [passage], seeing: true });
    expect(prompt).toContain("Look at it");
    expect(prompt).toContain("Run Run Shaw Tower");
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
