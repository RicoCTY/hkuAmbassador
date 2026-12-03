import { describe, expect, it } from "vitest";
import { mouthFromFrame } from "@/lib/audio/lipsync-math";

describe("mouthFromFrame (AIRI-style)", () => {
  it("uses the loudest volume-scaled vowel, capped at 0.7", () => {
    const { open } = mouthFromFrame(1, { A: 1, E: 0.2, I: 0, O: 0, U: 0, S: 0 });
    expect(open).toBeCloseTo(0.7);
  });

  it("closes when volume is silent even if a weight remains", () => {
    expect(mouthFromFrame(0, { A: 1 }).open).toBe(0);
  });

  it("maps S into I instead of adding a sixth mouth shape", () => {
    const withS = mouthFromFrame(1, { A: 0, E: 0, I: 0.1, O: 0, U: 0, S: 1 });
    const onlyI = mouthFromFrame(1, { A: 0, E: 0, I: 1, O: 0, U: 0, S: 0 });
    expect(withS.open).toBeCloseTo(onlyI.open);
  });
});
