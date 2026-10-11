"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Link } from "@/i18n/navigation";
import { Input, Label } from "@/components/ui/field";
import type { GuideSettings } from "@/lib/settings/schema";
import { useSettings } from "@/stores/settings";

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

  return (
    <main className="mx-auto grid min-h-dvh max-w-3xl gap-8 px-5 py-8">
      <header className="grid gap-2">
        <Link href="/" className="text-sm text-[var(--gold)]">
          {t("back")}
        </Link>
        <h1 className="font-[family-name:var(--font-display)] text-4xl">{t("title")}</h1>
      </header>

      <section className="solid-panel grid gap-3 rounded-3xl p-5">
        <h2 className="text-xl font-semibold">{t("tips")}</h2>
        <ul className="grid gap-2 text-sm leading-6 text-white/80">
          <li>{tips("one")}</li>
          <li>{tips("two")}</li>
          <li>{tips("three")}</li>
        </ul>
      </section>

      <section className="solid-panel grid gap-4 rounded-3xl p-5">
        <h2 className="text-xl font-semibold">{t("appearance")}</h2>
        <Label>
          {t("hue")}
          <Input
            type="range"
            min={0}
            max={360}
            value={settings.hue}
            onChange={(event) => patch({ hue: Number(event.target.value) })}
          />
        </Label>
      </section>
    </main>
  );
}
