import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import type { Passage } from "@/lib/prompt";
import type { AvatarMood, QuickLink } from "@/lib/rag/faq-utils";
import type { ReplyLanguage } from "@/lib/language";

export type Phase = "idle" | "hearing" | "thinking" | "speaking";

export type TranscriptTurn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  sources?: Passage[];
  links?: QuickLink[];
  routeTier?: string;
  interactionId?: string;
  queryText?: string;
  language?: ReplyLanguage;
  feedback?: 1 | -1;
};

type StageState = {
  phase: Phase;
  mouthOpen: number;
  mouthForm: number;
  expression: AvatarMood | "talk" | null;
  motion: string | null;
  motionNonce: number;
  language: ReplyLanguage;
  partial: string;
  turns: TranscriptTurn[];
  error: string | null;
  asrProgress: number | null;
  asrStage: string | null;
  /** 0–1 microphone energy while a live call is open. */
  voiceLevel: number;
  setPhase: (phase: Phase) => void;
  setMouth: (open: number, form?: number) => void;
  setExpression: (value: AvatarMood | "talk" | null) => void;
  setMotion: (value: string | null) => void;
  setLanguage: (language: ReplyLanguage) => void;
  setPartial: (value: string) => void;
  addTurn: (turn: TranscriptTurn) => void;
  setTurnFeedback: (turnId: string, vote: 1 | -1) => void;
  replaceTurns: (turns: TranscriptTurn[]) => void;
  setError: (value: string | null) => void;
  setAsrLoading: (progress: number | null, stage?: string | null) => void;
  setVoiceLevel: (level: number) => void;
  resetPerformance: () => void;
};

export const useStage = create<StageState>()(
  immer((set) => ({
    phase: "idle",
    mouthOpen: 0,
    mouthForm: 0,
    expression: null,
    motion: null,
    motionNonce: 0,
    language: "en",
    partial: "",
    turns: [],
    error: null,
    asrProgress: null,
    asrStage: null,
    voiceLevel: 0,
    setPhase: (phase) =>
      set((state) => {
        state.phase = phase;
      }),
    setMouth: (open, form = 0) =>
      set((state) => {
        state.mouthOpen = open;
        state.mouthForm = form;
      }),
    setExpression: (value) =>
      set((state) => {
        state.expression = value;
      }),
    setMotion: (value) =>
      set((state) => {
        state.motion = value;
        if (value) state.motionNonce += 1;
      }),
    setLanguage: (language) =>
      set((state) => {
        state.language = language;
      }),
    setPartial: (value) =>
      set((state) => {
        state.partial = value;
      }),
    addTurn: (turn) =>
      set((state) => {
        state.turns.push(turn);
      }),
    setTurnFeedback: (turnId, vote) =>
      set((state) => {
        const turn = state.turns.find((item) => item.id === turnId);
        if (turn) turn.feedback = vote;
      }),
    replaceTurns: (turns) =>
      set((state) => {
        state.turns = turns;
      }),
    setError: (value) =>
      set((state) => {
        state.error = value;
      }),
    setAsrLoading: (progress, stage = null) =>
      set((state) => {
        state.asrProgress = progress;
        state.asrStage = stage;
      }),
    setVoiceLevel: (level) =>
      set((state) => {
        state.voiceLevel = level;
      }),
    resetPerformance: () =>
      set((state) => {
        state.phase = "idle";
        state.mouthOpen = 0;
        state.mouthForm = 0;
        state.motion = null;
        state.expression = null;
        state.partial = "";
      }),
  })),
);
