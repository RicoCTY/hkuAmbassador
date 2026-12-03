"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { StageChrome, restoreCharacter, restoreOrFetchRemoteModel } from "@/components/stage/stage-chrome";
import { useGuide } from "@/components/stage/use-guide";
import type { AppLocale } from "@/i18n/routing";
import { useSettings } from "@/stores/settings";

const Live2DStage = dynamic(() => import("@/components/stage/live2d-stage").then((mod) => mod.Live2DStage), {
  ssr: false,
});
const bundledLive2d = "/models/hku-guide/IMG_4052-1--live2d_clean.model3.json";

export function StageShell({ locale }: { locale: AppLocale }) {
  const guide = useGuide(locale);
  const hue = useSettings((state) => state.hue);
  const [live2d, setLive2d] = useState<ArrayBuffer | string | null>(null);
  const [listening, setListening] = useState(false);

  useEffect(() => {
    void useSettings.getState().hydrate();
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty("--hue", String(hue));
  }, [hue]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        // 1. Prefer admin-activated Live2D model from Supabase Storage (cached in OPFS by ID)
        const remoteRes = await fetch("/api/models/active").catch(() => null);
        if (remoteRes?.ok) {
          const json = (await remoteRes.json()) as { model?: { id: string; public_url: string } | null };
          if (json.model?.public_url) {
            const bytes = await restoreOrFetchRemoteModel(json.model.id, json.model.public_url);
            if (!cancelled && bytes) {
              setLive2d(bytes);
              return;
            }
          }
        }

        // 2. Fallback to the bundled campus guide if it is present in public/
        const shared = await fetch(bundledLive2d, { method: "HEAD" }).catch(() => null);
        if (shared?.ok) {
          if (!cancelled) setLive2d(bundledLive2d);
          return;
        }

        // 3. Fallback to browser-imported OPFS model
        const saved = await restoreCharacter();
        if (!cancelled && saved) setLive2d(saved);
      } catch {
        // The stage still answers by text and voice when no character model is available.
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="relative flex h-dvh min-h-0 flex-col overflow-hidden bg-background">
      <StageChrome
        locale={locale}
        listening={listening}
        onListen={async () => {
          setListening(true);
          try {
            await guide.startListening(() => setListening(false));
          } catch (error) {
            setListening(false);
            throw error;
          }
        }}
        onStop={() => {
          guide.stopListening();
          setListening(false);
        }}
        onAsk={guide.ask}
      >
        <Live2DStage model={live2d} />
      </StageChrome>
    </main>
  );
}
