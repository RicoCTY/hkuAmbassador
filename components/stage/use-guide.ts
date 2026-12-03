"use client";

import { get, set } from "idb-keyval";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { createCallSilence, CALL_SILENCE_MS, type CallSilence } from "@/lib/audio/call-session";
import { createSpeechQueue, extractSpeakableSentences } from "@/lib/audio/speech-queue";
import { concatFrames } from "@/lib/audio/wav";
import { createWebRtcVad } from "@/lib/audio/webrtc-vad";
import { detectLanguage, normalizeVisitorText, webSpeechLocale, type ReplyLanguage } from "@/lib/language";
import { containsInventedPlace, parseMoodCue, replyWithoutInventedPlaces, stripSourceCitations } from "@/lib/prompt";
import bundledFaqData from "@/content/knowledge/faqs.json";
import { faqAnswerForLanguage, type AvatarMood, type CampusFaq, type QuickLink } from "@/lib/rag/faq-utils";
import { matchFaqClient } from "@/lib/rag/keyword";
import { createSenseVoiceWasm, senseVoiceBaseUrl, type SenseVoiceHandle } from "@/lib/speech/sensevoice";
import { useStage, type TranscriptTurn } from "@/stores/stage";

const TRANSCRIPT_KEY = "hku-guide-transcript-v2";
const FAQ_CACHE_KEY = "hku-guide-faqs-v2";

function decodeHeaderJson<T>(header: string | null, fallback: T): T {
  if (!header) return fallback;
  try {
    const bytes = Uint8Array.from(atob(header), (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return fallback;
  }
}

type SpeechRecognitionResultRow = {
  isFinal: boolean;
  0?: { transcript: string };
};

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult:
    | ((event: { resultIndex: number; results: ArrayLike<SpeechRecognitionResultRow> }) => void)
    | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
};

type LiveCall = {
  active: boolean;
  onEnd: (() => void) | null;
  /** Open the mic for the next caller turn after the guide finishes answering. */
  listenAgain: (() => void) | null;
};

/** 20ms VAD frames. A short pause ends one turn; the call itself stays open. */
const UTTERANCE_END_FRAMES = 35;
const MAX_UTTERANCE_FRAMES = 1000;
const PREROLL_FRAMES = 12;
const LISTEN_RESTART_MS = 300;

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function useGuide(locale: ReplyLanguage) {
  const t = useTranslations("stage");
  const hearing = useRef<{ stop: () => void } | null>(null);
  const speechQueue = useRef<ReturnType<typeof createSpeechQueue> | null>(null);
  const senseVoice = useRef<SenseVoiceHandle | null>(null);
  const cachedFaqs = useRef<CampusFaq[]>(bundledFaqData as CampusFaq[]);
  const busy = useRef(false);
  const callRef = useRef<LiveCall | null>(null);
  const silenceRef = useRef<CallSilence | null>(null);
  const stopListeningRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    void get<TranscriptTurn[]>(TRANSCRIPT_KEY).then((turns) => {
      if (turns?.length) useStage.getState().replaceTurns(turns);
    });
    void get<CampusFaq[]>(FAQ_CACHE_KEY).then((stored) => {
      if (stored?.length) cachedFaqs.current = stored;
    });
    void fetch("/api/faqs")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { faqs?: CampusFaq[] } | null) => {
        if (data?.faqs?.length) {
          cachedFaqs.current = data.faqs;
          void set(FAQ_CACHE_KEY, data.faqs);
        }
      })
      .catch(() => undefined);

    useStage.getState().setLanguage(locale);
  }, [locale]);

  useEffect(() => {
    return () => {
      stopListeningRef.current();
      speechQueue.current?.stop();
      senseVoice.current?.dispose();
    };
  }, []);

  function finishSpeaking() {
    useStage.getState().resetPerformance();
    if (callRef.current?.active) useStage.getState().setPhase("hearing");
  }

  function resumeCall() {
    const call = callRef.current;
    if (!call?.active) return;
    if (useStage.getState().phase !== "hearing") useStage.getState().setPhase("hearing");
    silenceRef.current?.arm();
    call.listenAgain?.();
  }

  async function answer(text: string, replyLanguage?: ReplyLanguage) {
    const heard = normalizeVisitorText(text.trim());
    const language = replyLanguage ?? detectLanguage(heard, locale);
    const stage = useStage.getState();
    speechQueue.current?.stop();

    stage.setLanguage(language);
    stage.setPhase("thinking");
    stage.setExpression("thinking");
    stage.setPartial("");

    const userTurn: TranscriptTurn = { id: crypto.randomUUID(), role: "user", text: heard };
    stage.addTurn(userTurn);

    // A named place still uses its prepared answer. Vague follow-ups such as "幾點開" do not match an FAQ and go to the server with the previous place.
    if (cachedFaqs.current.length > 0) {
      const clientHit = matchFaqClient(heard, cachedFaqs.current);
      if (clientHit) {
        const reply = faqAnswerForLanguage(clientHit.faq, language);
        const assistant: TranscriptTurn = {
          id: crypto.randomUUID(),
          role: "assistant",
          text: reply,
          links: clientHit.faq.links,
          routeTier: "client_faq",
        };
        useStage.getState().addTurn(assistant);
        useStage.getState().setExpression(clientHit.faq.emotion);
        if (clientHit.faq.motion) useStage.getState().setMotion(clientHit.faq.motion);
        void set(TRANSCRIPT_KEY, useStage.getState().turns);

        const queue = createSpeechQueue(language, {
          onStart: () => useStage.getState().setPhase("speaking"),
          onMouth: (open, form) => useStage.getState().setMouth(open, form),
          onFinish: finishSpeaking,
        });
        speechQueue.current = queue;
        queue.enqueuePreset(clientHit.faq.slug, reply, clientHit.faq.audioVersion);
        await queue.waitUntilDone();
        return;
      }
    }

    const turnsNow = useStage.getState().turns;
    const history = turnsNow
      .slice(-8)
      .map((turn) => ({ role: turn.role, content: turn.text.trim() }))
      .filter((turn) => turn.content.length > 0);
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history, language }),
    });

    if (!response.ok) {
      const failure = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(failure?.error || "The guide could not answer.");
    }

    const routeTier = response.headers.get("X-Route-Tier") ?? "llm_rag";
    const presetSlug = response.headers.get("X-Preset-Slug");
    const presetVersion = response.headers.get("X-Preset-Version");
    const links = decodeHeaderJson<QuickLink[]>(response.headers.get("X-Quick-Links"), []);
    const cue = decodeHeaderJson<{ mood?: AvatarMood; motion?: string | null } | null>(
      response.headers.get("X-Avatar-Cue"),
      null,
    );

    if (cue?.mood) useStage.getState().setExpression(cue.mood);
    if (cue?.motion) useStage.getState().setMotion(cue.motion);

    const queue = createSpeechQueue(language, {
      onStart: () => useStage.getState().setPhase("speaking"),
      onMouth: (open, form) => useStage.getState().setMouth(open, form),
      onFinish: finishSpeaking,
    });
    speechQueue.current = queue;

    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let rawReply = "";
    let moodParsed = false;
    let speakBuffer = "";
    let spoken = 0;

    while (reader) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const piece = decoder.decode(chunk.value, { stream: true });
      rawReply += piece;

      // Strip leading [mood:...] tag once enough prefix arrives
      if (!moodParsed && (rawReply.includes("]") || rawReply.length > 24)) {
        const parsed = parseMoodCue(rawReply);
        moodParsed = true;
        if (parsed.mood) useStage.getState().setExpression(parsed.mood);
        rawReply = parsed.text;
        speakBuffer = parsed.text;
      } else if (moodParsed) {
        speakBuffer += piece;
      }

      if (moodParsed) {
        const visible = stripSourceCitations(rawReply);
        useStage.getState().setPartial(visible);
        if (!presetSlug) {
          const { sentences, remainder } = extractSpeakableSentences(stripSourceCitations(speakBuffer), false);
          speakBuffer = remainder;
          for (const sentence of sentences) {
            if (containsInventedPlace(sentence)) continue;
            queue.enqueue(sentence);
            spoken += 1;
          }
        }
      }
    }

    const finalParsed = moodParsed ? { mood: null, text: rawReply } : parseMoodCue(rawReply);
    if (finalParsed.mood) useStage.getState().setExpression(finalParsed.mood);
    const parsedReply = stripSourceCitations(finalParsed.text);
    const cleanReply = !parsedReply
      ? language === "zh-HK"
        ? "我一時答唔到呀，你可唔可以再問一次？"
        : language === "zh-CN"
          ? "我一时没答上来，可以再问一次吗？"
          : "I couldn't answer that just now. Could you ask once more?"
      : replyWithoutInventedPlaces(parsedReply, language);

    if (presetSlug) {
      queue.enqueuePreset(presetSlug, cleanReply, presetVersion);
    } else {
      if (!moodParsed) {
        speakBuffer = cleanReply;
      }
      const flushed = extractSpeakableSentences(stripSourceCitations(speakBuffer), true);
      for (const sentence of flushed.sentences) {
        if (containsInventedPlace(sentence)) continue;
        queue.enqueue(sentence);
        spoken += 1;
      }
      if (spoken === 0) queue.enqueue(cleanReply);
    }

    const assistant: TranscriptTurn = {
      id: crypto.randomUUID(),
      role: "assistant",
      text: cleanReply,
      links,
      routeTier,
    };
    useStage.getState().addTurn(assistant);
    useStage.getState().setPartial("");
    void set(TRANSCRIPT_KEY, useStage.getState().turns);

    await queue.waitUntilDone();
  }

  async function ask(text: string, replyLanguage?: ReplyLanguage) {
    const trimmed = text.trim();
    if (!trimmed || busy.current) return;
    busy.current = true;
    silenceRef.current?.pause();
    useStage.getState().setVoiceLevel(0);
    try {
      await answer(trimmed, replyLanguage);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The guide could not answer.";
      useStage.getState().setError(message);
      useStage.getState().resetPerformance();
      toast.error(message);
    } finally {
      busy.current = false;
      resumeCall();
    }
  }

  function voiceBlockedMessage() {
    if (locale === "zh-HK") return "瀏覽器唔允許語音輸入，請喺網站設定開啟咪高峰權限。";
    if (locale === "zh-CN") return "浏览器不允许语音输入，请在网站设置中开启麦克风权限。";
    return "Microphone access was blocked. Allow microphone permission in browser settings.";
  }

  function voiceHttpsMessage() {
    if (locale === "zh-HK") return "手機語音輸入需要用 HTTPS 網址開啟。";
    if (locale === "zh-CN") return "手机语音输入需要使用 HTTPS 网址打开。";
    return "Voice input on mobile requires HTTPS.";
  }

  function voiceUnsupportedMessage() {
    if (locale === "zh-HK") return "呢個瀏覽器唔支援語音輸入，請用 Safari / Chrome 或切換鍵盤輸入。";
    if (locale === "zh-CN") return "此浏览器不支持语音输入，请使用 Safari / Chrome 或切换键盘输入。";
    return "This browser doesn't support voice input. Try Safari/Chrome or switch to keyboard.";
  }

  function markCallWaiting() {
    if (!callRef.current?.active) return;
    silenceRef.current?.arm();
    useStage.getState().setPhase("hearing");
  }

  /**
   * One browser recognizer per spoken turn. Reusing a single continuous session
   * dies after the first result on Chrome and Safari, which is why a second
   * utterance never got heard. The call stays open and opens a fresh recognizer
   * after each reply.
   */
  function startWebSpeechFallback(): boolean {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return false;

    let recognition: BrowserSpeechRecognition | null = null;
    let generation = 0;
    let restartTimer: number | null = null;
    let decayTimer: number | null = null;
    let accepting = true;
    let failedStarts = 0;
    let hadSuccess = false;
    let langOverride: string | null = null;

    const clearRestart = () => {
      if (restartTimer === null) return;
      window.clearTimeout(restartTimer);
      restartTimer = null;
    };

    const clearDecay = () => {
      if (decayTimer === null) return;
      window.clearTimeout(decayTimer);
      decayTimer = null;
    };

    const pulseVoice = (level: number, holdMs: number) => {
      clearDecay();
      useStage.getState().setVoiceLevel(level);
      decayTimer = window.setTimeout(() => {
        decayTimer = null;
        useStage.getState().setVoiceLevel(0);
      }, holdMs);
    };

    const detachRecognition = () => {
      generation += 1;
      clearRestart();
      clearDecay();
      useStage.getState().setVoiceLevel(0);
      const current = recognition;
      recognition = null;
      if (!current) return;
      current.onstart = null;
      current.onend = null;
      current.onspeechstart = null;
      current.onspeechend = null;
      current.onerror = null;
      current.onresult = null;
      try {
        current.abort?.();
      } catch {
        try {
          current.stop();
        } catch {
          // Already stopped.
        }
      }
    };

    const scheduleListen = (delayMs: number) => {
      if (!callRef.current?.active) return;
      clearRestart();
      const ticket = generation;
      restartTimer = window.setTimeout(() => {
        restartTimer = null;
        if (ticket !== generation || !callRef.current?.active || busy.current) return;
        openTurn();
      }, delayMs);
    };

    const openTurn = () => {
      if (!callRef.current?.active || busy.current) return;
      detachRecognition();
      const ticket = generation;
      const rec = new Ctor();
      recognition = rec;
      // Browser recognition has no auto mode. zh-HK in the page tag is Mandarin;
      // Cantonese only works when this fallback is explicitly yue-Hant-HK.
      rec.lang = langOverride ?? webSpeechLocale(locale);
      rec.continuous = false;
      rec.interimResults = true;

      rec.onstart = () => {
        failedStarts = 0;
        hadSuccess = true;
        clearDecay();
        useStage.getState().setVoiceLevel(0);
        if (callRef.current?.active && !busy.current) useStage.getState().setPhase("hearing");
      };
      rec.onspeechstart = () => {
        silenceRef.current?.pause();
        pulseVoice(0.55, 500);
        if (callRef.current?.active) useStage.getState().setPhase("hearing");
      };
      rec.onspeechend = () => {
        clearDecay();
        useStage.getState().setVoiceLevel(0);
      };
      rec.onresult = (event) => {
        let finalText = "";
        let interim = "";
        const from = event.resultIndex ?? 0;
        for (let index = from; index < event.results.length; index += 1) {
          const row = event.results[index];
          const text = row?.[0]?.transcript ?? "";
          if (row?.isFinal) finalText += text;
          else interim += text;
        }
        if ((interim.trim() || finalText.trim()) && callRef.current?.active) {
          silenceRef.current?.pause();
          if (interim.trim()) {
            pulseVoice(0.82, 360);
          } else {
            clearDecay();
            useStage.getState().setVoiceLevel(0);
          }
          useStage.getState().setPhase("hearing");
        }
        const transcript = finalText.trim();
        if (!transcript || !callRef.current?.active || busy.current || !accepting) return;
        accepting = false;
        detachRecognition();
        void ask(transcript).finally(() => {
          accepting = true;
        });
      };
      rec.onerror = (event) => {
        if (!callRef.current?.active) return;
        if (event.error === "language-not-supported" && !langOverride && locale === "zh-HK") {
          langOverride = "zh-HK";
          scheduleListen(100);
          return;
        }
        if (event.error === "not-allowed" || event.error === "service-not-allowed" || event.error === "audio-capture") {
          // On iOS Safari, auto-restarting recognition after a reply can be rejected without a fresh tap.
          // If the user already had a working turn, end the call quietly instead of showing a false block error.
          if (!hadSuccess) toast.error(voiceBlockedMessage());
          stopListeningRef.current();
        }
      };
      rec.onend = () => {
        if (ticket !== generation) return;
        if (recognition === rec) recognition = null;
        clearDecay();
        useStage.getState().setVoiceLevel(0);
        if (!callRef.current?.active || busy.current || !accepting) return;
        // A no-speech timeout ends the recognizer without a transcript.
        // Keep the original 30s countdown across those restarts.
        if (!silenceRef.current?.isArmed()) silenceRef.current?.arm();
        scheduleListen(LISTEN_RESTART_MS);
      };

      try {
        rec.start();
      } catch {
        failedStarts += 1;
        if (!callRef.current?.active) return;
        if (failedStarts >= 3) {
          toast.error(voiceBlockedMessage());
          stopListeningRef.current();
          return;
        }
        scheduleListen(LISTEN_RESTART_MS);
      }
    };

    const call = callRef.current;
    if (!call) return false;
    call.listenAgain = () => {
      accepting = true;
      scheduleListen(LISTEN_RESTART_MS);
    };
    hearing.current = { stop: detachRecognition };
    markCallWaiting();
    openTurn();
    return true;
  }

  async function startSenseVoiceCall(existing?: MediaStream) {
    const stream =
      existing ??
      (await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      }));
    if (!callRef.current?.active) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    const context = new AudioContext();
    if (context.state === "suspended") await context.resume();
    try {
      await context.audioWorklet.addModule("/vad-worklet.js");
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
      throw error;
    }
    if (!callRef.current?.active) {
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
      return;
    }

    const vad = createWebRtcVad(2);
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "vad-processor");
    source.connect(node);

    let speaking = false;
    let silenceFrames = 0;
    let voiced: Float32Array[] = [];
    const preroll: Float32Array[] = [];
    let transcribing = false;
    let lastLevelAt = 0;
    let lastLevel = 0;
    let voiceHoldFrames = 0;

    const setLevel = (level: number, force = false) => {
      const now = performance.now();
      if (!force && now - lastLevelAt < 45) return;
      if (!force && Math.abs(level - lastLevel) < 0.025) return;
      if (level === 0 && lastLevel === 0) return;
      lastLevelAt = now;
      lastLevel = level;
      useStage.getState().setVoiceLevel(level);
    };

    const publishLevel = (frame: Float32Array | null, isVoice: boolean) => {
      if (!frame || frame.length === 0) {
        voiceHoldFrames = 0;
        setLevel(0, true);
        return;
      }
      if (isVoice) {
        // Hold briefly across short 20ms gaps between syllables without reacting to ambient noise.
        voiceHoldFrames = 6;
      } else if (voiceHoldFrames > 0) {
        voiceHoldFrames -= 1;
      }
      if (voiceHoldFrames === 0) {
        setLevel(0, lastLevel > 0);
        return;
      }
      let sum = 0;
      let count = 0;
      for (let index = 0; index < frame.length; index += 4) {
        const sample = frame[index] ?? 0;
        sum += sample * sample;
        count += 1;
      }
      const rms = Math.sqrt(sum / Math.max(1, count));
      const energy = Math.max(0, Math.min(1, (rms - 0.012) / 0.11));
      const level = isVoice ? Math.max(0.18, energy) : energy * 0.5;
      setLevel(level);
    };

    const releaseMic = () => {
      node.port.onmessage = null;
      node.disconnect();
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    };

    const finishUtterance = () => {
      speaking = false;
      silenceFrames = 0;
      vad.reset();
      publishLevel(null, false);
      const samples = concatFrames(voiced);
      voiced = [];

      if (samples.length < 16000 * 0.3) {
        if (callRef.current?.active) {
          useStage.getState().setPhase("hearing");
          silenceRef.current?.arm();
        }
        return;
      }

      const asr = senseVoice.current;
      if (!asr || !callRef.current?.active) return;

      transcribing = true;
      silenceRef.current?.pause();
      void (async () => {
        try {
          // SenseVoice decides the spoken language. The page locale is not an input.
          const result = await asr.transcribe(samples);
          if (!callRef.current?.active) return;
          if (!result.text) {
            useStage.getState().setPhase("hearing");
            silenceRef.current?.arm();
            return;
          }
          await ask(result.text, result.language);
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : "Listening failed.";
          toast.error(message);
          if (callRef.current?.active) useStage.getState().setPhase("hearing");
        } finally {
          transcribing = false;
          if (callRef.current?.active && !busy.current && !silenceRef.current?.isArmed()) {
            silenceRef.current?.arm();
            useStage.getState().setPhase("hearing");
          }
        }
      })();
    };

    // Drop frames while a turn is being answered. Queueing them behind the reply
    // replayed stale audio and made the next utterance look like silence.
    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      const frame = event.data;
      if (!callRef.current?.active || busy.current || transcribing) {
        publishLevel(null, false);
        return;
      }
      const isVoice = vad.isSpeech(frame);
      publishLevel(frame, isVoice);
      preroll.push(frame);
      if (preroll.length > PREROLL_FRAMES) preroll.shift();

      if (isVoice) {
        if (!speaking) {
          speaking = true;
          voiced = [...preroll];
          silenceRef.current?.pause();
          useStage.getState().setPhase("hearing");
        }
        silenceFrames = 0;
        voiced.push(frame);
        if (voiced.length >= MAX_UTTERANCE_FRAMES) finishUtterance();
        return;
      }

      if (!speaking) return;
      silenceFrames += 1;
      voiced.push(frame);
      if (silenceFrames >= UTTERANCE_END_FRAMES) finishUtterance();
    };

    hearing.current = { stop: releaseMic };
    markCallWaiting();
  }

  async function startListening(onEnd?: () => void) {
    if (callRef.current?.active || hearing.current) return;

    if (typeof window !== "undefined" && !window.isSecureContext) {
      throw new Error(voiceHttpsMessage());
    }

    silenceRef.current = createCallSilence(() => {
      toast(t("silenceHangup", { seconds: Math.round(CALL_SILENCE_MS / 1000) }));
      stopListeningRef.current();
    });
    callRef.current = { active: true, onEnd: onEnd ?? null, listenAgain: null };

    // When SenseVoice WASM is not configured, start Web Speech synchronously inside the tap gesture.
    // Awaiting getUserMedia first loses the user gesture on iOS Safari and conflicts with its audio session.
    const hasSenseVoice = Boolean(senseVoice.current || senseVoiceBaseUrl());
    if (!hasSenseVoice) {
      const started = startWebSpeechFallback();
      if (!started) {
        stopListeningRef.current();
        throw new Error(voiceUnsupportedMessage());
      }
      return;
    }

    let stream: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(voiceUnsupportedMessage());
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!callRef.current?.active) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      if (!senseVoice.current) {
        useStage.getState().setAsrLoading(5, "initializing");
        senseVoice.current = await createSenseVoiceWasm((percent, stage) => {
          useStage.getState().setAsrLoading(percent >= 100 ? null : percent, stage);
        });
        useStage.getState().setAsrLoading(null, null);
      }
      if (!callRef.current?.active) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      if (!senseVoice.current) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
        const started = startWebSpeechFallback();
        if (!started) {
          throw new Error(voiceUnsupportedMessage());
        }
        return;
      }

      await startSenseVoiceCall(stream);
      stream = null;
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      stopListeningRef.current();
      if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError")) {
        throw new Error(voiceBlockedMessage());
      }
      throw error;
    }
  }

  function stopListening() {
    const call = callRef.current;
    if (!call && !hearing.current && !silenceRef.current) return;
    const onEnd = call?.onEnd ?? null;
    if (call) {
      call.active = false;
      call.onEnd = null;
      call.listenAgain = null;
    }
    callRef.current = null;
    silenceRef.current?.clear();
    silenceRef.current = null;
    hearing.current?.stop();
    hearing.current = null;
    if (useStage.getState().phase === "hearing") useStage.getState().setPhase("idle");
    useStage.getState().setVoiceLevel(0);
    onEnd?.();
  }

  stopListeningRef.current = stopListening;

  function stopSpeaking() {
    speechQueue.current?.stop();
  }

  return { ask, startListening, stopListening, stopSpeaking, listening: () => Boolean(callRef.current?.active) };
}
