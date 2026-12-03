"use client";

import { ExternalLink, MessageSquare, Mic, PhoneOff, Send, Settings } from "lucide-react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";
import { MarkdownView } from "@/components/markdown/markdown-view";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { routing, type AppLocale } from "@/i18n/routing";
import { readBrowserFile, saveBrowserFile } from "@/lib/models/browser-store";
import { cn } from "@/lib/utils";
import { useStage, type TranscriptTurn } from "@/stores/stage";

const localeShortLabel: Record<AppLocale, string> = {
  en: "EN",
  "zh-HK": "繁粵",
  "zh-CN": "简中",
};

const starterChips: Record<AppLocale, string[]> = {
  en: ["Where is HKU?", "Which MTR exit?", "Where to eat?", "How do I visit?"],
  "zh-HK": ["港大喺邊度？", "邊個出口？", "邊度食飯？", "點樣參觀？"],
  "zh-CN": ["港大在哪里？", "哪个出口？", "哪里吃饭？", "怎么参观？"],
};

const WAVE_BARS = 23;

function LocaleSwitch({ locale, pathname }: { locale: AppLocale; pathname: string }) {
  const router = useRouter();
  const index = Math.max(0, routing.locales.indexOf(locale));
  const [thumb, setThumb] = useState(index);
  const pending = useRef<number | null>(null);

  useEffect(() => {
    setThumb(index);
  }, [index]);

  useEffect(() => {
    return () => {
      if (pending.current !== null) window.clearTimeout(pending.current);
    };
  }, []);

  const moveTo = (item: AppLocale) => {
    const next = routing.locales.indexOf(item);
    if (next < 0 || next === thumb) return;
    setThumb(next);
    if (pending.current !== null) window.clearTimeout(pending.current);
    pending.current = window.setTimeout(() => {
      pending.current = null;
      router.replace(pathname, { locale: item });
    }, 280);
  };

  return (
    <div className="relative grid h-11 grid-cols-3 rounded-full bg-[#e7f0eb] p-1" aria-label="Language">
      <span
        aria-hidden
        className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-primary shadow-[0_2px_8px_rgba(14,61,44,0.28)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
        style={{ transform: `translateX(${thumb * 100}%)` }}
      />
      {routing.locales.map((item) => {
        const selected = routing.locales[thumb] === item;
        return (
          <Link
            key={item}
            href={pathname}
            locale={item}
            hrefLang={item}
            aria-current={item === locale ? "page" : undefined}
            className={cn(
              "relative z-10 inline-flex items-center justify-center rounded-full px-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none",
              selected ? "text-white" : "text-[#143028]",
            )}
            onClick={(event) => {
              if (item === locale) {
                event.preventDefault();
                return;
              }
              if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
              event.preventDefault();
              moveTo(item);
            }}
          >
            {localeShortLabel[item]}
          </Link>
        );
      })}
    </div>
  );
}

export function StageChrome({
  locale,
  listening,
  onListen,
  onStop,
  onAsk,
  children,
}: {
  locale: AppLocale;
  listening: boolean;
  onListen: () => Promise<void>;
  onStop: () => void;
  onAsk: (text: string) => Promise<void>;
  children: ReactNode;
}) {
  const t = useTranslations("stage");
  const pathname = usePathname();
  const phase = useStage((state) => state.phase);
  const partial = useStage((state) => state.partial);
  const turns = useStage((state) => state.turns);
  const asrProgress = useStage((state) => state.asrProgress);
  const asrStage = useStage((state) => state.asrStage);
  const [draft, setDraft] = useState("");

  const phaseLabel =
    phase === "hearing" ? t("hearing") : phase === "thinking" ? t("thinking") : phase === "speaking" ? t("speaking") : null;

  return (
    <>
      <header className="z-20 flex shrink-0 flex-col items-center gap-2 border-b border-black/[0.06] bg-white px-4 py-2.5 sm:grid sm:h-16 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center sm:gap-3 sm:py-0">
        <h1 className="flex w-full justify-center sm:col-start-2">
          <Image
            src="/hku-logo.png"
            alt="The University of Hong Kong"
            width={804}
            height={168}
            priority
            unoptimized
            className="h-10 w-auto max-w-full object-contain sm:h-11 sm:max-w-[min(22rem,calc(100vw-22rem))]"
          />
        </h1>

        <div className="flex w-full items-center justify-end gap-2 sm:col-start-3 sm:w-auto">
          <LocaleSwitch locale={locale} pathname={pathname} />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                asChild
                size="icon"
                variant="outline"
                className="size-11 rounded-full border-black/10 bg-white"
                aria-label={t("settings")}
              >
                <Link href="/settings">
                  <Settings className="size-4" />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("settings")}</TooltipContent>
          </Tooltip>
        </div>
      </header>

      <div className="stage-bg relative min-h-32 flex-1">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-[14%] bottom-[8%] h-24 rounded-[100%] bg-[radial-gradient(closest-side,rgba(14,61,44,0.1),transparent)]"
        />
        {children}
      </div>

      <footer className="z-20 shrink-0 rounded-t-[28px] bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-14px_40px_rgba(16,32,24,0.06)]">
        <div className="mx-auto grid w-full max-w-2xl gap-2.5">
          <p className="sr-only" aria-live="polite">
            {listening ? (phaseLabel ?? t("callLive")) : ""}
          </p>

          {asrProgress !== null ? (
            <div className="grid gap-1.5 rounded-2xl border border-black/[0.06] bg-[#f7faf8] px-4 py-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {t("asrLoading")} ({asrStage ?? "wasm"})
                </span>
                <span>{asrProgress}%</span>
              </div>
              <Progress value={asrProgress} className="h-1.5" />
            </div>
          ) : null}

          <section className="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-[0_8px_28px_rgba(16,32,24,0.05)]">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-black/[0.06] px-3.5 py-2">
              <p className="truncate text-sm font-semibold text-[#14211b]">{t("name")}</p>
              <HistoryDialog />
            </div>

            {turns.length === 0 ? (
              <div className="grid shrink-0 gap-2.5 px-3.5 py-3">
                <p className="text-sm leading-6 text-muted-foreground">{t("tagline")}</p>
                <div className="flex flex-wrap gap-2">
                  {starterChips[locale].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      className="min-h-11 cursor-pointer rounded-full border border-primary/15 bg-[#f7faf8] px-3.5 text-xs font-medium text-primary transition-colors hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                      onClick={() => void onAsk(chip)}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ChatThread
                partial={partial}
                showCaption
                className="px-3 py-3"
                style={{
                  maxHeight: listening
                    ? "max(4.5rem, min(9rem, calc(100dvh - 36rem)))"
                    : "min(13.5rem, calc(100dvh - 32rem))",
                }}
              />
            )}
          </section>

          <form
            className="flex shrink-0 items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const text = draft.trim();
              if (!text) return;
              setDraft("");
              void onAsk(text);
            }}
          >
            <Input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t("placeholder")}
              aria-label={t("placeholder")}
              data-testid="composer"
              className="h-12 flex-1 rounded-full border-black/10 bg-[#f7f8f7] px-4 text-base shadow-none md:text-base"
            />
            <Button type="submit" className="h-12 shrink-0 rounded-full px-4" aria-label={t("send")}>
              <Send className="size-4" />
              {t("send")}
            </Button>
          </form>

          {listening ? (
            <div className="call-rise flex shrink-0 flex-col items-center gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                <span className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse" />
                {phaseLabel ?? t("callLive")}
              </div>
              <CallWave active={listening} speaking={phase === "speaking"} />
              {phase === "hearing" || phase === "idle" ? (
                <p className="max-w-xs text-center text-[11px] leading-4 text-muted-foreground">{t("callHint")}</p>
              ) : null}
            </div>
          ) : null}

          <div className="flex shrink-0 justify-center pb-0.5">
            <button
              type="button"
              className="flex cursor-pointer flex-col items-center gap-1.5 focus-visible:outline-none"
              aria-pressed={listening}
              aria-label={listening ? t("endCall") : t("listen")}
              data-testid="mic"
              onClick={() => {
                if (listening) onStop();
                else
                  void onListen().catch((error: unknown) =>
                    toast.error(error instanceof Error ? error.message : "Microphone failed."),
                  );
              }}
            >
              <span
                className={cn(
                  "relative grid size-[72px] place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_12px_28px_rgba(14,61,44,0.28)] transition-transform active:scale-95",
                  listening && "ring-4 ring-primary/20",
                )}
              >
                {listening ? (
                  <span className="absolute inset-[-7px] animate-ping rounded-full bg-primary/15 motion-reduce:hidden" />
                ) : null}
                {listening ? <PhoneOff className="relative size-7" /> : <Mic className="size-7" />}
              </span>
              <span className="text-[11px] font-semibold tracking-wide text-primary">
                {listening ? t("endCall") : t("listen")}
              </span>
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}

function HistoryDialog() {
  const t = useTranslations("stage");
  const count = useStage((state) => state.turns.length);

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 shrink-0 rounded-full border-black/10 bg-white px-3 text-xs"
          data-testid="history"
        >
          <MessageSquare className="size-3.5" />
          {t("transcript")}
          {count > 0 ? <span className="tabular-nums text-muted-foreground">{count}</span> : null}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[min(720px,86dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="border-b border-black/[0.06] px-5 py-4 pr-12">
          <DialogTitle>{t("transcript")}</DialogTitle>
          <DialogDescription>{t("tagline")}</DialogDescription>
        </DialogHeader>
        <ChatThread className="max-h-[min(60dvh,520px)] px-4 py-4" />
      </DialogContent>
    </Dialog>
  );
}

function ChatThread({
  className,
  style,
  partial = "",
  showCaption = false,
}: {
  className?: string;
  style?: CSSProperties;
  partial?: string;
  showCaption?: boolean;
}) {
  const t = useTranslations("stage");
  const turns = useStage((state) => state.turns);
  const phase = useStage((state) => state.phase);
  const scroller = useRef<HTMLDivElement>(null);
  const captionTurnId =
    showCaption && !partial ? ([...turns].reverse().find((turn) => turn.role === "assistant")?.id ?? null) : null;

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (el.scrollHeight <= el.clientHeight + 1) {
      el.scrollTop = 0;
      return;
    }
    const last = el.querySelector("li:last-child");
    if (!last) return;
    const top = last.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    el.scrollTop = Math.max(0, top - 8);
  }, [turns, partial, phase]);

  if (turns.length === 0 && !partial) {
    return <p className="px-1 py-6 text-sm text-muted-foreground">{t("tagline")}</p>;
  }

  return (
    <div ref={scroller} className={cn("overflow-y-auto", className)} style={style}>
      <ol className="space-y-3">
        {turns.map((turn) => (
          <TurnBubble key={turn.id} turn={turn} caption={turn.id === captionTurnId} />
        ))}
        {partial ? (
          <li className="flex justify-start">
            <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-[#f3f6f4] px-3.5 py-2.5 text-foreground">
              <p className="mb-1 text-[10px] font-semibold tracking-wide text-primary">{t("guide")}</p>
              <div className="text-sm leading-6 whitespace-pre-wrap" data-testid={showCaption ? "caption" : undefined}>
                {partial}
              </div>
            </div>
          </li>
        ) : null}
        {phase === "thinking" && !partial && turns[turns.length - 1]?.role === "user" ? (
          <li className="flex justify-start">
            <div className="rounded-2xl rounded-bl-md bg-[#f3f6f4] px-3.5 py-2.5">
              <p className="mb-1 text-[10px] font-semibold tracking-wide text-primary">{t("guide")}</p>
              <span className="inline-flex h-6 items-center gap-1" aria-label={t("thinking")}>
                <span className="hku-dot size-1.5 rounded-full bg-primary" />
                <span className="hku-dot size-1.5 rounded-full bg-primary [animation-delay:150ms]" />
                <span className="hku-dot size-1.5 rounded-full bg-primary [animation-delay:300ms]" />
              </span>
            </div>
          </li>
        ) : null}
      </ol>
    </div>
  );
}

function TurnBubble({ turn, caption }: { turn: TranscriptTurn; caption: boolean }) {
  const t = useTranslations("stage");
  const mine = turn.role === "user";

  return (
    <li className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-3.5 py-2.5",
          mine ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-[#f3f6f4] text-foreground",
        )}
      >
        <p className={cn("mb-1 text-[10px] font-semibold tracking-wide", mine ? "text-white/75" : "text-primary")}>
          {mine ? t("you") : t("guide")}
        </p>
        {mine ? (
          <p className="text-sm leading-6 whitespace-pre-wrap">{turn.text}</p>
        ) : (
          <div data-testid={caption ? "caption" : undefined}>
            <MarkdownView markdown={turn.text} />
          </div>
        )}
        {turn.links?.length ? (
          <div className="flex flex-wrap gap-1.5 pt-2">
            {turn.links.map((link) => (
              <Button
                key={link.url}
                asChild
                size="sm"
                variant="secondary"
                className="h-7 gap-1 rounded-full bg-white text-xs text-primary"
              >
                <a href={link.url} target="_blank" rel="noreferrer">
                  {link.label}
                  <ExternalLink className="size-3" />
                </a>
              </Button>
            ))}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function CallWave({ active, speaking }: { active: boolean; speaking: boolean }) {
  const level = useStage((state) => state.voiceLevel);
  const mouthOpen = useStage((state) => state.mouthOpen);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!active) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const loop = (now: number) => {
      setTick(now);
      frame = window.requestAnimationFrame(loop);
    };
    frame = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(frame);
  }, [active]);

  const energy = speaking ? Math.min(1, 0.35 + mouthOpen * 0.9) : 0.22 + Math.min(1, level) * 0.78;

  return (
    <div
      className="flex h-12 w-[min(100%,280px)] items-end justify-center gap-[3px] rounded-full bg-[#e7f3ec] px-4"
      aria-hidden
    >
      {Array.from({ length: WAVE_BARS }, (_, index) => {
        const wave = (Math.sin(tick / 170 + index * 0.55) + 1) / 2;
        const center = Math.sin((index / (WAVE_BARS - 1)) * Math.PI);
        const scale = 0.18 + center * (0.25 + energy * (0.35 + wave * 0.7));
        return (
          <span
            key={index}
            className="w-[3px] origin-bottom rounded-full bg-primary"
            style={{ height: 32, transform: `scaleY(${Math.min(1, scale)})` }}
          />
        );
      })}
    </div>
  );
}

export function TranscriptList() {
  return <ChatThread className="max-h-[60dvh] pr-1" />;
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
