/**
 * Continuous-conversation worker.
 * Start it with `pnpm livekit:agent` after LIVEKIT_URL, LIVEKIT_API_KEY,
 * LIVEKIT_API_SECRET, and APP_URL are set. Install `@livekit/rtc-node` first.
 */
import { AccessToken } from "livekit-server-sdk";

const url = process.env.LIVEKIT_URL;
const apiKey = process.env.LIVEKIT_API_KEY;
const apiSecret = process.env.LIVEKIT_API_SECRET;
const appUrl = process.env.APP_URL || "http://localhost:3000";

if (!url || !apiKey || !apiSecret) {
  console.error("Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET.");
  process.exit(1);
}

const rtc = await import("@livekit/rtc-node").catch(() => null);
if (!rtc) {
  console.error("Install the duplex runtime with: pnpm add @livekit/rtc-node");
  process.exit(1);
}

const token = new AccessToken(apiKey, apiSecret, { identity: "campus-guide", ttl: "1h" });
token.addGrant({ roomJoin: true, room: "hku-campus", canPublish: true, canSubscribe: true });

const room = new rtc.Room();
await room.connect(url, await token.toJwt(), { autoSubscribe: true, dynacast: false });

const source = new rtc.AudioSource(16000, 1);
const track = rtc.LocalAudioTrack.createAudioTrack("guide-voice", source);
await room.localParticipant.publishTrack(track, new rtc.TrackPublishOptions());

async function speak(text, language) {
  const response = await fetch(`${appUrl}/api/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      language,
      provider: process.env.AGENT_TTS_PROVIDER || "azure",
      format: "wav",
    }),
  });
  if (!response.ok) throw new Error(await response.text());
  const wav = Buffer.from(await response.arrayBuffer());
  const pcm = wav.subarray(44);
  const frame = new rtc.AudioFrame(new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2), 16000, 1, pcm.length / 2);
  await source.captureFrame(frame);
}

async function answerUtterance(wav) {
  const form = new FormData();
  form.set("audio", new Blob([wav], { type: "audio/wav" }), "utterance.wav");
  form.set("provider", process.env.AGENT_STT_PROVIDER || "azure");
  form.set("language", "zh-HK");
  const transcriptResponse = await fetch(`${appUrl}/api/transcribe`, { method: "POST", body: form });
  const transcript = await transcriptResponse.json();
  if (!transcript.text) return;
  const chat = await fetch(`${appUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: transcript.text }],
      language: transcript.language || "zh-HK",
      settings: {
        chatProvider: process.env.AGENT_CHAT_PROVIDER || "openai",
        chatModel: process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini",
        embeddingProvider: "openai",
      },
    }),
  });
  const reply = await chat.text();
  if (reply) await speak(reply.slice(0, 1200), transcript.language || "zh-HK");
}

room.on(rtc.RoomEvent.TrackSubscribed, (track) => {
  if (!rtc.AudioStream || track.kind !== rtc.TrackKind.KIND_AUDIO) return;
  const stream = new rtc.AudioStream(track);
  let chunks = [];
  let silence = 0;
  void (async () => {
    for await (const frame of stream) {
      const samples = frame.data;
      let energy = 0;
      for (const sample of samples) energy += Math.abs(sample);
      energy /= samples.length || 1;
      if (energy > 400) {
        silence = 0;
        chunks.push(Buffer.from(samples.buffer));
      } else if (chunks.length) {
        silence += 1;
        chunks.push(Buffer.from(samples.buffer));
        if (silence > 20) {
          const pcm = Buffer.concat(chunks);
          chunks = [];
          const header = Buffer.alloc(44);
          header.write("RIFF", 0);
          header.writeUInt32LE(36 + pcm.length, 4);
          header.write("WAVE", 8);
          header.write("fmt ", 12);
          header.writeUInt32LE(16, 16);
          header.writeUInt16LE(1, 20);
          header.writeUInt16LE(1, 22);
          header.writeUInt32LE(frame.sampleRate || 16000, 24);
          header.writeUInt32LE((frame.sampleRate || 16000) * 2, 28);
          header.writeUInt16LE(2, 32);
          header.writeUInt16LE(16, 34);
          header.write("data", 36);
          header.writeUInt32LE(pcm.length, 40);
          await answerUtterance(Buffer.concat([header, pcm])).catch((error) => console.error(error));
        }
      }
    }
  })();
});

console.log("Campus guide joined hku-campus.");
