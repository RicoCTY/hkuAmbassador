import { speechLocale, type ReplyLanguage } from "@/lib/language";
import type { GuideSettings } from "@/lib/settings/schema";

export type Transcript = {
  text: string;
  language: ReplyLanguage;
};

function languageFromWhisper(code: string | undefined, transcript: string, fallback: ReplyLanguage): ReplyLanguage {
  if (code === "en") return "en";
  if (code === "zh" || code === "yue") {
    const traditional = /[國學門車馬魚頁風會這來對書體廣東灣與為發後臺裡麼]/.test(transcript);
    return traditional ? "zh-HK" : fallback === "en" ? "zh-HK" : fallback;
  }
  return fallback;
}

async function transcribeAzure(audio: ArrayBuffer, hint: ReplyLanguage): Promise<Transcript> {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) throw new Error("Azure Speech is not configured.");

  const order: ReplyLanguage[] = [hint, "zh-HK", "zh-CN", "en"].filter(
    (language, index, list) => list.indexOf(language) === index,
  ) as ReplyLanguage[];

  for (const language of order) {
    const response = await fetch(
      `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${speechLocale(language)}`,
      {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": key,
          "Content-Type": "audio/wav",
          Accept: "application/json",
        },
        body: audio,
      },
    );
    if (!response.ok) continue;
    const json = (await response.json()) as { RecognitionStatus?: string; DisplayText?: string };
    if (json.RecognitionStatus === "Success" && json.DisplayText) {
      return { text: json.DisplayText, language };
    }
  }

  throw new Error("Azure Speech did not recognize the utterance.");
}

async function transcribeDeepgram(audio: ArrayBuffer, hint: ReplyLanguage): Promise<Transcript> {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new Error("Deepgram is not configured.");
  const response = await fetch("https://api.deepgram.com/v1/listen?model=nova-2&detect_language=true&smart_format=true", {
    method: "POST",
    headers: {
      Authorization: `Token ${key}`,
      "Content-Type": "audio/wav",
    },
    body: audio,
  });
  if (!response.ok) throw new Error(`Deepgram failed (${response.status}).`);
  const json = (await response.json()) as {
    results?: {
      channels?: {
        detected_language?: string;
        alternatives?: { transcript?: string }[];
      }[];
    };
  };
  const channel = json.results?.channels?.[0];
  const text = channel?.alternatives?.[0]?.transcript?.trim() ?? "";
  if (!text) throw new Error("Deepgram returned an empty transcript.");
  const detected = channel?.detected_language;
  const language: ReplyLanguage = detected === "en" ? "en" : detected === "zh-HK" || detected === "yue" ? "zh-HK" : detected === "zh" || detected === "zh-CN" ? "zh-CN" : hint;
  return { text, language };
}

async function transcribeGroq(audio: ArrayBuffer, hint: ReplyLanguage): Promise<Transcript> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error("Groq Whisper is not configured.");
  const file = new File([audio], "utterance.wav", { type: "audio/wav" });
  const body = new FormData();
  body.set("file", file);
  body.set("model", "whisper-large-v3");
  body.set("response_format", "verbose_json");
  const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body,
  });
  if (!response.ok) throw new Error(`Groq Whisper failed (${response.status}).`);
  const json = (await response.json()) as { text?: string; language?: string };
  const text = json.text?.trim() ?? "";
  if (!text) throw new Error("Groq Whisper returned an empty transcript.");
  return { text, language: languageFromWhisper(json.language, text, hint) };
}

export async function transcribe(
  audio: ArrayBuffer,
  provider: GuideSettings["sttProvider"],
  hint: ReplyLanguage,
): Promise<Transcript> {
  if (provider === "deepgram") return transcribeDeepgram(audio, hint);
  if (provider === "groq") return transcribeGroq(audio, hint);
  return transcribeAzure(audio, hint);
}
