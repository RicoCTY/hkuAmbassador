import { describe, expect, it } from "vitest";
import { keywordRetrieve } from "@/lib/rag/keyword";

describe("keywordRetrieve", () => {
  it("ranks the library note above unrelated campus notes", () => {
    const matches = keywordRetrieve("Where is the Music Library?", [
      { title: "About HKU", sourceUrl: "https://www.hku.hk/about/", content: "The University of Hong Kong is research-led." },
      { title: "HKU Libraries", sourceUrl: "https://lib.hku.hk/", content: "Music Library, 11/F, Run Run Shaw Tower." },
    ]);
    expect(matches[0]?.title).toBe("HKU Libraries");
  });
});
