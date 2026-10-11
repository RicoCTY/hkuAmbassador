import { afterEach, describe, expect, it } from "vitest";
import { speechProvider } from "@/lib/speech/tts";

const keys = ["SPEECH_PROVIDER", "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"] as const;

describe("speechProvider", () => {
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

  afterEach(() => {
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("defaults to edge when Azure Speech is missing", () => {
    delete process.env.SPEECH_PROVIDER;
    delete process.env.AZURE_SPEECH_KEY;
    delete process.env.AZURE_SPEECH_REGION;
    expect(speechProvider()).toBe("edge");
  });

  it("uses azure when keys are present and provider is unset", () => {
    delete process.env.SPEECH_PROVIDER;
    process.env.AZURE_SPEECH_KEY = "test-key";
    process.env.AZURE_SPEECH_REGION = "eastasia";
    expect(speechProvider()).toBe("azure");
  });

  it("honors an explicit SPEECH_PROVIDER", () => {
    process.env.SPEECH_PROVIDER = "edge";
    process.env.AZURE_SPEECH_KEY = "test-key";
    process.env.AZURE_SPEECH_REGION = "eastasia";
    expect(speechProvider()).toBe("edge");
  });
});
