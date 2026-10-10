import { speechLocale, type ReplyLanguage } from "@/lib/language";

export type Transcript = {
  text: string;
  language: ReplyLanguage;
};

export async function transcribe(audio: ArrayBuffer, hint: ReplyLanguage): Promise<Transcript> {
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
