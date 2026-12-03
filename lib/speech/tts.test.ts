import { afterEach, describe, expect, it } from "vitest";
import { buildFishRequest, fishModelName, isFishConfigured } from "@/lib/speech/tts";

const keys = ["FISH_API_KEY", "FISH_TTS_MODEL", "FISH_VOICE_EN", "FISH_VOICE_ZH_HK", "FISH_VOICE_ZH_CN"] as const;

describe("Fish Audio TTS", () => {
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

  afterEach(() => {
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("defaults to drama-3 and detects missing API key", () => {
    delete process.env.FISH_API_KEY;
    delete process.env.FISH_TTS_MODEL;
    expect(isFishConfigured()).toBe(false);
    expect(fishModelName()).toBe("drama-3");
  });

  it("builds a Fish Audio request with drama-3 header and per-language voice id", () => {
    process.env.FISH_API_KEY = "fish-secret";
    process.env.FISH_TTS_MODEL = "drama-3";
    process.env.FISH_VOICE_ZH_HK = "voice-hk-123";

    const req = buildFishRequest({
      text: "歡迎嚟到香港大學！",
      language: "zh-HK",
      format: "mp3",
    });

    expect(req.url).toBe("https://api.fish.audio/v1/tts");
    expect(req.headers.model).toBe("drama-3");
    expect(req.headers.Authorization).toBe("Bearer fish-secret");
    expect(req.body.reference_id).toBe("voice-hk-123");
    expect(req.body.text).toBe("[gentle, warm, and kind, with a soft smile, never laughing] 歡迎嚟到香港大學！");
    expect(req.body.prosody).toEqual({ speed: 1 });
    expect(req.body.mp3_bitrate).toBe(64);
    expect(req.body.latency).toBe("low");
    expect(req.body.chunk_length).toBe(100);
    expect(req.body.language).toBe("zh-TW");
  });
});
