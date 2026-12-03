import { describe, expect, it } from "vitest";
import { extractSpeakableSentences } from "@/lib/audio/speech-queue";
import { createWebRtcVad } from "@/lib/audio/webrtc-vad";
import { readBundledFaqs } from "@/lib/rag/corpus";
import { matchFaqClient } from "@/lib/rag/keyword";
import { linkInsteadOfGuess } from "@/lib/guide-links";
import { isFollowUp, retrievalTextFor, routeQuery } from "@/lib/router";

describe("Tier 0 client BM25 FAQ matcher", () => {
  const faqs = readBundledFaqs();

  it("matches Cantonese, Mandarin, and English common campus queries instantly", () => {
    expect(matchFaqClient("Where is the Music Library?", faqs)?.faq.slug).toBe("music-library");
    expect(matchFaqClient("百周年校園喺邊度？", faqs)?.faq.slug).toBe("centennial-campus");
    expect(matchFaqClient("香港大学地铁站哪个出口", faqs)?.faq.slug).toBe("mtr-hku-station");
    expect(matchFaqClient("點樣去圖書館", faqs)?.faq.slug).toBe("main-library-hours");
    expect(matchFaqClient("how do I get to the library", faqs)?.faq.slug).toBe("main-library-hours");
    expect(matchFaqClient("點樣去港大", faqs)?.faq.slug).toBe("mtr-hku-station");
    expect(matchFaqClient("點樣預約參觀HKU", faqs)?.faq.slug).toBe("book-campus-visit");
    expect(matchFaqClient("咁我要點樣預約呀", faqs)?.faq.slug).toBe("book-campus-visit");
    expect(matchFaqClient("怎么预约呀", faqs)?.faq.slug).toBe("book-campus-visit");
    expect(matchFaqClient("how do I book", faqs)?.faq.slug).toBe("book-campus-visit");
    expect(matchFaqClient("怎么预约参观港大", faqs)?.faq.slug).toBe("book-campus-visit");
    expect(matchFaqClient("How do I book a visit to HKU?", faqs)?.faq.slug).toBe("book-campus-visit");
    expect(matchFaqClient("邊個出口", faqs)?.faq.slug).toBe("mtr-hku-station");
    expect(matchFaqClient("點樣去百周年校園", faqs)?.faq.slug).toBe("centennial-campus");
    expect(matchFaqClient("百周年點樣去", faqs)?.faq.slug).toBe("centennial-campus");
    expect(matchFaqClient("點去百周年", faqs)?.faq.slug).toBe("centennial-campus");
    expect(matchFaqClient("百周年喺邊度", faqs)?.faq.slug).toBe("centennial-campus");
    expect(matchFaqClient("紅牆喺邊度", faqs)?.faq.slug).toBe("centennial-campus");
    expect(matchFaqClient("紅場喺邊度", faqs)?.faq.slug).toBe("centennial-campus");
    expect(matchFaqClient("本部喺邊度", faqs)?.faq.slug).toBe("main-building");
    expect(matchFaqClient("怎么去本部大楼", faqs)?.faq.slug).toBe("main-building");
    expect(matchFaqClient("點樣去音樂圖書館", faqs)?.faq.slug).toBe("music-library");
    expect(matchFaqClient("文學院喺邊", faqs)?.faq.slug).toBe("faculty-arts");
    expect(matchFaqClient("點樣申請入學", faqs)?.faq.slug).toBe("admissions-overview");
    expect(matchFaqClient("你可以介紹啲地方俾我行吓？", faqs)?.faq.slug).toBe("places-to-walk");
    expect(matchFaqClient("what to see on campus", faqs)?.faq.slug).toBe("places-to-walk");
    expect(matchFaqClient("港大喺邊度", faqs)?.faq.slug).toBe("where-is-hku");
    expect(matchFaqClient("Where is HKU?", faqs)?.faq.slug).toBe("where-is-hku");
    expect(matchFaqClient("港大係一間咩大學", faqs)?.faq.slug).toBe("what-kind-of-university");
    expect(matchFaqClient("港大是一所什么大学", faqs)?.faq.slug).toBe("what-kind-of-university");
    expect(matchFaqClient("What kind of university is HKU?", faqs)?.faq.slug).toBe("what-kind-of-university");
    expect(matchFaqClient("港大幾時創校", faqs)?.faq.slug).toBe("hku-founded");
    expect(matchFaqClient("美術博物館幾點開", faqs)?.faq.slug).toBe("umag");
    expect(matchFaqClient("港大有幾多個校園", faqs)?.faq.slug).toBe("hku-campuses");
    expect(matchFaqClient("點樣去 CYM Canteen", faqs)?.faq.slug).toBe("cym-canteen");
    expect(matchFaqClient("how do I get to cym canteen", faqs)?.faq.slug).toBe("cym-canteen");
    expect(matchFaqClient("cym cantense 點去", faqs)?.faq.slug).toBe("cym-canteen");
    expect(matchFaqClient("點樣去譚仔", faqs)?.faq.slug).toBe("jockey-club-tower-food");
    expect(matchFaqClient("香江冰室點去", faqs)?.faq.slug).toBe("cym-canteen");
    expect(matchFaqClient("點樣去聚英臺", faqs)?.faq.slug).toBe("fong-shu-chuen-food");
    expect(matchFaqClient("where is starbucks", faqs)?.faq.slug).toBe("which-starbucks");
    expect(matchFaqClient("邊度食飯", faqs)?.faq.slug).toBe("campus-eateries");
    expect(matchFaqClient("港大入面有啲咩餐廳可以食", faqs)?.faq.slug).toBe("campus-eateries");
    expect(matchFaqClient("How can I get to the centennial campus?", faqs)?.faq.slug).toBe("centennial-campus");
    expect(matchFaqClient("百周年校园怎么走", faqs)?.faq.slug).toBe("centennial-campus");
    expect(matchFaqClient("港大有什么餐厅可以吃", faqs)?.faq.slug).toBe("campus-eateries");
    expect(matchFaqClient("What restaurants can I eat at HKU?", faqs)?.faq.slug).toBe("campus-eateries");
    expect(matchFaqClient("文学院在哪里", faqs)?.faq.slug).toBe("faculty-arts");
    expect(matchFaqClient("What is the faculty of law?", faqs)?.faq.slug).toBe("faculty-law");
    expect(linkInsteadOfGuess("港大入面有啲咩餐廳可以食")).toBe(false);
    expect(linkInsteadOfGuess("點樣去譚仔")).toBe(true);
    // Simplified-script Cantonese output from SenseVoice Small must match identically
    expect(matchFaqClient("点样去谭仔", faqs)?.faq.slug).toBe("jockey-club-tower-food");
    expect(matchFaqClient("红墙喺边度", faqs)?.faq.slug).toBe("centennial-campus");
    expect(matchFaqClient("港大入面有啲咩餐厅可以食", faqs)?.faq.slug).toBe("campus-eateries");
    expect(matchFaqClient("点样去聚英台", faqs)?.faq.slug).toBe("fong-shu-chuen-food");
    expect(matchFaqClient("美术博物馆几点开", faqs)?.faq.slug).toBe("umag");
    expect(linkInsteadOfGuess("我好肚饿可唔可以推荐啲餐厅")).toBe(false);
  });

  it("returns null for complex or unrelated queries so they route to LLM + RAG", () => {
    expect(matchFaqClient("Can you compare the exchange opportunities for computer science and fintech?", faqs)).toBeNull();
    expect(matchFaqClient("餐廳幾點開", faqs)).toBeNull();
    expect(matchFaqClient("牙醫圖書館喺邊", faqs)).toBeNull();
    expect(matchFaqClient("博物館開放時間", faqs)).toBeNull();
  });
});

describe("Tier 1/2 routeQuery", () => {
  it("routes bundled FAQ queries to db_faq without calling LLM", async () => {
    const decision = await routeQuery({
      query: "How do I get to the Main Building?",
      language: "en",
    });
    expect(decision.tier).toBe("db_faq");
    if (decision.tier === "db_faq") {
      expect(decision.slug).toBe("main-building");
      expect(decision.links.length).toBeGreaterThan(0);
    }
  });

  it("keeps a short follow-up on the previous place instead of a canned FAQ", async () => {
    expect(isFollowUp("幾點開")).toBe(true);
    expect(isFollowUp("點樣去")).toBe(true);
    expect(isFollowUp("點樣去百周年")).toBe(false);
    expect(isFollowUp("總圖書館幾點開")).toBe(false);
    expect(isFollowUp("嗰度有冇飯堂")).toBe(true);
    expect(retrievalTextFor("幾點開", "紅牆喺邊度")).toContain("紅牆");

    const decision = await routeQuery({
      query: "幾點開",
      priorQuery: "紅牆喺邊度",
      language: "zh-HK",
    });
    expect(decision.tier).toBe("llm_rag");
    if (decision.tier === "llm_rag") expect(decision.retrievalText).toContain("紅牆喺邊度");
  });
});

describe("voice pipeline helpers", () => {
  it("splits streaming text into speakable sentences", () => {
    const { sentences, remainder } = extractSpeakableSentences("歡迎嚟到港大！去總圖書館行 A2 出口。", false);
    expect(sentences).toEqual(["歡迎嚟到港大！", "去總圖書館行 A2 出口。"]);
    expect(remainder).toBe("");
  });

  it("rejects silence and detects speech-like frames in WebRTC VAD", () => {
    const vad = createWebRtcVad(2);
    const silence = new Float32Array(320);
    expect(vad.isSpeech(silence)).toBe(false);

    // 400Hz speech-band sine wave at 16kHz
    const tone = new Float32Array(320);
    for (let i = 0; i < tone.length; i += 1) {
      tone[i] = 0.25 * Math.sin((2 * Math.PI * 400 * i) / 16000);
    }
    vad.isSpeech(tone); // warmup frame
    expect(vad.isSpeech(tone)).toBe(true);

    // Softer continuation syllable after loud speech should still stay voiced instead of cutting off mid-sentence
    const softer = new Float32Array(320);
    for (let i = 0; i < softer.length; i += 1) {
      softer[i] = 0.03 * Math.sin((2 * Math.PI * 350 * i) / 16000);
    }
    expect(vad.isSpeech(softer)).toBe(true);
  });
});
