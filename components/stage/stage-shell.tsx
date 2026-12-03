"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { ModelGate } from "@/components/stage/model-gate";
import { StageChrome, restoreCharacter, restoreOrFetchRemoteModel } from "@/components/stage/stage-chrome";
import { useGuide } from "@/components/stage/use-guide";
import type { AppLocale } from "@/i18n/routing";
import { useSettings } from "@/stores/settings";

const Live2DStage = dynamic(() => import("@/components/stage/live2d-stage").then((mod) => mod.Live2DStage), {
  ssr: false,
});
const bundledLive2d = "/models/hku-guide/hku-guide.model3.json";

export function StageShell({ locale }: { locale: AppLocale }) {
  const [entered, setEntered] = useState(false);
  const enter = useCallback(() => setEntered(true), []);
  if (!entered) return <ModelGate locale={locale} onEnter={enter} />;
  return <StageExperience locale={locale} />;
}

function StageExperience({ locale }: { locale: AppLocale }) {
  const guide = useGuide(locale);
  const hue = useSettings((state) => state.hue);
  const [live2d, setLive2d] = useState<ArrayBuffer | string | null>(null);
  const [modelProgress, setModelProgress] = useState<number | null>(8);
  const [listening, setListening] = useState(false);

  useEffect(() => {
    void useSettings.getState().hydrate();
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevOverscroll = html.style.overscrollBehavior;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      html.style.overscrollBehavior = prevOverscroll;
    };
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty("--hue", String(hue));
  }, [hue]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        if (!cancelled) setModelProgress(15);
        // 1. Prefer admin-activated Live2D model from Supabase Storage (cached in OPFS by ID)
        const remoteRes = await fetch("/api/models/active").catch(() => null);
        if (remoteRes?.ok) {
          const json = (await remoteRes.json()) as { model?: { id: string; public_url: string } | null };
          if (json.model?.public_url) {
            const bytes = await restoreOrFetchRemoteModel(json.model.id, json.model.public_url, (fraction) => {
              if (!cancelled) setModelProgress(15 + fraction * 25);
            });
            if (!cancelled && bytes) {
              setModelProgress(40);
              setLive2d(bytes);
              return;
            }
          }
        }

        // 2. Fallback to the bundled campus guide if it is present in public/
        const shared = await fetch(bundledLive2d, { method: "HEAD" }).catch(() => null);
        if (shared?.ok) {
          if (!cancelled) {
            setModelProgress(35);
            setLive2d(bundledLive2d);
          }
          return;
        }

        // 3. Fallback to browser-imported OPFS model
        const saved = await restoreCharacter();
        if (!cancelled && saved) {
          setModelProgress(40);
          setLive2d(saved);
          return;
        }

        if (!cancelled) setModelProgress(null);
      } catch {
        // The stage still answers by text and voice when no character model is available.
        if (!cancelled) setModelProgress(null);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="fixed inset-0 flex h-dvh w-screen flex-col overflow-hidden overscroll-none bg-background">
      <StageChrome
        locale={locale}
        listening={listening}
        modelProgress={modelProgress}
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
        <Live2DStage
          model={live2d}
          onProgress={(percent) => setModelProgress((prev) => (prev === null ? null : Math.max(prev, percent)))}
          onReady={() => {
            setModelProgress(100);
            window.setTimeout(() => setModelProgress(null), 220);
          }}
          onError={() => setModelProgress(null)}
        />
      </StageChrome>
    </main>
  );
}
