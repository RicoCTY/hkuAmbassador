import { describe, expect, it } from "vitest";
import { selectTtsCacheDeletions, startOfTodayHongKong } from "@/lib/speech/tts-cache";

const now = new Date("2026-12-03T16:05:00.000Z");

describe("tts cache cleanup", () => {
  it("uses Hong Kong midnight as the day boundary", () => {
    expect(startOfTodayHongKong(now).toISOString()).toBe("2026-12-03T16:00:00.000Z");
  });

  it("removes yesterday's idle clips and keeps a clip that was just used", () => {
    const deleted = selectTtsCacheDeletions(
      [
        { storage_key: "yesterday.mp3", created_at: "2026-12-02T10:00:00.000Z", last_used_at: "2026-12-02T10:00:00.000Z" },
        { storage_key: "playing.mp3", created_at: "2026-12-02T10:00:00.000Z", last_used_at: "2026-12-03T16:04:00.000Z" },
        { storage_key: "today.mp3", created_at: "2026-12-03T16:01:00.000Z", last_used_at: "2026-12-03T16:01:00.000Z" },
      ],
      { now, cap: 500, graceMs: 15 * 60 * 1000 },
    );
    expect(deleted).toEqual(["yesterday.mp3"]);
  });

  it("drops the oldest idle clips once more than 500 remain", () => {
    const later = new Date("2026-12-04T04:00:00.000Z");
    const entries = Array.from({ length: 502 }, (_, index) => ({
      storage_key: `clip-${index}.mp3`,
      created_at: "2026-12-03T17:00:00.000Z",
      last_used_at: new Date(Date.parse("2026-12-03T17:00:00.000Z") + index * 1000).toISOString(),
    }));
    entries[501] = {
      storage_key: "clip-501.mp3",
      created_at: "2026-12-03T17:00:00.000Z",
      last_used_at: "2026-12-04T03:50:00.000Z",
    };
    const deleted = selectTtsCacheDeletions(entries, { now: later, cap: 500, graceMs: 15 * 60 * 1000 });
    expect(deleted).toEqual(["clip-0.mp3", "clip-1.mp3"]);
    expect(deleted).not.toContain("clip-501.mp3");
  });
});
