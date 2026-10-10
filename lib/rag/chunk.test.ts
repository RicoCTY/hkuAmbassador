import { describe, expect, it } from "vitest";
import { chunkText } from "@/lib/rag/chunk";

describe("chunkText", () => {
  it("splits long blocks with overlap and keeps short notes whole", () => {
    const short = chunkText("Main Library\n\nOpen to students.");
    expect(short).toHaveLength(1);
    expect(short[0]?.content).toContain("Main Library");

    const long = "a".repeat(2000);
    const parts = chunkText(long, 800, 100);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[1]?.content.startsWith("a")).toBe(true);
    expect(parts[0]?.content.length).toBeLessThanOrEqual(800);
  });
});
