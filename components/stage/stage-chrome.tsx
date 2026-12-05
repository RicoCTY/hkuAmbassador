"use client";

import { ExternalLink, Keyboard, Menu, Mic, Send, Settings, Square, ThumbsDown, ThumbsUp } from "lucide-react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";
import { MarkdownView } from "@/components/markdown/markdown-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SettingsDialog } from "@/components/settings/settings-screen";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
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

type InputMode = "voice" | "keyboard";

let rememberedInputMode: InputMode = "voice";


function MicButton({
  listening,
  onListen,
  onStop,
  large = false,
}: {
  listening: boolean;
  onListen: () => Promise<void>;
  onStop: () => void;
  large?: boolean;
}) {
  const t = useTranslations("stage");
  return (
    <button
      type="button"
      className={cn(
        "grid shrink-0 cursor-pointer place-items-center rounded-full text-white shadow-[0_8px_18px_rgba(14,61,44,0.22)] transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        large ? "size-14" : "size-9",
        listening ? "bg-[#9f2d2d]" : "bg-primary",
      )}
      aria-pressed={listening}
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
      {listening ? (
        <Square className={cn("fill-current", large ? "size-5" : "size-3.5")} />
      ) : (
        <Mic className={large ? "size-6" : "size-4"} />
      )}
    </button>
  );
}


const mobileBarButton =
  "grid size-11 cursor-pointer place-items-center rounded-full border border-black/10 bg-white text-[#143028] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

function MobileMenu({
  locale,
  pathname,
  mode,
  onChange,
  onOpenSettings,
}: {
  locale: AppLocale;
  pathname: string;
  mode: InputMode;
  onChange: (mode: InputMode) => void;
  onOpenSettings: () => void;
}) {
  const t = useTranslations("stage");
  const [open, setOpen] = useState(false);
  const voice = mode === "voice";

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>
        <button type="button" className={mobileBarButton} aria-label={t("menu")}>
          <Menu className="size-5" />
        </button>
      </DrawerTrigger>
      <DrawerContent className="rounded-t-3xl border-black/[0.06] bg-[#f4f6f5] px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <DrawerTitle className="sr-only">{t("menu")}</DrawerTitle>
        <div className="mx-auto grid w-full max-w-md gap-3 pt-2 pb-2">
          <section className="rounded-2xl bg-white p-4 shadow-[0_8px_24px_rgba(16,32,24,0.05)]">
            <p className="mb-3 text-xs font-semibold tracking-wide text-muted-foreground">{t("inputMode")}</p>
            <div className="relative grid h-11 grid-cols-2 rounded-full bg-[#e7f0eb] p-1">
              <span
                aria-hidden
                className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-0.5rem)/2)] rounded-full bg-primary shadow-[0_2px_8px_rgba(14,61,44,0.28)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{ transform: `translateX(${voice ? 0 : 100}%)` }}
              />
              <button
                type="button"
                className={cn(
                  "relative z-10 inline-flex items-center justify-center gap-1.5 text-sm font-semibold transition-colors",
                  voice ? "text-white" : "text-[#143028]",
                )}
                aria-pressed={voice}
                onClick={() => onChange("voice")}
              >
                <Mic className="size-4" />
                {t("voiceMode")}
              </button>
              <button
                type="button"
                className={cn(
                  "relative z-10 inline-flex items-center justify-center gap-1.5 text-sm font-semibold transition-colors",
                  voice ? "text-[#143028]" : "text-white",
                )}
                aria-pressed={!voice}
                onClick={() => onChange("keyboard")}
              >
                <Keyboard className="size-4" />
                {t("keyboardMode")}
              </button>
            </div>
          </section>

          <section className="rounded-2xl bg-white p-4 shadow-[0_8px_24px_rgba(16,32,24,0.05)]">
            <p className="mb-3 text-xs font-semibold tracking-wide text-muted-foreground">{t("language")}</p>
            <VerticalLocaleSwitch locale={locale} pathname={pathname} direction="horizontal" />
          </section>

          <button
            type="button"
            className="flex items-center justify-between rounded-2xl bg-white px-4 py-3.5 text-sm font-medium text-[#143028] shadow-[0_8px_24px_rgba(16,32,24,0.05)]"
            onClick={() => {
              setOpen(false);
              window.setTimeout(onOpenSettings, 180);
            }}
          >
            <span className="inline-flex items-center gap-2">
              <Settings className="size-4 text-primary" />
              {t("settings")}
            </span>
            <span aria-hidden className="text-muted-foreground">
              ›
            </span>
          </button>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export function StageChrome({
  locale,
  listening,
  modelProgress = null,
  onListen,
  onStop,
  onAsk,
  children,
}: {
  locale: AppLocale;
  listening: boolean;
  modelProgress?: number | null;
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
  const [draft, setDraft] = useState("");
  const [inputMode, setInputMode] = useState<InputMode>(rememberedInputMode);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useLayoutEffect(() => {
    window.sessionStorage.removeItem("hku-input-mode");
  }, []);

  const chooseMode = (mode: InputMode) => {
    rememberedInputMode = mode;
    if (mode === "keyboard" && listening) onStop();
    setInputMode(mode);
  };

  const phaseLabel =
    phase === "hearing" ? t("hearing") : phase === "thinking" ? t("thinking") : phase === "speaking" ? t("speaking") : null;

  return (
    <>
      <header className="relative z-20 flex h-16 shrink-0 items-center justify-center border-b border-black/[0.06] bg-white px-3 sm:px-4">
        <h1 className="flex justify-center">
          <Image
            src="/hku-logo.png"
            alt="The University of Hong Kong"
            width={804}
            height={168}
            priority
            unoptimized
            className="h-9 w-auto max-w-[calc(100vw-5.5rem)] object-contain sm:h-11 sm:max-w-md"
          />
        </h1>
        <div className="absolute right-3 sm:hidden">
          <MobileMenu
            locale={locale}
            pathname={pathname}
            mode={inputMode}
            onChange={chooseMode}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </div>
      </header>

      <div className="stage-bg relative min-h-0 flex-1 overflow-hidden">
        {children}

        {modelProgress !== null ? (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 bottom-56 z-10 flex items-center justify-center px-6"
            role="status"
            aria-live="polite"
            data-testid="model-loading"
          >
            <div className="grid w-full max-w-xs gap-2 rounded-2xl border border-white/75 bg-white/75 px-4 py-3.5 shadow-[0_8px_28px_rgba(16,32,24,0.08)] backdrop-blur-md">
              <div className="flex items-center justify-between text-xs font-medium text-primary">
                <span>{t("modelLoading")}</span>
                <span className="tabular-nums">{Math.round(modelProgress)}%</span>
              </div>
              <Progress value={modelProgress} className="h-1.5" />
            </div>
          </div>
        ) : null}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="pointer-events-auto mx-auto flex w-full max-w-3xl items-stretch gap-3">
          <div className="grid min-w-0 flex-1 gap-2.5">
            <p className="sr-only" aria-live="polite">
              {listening ? (phaseLabel ?? t("callLive")) : ""}
            </p>

            <section className="h-44 overflow-hidden rounded-2xl border border-white/65 bg-white/45 shadow-[0_8px_32px_rgba(16,32,24,0.08)] backdrop-blur-sm">
              {turns.length === 0 && !partial ? (
                <div className="flex h-full flex-col justify-between px-3 py-3">
                  <div className="flex justify-start">
                    <p className="max-w-[85%] rounded-2xl rounded-bl-md border border-black/[0.05] bg-white/80 px-3.5 py-2.5 text-sm leading-6 text-foreground backdrop-blur-sm">
                      {t("tagline")}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {starterChips[locale].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        className="min-h-9 cursor-pointer rounded-full border border-white/70 bg-white/55 px-3 text-xs font-medium text-primary backdrop-blur-sm transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                        onClick={() => void onAsk(chip)}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <ChatThread partial={partial} showCaption className="h-full px-3 py-2.5" />
              )}
            </section>

            <div className="h-14">
            {inputMode === "voice" ? (
              listening ? (
                <div className="call-rise flex h-full items-center gap-2 rounded-full border border-white/75 bg-white/75 px-1.5 shadow-[0_4px_18px_rgba(16,32,24,0.06)] backdrop-blur-md">
                  <MicButton listening={listening} onListen={onListen} onStop={onStop} />
                  {asrProgress !== null ? (
                    <div className="flex min-w-0 flex-1 items-center gap-2.5 pr-3">
                      <Progress value={asrProgress} className="h-1.5 flex-1" />
                      <span className="shrink-0 text-xs font-medium text-primary tabular-nums">{asrProgress}%</span>
                    </div>
                  ) : (
                    <div className="flex min-w-0 flex-1 items-center justify-center gap-3 pr-2">
                      <CallWave active={listening && phase === "hearing"} />
                      <span className="shrink-0 text-xs font-semibold text-primary">{phaseLabel ?? t("hearing")}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex h-full items-center justify-center">
                  <MicButton listening={listening} onListen={onListen} onStop={onStop} large />
                </div>
              )
            ) : (
              <form
                className="flex h-full items-center gap-1.5 rounded-full border border-white/75 bg-white/75 pr-1.5 pl-4 shadow-[0_4px_18px_rgba(16,32,24,0.06)] backdrop-blur-md"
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
                  className="h-10 min-w-0 flex-1 border-0 bg-transparent pr-2 pl-3 text-base shadow-none focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none md:text-base"
                />
                <Button type="submit" size="icon" className="size-9 shrink-0 rounded-full" aria-label={t("send")}>
                  <Send className="size-4" />
                </Button>
              </form>
            )}
            </div>
          </div>
            <DesktopRail
              locale={locale}
              pathname={pathname}
              mode={inputMode}
              onChange={chooseMode}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          </div>
        </div>
      </div>
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  );
}

function VerticalLocaleSwitch({
  locale,
  pathname,
  direction = "vertical",
}: {
  locale: AppLocale;
  pathname: string;
  direction?: "vertical" | "horizontal";
}) {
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

  const horizontal = direction === "horizontal";

  return (
    <div
      className={cn(
        "relative rounded-full bg-[#e7f0eb] p-1",
        horizontal ? "grid h-11 w-full grid-cols-3" : "grid h-[7.75rem] w-11 grid-rows-3",
      )}
      aria-label="Language"
    >
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute rounded-full bg-primary shadow-[0_2px_8px_rgba(14,61,44,0.28)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          horizontal
            ? "top-1 bottom-1 left-1 w-[calc((100%-0.5rem)/3)]"
            : "top-1 left-1 h-[calc((100%-0.5rem)/3)] w-[calc(100%-0.5rem)]",
        )}
        style={{ transform: horizontal ? `translateX(${thumb * 100}%)` : `translateY(${thumb * 100}%)` }}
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
              "relative z-10 grid place-items-center rounded-full font-semibold tracking-wide transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none",
              horizontal ? "text-sm" : "text-[10px]",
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

function DesktopRail({
  locale,
  pathname,
  mode,
  onChange,
  onOpenSettings,
}: {
  locale: AppLocale;
  pathname: string;
  mode: InputMode;
  onChange: (mode: InputMode) => void;
  onOpenSettings: () => void;
}) {
  const t = useTranslations("stage");
  const voice = mode === "voice";
  const control =
    "grid size-10 cursor-pointer place-items-center rounded-full text-[10px] font-semibold tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

  return (
    <aside className="hidden w-14 shrink-0 flex-col items-center justify-between rounded-[1.75rem] border border-white/75 bg-white/80 py-2 shadow-[0_8px_28px_rgba(16,32,24,0.08)] backdrop-blur-md sm:flex">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-10 rounded-full text-[#143028] hover:bg-[#e7f0eb]"
            aria-label={t("settings")}
            onClick={onOpenSettings}
          >
            <Settings className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="left">{t("settings")}</TooltipContent>
      </Tooltip>

      <VerticalLocaleSwitch locale={locale} pathname={pathname} />

      <button
        type="button"
        className={cn(control, "border border-[#c5cdc8] bg-transparent text-[#8b9690] transition-colors hover:border-[#c5e0d4] hover:bg-[#e7f0eb] hover:text-primary")}
        aria-pressed={voice}
        aria-label={voice ? t("keyboardMode") : t("voiceMode")}
        data-testid="keyboard-mode"
        onClick={() => onChange(voice ? "keyboard" : "voice")}
      >
        {voice ? <Mic className="size-4" /> : <Keyboard className="size-4" />}
      </button>
    </aside>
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
    <div ref={scroller} className={cn("overflow-y-auto overscroll-contain", className)} style={style}>
      <ol className="space-y-3">
        {turns.map((turn) => (
          <TurnBubble key={turn.id} turn={turn} caption={turn.id === captionTurnId} />
        ))}
        {partial ? (
          <li className="flex justify-start">
            <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-black/[0.05] bg-white/80 px-3.5 py-2.5 text-foreground backdrop-blur-sm">
              <div className="text-sm leading-6 whitespace-pre-wrap" data-testid={showCaption ? "caption" : undefined}>
                {partial}
              </div>
            </div>
          </li>
        ) : null}
        {phase === "thinking" && !partial && turns[turns.length - 1]?.role === "user" ? (
          <li className="flex justify-start">
            <div className="rounded-2xl rounded-bl-md border border-black/[0.05] bg-white/80 px-3.5 py-2.5 backdrop-blur-sm">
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

  const sendFeedback = (vote: 1 | -1) => {
    if (turn.feedback === vote) return;
    useStage.getState().setTurnFeedback(turn.id, vote);
    const interactionId = turn.interactionId ?? turn.id;
    void fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        interactionId,
        vote,
        routeTier:
          turn.routeTier === "client_faq" ||
          turn.routeTier === "db_faq" ||
          turn.routeTier === "semantic_cache" ||
          turn.routeTier === "llm_rag" ||
          turn.routeTier === "extractive"
            ? turn.routeTier
            : "llm_rag",
        language: turn.language,
        queryText: turn.queryText,
        replyText: turn.text,
      }),
    }).catch(() => undefined);
    toast.success(t("feedbackThanks"));
  };

  return (
    <li className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-3.5 py-2.5",
          mine
            ? "rounded-br-md bg-primary/90 text-primary-foreground"
            : "rounded-bl-md border border-black/[0.05] bg-white/80 text-foreground backdrop-blur-sm",
        )}
      >
        {mine ? (
          <p className="text-sm leading-6 whitespace-pre-wrap">{turn.text}</p>
        ) : (
          <div data-testid={caption ? "caption" : undefined}>
            <MarkdownView markdown={turn.text} />
          </div>
        )}
        {!mine ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex flex-wrap gap-1.5">
              {turn.links?.map((link) => (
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
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                aria-label={t("helpful")}
                aria-pressed={turn.feedback === 1}
                onClick={() => sendFeedback(1)}
                className={cn(
                  "grid size-6 cursor-pointer place-items-center rounded-full transition-colors hover:bg-black/5",
                  turn.feedback === 1 ? "bg-primary/15 text-primary" : "text-muted-foreground/75",
                )}
              >
                <ThumbsUp className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label={t("notHelpful")}
                aria-pressed={turn.feedback === -1}
                onClick={() => sendFeedback(-1)}
                className={cn(
                  "grid size-6 cursor-pointer place-items-center rounded-full transition-colors hover:bg-black/5",
                  turn.feedback === -1 ? "bg-destructive/15 text-destructive" : "text-muted-foreground/75",
                )}
              >
                <ThumbsDown className="size-3.5" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </li>
  );
}

const FLAT_WAVE_SCALE = 0.08;

function CallWave({ active }: { active: boolean }) {
  const level = useStage((state) => state.voiceLevel);
  const target = active && level > 0.05 ? Math.min(1, level) : 0;
  const targetRef = useRef(target);
  const smoothRef = useRef(0);
  const frameRef = useRef<number | null>(null);
  const [motion, setMotion] = useState({ energy: 0, tick: 0 });
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    targetRef.current = target;
    if (reducedMotion) return;
    if (target <= 0 && smoothRef.current <= 0.008) return;
    if (frameRef.current !== null) return;

    const loop = (now: number) => {
      const nextTarget = targetRef.current;
      const current = smoothRef.current;
      const factor = nextTarget > current ? 0.34 : 0.16;
      const next = current + (nextTarget - current) * factor;

      if (nextTarget === 0 && next < 0.008) {
        smoothRef.current = 0;
        frameRef.current = null;
        setMotion({ energy: 0, tick: 0 });
        return;
      }

      smoothRef.current = next;
      setMotion({ energy: next, tick: now });
      frameRef.current = window.requestAnimationFrame(loop);
    };

    frameRef.current = window.requestAnimationFrame(loop);
  }, [target, reducedMotion]);

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, []);

  const energy = reducedMotion ? target : motion.energy;
  const tick = reducedMotion ? 0 : motion.tick;

  return (
    <div className="flex h-8 min-w-0 flex-1 items-center justify-center gap-[3px]" aria-hidden>
      {Array.from({ length: WAVE_BARS }, (_, index) => {
        const wave = reducedMotion
          ? 0.75
          : 0.55 + 0.3 * Math.sin(tick / 140 + index * 0.55) + 0.15 * Math.cos(tick / 95 - index * 0.85);
        const center = Math.pow(Math.sin((index / (WAVE_BARS - 1)) * Math.PI), 0.75);
        const scale = energy > 0 ? FLAT_WAVE_SCALE + center * energy * (0.92 * wave) : FLAT_WAVE_SCALE;
        return (
          <span
            key={index}
            className="w-[3px] origin-center rounded-full bg-primary"
            style={{ height: 32, transform: `scaleY(${Math.min(1, scale)})` }}
          />
        );
      })}
    </div>
  );
}

export async function restoreCharacter() {
  return readBrowserFile("live2d.zip");
}

export async function restoreOrFetchRemoteModel(
  id: string,
  url: string,
  onProgress?: (fraction: number) => void,
): Promise<ArrayBuffer | null> {
  const cacheKey = `live2d-remote-${id}.zip`;
  const cached = await readBrowserFile(cacheKey);
  if (cached) {
    onProgress?.(1);
    return cached;
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const total = Number(res.headers.get("content-length") ?? 0);
    const reader = res.body?.getReader();
    let bytes: ArrayBuffer;
    if (reader && total > 0) {
      const chunks: Uint8Array[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;
        onProgress?.(Math.min(1, received / total));
      }
      const merged = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      bytes = merged.buffer;
    } else {
      bytes = await res.arrayBuffer();
      onProgress?.(1);
    }
    await saveBrowserFile(cacheKey, bytes);
    return bytes;
  } catch {
    return null;
  }
}
