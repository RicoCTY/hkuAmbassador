import { azureVoice, speechLocale, type ReplyLanguage } from "@/lib/language";
import type { GuideSettings } from "@/lib/settings/schema";

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function azureSpeech(text: string, language: ReplyLanguage, format: "mp3" | "wav") {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) throw new Error("Azure Speech is not configured.");
  const voice = azureVoice(language);
  const ssml = `<speak version="1.0" xml:lang="${speechLocale(language)}"><voice name="${voice}">${escapeXml(text)}</voice></speak>`;
  const response = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": key,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": format === "wav" ? "riff-16khz-16bit-mono-pcm" : "audio-16khz-128kbitrate-mono-mp3",
      "User-Agent": "hku-ambassador",
    },
    body: ssml,
  });
  if (!response.ok) throw new Error(`Azure Speech synthesis failed (${response.status}).`);
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    contentType: format === "wav" ? "audio/wav" : "audio/mpeg",
  };
}

async function elevenLabs(text: string, format: "mp3" | "wav") {
  const key = process.env.ELEVENLABS_API_KEY;
  const voice = process.env.ELEVENLABS_VOICE_ID;
  if (!key || !voice) throw new Error("ElevenLabs is not configured.");
  const output = format === "wav" ? "pcm_16000" : "mp3_44100_128";
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=${output}`, {
    method: "POST",
    headers: {
      "xi-api-key": key,
      "Content-Type": "application/json",
      Accept: "application/octet-stream",
    },
    body: JSON.stringify({ text, model_id: "eleven_multilingual_v2" }),
  });
  if (!response.ok) throw new Error(`ElevenLabs failed (${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (format === "wav") {
    return { bytes: pcmToWav(bytes, 16000), contentType: "audio/wav" };
  }
  return { bytes, contentType: "audio/mpeg" };
}

async function cartesia(text: string, language: ReplyLanguage, format: "mp3" | "wav") {
  const key = process.env.CARTESIA_API_KEY;
  const voice = process.env.CARTESIA_VOICE_ID;
  if (!key || !voice) throw new Error("Cartesia is not configured.");
  const response = await fetch("https://api.cartesia.ai/tts/bytes", {
    method: "POST",
    headers: {
      "X-API-Key": key,
      "Cartesia-Version": "2024-06-10",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model_id: "sonic-2",
      transcript: text,
      voice: { mode: "id", id: voice },
      language: language === "en" ? "en" : "zh",
      output_format:
        format === "wav"
          ? { container: "wav", encoding: "pcm_s16le", sample_rate: 16000 }
          : { container: "mp3", encoding: "mp3", sample_rate: 44100 },
    }),
  });
  if (!response.ok) throw new Error(`Cartesia failed (${response.status}).`);
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    contentType: format === "wav" ? "audio/wav" : "audio/mpeg",
  };
}

async function minimax(text: string) {
  const key = process.env.MINIMAX_API_KEY;
  if (!key) throw new Error("MiniMax is not configured.");
  const response = await fetch("https://api.minimax.io/v1/t2a_v2", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "speech-02-turbo",
      text,
      voice_setting: { voice_id: process.env.MINIMAX_VOICE_ID || "female-shaonv" },
      audio_setting: { format: "mp3", sample_rate: 32000 },
    }),
  });
  if (!response.ok) throw new Error(`MiniMax failed (${response.status}).`);
  const json = (await response.json()) as { data?: { audio?: string } };
  const hex = json.data?.audio;
  if (!hex) throw new Error("MiniMax returned no audio.");
  return { bytes: Buffer.from(hex, "hex"), contentType: "audio/mpeg" };
}

export function pcmToWav(pcm: Buffer, sampleRate: number) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export async function synthesize(input: {
  text: string;
  language: ReplyLanguage;
  provider: GuideSettings["ttsProvider"];
  format: "mp3" | "wav";
}) {
  if (input.provider === "elevenlabs") return elevenLabs(input.text, input.format);
  if (input.provider === "cartesia") return cartesia(input.text, input.language, input.format);
  if (input.provider === "minimax") {
    if (input.format === "wav") throw new Error("MiniMax duplex audio needs a PCM-capable voice. Use Azure for the agent.");
    return minimax(input.text);
  }
  return azureSpeech(input.text, input.language, input.format);
}
