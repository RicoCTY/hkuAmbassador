"use client";

import useEmblaCarousel from "embla-carousel-react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import * as Switch from "@radix-ui/react-switch";
import { Link } from "@/i18n/navigation";
import { Input, Label } from "@/components/ui/field";
import { SelectField } from "@/components/ui/select-field";
import {
  chatProviders,
  embeddingProviders,
  sttProviders,
  ttsProviders,
  visionProviders,
  type GuideSettings,
} from "@/lib/settings/schema";
import { useSettings } from "@/stores/settings";

const labels = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

export function SettingsScreen() {
  const t = useTranslations("settings");
  const tips = useTranslations("tips");
  const settings = useSettings();
  const [emblaRef] = useEmblaCarousel({ loop: true });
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

      <section className="solid-panel grid gap-4 rounded-3xl p-5">
        <h2 className="text-xl font-semibold">{t("tips")}</h2>
        <div ref={emblaRef} className="overflow-hidden">
          <div className="flex">
            {[tips("one"), tips("two"), tips("three")].map((tip) => (
              <p key={tip} className="min-w-0 flex-[0_0_100%] pr-6 text-sm leading-6 text-white/80">
                {tip}
              </p>
            ))}
          </div>
        </div>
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
        <SelectField
          label={t("renderer")}
          value={settings.renderer}
          onValueChange={(renderer) => patch({ renderer: renderer as GuideSettings["renderer"] })}
          options={[
            { value: "live2d", label: t("live2d") },
            { value: "vrm", label: t("vrm") },
          ]}
        />
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm">{t("hearing")}</span>
          <Switch.Root
            checked={settings.continuous}
            onCheckedChange={(continuous) => patch({ continuous })}
            className="h-7 w-12 rounded-full bg-white/15 data-[state=checked]:bg-[var(--primary)]"
            aria-label="Continuous conversation"
          >
            <Switch.Thumb className="block size-6 translate-x-0.5 rounded-full bg-white transition data-[state=checked]:translate-x-5" />
          </Switch.Root>
        </div>
      </section>

      <section className="solid-panel grid gap-4 rounded-3xl p-5">
        <h2 className="text-xl font-semibold">{t("chat")}</h2>
        <SelectField label={t("provider")} value={settings.chatProvider} onValueChange={(chatProvider) => patch({ chatProvider: chatProvider as GuideSettings["chatProvider"] })} options={labels(chatProviders)} />
        <Label>
          {t("model")}
          <Input value={settings.chatModel} onChange={(event) => patch({ chatModel: event.target.value })} />
        </Label>
        <SelectField label={t("hearing")} value={settings.sttProvider} onValueChange={(sttProvider) => patch({ sttProvider: sttProvider as GuideSettings["sttProvider"] })} options={labels(sttProviders)} />
        <SelectField label={t("speech")} value={settings.ttsProvider} onValueChange={(ttsProvider) => patch({ ttsProvider: ttsProvider as GuideSettings["ttsProvider"] })} options={labels(ttsProviders)} />
        <SelectField label={t("embeddings")} value={settings.embeddingProvider} onValueChange={(embeddingProvider) => patch({ embeddingProvider: embeddingProvider as GuideSettings["embeddingProvider"] })} options={labels(embeddingProviders)} />
        <SelectField label={t("vision")} value={settings.visionProvider} onValueChange={(visionProvider) => patch({ visionProvider: visionProvider as GuideSettings["visionProvider"] })} options={labels(visionProviders)} />
        <Label>
          {t("model")}
          <Input value={settings.visionModel} onChange={(event) => patch({ visionModel: event.target.value })} />
        </Label>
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
