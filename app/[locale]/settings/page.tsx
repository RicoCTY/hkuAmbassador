import { setRequestLocale } from "next-intl/server";
import { SettingsScreen } from "@/components/settings/settings-screen";
import type { AppLocale } from "@/i18n/routing";

export default async function SettingsPage({ params }: { params: Promise<{ locale: AppLocale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <SettingsScreen />;
}
