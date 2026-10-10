"use client";

import { Icon } from "@iconify/react";
import { Camera, Mic, MicOff, Settings } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Drawer } from "vaul";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { track } from "@/lib/analytics";
import { Link, usePathname } from "@/i18n/navigation";
import { routing, type AppLocale } from "@/i18n/routing";
import { readBrowserFile, saveBrowserFile } from "@/lib/models/browser-store";
import { useSettings } from "@/stores/settings";
import { useStage } from "@/stores/stage";
import { MarkdownView } from "@/components/markdown/markdown-view";

export function StageChrome({
  locale,
  listening,
  onListen,
  onStop,
  onAsk,
  onImport,
}: {
  locale: AppLocale;
  listening: boolean;
  onListen: () => Promise<void>;
  onStop: () => void;
  onAsk: (text: string, visionNote?: string) => Promise<void>;
  onImport: (file: File) => Promise<void>;
}) {
  const t = useTranslations("stage");
  const pathname = usePathname();
  const phase = useStage((state) => state.phase);
  const partial = useStage((state) => state.partial);
  const turns = useStage((state) => state.turns);
  const continuous = useSettings((state) => state.continuous);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const latest = [...turns].reverse().find((turn) => turn.role === "assistant");
  const caption = partial || latest?.text || "";

  async function showCamera(file: File) {
    const settings = useSettings.getState();
    const body = new FormData();
    body.set("frame", file);
    body.set("provider", settings.visionProvider);
    body.set("model", settings.visionModel);
    const response = await fetch("/api/vision", { method: "POST", body });
    const json = (await response.json()) as { description?: string; error?: string };
    if (!response.ok || !json.description) {
      toast.error(json.error || "The camera could not be read.");
      return;
    }
    track("vision_used", { provider: settings.visionProvider });
    await onAsk("What am I showing you?", json.description);
  }

  return (
    <>
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 p-4 sm:p-6">
        <div>
          <p className="font-[family-name:var(--font-display)] text-3xl tracking-tight sm:text-5xl">{t("name")}</p>
          <p className="mt-1 max-w-md text-sm text-white/75">{t("tagline")}</p>
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="overlay-control flex shrink-0 rounded-full p-1 text-xs">
            {routing.locales.map((item) => (
              <Link
                key={item}
                href={pathname}
                locale={item}
                className={`whitespace-nowrap rounded-full px-2 py-1 ${item === locale ? "bg-white/15" : ""}`}
                hrefLang={item}
              >
                {item}
              </Link>
            ))}
          </div>
          <Button asChild size="icon" aria-label={t("settings")}>
            <Link href="/settings">
              <Settings className="size-4" />
            </Link>
          </Button>
        </div>
      </header>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">
        <div className="pointer-events-auto mx-auto grid max-w-3xl gap-3">
          {caption ? (
            <div className="overlay-control max-h-32 overflow-y-auto whitespace-pre-line rounded-xl px-4 py-3 text-sm leading-6" data-testid="caption">
              {caption}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="icon"
              variant="primary"
              aria-label={listening ? t("stop") : t("listen")}
              data-testid="mic"
              onClick={() => {
                if (listening) onStop();
                else void onListen().catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Microphone failed."));
              }}
            >
              {listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </Button>
            <Button size="icon" aria-label={t("camera")} onClick={() => cameraRef.current?.click()}>
              <Camera className="size-4" />
            </Button>
            <Button size="icon" aria-label={t("importModel")} onClick={() => fileRef.current?.click()}>
              <Icon icon="solar:user-rounded-linear" className="size-5" />
            </Button>
            <form
              className="flex min-w-[16rem] flex-1 gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void onAsk(draft).then(() => setDraft(""));
              }}
            >
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={t("placeholder")}
                aria-label={t("placeholder")}
                data-testid="composer"
                className="overlay-control h-11 flex-1 rounded-xl px-4 text-sm outline-none"
              />
              <Button type="submit" variant="primary">
                {t("send")}
              </Button>
            </form>
            <span className="text-xs uppercase tracking-[0.16em] text-white/60">
              {phase === "hearing" ? t("hearing") : phase === "thinking" ? t("thinking") : phase === "speaking" ? t("speaking") : continuous ? t("continuous") : ""}
            </span>
          </div>
          <Drawer.Root>
            <Drawer.Trigger asChild>
              <button type="button" className="overlay-control h-8 rounded-full px-3 text-xs md:hidden">
                {t("transcript")}
              </button>
            </Drawer.Trigger>
            <Drawer.Portal>
              <Drawer.Overlay className="fixed inset-0 z-[9999] bg-black/35" />
              <Drawer.Content className="fixed inset-x-0 bottom-0 z-[9999] mx-auto max-h-[90dvh] max-w-lg rounded-t-[32px] bg-[#10211b] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl outline-none">
                <Drawer.Handle className="mx-auto mt-3 h-1.5 w-12 rounded-full bg-white/30" />
                <Drawer.Title className="mt-4 text-xl font-semibold tracking-tight">{t("transcript")}</Drawer.Title>
                <TranscriptList />
              </Drawer.Content>
            </Drawer.Portal>
          </Drawer.Root>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".zip,.vrm,application/zip,model/vrm"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void onImport(file);
          event.target.value = "";
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void showCamera(file);
          event.target.value = "";
        }}
      />
    </>
  );
}

export function TranscriptList() {
  const t = useTranslations("stage");
  const turns = useStage((state) => state.turns);
  if (turns.length === 0) return <p className="py-6 text-sm text-white/60">{t("tagline")}</p>;
  return (
    <ol className="max-h-[60dvh] space-y-4 overflow-y-auto py-4">
      {turns.map((turn) => (
        <li key={turn.id} className="grid gap-2">
          <span className="text-xs uppercase tracking-[0.14em] text-white/50">{turn.role}</span>
          <MarkdownView markdown={turn.text} />
          {turn.sources?.length ? (
            <p className="text-xs text-white/55">
              {t("sources")}: {turn.sources.map((source) => source.title).join(", ")}
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export async function importCharacterFile(file: File) {
  const bytes = await file.arrayBuffer();
  if (file.name.toLowerCase().endsWith(".vrm")) {
    await saveBrowserFile("guide.vrm", bytes);
    await useSettings.getState().update({ renderer: "vrm" });
    return { kind: "vrm" as const, bytes };
  }
  await saveBrowserFile("live2d.zip", bytes);
  await useSettings.getState().update({ renderer: "live2d" });
  return { kind: "live2d" as const, bytes };
}

export async function restoreCharacter() {
  const [live2d, vrm] = await Promise.all([readBrowserFile("live2d.zip"), readBrowserFile("guide.vrm")]);
  return { live2d, vrm };
}
