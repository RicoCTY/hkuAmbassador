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

  return {
    text: cleanText,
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
 * Lazy-loads the single-threaded sherpa-onnx SenseVoice Small WASM worker when
 * NEXT_PUBLIC_SENSEVOICE_BASE_URL is configured and OPFS/WASM are available.
 * Returns null if unavailable so the caller seamlessly falls back to Web Speech API.
 */
export async function createSenseVoiceWasm(
  onProgress?: (percent: number, stage: string) => void,
): Promise<SenseVoiceHandle | null> {
  const baseUrl = senseVoiceBaseUrl();
  if (!baseUrl || typeof Worker === "undefined") return null;

  return new Promise<SenseVoiceHandle | null>((resolve) => {
    let settled = false;
    const worker = new Worker(new URL("./sensevoice-worker.ts", import.meta.url), { type: "module" });
    const pending = new Map<
      number,
      { resolve: (value: SenseVoiceResult) => void; reject: (error: Error) => void; fallback: ReplyLanguage }
    >();
    let seq = 0;

    const failInit = () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      resolve(null);
    };

    worker.onerror = () => failInit();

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
        failInit();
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

    worker.postMessage({ type: "init", baseUrl });
  });
}
