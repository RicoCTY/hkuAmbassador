"use client";

import { Camera, ExternalLink, MessageSquare, Mic, MicOff, Send, Settings, Sparkles, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { MarkdownView } from "@/components/markdown/markdown-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Link, usePathname } from "@/i18n/navigation";
import { routing, type AppLocale } from "@/i18n/routing";
import { readBrowserFile, saveBrowserFile } from "@/lib/models/browser-store";
import { useStage } from "@/stores/stage";

const localeShortLabel: Record<AppLocale, string> = {
  en: "EN",
  "zh-HK": "繁粵",
  "zh-CN": "简中",
};

const starterChips: Record<AppLocale, string[]> = {
  en: ["HKU MTR Station exits", "Main Library hours", "Centennial Campus"],
  "zh-HK": ["港鐵邊個出口去港大？", "總圖書館幾點開？", "百周年校園喺邊度？"],
  "zh-CN": ["港大地铁站哪个出口？", "总图书馆几点开放？", "百周年校园在哪里？"],
};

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
  onAsk: (text: string, image?: string) => Promise<void>;
  onImport: (file: File) => Promise<void>;
}) {
  const t = useTranslations("stage");
  const pathname = usePathname();
  const phase = useStage((state) => state.phase);
  const partial = useStage((state) => state.partial);
  const turns = useStage((state) => state.turns);
  const asrProgress = useStage((state) => state.asrProgress);
  const asrStage = useStage((state) => state.asrStage);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");

  const latest = [...turns].reverse().find((turn) => turn.role === "assistant");
  const caption = partial || latest?.text || "";
  const latestLinks = !partial ? latest?.links ?? [] : [];

  async function showCamera(file: File) {
    const image = await photoDataUrl(file);
    const question = draft.trim() || t("cameraAsk");
    await onAsk(question, image);
    setDraft("");
  }

  const phaseLabel =
    phase === "hearing"
      ? t("hearing")
      : phase === "thinking"
        ? t("thinking")
        : phase === "speaking"
          ? t("speaking")
          : null;

  return (
    <>
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 p-4 sm:p-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <p className="font-[family-name:var(--font-display)] text-2xl tracking-tight sm:text-4xl">{t("name")}</p>
            {phaseLabel ? (
              <Badge variant="secondary" className="overlay-surface gap-1 text-xs">
                <Sparkles className="size-3 text-[var(--gold)]" />
                {phaseLabel}
              </Badge>
            ) : null}
          </div>
          <p className="max-w-md text-xs text-muted-foreground sm:text-sm">{t("tagline")}</p>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <div className="overlay-surface flex shrink-0 items-center gap-0.5 rounded-full p-1">
            {routing.locales.map((item) => (
              <Button
                key={item}
                asChild
                size="sm"
                variant={item === locale ? "secondary" : "ghost"}
                className="h-7 rounded-full px-2.5 text-xs"
              >
                <Link href={pathname} locale={item} hrefLang={item}>
                  {localeShortLabel[item]}
                </Link>
              </Button>
            ))}
          </div>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button asChild size="icon" variant="secondary" className="overlay-surface rounded-full" aria-label={t("settings")}>
                <Link href="/settings">
                  <Settings className="size-4" />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("settings")}</TooltipContent>
          </Tooltip>
        </div>
      </header>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6">
        <div className="pointer-events-auto mx-auto grid max-w-3xl gap-2.5">
          {asrProgress !== null ? (
            <Card className="overlay-surface border-border/70 py-0">
              <CardContent className="grid gap-1.5 px-4 py-3">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{t("asrLoading")} ({asrStage ?? "wasm"})</span>
                  <span>{asrProgress}%</span>
                </div>
                <Progress value={asrProgress} className="h-1.5" />
              </CardContent>
            </Card>
          ) : null}

          {caption ? (
            <Card className="overlay-surface border-border/70 py-0">
              <CardContent className="grid gap-2 px-4 py-3">
                <div className="max-h-32 overflow-y-auto whitespace-pre-line text-sm leading-6" data-testid="caption">
                  {caption}
                </div>
                {latestLinks.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {latestLinks.map((link) => (
                      <Button key={link.url} asChild size="sm" variant="secondary" className="h-7 gap-1 rounded-full text-xs">
                        <a href={link.url} target="_blank" rel="noreferrer">
                          {link.label}
                          <ExternalLink className="size-3" />
                        </a>
                      </Button>
                    ))}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {starterChips[locale].map((chip) => (
                <Button
                  key={chip}
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="overlay-surface h-8 rounded-full text-xs"
                  onClick={() => void onAsk(chip)}
                >
                  {chip}
                </Button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  variant={listening ? "destructive" : "default"}
                  className="size-11 shrink-0 rounded-full"
                  aria-label={listening ? t("stop") : t("listen")}
                  data-testid="mic"
                  onClick={() => {
                    if (listening) onStop();
                    else
                      void onListen().catch((error: unknown) =>
                        toast.error(error instanceof Error ? error.message : "Microphone failed."),
                      );
                  }}
                >
                  {listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{listening ? t("stop") : t("listen")}</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  variant="secondary"
                  className="overlay-surface size-11 shrink-0 rounded-full"
                  aria-label={t("camera")}
                  data-testid="camera"
                  onClick={() => cameraRef.current?.click()}
                >
                  <Camera className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("camera")}</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  variant="secondary"
                  className="overlay-surface hidden size-11 shrink-0 rounded-full sm:inline-flex"
                  aria-label={t("importModel")}
                  onClick={() => fileRef.current?.click()}
                >
                  <UserRound className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("importModel")}</TooltipContent>
            </Tooltip>

            <form
              className="flex min-w-0 flex-1 gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void onAsk(draft).then(() => setDraft(""));
              }}
            >
              <Input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={t("placeholder")}
                aria-label={t("placeholder")}
                data-testid="composer"
                className="overlay-surface h-11 flex-1 rounded-full px-4 text-sm"
              />
              <Button type="submit" className="h-11 shrink-0 rounded-full px-4">
                <Send className="size-4 sm:mr-1.5" />
                <span className="hidden sm:inline">{t("send")}</span>
              </Button>
            </form>
          </div>

          <div className="flex items-center justify-between md:hidden">
            <Drawer>
              <DrawerTrigger asChild>
                <Button variant="secondary" size="sm" className="overlay-surface h-8 gap-1.5 rounded-full text-xs">
                  <MessageSquare className="size-3.5" />
                  {t("transcript")} ({turns.length})
                </Button>
              </DrawerTrigger>
              <DrawerContent className="max-h-[85dvh] px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <DrawerHeader className="px-1">
                  <DrawerTitle>{t("transcript")}</DrawerTitle>
                </DrawerHeader>
                <ScrollArea className="h-[60dvh] pr-2">
                  <TranscriptList />
                </ScrollArea>
              </DrawerContent>
            </Drawer>
          </div>
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".zip,application/zip"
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
        data-testid="camera-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void showCamera(file).catch((error: unknown) => {
              toast.error(error instanceof Error ? error.message : "The camera could not be read.");
            });
          }
          event.target.value = "";
        }}
      />
    </>
  );
}

async function photoDataUrl(file: File) {
  const bitmap = await createImageBitmap(file);
  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = Math.min(1, 1280 / longest);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The camera could not be read.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const url = canvas.toDataURL("image/jpeg", 0.82);
  if (url.length > 1_800_000) throw new Error("That photo is too large. Move closer and try again.");
  return url;
}

export function TranscriptList() {
  const t = useTranslations("stage");
  const turns = useStage((state) => state.turns);
  if (turns.length === 0) return <p className="py-6 text-sm text-muted-foreground">{t("tagline")}</p>;
  return (
    <ol className="space-y-4 py-2">
      {turns.map((turn) => (
        <li key={turn.id} className="grid gap-1.5 rounded-xl border bg-background/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{turn.role}</span>
            {turn.routeTier ? (
              <Badge variant="outline" className="h-5 text-[10px] uppercase">
                {turn.routeTier}
              </Badge>
            ) : null}
          </div>
          <MarkdownView markdown={turn.text} />
          {turn.links?.length ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {turn.links.map((link) => (
                <Button key={link.url} asChild size="sm" variant="secondary" className="h-6 gap-1 rounded-full text-xs">
                  <a href={link.url} target="_blank" rel="noreferrer">
                    {link.label}
                    <ExternalLink className="size-3" />
                  </a>
                </Button>
              ))}
            </div>
          ) : null}
          {turn.sources?.length ? (
            <p className="text-xs text-muted-foreground">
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
  await saveBrowserFile("live2d.zip", bytes);
  return bytes;
}

export async function restoreCharacter() {
  return readBrowserFile("live2d.zip");
}

export async function restoreOrFetchRemoteModel(id: string, url: string): Promise<ArrayBuffer | null> {
  const cacheKey = `live2d-remote-${id}.zip`;
  const cached = await readBrowserFile(cacheKey);
  if (cached) return cached;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bytes = await res.arrayBuffer();
    await saveBrowserFile(cacheKey, bytes);
    return bytes;
  } catch {
    return null;
  }
}
