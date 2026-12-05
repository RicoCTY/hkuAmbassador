import type { Profile } from "wlipsync";
import { createLive2DLipSync } from "@/lib/audio/lipsync";
import profileJson from "@/lib/audio/wlipsync-profile.json";
import type { ReplyLanguage } from "@/lib/language";
import { stripSourceCitations } from "@/lib/prompt";
import { faqAudioUrl } from "@/lib/speech/faq-audio";

const profile = profileJson as Profile;
const lipSyncOptions = { mouthUpdateIntervalMs: 50, mouthLerpWindowMs: 50 } as const;

/**
 * Splits streaming text into complete speakable sentences while returning any trailing fragment.
 */
export function extractSpeakableSentences(buffer: string, flush = false): { sentences: string[]; remainder: string } {
  const sentences: string[] = [];
  let cursor = 0;
  const matcher = /[。！？!?\n]+|(?<=\S)\.(?:\s+|$)|[，、；,;]/g;
  let match: RegExpExecArray | null;

  while ((match = matcher.exec(buffer)) !== null) {
    const end = match.index + match[0].length;
    const candidate = buffer.slice(cursor, end).trim();
    const isComma = /^[，、；,;]+$/.test(match[0]);
    // Only split on commas when the clause is long enough; keeps TTS call count low under concurrency.
    if (candidate.length >= (isComma ? 36 : 4)) {
      sentences.push(candidate);
      cursor = end;
    }
  }

  const remainder = buffer.slice(cursor);
  if (flush && remainder.trim().length > 0) {
    sentences.push(remainder.trim());
    return { sentences, remainder: "" };
  }
  return { sentences, remainder };
}

export type SpeechQueueCallbacks = {
  onStart: () => void;
  onMouth: (open: number, form: number) => void;
  onFinish: () => void;
};

/**
 * Pipelines sentence-level TTS fetches while playing decoded audio in strict order,
 * driving wlipsync (or RMS AnalyserNode fallback on older mobile Safari).
 */
export function createSpeechQueue(language: ReplyLanguage, callbacks: SpeechQueueCallbacks) {
  let cancelled = false;
  let started = false;
  let activeStop: (() => void) | null = null;
  const queue: Promise<ArrayBuffer | null>[] = [];
  let draining: Promise<void> | null = null;
  let audioContext: AudioContext | null = null;

  async function ensureContext() {
    if (!audioContext || audioContext.state === "closed") {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioContext = new Ctx();
    }
    if (audioContext.state === "suspended") {
      await audioContext.resume();
    }
    return audioContext;
  }

  async function playBuffer(bytes: ArrayBuffer) {
    if (cancelled) return;
    const context = await ensureContext();
    const buffer = await context.decodeAudioData(bytes.slice(0));
    if (cancelled) return;

    const source = context.createBufferSource();
    source.buffer = buffer;

    let sampleMouth: () => { open: number; form: number };
    let cleanupNode: () => void = () => undefined;

    try {
      const lipSync = await createLive2DLipSync(context, profile, lipSyncOptions);
      const tap = context.createGain();
      tap.gain.value = 1;
      source.connect(tap);
      lipSync.connectSource(tap);
      sampleMouth = () => lipSync.sample();
      cleanupNode = () => {
        try {
          lipSync.node.disconnect();
        } catch {
          // Already disconnected.
        }
      };
    } catch {
      // Mobile Safari / restricted AudioWorklet fallback: real-time RMS amplitude
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      const data = new Uint8Array(analyser.fftSize);
      source.connect(analyser);
      sampleMouth = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        return { open: Math.min(1, rms * 3.4), form: 0.2 };
      };
      cleanupNode = () => {
        try {
          analyser.disconnect();
        } catch {
          // Already disconnected.
        }
      };
    }

    source.connect(context.destination);

    if (!started) {
      started = true;
      callbacks.onStart();
    }

    let frame = 0;
    let running = true;
    const tick = () => {
      if (!running || cancelled) return;
      const mouth = sampleMouth();
      callbacks.onMouth(mouth.open, mouth.form);
      frame = requestAnimationFrame(tick);
    };

    await new Promise<void>((resolve) => {
      const finish = () => {
        if (!running) return;
        running = false;
        cancelAnimationFrame(frame);
        try {
          source.stop();
        } catch {
          // Already stopped.
        }
        cleanupNode();
        activeStop = null;
        resolve();
      };
      activeStop = finish;
      source.onended = finish;
      source.start();
      frame = requestAnimationFrame(tick);
    });
  }

  async function drain() {
    while (queue.length > 0 && !cancelled) {
      const next = queue.shift();
      if (!next) continue;
      const audio = await next;
      if (audio && !cancelled) {
        await playBuffer(audio);
      }
    }
    draining = null;
  }

  function enqueue(sentence: string, cacheKey?: string) {
    if (cancelled) return;
    const cleaned = stripSourceCitations(
      sentence
        .replace(/\[mood:[^\]]+\]/gi, "")
        .replace(/[*_`#]/g, ""),
    ).slice(0, 280);
    if (!cleaned) return;

    const audioPromise = fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: cleaned, language, format: "mp3", cacheKey }),
    })
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);

    queue.push(audioPromise);
    draining ??= drain();
  }

  function enqueuePreset(slug: string, fallbackText: string, version?: string | null) {
    if (cancelled) return;
    const audioPromise = fetch(faqAudioUrl(slug, language, version), { cache: "no-store" })
      .then(async (response) => {
        if (response.ok) return response.arrayBuffer();
        const cleaned = stripSourceCitations(fallbackText).slice(0, 600);
        if (!cleaned) return null;
        const live = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: cleaned, language, format: "mp3" }),
        });
        return live.ok ? live.arrayBuffer() : null;
      })
      .catch(() => null);
    queue.push(audioPromise);
    draining ??= drain();
  }

  function enqueueReply(text: string, cachePrefix?: string) {
    const { sentences } = extractSpeakableSentences(stripSourceCitations(text), true);
    const parts = sentences.length > 0 ? sentences : [text];
    parts.forEach((part, index) => enqueue(part, cachePrefix ? `${cachePrefix}:${index}` : undefined));
  }

  async function waitUntilDone() {
    if (draining) await draining;
    callbacks.onMouth(0, 0);
    callbacks.onFinish();
    if (audioContext && audioContext.state !== "closed") {
      await audioContext.close().catch(() => undefined);
    }
  }

  function stop() {
    cancelled = true;
    queue.length = 0;
    activeStop?.();
    callbacks.onMouth(0, 0);
    callbacks.onFinish();
    if (audioContext && audioContext.state !== "closed") {
      void audioContext.close().catch(() => undefined);
    }
  }

  return { enqueue, enqueueReply, enqueuePreset, waitUntilDone, stop };
}
