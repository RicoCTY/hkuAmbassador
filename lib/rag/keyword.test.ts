import { describe, expect, it } from "vitest";
import { keywordRetrieve } from "@/lib/rag/keyword";
import { bundledPassages } from "@/lib/rag/retrieve";

describe("keywordRetrieve", () => {
  it("ranks the library note above unrelated campus notes", () => {
    const matches = keywordRetrieve("Where is the Music Library?", [
      { title: "About HKU", sourceUrl: "https://www.hku.hk/about/", content: "The University of Hong Kong is research-led." },
      { title: "HKU Libraries", sourceUrl: "https://lib.hku.hk/", content: "Music Library, 11/F, Run Run Shaw Tower." },
    ]);
    expect(matches[0]?.title).toBe("HKU Libraries");
  });

  it("retrieves English campus notes for Cantonese and Mandarin conversational queries", () => {
    const pool = bundledPassages();

    const hungry = keywordRetrieve("我好肚餓可唔可以推薦啲餐廳？", pool, 6);
    expect(hungry.some((p) => p.title === "Campus eateries")).toBe(true);
    expect(hungry[0]?.title).toBe("Campus eateries");

    const nearbyFood = keywordRetrieve("所以附近有啲咩食啊？", pool, 6);
    expect(nearbyFood[0]?.title).toBe("Campus eateries");

    const coffee = keywordRetrieve("想搵地方飲杯咖啡", pool, 4);
    expect(coffee.some((p) => p.title === "Campus eateries")).toBe(true);

    const study = keywordRetrieve("港大邊度可以溫書自修？", pool, 4);
    expect(study.some((p) => p.title === "HKU Libraries" || p.title === "Chi Wah Learning Commons")).toBe(true);

    const museums = keywordRetrieve("下雨天校内有什么博物馆可以参观？", pool, 4);
    expect(museums.some((p) => p.title === "HKU museums" || p.title === "University Museum and Art Gallery")).toBe(true);
  });
});
