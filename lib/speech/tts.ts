import { azureVoice, speechLocale, type ReplyLanguage } from "@/lib/language";

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function synthesize(input: { text: string; language: ReplyLanguage; format: "mp3" | "wav" }) {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) throw new Error("Azure Speech is not configured.");
  const voice = azureVoice(input.language);
  const ssml = `<speak version="1.0" xml:lang="${speechLocale(input.language)}"><voice name="${voice}">${escapeXml(input.text)}</voice></speak>`;
  const response = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": key,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": input.format === "wav" ? "riff-16khz-16bit-mono-pcm" : "audio-16khz-128kbitrate-mono-mp3",
      "User-Agent": "hku-ambassador",
    },
    body: ssml,
  });
  if (!response.ok) throw new Error(`Azure Speech synthesis failed (${response.status}).`);
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    contentType: input.format === "wav" ? "audio/wav" : "audio/mpeg",
  };
}
