"use client";

import { ArrowLeft, Trash2 } from "lucide-react";
import { del } from "idb-keyval";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl border-black/[0.06] bg-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("storageTitle")}</DialogTitle>
          <DialogDescription className="leading-6">{t("storageBody")}</DialogDescription>
        </DialogHeader>
        <Button type="button" variant="outline" className="w-fit gap-1.5" onClick={() => void clearCaches()}>
          <Trash2 className="size-4" />
          {t("clearCache")}
        </Button>
      </DialogContent>
    </Dialog>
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
