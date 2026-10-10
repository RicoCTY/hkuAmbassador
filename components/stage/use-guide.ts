"use client";

import localforage from "localforage";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import profileJson from "@/lib/audio/wlipsync-profile.json";
import { createSileroVad } from "@/lib/audio/silero";
import { concatFrames, encodeWav } from "@/lib/audio/wav";
import { track } from "@/lib/analytics";
import type { Profile } from "wlipsync";
import { detectLanguage, type ReplyLanguage } from "@/lib/language";
import type { Passage } from "@/lib/prompt";
import { useSettings } from "@/stores/settings";
import { useStage, type TranscriptTurn } from "@/stores/stage";

const profile = profileJson as Profile;
const transcriptKey = "hku-guide-transcript";

function decodeSources(header: string | null): Passage[] {
  if (!header) return [];
  const bytes = Uint8Array.from(atob(header), (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Passage[];
}

export function useGuide(locale: ReplyLanguage) {
  const hearing = useRef<{
    context: AudioContext;
    stream: MediaStream;
    node: AudioWorkletNode;
    stop: () => void;
  } | null>(null);
  const playback = useRef<{ stop: () => void } | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    void useSettings.getState().hydrate();
    void localforage.getItem<TranscriptTurn[]>(transcriptKey).then((turns) => {
      if (turns?.length) useStage.getState().replaceTurns(turns);
    });
    useStage.getState().setLanguage(locale);
  }, [locale]);

  useEffect(() => {
    return () => {
      hearing.current?.stop();
      playback.current?.stop();
    };
  }, []);

  async function playSpeech(bytes: ArrayBuffer) {
    const context = new AudioContext();
    const { createWLipSyncNode } = await import("wlipsync");
    const lip = await createWLipSyncNode(context, profile);
    const buffer = await context.decodeAudioData(bytes.slice(0));
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(lip);
    source.connect(context.destination);
    const stage = useStage.getState();
    stage.setPhase("speaking");
    stage.setMotion("talk");
    stage.setExpression("talk");
    let frame = 0;
    let running = true;
    const tick = () => {
      if (!running) return;
      useStage.getState().setMouthOpen(lip.volume);
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      if (!running) return;
      running = false;
      cancelAnimationFrame(frame);
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      useStage.getState().resetPerformance();
      void context.close();
    };
    source.onended = stop;
    playback.current = { stop };
    source.start();
    frame = requestAnimationFrame(tick);
    await new Promise<void>((resolve) => {
      source.addEventListener("ended", () => resolve(), { once: true });
    });
  }

  async function answer(text: string, visionNote?: string) {
    const settings = useSettings.getState();
    const language = detectLanguage(text, locale);
    const stage = useStage.getState();
    stage.setLanguage(language);
    stage.setPhase("thinking");
    stage.setPartial("");
    const userTurn: TranscriptTurn = { id: crypto.randomUUID(), role: "user", text };
    stage.addTurn(userTurn);

    const history = useStage
      .getState()
      .turns.slice(-8)
      .map((turn) => ({ role: turn.role, content: turn.text }));

    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: history,
        language,
        visionNote,
        settings: {
          chatProvider: settings.chatProvider,
          chatModel: settings.chatModel,
          embeddingProvider: settings.embeddingProvider,
        },
      }),
    });

    if (!response.ok) {
      const failure = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(failure?.error || "The guide could not answer.");
    }

    if (response.headers.get("X-Generation-Mode") === "extractive") {
      toast.message("Campus notes");
    }

    const sources = decodeSources(response.headers.get("X-Sources"));
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let reply = "";
    while (reader) {
      const chunk = await reader.read();
      if (chunk.done) break;
      reply += decoder.decode(chunk.value, { stream: true });
      useStage.getState().setPartial(reply);
    }

    const assistant: TranscriptTurn = { id: crypto.randomUUID(), role: "assistant", text: reply, sources };
    useStage.getState().addTurn(assistant);
    useStage.getState().setPartial("");
    const turns = useStage.getState().turns;
    void localforage.setItem(transcriptKey, turns);
    track("answer_completed", { provider: settings.chatProvider, language });

    const speech = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: reply.slice(0, 1200), language, provider: settings.ttsProvider, format: "mp3" }),
    });
    if (!speech.ok) {
      toast.message("Speech is not configured. The reply is on screen.");
      useStage.getState().resetPerformance();
      return;
    }
    await playSpeech(await speech.arrayBuffer());
  }

  async function ask(text: string, visionNote?: string) {
    const trimmed = text.trim();
    if (!trimmed || busy.current) return;
    busy.current = true;
    try {
      await answer(trimmed, visionNote);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The guide could not answer.";
      useStage.getState().setError(message);
      useStage.getState().resetPerformance();
      toast.error(message);
    } finally {
      busy.current = false;
    }
  }

  async function startListening() {
    if (hearing.current || useSettings.getState().continuous) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const context = new AudioContext();
    await context.audioWorklet.addModule("/vad-worklet.js");
    const silero = await createSileroVad();
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "vad-processor");
    source.connect(node);
    let speaking = false;
    let silence = 0;
    let voiced: Float32Array[] = [];
    const preroll: Float32Array[] = [];
    let chain = Promise.resolve();
    track("mic_turn_started", { provider: useSettings.getState().sttProvider });

    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      const frame = event.data;
      chain = chain.then(async () => {
        if (busy.current) return;
        const probability = await silero.probability(frame);
        preroll.push(frame);
        if (preroll.length > 8) preroll.shift();
        if (probability > 0.5) {
          if (!speaking) {
            speaking = true;
            voiced = [...preroll];
            useStage.getState().setPhase("hearing");
          }
          silence = 0;
          voiced.push(frame);
          return;
        }
        if (!speaking) return;
        silence += 1;
        voiced.push(frame);
        if (silence < 18) return;
        speaking = false;
        silero.reset();
        const samples = concatFrames(voiced);
        voiced = [];
        if (samples.length < 16000 * 0.35) {
          useStage.getState().setPhase("idle");
          return;
        }
        const settings = useSettings.getState();
        const body = new FormData();
        body.set("audio", encodeWav(samples), "utterance.wav");
        body.set("provider", settings.sttProvider);
        body.set("language", useStage.getState().language);
        const response = await fetch("/api/transcribe", { method: "POST", body });
        const json = (await response.json()) as { text?: string; language?: ReplyLanguage; error?: string };
        if (!response.ok || !json.text) throw new Error(json.error || "Transcription failed.");
        await ask(json.text);
      }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "Listening failed.";
        toast.error(message);
        useStage.getState().setPhase("idle");
      });
    };

    const stop = () => {
      node.port.onmessage = null;
      node.disconnect();
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
      hearing.current = null;
      if (useStage.getState().phase === "hearing") useStage.getState().setPhase("idle");
    };
    hearing.current = { context, stream, node, stop };
  }

  function stopListening() {
    hearing.current?.stop();
  }

  return { ask, startListening, stopListening, listening: () => Boolean(hearing.current) };
}
