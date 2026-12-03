"use client";

import { ArrowLeft, Trash2 } from "lucide-react";
import { del } from "idb-keyval";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Link } from "@/i18n/navigation";
import { clearBrowserFiles } from "@/lib/models/browser-store";
import { useStage } from "@/stores/stage";

export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("settings");

  async function clearCaches() {
    await clearBrowserFiles();
    await del("hku-guide-transcript-v2").catch(() => undefined);
    await del("hku-guide-faqs-v2").catch(() => undefined);
    useStage.getState().replaceTurns([]);
    toast.success(t("cacheCleared"));
    onOpenChange(false);
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="rounded-t-3xl border-black/[0.06] bg-white px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <DrawerTitle className="px-1 pt-2 text-base">{t("storageTitle")}</DrawerTitle>
        <p className="px-1 pt-2 text-sm leading-6 text-muted-foreground">{t("storageBody")}</p>
        <Button type="button" variant="outline" className="mt-4 mb-2 w-fit gap-1.5" onClick={() => void clearCaches()}>
          <Trash2 className="size-4" />
          {t("clearCache")}
        </Button>
      </DrawerContent>
    </Drawer>
  );
}

export function SettingsScreen() {
  const t = useTranslations("settings");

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
          <Button asChild variant="ghost" size="sm" className="-ml-2 gap-1.5 text-primary">
            <Link href="/">
              <ArrowLeft className="size-4" />
              {t("back")}
            </Link>
          </Button>
        </div>
        <h1 className="font-[family-name:var(--font-display)] text-4xl">{t("title")}</h1>
      </header>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium">{t("storageTitle")}</p>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{t("storageBody")}</p>
          </div>
          <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => void clearCaches()}>
            <Trash2 className="size-4" />
            {t("clearCache")}
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
