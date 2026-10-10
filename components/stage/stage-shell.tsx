"use client";

import dynamic from "next/dynamic";
import { motion } from "framer-motion";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { useMediaQuery } from "usehooks-ts";
import { toast } from "sonner";
import { TranscriptList, StageChrome, importCharacterFile, restoreCharacter } from "@/components/stage/stage-chrome";
import { useGuide } from "@/components/stage/use-guide";
import { useLiveKit } from "@/components/stage/use-livekit";
import type { AppLocale } from "@/i18n/routing";
import { useSettings } from "@/stores/settings";

const Live2DStage = dynamic(() => import("@/components/stage/live2d-stage").then((mod) => mod.Live2DStage), { ssr: false });
const VrmStage = dynamic(() => import("@/components/stage/vrm-stage").then((mod) => mod.VrmStage), { ssr: false });
const bundledLive2d = "/models/hiyori/runtime/hiyori_free_t08.model3.json";

export function StageShell({ locale }: { locale: AppLocale }) {
  const t = useTranslations("stage");
  const wide = useMediaQuery("(min-width: 768px)", { defaultValue: false, initializeWithValue: false });
  const guide = useGuide(locale);
  const renderer = useSettings((state) => state.renderer);
  const continuous = useSettings((state) => state.continuous);
  const hue = useSettings((state) => state.hue);
  const livekit = useLiveKit(continuous);
  const [live2d, setLive2d] = useState<ArrayBuffer | string | null>(null);
  const [vrmUrl, setVrmUrl] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [coreReady, setCoreReady] = useState(true);
  const [modelChecked, setModelChecked] = useState(false);

  useEffect(() => {
    document.documentElement.style.setProperty("--hue", String(hue));
  }, [hue]);

  useEffect(() => {
    setCoreReady(Boolean(window.Live2DCubismCore));
    let cancelled = false;
    const load = async () => {
      try {
        const shared = await fetch(bundledLive2d, { method: "HEAD" });
        if (shared.ok) {
          if (!cancelled) setLive2d(bundledLive2d);
          return;
        }
        const files = await restoreCharacter();
        if (cancelled) return;
        if (files.live2d) setLive2d(files.live2d);
        if (files.vrm) setVrmUrl(URL.createObjectURL(new Blob([files.vrm])));
      } finally {
        if (!cancelled) setModelChecked(true);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (livekit === "waiting") toast.message(t("agentMissing"));
    if (livekit === "connected") toast.message(t("connected"));
  }, [livekit, t]);

  const stage = (
    <div className="stage-bg relative h-full min-h-[70dvh] overflow-hidden">
      {renderer === "vrm" ? <VrmStage url={vrmUrl} /> : <Live2DStage model={live2d} />}
      {modelChecked && !live2d && renderer !== "vrm" ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center px-6">
          <div className="solid-panel max-w-md rounded-3xl p-6" data-testid="model-setup">
            <h2 className="font-[family-name:var(--font-display)] text-3xl">{t("setupTitle")}</h2>
            <p className="mt-3 text-sm leading-6 text-white/75">{t("setupBody")}</p>
            {!coreReady ? <p className="mt-3 text-sm text-[var(--gold)]">{t("coreMissing")}</p> : null}
          </div>
        </div>
      ) : null}
      <StageChrome
        locale={locale}
        listening={listening}
        onListen={async () => {
          if (continuous) {
            toast.message(t("continuousHint"));
            return;
          }
          await guide.startListening();
          setListening(true);
        }}
        onStop={() => {
          guide.stopListening();
          setListening(false);
        }}
        onAsk={guide.ask}
        onImport={async (file) => {
          const imported = await importCharacterFile(file);
          if (imported.kind === "vrm") setVrmUrl(URL.createObjectURL(new Blob([imported.bytes])));
          else setLive2d(imported.bytes);
        }}
      />
    </div>
  );

  return (
    <motion.main initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }} className="h-dvh">
      {wide ? (
        <Group orientation="horizontal" className="h-full">
          <Panel defaultSize={72} minSize={48}>
            {stage}
          </Panel>
          <Separator className="w-1.5 bg-white/10" />
          <Panel defaultSize={28} minSize={18} className="solid-panel overflow-y-auto px-5 py-6">
            <h2 className="text-xl font-semibold tracking-tight">{t("transcript")}</h2>
            <TranscriptList />
          </Panel>
        </Group>
      ) : (
        stage
      )}
    </motion.main>
  );
}
