import { cantoneseToTraditional } from "@/lib/chinese-script";
import { detectLanguage, languageFromSenseVoiceTag, type ReplyLanguage } from "@/lib/language";

export type SenseVoiceResult = {
  text: string;
  language: ReplyLanguage;
  emotion: string | null;
};

/**
 * Parses SenseVoice Small output into clean text and the language the model heard.
 * The page locale is not used when the model returns yue, zh, or en.
 */
export function parseSenseVoiceOutput(
  raw: string,
  fallback: ReplyLanguage,
  model?: { lang?: string | null; emotion?: string | null },
): SenseVoiceResult {
  const tags = [...raw.matchAll(/<\|([^|>]+)\|>/g)].map((match) => match[1]);
  const cleanText = raw.replace(/<\|[^|>]+?\|>/g, "").trim();

  const langTag = tags.find((tag) => /^(zh|yue|en|ja|ko)$/i.test(tag));
  const emotionTag = tags.find((tag) => /^(HAPPY|SAD|ANGRY|NEUTRAL|FEARFUL|DISGUSTED|SURPRISED)$/i.test(tag));

  const language =
    languageFromSenseVoiceTag(model?.lang) ?? languageFromSenseVoiceTag(langTag) ?? detectLanguage(cleanText, fallback);

  const modelEmotion = model?.emotion?.replace(/[<|!>]/g, "").trim().toLowerCase();
  // SenseVoice Small's token vocabulary is Simplified Chinese even when recognizing Cantonese (yue).
  // Convert Cantonese transcripts back to HK Traditional Chinese for display and consistent prompting.
  const text = language === "zh-HK" ? cantoneseToTraditional(cleanText) : cleanText;

  return {
    text,
    language,
    emotion: modelEmotion || (emotionTag ? emotionTag.toLowerCase() : null),
  };
}

export function senseVoiceBaseUrl(): string | null {
  const url = process.env.NEXT_PUBLIC_SENSEVOICE_BASE_URL?.trim();
  return url ? url.replace(/\/$/, "") : null;
}

export type SenseVoiceHandle = {
  mode: "wasm" | "webspeech";
  transcribe: (pcm16k: Float32Array, fallback?: ReplyLanguage) => Promise<SenseVoiceResult>;
  dispose: () => void;
};

/**
 * Loads SenseVoice in the browser. The runtime is served with the site and the
 * model chunks come from the manifest. A custom base URL is not required.
 * Returns null when the runtime cannot start, so the caller can use Web Speech.
 */
export async function createSenseVoiceWasm(
  onProgress?: (percent: number, stage: string) => void,
): Promise<SenseVoiceHandle> {
  if (typeof Worker === "undefined") {
    throw new Error("Web Workers are not supported in this browser.");
  }

  return new Promise<SenseVoiceHandle>((resolve, reject) => {
    let settled = false;
    const worker = new Worker("/sensevoice/worker.js");
    const pending = new Map<
      number,
      { resolve: (value: SenseVoiceResult) => void; reject: (error: Error) => void; fallback: ReplyLanguage }
    >();
    let seq = 0;

    const failInit = (reason?: string) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      reject(new Error(reason || "SenseVoice model failed to initialize."));
    };

    worker.onerror = (event) => failInit(event.message || "SenseVoice worker failed to load.");

    worker.onmessage = (event: MessageEvent<{ type: string; id?: number; percent?: number; stage?: string; text?: string; lang?: string; emotion?: string; error?: string }>) => {
      const msg = event.data;
      if (msg.type === "progress") {
        onProgress?.(msg.percent ?? 0, msg.stage ?? "loading");
        return;
      }
      if (msg.type === "ready" && !settled) {
        settled = true;
        resolve({
          mode: "wasm",
          transcribe(pcm16k, fallback = "en") {
            return new Promise<SenseVoiceResult>((res, rej) => {
              const id = ++seq;
              pending.set(id, { resolve: res, reject: rej, fallback });
              const copy = new Float32Array(pcm16k);
              worker.postMessage({ type: "transcribe", id, samples: copy }, [copy.buffer]);
            });
          },
          dispose() {
            worker.terminate();
          },
        });
        return;
      }
      if (msg.type === "init-error") {
        failInit(msg.error);
        return;
      }
      if (msg.type === "result" && msg.id !== undefined) {
        const task = pending.get(msg.id);
        if (!task) return;
        pending.delete(msg.id);
        if (msg.error) task.reject(new Error(msg.error));
        else task.resolve(parseSenseVoiceOutput(msg.text ?? "", task.fallback, { lang: msg.lang, emotion: msg.emotion }));
      }
    };

    worker.postMessage({ type: "init" });
  });
}
