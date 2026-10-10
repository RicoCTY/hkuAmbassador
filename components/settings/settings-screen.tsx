"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Link } from "@/i18n/navigation";
import { Input, Label } from "@/components/ui/field";
import { SelectField } from "@/components/ui/select-field";
import { chatProviders, type GuideSettings } from "@/lib/settings/schema";
import { useSettings } from "@/stores/settings";

const labels = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

export function SettingsScreen() {
  const t = useTranslations("settings");
  const tips = useTranslations("tips");
  const settings = useSettings();
  const health = useQuery({
    queryKey: ["providers"],
    queryFn: async () => (await fetch("/api/providers")).json() as Promise<Record<string, boolean>>,
  });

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

      <section className="solid-panel grid gap-4 rounded-3xl p-5">
        <h2 className="text-xl font-semibold">{t("chat")}</h2>
        <SelectField
          label={t("provider")}
          value={settings.chatProvider}
          onValueChange={(chatProvider) => patch({ chatProvider: chatProvider as GuideSettings["chatProvider"] })}
          options={labels(chatProviders)}
        />
        <Label>
          {t("model")}
          <Input value={settings.chatModel} onChange={(event) => patch({ chatModel: event.target.value })} />
        </Label>
        <p className="text-sm text-white/60">{t("modelHint")}</p>
      </section>

      <section className="solid-panel grid gap-2 rounded-3xl p-5" data-testid="provider-health">
        <h2 className="text-xl font-semibold">{t("status")}</h2>
        {Object.entries(health.data ?? {}).map(([name, ready]) => (
          <p key={name} className="flex justify-between text-sm">
            <span>{name}</span>
            <span className={ready ? "text-[var(--gold)]" : "text-white/45"}>{ready ? t("ready") : t("missing")}</span>
          </p>
        ))}
      </section>
    </main>
  );
}
