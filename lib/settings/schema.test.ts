import { describe, expect, it } from "vitest";
import { defaultSettings, settingsSchema } from "@/lib/settings/schema";

describe("settingsSchema", () => {
  it("keeps visitor settings to appearance only", () => {
    expect(settingsSchema.parse(defaultSettings).hue).toBe(152);
    expect(settingsSchema.safeParse({ hue: 200 }).success).toBe(true);
    expect(settingsSchema.safeParse({ hue: 400 }).success).toBe(false);
  });
});
