import { describe, expect, it } from "vitest";
import { buildSystemPrompt, extractiveAnswer, parseMoodCue } from "@/lib/prompt";

const passage = {
  title: "HKU Libraries",
  sourceUrl: "https://lib.hku.hk/",
  content: "Music Library, 11/F, Run Run Shaw Tower.",
};

describe("prompts", () => {
  it("tells the model to stay inside the passages", () => {
    const prompt = buildSystemPrompt({ language: "en", passages: [passage] });
    expect(prompt).toContain("Answer only from the passages");
    expect(prompt).toContain("Run Run Shaw Tower");
    expect(prompt).toContain("English");
  });

  it("lets the model look at a photo and still cite the notes", () => {
    const prompt = buildSystemPrompt({ language: "en", passages: [passage], seeing: true });
    expect(prompt).toContain("Look at it");
    expect(prompt).toContain("Run Run Shaw Tower");
  });

  it("quotes the passage when no chat model is configured", () => {
    expect(extractiveAnswer("en", [passage])).toContain("Run Run Shaw Tower");
    expect(extractiveAnswer("zh-HK", [])).toContain("未有");
  });

  it("parses and strips leading mood cues", () => {
    const parsed = parseMoodCue("[mood:pointing] Head to Exit A2.");
    expect(parsed.mood).toBe("pointing");
    expect(parsed.text).toBe("Head to Exit A2.");
  });
});
