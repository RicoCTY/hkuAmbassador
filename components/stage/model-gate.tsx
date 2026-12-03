"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Link, usePathname } from "@/i18n/navigation";
import { routing, type AppLocale } from "@/i18n/routing";
import { downloadSenseVoiceModel, senseVoiceModelReady, type ModelCacheProgress } from "@/lib/speech/model-cache";
import { cn } from "@/lib/utils";

const localeLabel: Record<AppLocale, string> = {
  en: "EN",
  "zh-HK": "繁粵",
  "zh-CN": "简中",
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
      <header className="relative z-20 flex h-16 shrink-0 items-center justify-center border-b border-black/[0.06] bg-white px-3">
        <h1 className="flex justify-center">
          <Image
            src="/hku-logo.png"
            alt="The University of Hong Kong"
            width={804}
            height={168}
            priority
            unoptimized
            className="h-9 w-auto max-w-[calc(100vw-8.5rem)] object-contain"
          />
        </h1>
        <nav
          className="absolute right-3 grid h-9 grid-cols-3 rounded-full bg-[#e7f0eb] p-1"
          aria-label={t("language")}
        >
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
