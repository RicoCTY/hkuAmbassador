import { describe, expect, it } from "vitest";
import { defaultSettings, settingsSchema } from "@/lib/settings/schema";

describe("settingsSchema", () => {
  it("accepts the campus defaults and rejects an unknown provider", () => {
    expect(settingsSchema.parse(defaultSettings).chatProvider).toBe("azure");
    expect(settingsSchema.safeParse({ ...defaultSettings, chatProvider: "openai" }).success).toBe(false);
  });
});
