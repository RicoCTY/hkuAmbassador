import crypto from "node:crypto";
import { fishNormalizationLocale, fishVoiceId, type ReplyLanguage } from "@/lib/language";
import { spokenTextForLanguage } from "@/lib/speech/script";
import { readMemoryAudio, writeMemoryAudio } from "@/lib/speech/memory-audio";
import { rememberTtsCacheEntry } from "@/lib/speech/tts-cache-sweep";
import { getSupabaseAdmin } from "@/lib/rag/store";

const FISH_TTS_ENDPOINT = "https://api.fish.audio/v1/tts";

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
    .update(`${model}|${referenceId ?? "default"}|${input.language}|${input.format}|${FRIENDLY_DELIVERY}|script-v2|${spokenTextForLanguage(input.text, input.language).trim()}`)
    .digest("hex");
  return `${hash}.${input.format}`;
}

export async function synthesize(input: FishSpeechInput): Promise<{
  bytes: Uint8Array;
  contentType: string;
  cached: boolean;
  model: string;
}> {
  if (!isFishConfigured()) {
    throw new Error("FISH_API_KEY is not configured.");
  }

  const req = buildFishRequest(input);
  const canCache = Boolean(input.cacheKey) || input.text.length <= 280;
  const storageKey = canCache ? cachePathFor(input, req.model, fishVoiceId(input.language)) : null;
  const supabase = storageKey ? getSupabaseAdmin() : null;

  if (supabase && storageKey) {
    const remembered = readMemoryAudio(`tts:${storageKey}`);
    if (remembered) {
      void rememberTtsCacheEntry(storageKey, remembered.byteLength);
      return {
        bytes: remembered,
        contentType: req.contentType,
        cached: true,
        model: req.model,
      };
    }
    await rememberTtsCacheEntry(storageKey);
    const { data } = await supabase.storage.from("tts-cache").download(storageKey);
    if (data) {
      const bytes = new Uint8Array(await data.arrayBuffer());
      writeMemoryAudio(`tts:${storageKey}`, bytes);
      return {
        bytes,
        contentType: req.contentType,
        cached: true,
        model: req.model,
      };
    }
  }

  const response = await fetch(req.url, {
    method: "POST",
    headers: req.headers,
    body: JSON.stringify(req.body),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Fish Audio TTS failed (${response.status})${detail ? `: ${detail.slice(0, 120)}` : ""}`);
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (storageKey) writeMemoryAudio(`tts:${storageKey}`, bytes);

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
}
