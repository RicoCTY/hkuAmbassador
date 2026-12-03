"use client";

import { ArrowLeft, Trash2 } from "lucide-react";
import { del } from "idb-keyval";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Link } from "@/i18n/navigation";
import { clearBrowserFiles } from "@/lib/models/browser-store";
import type { GuideSettings } from "@/lib/settings/schema";
import { useSettings } from "@/stores/settings";
import { useStage } from "@/stores/stage";

export function SettingsScreen() {
  const t = useTranslations("settings");
  const tips = useTranslations("tips");
  const settings = useSettings();

  useEffect(() => {
    void useSettings.getState().hydrate();
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty("--hue", String(settings.hue));
  }, [settings.hue]);

  function patch(partial: Partial<GuideSettings>) {
    void settings.update(partial);
  }

  async function clearCaches() {
    await clearBrowserFiles();
    await del("hku-guide-transcript-v2").catch(() => undefined);
    await del("hku-guide-faqs-v2").catch(() => undefined);
    useStage.getState().replaceTurns([]);
    toast.success(t("cacheCleared"));
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-3xl content-start gap-6 px-5 py-8">
      <header className="grid gap-3">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2 gap-1.5 text-[var(--gold)]">
            <Link href="/">
              <ArrowLeft className="size-4" />
              {t("back")}
            </Link>
          </Button>
        </div>
        <h1 className="font-[family-name:var(--font-display)] text-4xl">{t("title")}</h1>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>{t("tips")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 text-sm leading-6 text-muted-foreground">
            <li>{tips("one")}</li>
            <li>{tips("two")}</li>
            <li>{tips("three")}</li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("appearance")}</CardTitle>
          <CardDescription>{t("hue")}: {settings.hue}°</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-3">
            <Label htmlFor="theme-hue">{t("hue")}</Label>
            <Slider
              id="theme-hue"
              min={0}
              max={360}
              step={1}
              value={[settings.hue]}
              onValueChange={([value]) => patch({ hue: value ?? 152 })}
            />
          </div>
          <Separator />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{t("storageTitle")}</p>
              <p className="text-xs text-muted-foreground">{t("storageBody")}</p>
            </div>
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => void clearCaches()}>
              <Trash2 className="size-4" />
              {t("clearCache")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
