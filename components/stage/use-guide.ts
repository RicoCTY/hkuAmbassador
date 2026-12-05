"use client";

import { get, set } from "idb-keyval";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { createCallSilence, CALL_SILENCE_MS, type CallSilence } from "@/lib/audio/call-session";
import { createSpeechQueue, extractSpeakableSentences } from "@/lib/audio/speech-queue";
import { concatFrames } from "@/lib/audio/wav";
import { createWebRtcVad } from "@/lib/audio/webrtc-vad";
import { isFollowUp } from "@/lib/follow-up";
import { detectLanguage, normalizeVisitorText, type ReplyLanguage } from "@/lib/language";
import { containsInventedPlace, parseMoodCue, replyWithoutInventedPlaces, stripSourceCitations } from "@/lib/prompt";
import bundledFaqData from "@/content/knowledge/faqs.json";
import { faqAnswerForLanguage, type AvatarMood, type CampusFaq, type QuickLink } from "@/lib/rag/faq-utils";
import { matchFaqClient } from "@/lib/rag/keyword";
import { checkSafety } from "@/lib/safety";
import { getReadySenseVoice, getSenseVoiceWasm, type SenseVoiceHandle } from "@/lib/speech/sensevoice";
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

type LiveCall = {
  active: boolean;
  onEnd: (() => void) | null;
  /** Open the mic for the next caller turn after the guide finishes answering. */
  listenAgain: (() => void) | null;
};

/** 20ms VAD frames. Wait ~1.2s of genuine silence so natural mid-sentence pauses don't cut off the user. */
const UTTERANCE_END_FRAMES = 60;
const TRAILING_PAD_FRAMES = 12;
const MIN_VOICED_FRAMES = 10;
const MAX_UTTERANCE_FRAMES = 1500;
const PREROLL_FRAMES = 15;

export function useGuide(locale: ReplyLanguage) {
  const t = useTranslations("stage");
  const hearing = useRef<{ stop: () => void; finishIfVoiced?: () => boolean } | null>(null);
  const speechQueue = useRef<ReturnType<typeof createSpeechQueue> | null>(null);
  const senseVoice = useRef<SenseVoiceHandle | null>(null);
  const cachedFaqs = useRef<CampusFaq[]>(bundledFaqData as CampusFaq[]);
  const busy = useRef(false);
  const callRef = useRef<LiveCall | null>(null);
  const silenceRef = useRef<CallSilence | null>(null);
  const stopListeningRef = useRef<() => void>(() => undefined);
  const chatAbortRef = useRef<AbortController | null>(null);
  const voiceTurnNonce = useRef(0);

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
    // Warm up SenseVoice Small silently in the background once the stage opens
    // so tapping the mic starts immediately with no loading interruption.
    const existing = getReadySenseVoice();
    if (existing) {
      senseVoice.current = existing;
      return;
    }
    const timer = window.setTimeout(() => {
      void getSenseVoiceWasm()
        .then((handle) => {
          senseVoice.current = handle;
        })
        .catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort();
      stopListeningRef.current();
      speechQueue.current?.stop();
    };
  }, []);

  function finishSpeaking() {
    useStage.getState().resetPerformance();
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

    const priorTurnsCount = stage.turns.length;
    const userTurn: TranscriptTurn = { id: crypto.randomUUID(), role: "user", text: heard };
    stage.addTurn(userTurn);

    // Client-side safety check before Tier 0 so NSFW/weird queries never accidentally trigger a campus FAQ.
    const safety = checkSafety(heard, language);
    if (!safety.safe) {
      const assistant: TranscriptTurn = {
        id: crypto.randomUUID(),
        role: "assistant",
        text: safety.reply,
        links: safety.links,
        routeTier: "safety",
        language,
      };
      useStage.getState().addTurn(assistant);
      useStage.getState().setExpression(safety.mood);
      void set(TRANSCRIPT_KEY, useStage.getState().turns);

      const queue = createSpeechQueue(language, {
        onStart: () => useStage.getState().setPhase("speaking"),
        onMouth: (open, form) => useStage.getState().setMouth(open, form),
        onFinish: finishSpeaking,
      });
      speechQueue.current = queue;
      queue.enqueueReply(safety.reply, `safety:${safety.category}:${language}`);
      await queue.waitUntilDone();
      return;
    }

    // A named place uses its prepared answer. Context-dependent follow-ups (such as "幾點開" or "嗰度有冇飯堂")
    // skip Tier 0 and go to the server so conversational query rewriting attaches the prior topic.
    const followUp = priorTurnsCount > 0 && isFollowUp(heard);
    if (!followUp && cachedFaqs.current.length > 0) {
      const tier0Started = performance.now();
      const clientHit = matchFaqClient(heard, cachedFaqs.current);
      if (clientHit) {
        const reply = faqAnswerForLanguage(clientHit.faq, language);
        const interactionId = crypto.randomUUID();
        const assistant: TranscriptTurn = {
          id: crypto.randomUUID(),
          role: "assistant",
          text: reply,
          links: clientHit.faq.links,
          routeTier: "client_faq",
          interactionId,
          queryText: heard,
          language,
        };
        useStage.getState().addTurn(assistant);
        useStage.getState().setExpression(clientHit.faq.emotion);
        if (clientHit.faq.motion) useStage.getState().setMotion(clientHit.faq.motion);
        void set(TRANSCRIPT_KEY, useStage.getState().turns);

        // Beacon Tier 0 hit to server analytics so Admin FAQ hit rate is accurate.
        const latencyMs = Math.max(1, Math.round(performance.now() - tier0Started));
        const beaconPayload = JSON.stringify({
          routeTier: "client_faq",
          language,
          latencyMs,
          slug: clientHit.faq.slug,
        });
        if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
          navigator.sendBeacon("/api/telemetry", new Blob([beaconPayload], { type: "application/json" }));
        } else {
          void fetch("/api/telemetry", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: beaconPayload,
            keepalive: true,
          }).catch(() => undefined);
        }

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
    chatAbortRef.current?.abort();
    const abortController = new AbortController();
    chatAbortRef.current = abortController;

    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history, language }),
      signal: abortController.signal,
    });

    if (!response.ok) {
      const failure = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(failure?.error || "The guide could not answer.");
    }

    const routeTier = response.headers.get("X-Route-Tier") ?? "llm_rag";
    const interactionId = response.headers.get("X-Interaction-Id") ?? crypto.randomUUID();
    const presetSlug = response.headers.get("X-Preset-Slug");
    const presetVersion = response.headers.get("X-Preset-Version");
    const links = decodeHeaderJson<QuickLink[]>(response.headers.get("X-Quick-Links"), []);
    const allowedPlaces = decodeHeaderJson<string[]>(response.headers.get("X-Allowed-Places"), []);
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
            if (containsInventedPlace(sentence, allowedPlaces)) continue;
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
      : replyWithoutInventedPlaces(parsedReply, language, allowedPlaces);

    if (presetSlug) {
      queue.enqueuePreset(presetSlug, cleanReply, presetVersion);
    } else {
      if (!moodParsed) {
        speakBuffer = cleanReply;
      }
      const flushed = extractSpeakableSentences(stripSourceCitations(speakBuffer), true);
      for (const sentence of flushed.sentences) {
        if (containsInventedPlace(sentence, allowedPlaces)) continue;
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
      interactionId,
      queryText: heard,
      language,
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
      if (error instanceof DOMException && error.name === "AbortError") return;
      const message = error instanceof Error ? error.message : "The guide could not answer.";
      useStage.getState().setError(message);
      useStage.getState().resetPerformance();
      toast.error(message);
    } finally {
      busy.current = false;
    }
  }

  function voiceErrorMessage(code?: string) {
    const suffix = code ? ` (${code})` : "";
    if (code === "service-not-allowed") {
      if (locale === "zh-HK") {
        return `系統語音辨識服務未啟用（iPhone 請於「設定 → 一般 → 鍵盤」開啟「啟用聽寫」，或改用 Safari / 鍵盤輸入）。${suffix}`;
      }
      if (locale === "zh-CN") {
        return `系统语音识别服务未启用（iPhone 请在「设置 → 通用 → 键盘」开启「启用听写」，或改用 Safari / 键盘输入）。${suffix}`;
      }
      return `Speech recognition service is disabled. On iPhone, enable Dictation in Settings → General → Keyboard, or use Safari/keyboard.${suffix}`;
    }
    if (code === "audio-capture") {
      if (locale === "zh-HK") return `搵唔到可用嘅咪高峰，請檢查係咪有其他 App 佔用緊。${suffix}`;
      if (locale === "zh-CN") return `找不到可用的麦克风，请检查是否有其他应用正在占用。${suffix}`;
      return `No microphone was available. Check if another app is using it.${suffix}`;
    }
    if (code === "network") {
      if (locale === "zh-HK") return `語音辨識連線失敗，請檢查網絡或改用鍵盤輸入。${suffix}`;
      if (locale === "zh-CN") return `语音识别连接失败，请检查网络或改用键盘输入。${suffix}`;
      return `Speech recognition network error. Check your connection or use keyboard.${suffix}`;
    }
    if (locale === "zh-HK") return `瀏覽器唔允許語音輸入，請喺網站設定開啟咪高峰權限。${suffix}`;
    if (locale === "zh-CN") return `浏览器不允许语音输入，请在网站设置中开启麦克风权限。${suffix}`;
    return `Microphone access was blocked. Allow microphone permission in browser settings.${suffix}`;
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

  async function startMicCall(
    stream: MediaStream,
    context: AudioContext,
    transcribe: (samples: Float32Array) => Promise<{ text: string; language?: ReplyLanguage }>,
  ) {
    if (!callRef.current?.active) {
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
      return;
    }

    if (context.state === "suspended") await context.resume();

    const vad = createWebRtcVad(1);
    const source = context.createMediaStreamSource(stream);
    // Keep the Web Audio graph active on iOS Safari / iOS Chrome without playing mic audio back.
    const silentGain = context.createGain();
    silentGain.gain.value = 0;
    silentGain.connect(context.destination);

    let speaking = false;
    let silenceFrames = 0;
    let voicedFrames = 0;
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

    const finishUtterance = (manual = false) => {
      const trailingSilence = silenceFrames;
      const speechCount = voicedFrames;
      speaking = false;
      silenceFrames = 0;
      voicedFrames = 0;
      vad.reset();
      publishLevel(null, false);
      const trimCount = Math.max(0, trailingSilence - TRAILING_PAD_FRAMES);
      const clipped = trimCount > 0 ? voiced.slice(0, Math.max(0, voiced.length - trimCount)) : voiced;
      const samples = concatFrames(clipped);
      voiced = [];

      if (speechCount < MIN_VOICED_FRAMES || samples.length < 16000 * 0.35) {
        if (!manual && callRef.current?.active) {
          useStage.getState().setPhase("hearing");
          silenceRef.current?.arm();
        }
        return false;
      }

      if (!callRef.current?.active) return false;

      // Single-utterance tap-to-speak UX: release the mic immediately once the user finishes speaking
      // so the bar returns cleanly to the mic button while the guide transcribes and replies.
      transcribing = true;
      const turnId = voiceTurnNonce.current;
      stopListeningRef.current();
      useStage.getState().setPhase("thinking");
      useStage.getState().setExpression("thinking");

      void (async () => {
        try {
          const result = await transcribe(samples);
          if (voiceTurnNonce.current !== turnId) return;
          if (!result.text) {
            useStage.getState().resetPerformance();
            return;
          }
          await ask(result.text, result.language);
        } catch (error: unknown) {
          if (voiceTurnNonce.current !== turnId) return;
          const message = error instanceof Error ? error.message : "Listening failed.";
          toast.error(message);
          useStage.getState().resetPerformance();
        } finally {
          transcribing = false;
        }
      })();
      return true;
    };

    // Drop frames while a turn is being answered. Queueing them behind the reply
    // replayed stale audio and made the next utterance look like silence.
    const onFrame = (frame: Float32Array) => {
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
          voicedFrames = 0;
          voiced = [...preroll];
          silenceRef.current?.pause();
          useStage.getState().setPhase("hearing");
        }
        silenceFrames = 0;
        voicedFrames += 1;
        voiced.push(frame);
        if (voiced.length >= MAX_UTTERANCE_FRAMES) finishUtterance();
        return;
      }

      if (!speaking) return;
      silenceFrames += 1;
      voiced.push(frame);
      if (silenceFrames >= UTTERANCE_END_FRAMES) finishUtterance();
    };

    let disconnectProcessor = () => {};
    let workletReady = false;
    if (context.audioWorklet) {
      try {
        await context.audioWorklet.addModule("/vad-worklet.js");
        if (!callRef.current?.active) {
          silentGain.disconnect();
          source.disconnect();
          stream.getTracks().forEach((track) => track.stop());
          void context.close();
          return;
        }
        const node = new AudioWorkletNode(context, "vad-processor");
        node.port.onmessage = (event: MessageEvent<Float32Array>) => onFrame(event.data);
        source.connect(node);
        node.connect(silentGain);
        disconnectProcessor = () => {
          node.port.onmessage = null;
          node.disconnect();
        };
        workletReady = true;
      } catch {
        workletReady = false;
      }
    }

    if (!workletReady) {
      // Fallback for mobile browsers/WebViews where AudioWorklet is unavailable.
      const processor = context.createScriptProcessor(2048, 1, 1);
      const ratio = context.sampleRate / 16000;
      const pending: number[] = [];
      processor.onaudioprocess = (event) => {
        const channel = event.inputBuffer.getChannelData(0);
        for (let index = 0; index < channel.length; index += ratio) {
          pending.push(channel[Math.floor(index)] ?? 0);
        }
        while (pending.length >= 320) {
          onFrame(new Float32Array(pending.splice(0, 320)));
        }
      };
      source.connect(processor);
      processor.connect(silentGain);
      disconnectProcessor = () => {
        processor.onaudioprocess = null;
        processor.disconnect();
      };
    }

    const releaseMic = () => {
      disconnectProcessor();
      silentGain.disconnect();
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    };

    hearing.current = {
      stop: releaseMic,
      finishIfVoiced: () => (speaking && voicedFrames >= MIN_VOICED_FRAMES ? finishUtterance(true) : false),
    };
    markCallWaiting();
  }

  async function startListening(onEnd?: () => void) {
    if (callRef.current?.active || hearing.current) return;

    // Allow tapping the mic at any time to interrupt current speech and start a fresh voice question.
    voiceTurnNonce.current += 1;
    chatAbortRef.current?.abort();
    speechQueue.current?.stop();
    busy.current = false;

    if (typeof window !== "undefined" && !window.isSecureContext) {
      throw new Error(voiceHttpsMessage());
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(voiceUnsupportedMessage());
    }

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error(voiceUnsupportedMessage());
    }

    silenceRef.current = createCallSilence(() => {
      toast(t("silenceHangup", { seconds: Math.round(CALL_SILENCE_MS / 1000) }));
      stopListeningRef.current();
    });
    callRef.current = { active: true, onEnd: onEnd ?? null, listenAgain: null };

    // Create AudioContext synchronously inside the tap gesture so iOS Safari & iOS Chrome allow audio capture.
    const context = new AudioCtx();
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!callRef.current?.active) {
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
        return;
      }

      // Use the already-preloaded SenseVoice Small handle immediately; only show inline
      // progress if the visitor tapped the mic before the first background preload finished.
      let activeSenseVoice = senseVoice.current ?? getReadySenseVoice();
      if (!activeSenseVoice) {
        useStage.getState().setAsrLoading(5, "initializing");
        try {
          activeSenseVoice = await getSenseVoiceWasm((percent, stage) => {
            useStage.getState().setAsrLoading(percent >= 100 ? null : percent, stage);
          });
          senseVoice.current = activeSenseVoice;
        } finally {
          useStage.getState().setAsrLoading(null, null);
        }
      } else {
        senseVoice.current = activeSenseVoice;
      }
      if (!callRef.current?.active) {
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
        return;
      }

      await startMicCall(stream, context, (samples) => activeSenseVoice.transcribe(samples, locale));
      stream = null;
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      void context.close();
      useStage.getState().setAsrLoading(null, null);
      stopListeningRef.current();
      if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError")) {
        throw new Error(voiceErrorMessage(error.name));
      }
      throw error;
    }
  }

  function stopListening(submitIfVoiced = false) {
    if (submitIfVoiced && hearing.current?.finishIfVoiced?.()) {
      // finishUtterance already called stopListening(false) and started transcription.
      return;
    }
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

  stopListeningRef.current = () => stopListening(false);

  function stopSpeaking() {
    speechQueue.current?.stop();
  }

  return {
    ask,
    startListening,
    stopListening: () => stopListening(true),
    stopSpeaking,
    listening: () => Boolean(callRef.current?.active),
  };
}
