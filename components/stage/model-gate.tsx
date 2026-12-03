"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { routing, type AppLocale } from "@/i18n/routing";
import { downloadSenseVoiceModel, senseVoiceModelReady, type ModelCacheProgress } from "@/lib/speech/model-cache";
import { cn } from "@/lib/utils";

const localeLabel: Record<AppLocale, string> = {
  en: "EN",
  "zh-HK": "繁粵",
  "zh-CN": "简中",
};

const localeMenuLabel: Record<AppLocale, string> = {
  en: "English",
  "zh-HK": "繁體粵語",
  "zh-CN": "简体中文",
};

function formatMegabytes(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

export function ModelGate({ locale, onEnter }: { locale: AppLocale; onEnter: () => void }) {
  const t = useTranslations("gate");
  const pathname = usePathname();
  const [progress, setProgress] = useState<ModelCacheProgress | null>(null);
  const [phase, setPhase] = useState<"checking" | "downloading" | "error">("checking");

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const run = async () => {
      try {
        if (await senseVoiceModelReady()) {
          if (!cancelled) onEnter();
          return;
        }
        if (!cancelled) setPhase("downloading");
        await downloadSenseVoiceModel((next) => {
          if (!cancelled) setProgress(next);
        }, controller.signal);
        if (!cancelled) onEnter();
      } catch (error) {
        if (controller.signal.aborted || cancelled) return;
        console.warn(error);
        if (!cancelled) setPhase("error");
      }
    };

    void run();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [onEnter]);

  const percent = progress?.percent ?? 0;
  const loaded = progress?.loaded ?? 0;
  const total = progress?.total ?? 241357257;
  const status = phase === "error" ? t("error") : t("downloading");

  return (
    <main className="fixed inset-0 flex h-dvh w-screen flex-col overflow-hidden bg-background text-foreground">
      <header className="relative z-20 grid h-16 shrink-0 grid-cols-[4.75rem_minmax(0,1fr)_4.75rem] items-center border-b border-black/[0.06] bg-white px-3 sm:grid-cols-[9rem_minmax(0,1fr)_9rem] sm:px-4">
        <span aria-hidden className="block" />
        <h1 className="flex min-w-0 justify-center">
          <Image
            src="/hku-logo.png"
            alt="The University of Hong Kong"
            width={804}
            height={168}
            priority
            unoptimized
            className="h-9 w-auto max-w-full object-contain sm:h-11"
          />
        </h1>
        <div className="justify-self-end">
          <LanguageSwitch locale={locale} pathname={pathname} label={t("language")} />
        </div>
      </header>

      <div className="stage-bg relative flex min-h-0 flex-1 items-center justify-center px-4">
        <section className="grid w-full max-w-sm gap-3 rounded-2xl border border-white/75 bg-white/80 px-4 py-4 shadow-[0_8px_28px_rgba(16,32,24,0.08)] backdrop-blur-md">
          <div className="grid gap-1">
            <h2 className="text-base font-semibold text-[#143028]">{t("title")}</h2>
            <p className="text-sm leading-6 text-muted-foreground">{t("body")}</p>
          </div>
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-primary">
              <span>{status}</span>
              <span className="tabular-nums">{percent}%</span>
            </div>
            <Progress value={percent} className="h-1.5" />
            <p className="text-xs text-muted-foreground">
              {formatMegabytes(loaded)} / {formatMegabytes(total)}
            </p>
          </div>
          {phase === "error" ? (
            <Button type="button" variant="outline" className="h-10 w-full rounded-full bg-white" onClick={() => window.location.reload()}>
              {t("retry")}
            </Button>
          ) : null}
        </section>
      </div>
    </main>
  );
}

function LanguageSwitch({ locale, pathname, label }: { locale: AppLocale; pathname: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const choose = (item: AppLocale) => {
    setOpen(false);
    if (item !== locale) router.replace(pathname, { locale: item });
  };

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <div ref={rootRef} className="relative sm:hidden">
        <button
          type="button"
          className="flex h-11 items-center gap-1 rounded-full bg-[#e7f0eb] px-2.5 text-xs font-semibold text-[#143028]"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls="gate-language-menu"
          onClick={() => setOpen((value) => !value)}
        >
          <span>{localeLabel[locale]}</span>
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        {open ? (
          <div
            id="gate-language-menu"
            role="menu"
            aria-label={label}
            className="absolute right-0 top-[calc(100%+0.375rem)] z-30 w-36 overflow-hidden rounded-xl border border-black/[0.06] bg-white py-1 shadow-[0_10px_28px_rgba(16,32,24,0.14)]"
          >
            {routing.locales.map((item) => {
              const selected = item === locale;
              return (
                <button
                  key={item}
                  type="button"
                  role="menuitem"
                  aria-current={selected ? "true" : undefined}
                  className={cn(
                    "flex h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm font-medium",
                    selected ? "bg-[#e7f0eb] text-primary" : "text-[#143028]",
                  )}
                  onClick={() => choose(item)}
                >
                  {localeMenuLabel[item]}
                  {selected ? <Check className="size-4 shrink-0" aria-hidden /> : <span className="size-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      <nav className="hidden h-9 grid-cols-3 rounded-full bg-[#e7f0eb] p-1 sm:grid" aria-label={label}>
        {routing.locales.map((item) => (
          <Link
            key={item}
            href={pathname}
            locale={item}
            aria-current={item === locale ? "page" : undefined}
            className={cn(
              "grid place-items-center rounded-full px-2.5 text-xs font-semibold",
              item === locale ? "bg-primary text-white shadow-[0_2px_8px_rgba(14,61,44,0.28)]" : "text-[#143028]",
            )}
          >
            {localeLabel[item]}
          </Link>
        ))}
      </nav>
    </>
  );
}
