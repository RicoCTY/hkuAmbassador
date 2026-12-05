import crypto from "node:crypto";
import { checkDailyTtsBudget } from "@/lib/cost-guard";
import { fishNormalizationLocale, fishVoiceId, type ReplyLanguage } from "@/lib/language";
import { spokenTextForLanguage } from "@/lib/speech/script";
import { readMemoryAudio, writeMemoryAudio } from "@/lib/speech/memory-audio";
import { rememberTtsCacheEntry } from "@/lib/speech/tts-cache-sweep";
import { getSupabaseAdmin } from "@/lib/rag/store";

const FISH_TTS_ENDPOINT = "https://api.fish.audio/v1/tts";
const MAX_CONCURRENT_LIVE_TTS = 12;

type SynthesizeResult = {
  bytes: Uint8Array;
  contentType: string;
  cached: boolean;
  model: string;
};

// Singleflight map: coalesces identical concurrent cache-miss TTS requests into 1 paid upstream call.
const inFlightSyntheses = new Map<string, Promise<SynthesizeResult>>();
let activeLiveTts = 0;

export function fishModelName() {
  return process.env.FISH_TTS_MODEL?.trim() || "drama-3";
}

export function isFishConfigured() {
  return Boolean(process.env.FISH_API_KEY?.trim());
}

export type FishSpeechInput = {
  text: string;
  language: ReplyLanguage;
  format: "mp3" | "wav" | "opus";
  speed?: number;
  cacheKey?: string;
};

/** Drama 3 reads this as a gentle delivery, not as words to speak. */
export const FRIENDLY_DELIVERY = "[gentle, warm, and kind, with a soft smile, never laughing]";

export function withFriendlyDelivery(text: string) {
  const spoken = text.replace(/^(?:\s*\[[^\]]+\])+\s*/, "").trim();
  return `${FRIENDLY_DELIVERY} ${spoken}`;
}

export function buildFishRequest(input: FishSpeechInput) {
  const model = fishModelName();
  const referenceId = fishVoiceId(input.language);
  const spoken = spokenTextForLanguage(input.text, input.language);
  const body: Record<string, unknown> = {
    text: withFriendlyDelivery(spoken),
    format: input.format,
    latency: "low",
    chunk_length: 100,
    language: fishNormalizationLocale(input.language),
    prosody: { speed: input.speed && input.speed !== 1 ? input.speed : 1 },
  };
  if (input.format === "mp3") body.mp3_bitrate = 64;
  if (referenceId) body.reference_id = referenceId;

  return {
    url: FISH_TTS_ENDPOINT,
    headers: {
      Authorization: `Bearer ${process.env.FISH_API_KEY?.trim() || ""}`,
      "Content-Type": "application/json",
      model,
    },
    body,
    model,
    contentType: input.format === "wav" ? "audio/wav" : input.format === "opus" ? "audio/ogg" : "audio/mpeg",
  };
}

function cachePathFor(input: FishSpeechInput, model: string, referenceId?: string) {
  const hash = crypto
    .createHash("sha256")
    .update(
      `${model}|${referenceId ?? "default"}|${input.language}|${input.format}|${FRIENDLY_DELIVERY}|script-v2|${spokenTextForLanguage(input.text, input.language).trim()}`,
    )
    .digest("hex");
  return `${hash}.${input.format}`;
}

async function runLiveSynthesis(
  req: ReturnType<typeof buildFishRequest>,
  storageKey: string | null,
): Promise<SynthesizeResult> {
  const budget = await checkDailyTtsBudget();
  if (!budget.allowed) {
    throw new Error("Daily live speech budget reached. Replies remain available as text.");
  }

  if (activeLiveTts >= MAX_CONCURRENT_LIVE_TTS) {
    throw new Error("Voice synthesis is temporarily busy. Please try again in a moment.");
  }

  activeLiveTts += 1;
  try {
    const response = await fetch(req.url, {
      method: "POST",
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Fish Audio TTS failed (${response.status})${detail ? `: ${detail.slice(0, 120)}` : ""}`);
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (storageKey) writeMemoryAudio(`tts:${storageKey}`, bytes);

    const supabase = storageKey ? getSupabaseAdmin() : null;
    if (supabase && storageKey && bytes.byteLength > 0 && bytes.byteLength < 1_500_000) {
      await rememberTtsCacheEntry(storageKey, bytes.byteLength);
      void supabase.storage
        .from("tts-cache")
        .upload(storageKey, bytes, { upsert: true, contentType: req.contentType })
        .catch(() => undefined);
    }

    return {
      bytes,
      contentType: req.contentType,
      cached: false,
      model: req.model,
    };
  } finally {
    activeLiveTts = Math.max(0, activeLiveTts - 1);
  }
}

export async function synthesize(input: FishSpeechInput): Promise<SynthesizeResult> {
  if (!isFishConfigured()) {
    throw new Error("FISH_API_KEY is not configured.");
  }

  const req = buildFishRequest(input);
  const canCache = Boolean(input.cacheKey) || input.text.length <= 320;
  const storageKey = canCache ? cachePathFor(input, req.model, fishVoiceId(input.language)) : null;
  const supabase = storageKey ? getSupabaseAdmin() : null;

  // 1. Hot in-memory LRU cache ($0, <1ms)
  if (storageKey) {
    const remembered = readMemoryAudio(`tts:${storageKey}`);
    if (remembered) {
      if (supabase) void rememberTtsCacheEntry(storageKey, remembered.byteLength);
      return {
        bytes: remembered,
        contentType: req.contentType,
        cached: true,
        model: req.model,
      };
    }
  }

  // 2. Supabase Storage cache ($0)
  if (supabase && storageKey) {
    const { data } = await supabase.storage.from("tts-cache").download(storageKey);
    if (data) {
      const bytes = new Uint8Array(await data.arrayBuffer());
      writeMemoryAudio(`tts:${storageKey}`, bytes);
      void rememberTtsCacheEntry(storageKey, bytes.byteLength);
      return {
        bytes,
        contentType: req.contentType,
        cached: true,
        model: req.model,
      };
    }
  }

  // 3. Singleflight coalescing: share 1 live Fish Audio request across concurrent identical callers
  const flightKey = storageKey ?? cachePathFor(input, req.model, fishVoiceId(input.language));
  const existingFlight = inFlightSyntheses.get(flightKey);
  if (existingFlight) {
    const result = await existingFlight;
    return { ...result, cached: true };
  }

  const promise = runLiveSynthesis(req, storageKey).finally(() => {
    inFlightSyntheses.delete(flightKey);
  });
  inFlightSyntheses.set(flightKey, promise);
  return promise;
}
