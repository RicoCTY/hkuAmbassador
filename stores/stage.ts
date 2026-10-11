import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import type { Passage } from "@/lib/prompt";
import type { ReplyLanguage } from "@/lib/language";

export type Phase = "idle" | "hearing" | "thinking" | "speaking";

export type TranscriptTurn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  sources?: Passage[];
};

type StageState = {
  phase: Phase;
  mouthOpen: number;
  mouthForm: number;
  expression: string | null;
  motion: string | null;
  language: ReplyLanguage;
  partial: string;
  turns: TranscriptTurn[];
  error: string | null;
  setPhase: (phase: Phase) => void;
  setMouth: (open: number, form?: number) => void;
  setExpression: (value: string | null) => void;
  setMotion: (value: string | null) => void;
  setLanguage: (language: ReplyLanguage) => void;
  setPartial: (value: string) => void;
  addTurn: (turn: TranscriptTurn) => void;
  replaceTurns: (turns: TranscriptTurn[]) => void;
  setError: (value: string | null) => void;
  resetPerformance: () => void;
};

export const useStage = create<StageState>()(
  immer((set) => ({
    phase: "idle",
    mouthOpen: 0,
    mouthForm: 0,
    expression: null,
    motion: null,
    language: "en",
    partial: "",
    turns: [],
    error: null,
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
    replaceTurns: (turns) =>
      set((state) => {
        state.turns = turns;
      }),
    setError: (value) =>
      set((state) => {
        state.error = value;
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
