"use client";

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Group, Panel, Separator as ResizableSeparator } from "react-resizable-panels";
import { useMediaQuery } from "usehooks-ts";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  StageChrome,
  TranscriptList,
  importCharacterFile,
  restoreCharacter,
  restoreOrFetchRemoteModel,
} from "@/components/stage/stage-chrome";
import { useGuide } from "@/components/stage/use-guide";
import type { AppLocale } from "@/i18n/routing";
import { useSettings } from "@/stores/settings";

const Live2DStage = dynamic(() => import("@/components/stage/live2d-stage").then((mod) => mod.Live2DStage), {
  ssr: false,
});
const bundledLive2d = "/models/hiyori/runtime/hiyori_free_t08.model3.json";

export function StageShell({ locale }: { locale: AppLocale }) {
  const t = useTranslations("stage");
  const wide = useMediaQuery("(min-width: 768px)", { defaultValue: false, initializeWithValue: false });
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

        // 2. Fallback to bundled Hiyori model if present in public/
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

  const stage = (
    <div className="stage-bg relative h-full min-h-[70dvh] overflow-hidden">
      <Live2DStage model={live2d} />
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
        onImport={async (file) => {
          setLive2d(await importCharacterFile(file));
        }}
      />
    </div>
  );

  return (
    <main className="h-dvh">
      {wide ? (
        <Group orientation="horizontal" className="h-full">
          <Panel defaultSize={70} minSize={48}>
            {stage}
          </Panel>
          <ResizableSeparator className="w-1 bg-border transition-colors hover:bg-primary/60" />
          <Panel defaultSize={30} minSize={20} className="flex h-full flex-col bg-card">
            <div className="border-b px-5 py-4">
              <h2 className="text-lg font-semibold tracking-tight">{t("transcript")}</h2>
            </div>
            <ScrollArea className="flex-1 px-5 py-4">
              <TranscriptList />
            </ScrollArea>
          </Panel>
        </Group>
      ) : (
        stage
      )}
    </main>
  );
}
