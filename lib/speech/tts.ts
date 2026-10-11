import { EdgeTTS } from "edge-tts-universal";
import { azureVoice, edgeVoice, speechLocale, type ReplyLanguage } from "@/lib/language";

export type SpeechProvider = "azure" | "edge";

export function speechProvider(): SpeechProvider {
  const configured = process.env.SPEECH_PROVIDER?.trim();
  if (configured === "azure" || configured === "edge") return configured;
  if (process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION) return "azure";
  return "edge";
}

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function synthesizeAzure(input: { text: string; language: ReplyLanguage; format: "mp3" | "wav" }) {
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

function edgeProsody() {
  return {
    // Higher pitch + slight rate reads cuter for campus-guide TTS.
    pitch: process.env.EDGE_TTS_PITCH?.trim() || "+30Hz",
    rate: process.env.EDGE_TTS_RATE?.trim() || "+8%",
  };
}

async function synthesizeEdge(input: { text: string; language: ReplyLanguage }) {
  const tts = new EdgeTTS(input.text, edgeVoice(input.language), edgeProsody());
  const result = await tts.synthesize();
  return {
    bytes: Buffer.from(await result.audio.arrayBuffer()),
    contentType: "audio/mpeg",
  };
}

export async function synthesize(input: { text: string; language: ReplyLanguage; format: "mp3" | "wav" }) {
  const provider = speechProvider();
  if (provider === "azure") return synthesizeAzure(input);
  return synthesizeEdge(input);
}
