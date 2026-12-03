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
    expect(req.body.text).toContain("歡迎嚟到香港大學");
  });

  it("sends Traditional text for Cantonese and Simplified text for Mandarin", () => {
    process.env.FISH_API_KEY = "fish-secret";
    delete process.env.FISH_VOICE_ZH_CN;

    const cantonese = buildFishRequest({
      text: "图书馆在大学街",
      language: "zh-HK",
      format: "mp3",
    });
    const mandarin = buildFishRequest({
      text: "本部大樓在大學街啦",
      language: "zh-CN",
      format: "mp3",
    });

    expect(cantonese.body.text).toContain("圖書館在大學街");
    expect(mandarin.body.text).toContain("本部大楼在大学街了");
    expect(mandarin.body.text).not.toContain("啦");
    expect(mandarin.body.language).toBe("zh-CN");
    expect(mandarin.body.reference_id).toBe("0b09c331517d44dba6e3097ad7b5ac06");
  });
});
