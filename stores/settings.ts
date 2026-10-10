"use client";

import { get, set } from "idb-keyval";
import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { defaultSettings, settingsSchema, type GuideSettings } from "@/lib/settings/schema";

const key = "hku-guide-settings";

type SettingsState = GuideSettings & {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  update: (patch: Partial<GuideSettings>) => Promise<void>;
};

export const useSettings = create<SettingsState>()(
  immer((setState, getState) => ({
    ...defaultSettings,
    hydrated: false,
    hydrate: async () => {
      const stored = await get(key);
      const parsed = settingsSchema.safeParse(stored);
      setState((state) => {
        if (parsed.success) Object.assign(state, parsed.data);
        state.hydrated = true;
      });
    },
    update: async (patch) => {
      setState((state) => {
        Object.assign(state, patch);
      });
      const current = getState();
      const parsed = settingsSchema.parse({
        hue: current.hue,
        chatProvider: current.chatProvider,
        chatModel: current.chatModel,
        sttProvider: current.sttProvider,
        ttsProvider: current.ttsProvider,
        embeddingProvider: current.embeddingProvider,
        visionProvider: current.visionProvider,
        visionModel: current.visionModel,
        renderer: current.renderer,
        continuous: current.continuous,
      });
      await set(key, parsed);
    },
  })),
);
