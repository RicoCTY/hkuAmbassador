import { setRequestLocale } from "next-intl/server";
import { StageShell } from "@/components/stage/stage-shell";
import type { AppLocale } from "@/i18n/routing";

export default async function StagePage({ params }: { params: Promise<{ locale: AppLocale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <StageShell locale={locale} />;
}
