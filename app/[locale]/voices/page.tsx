import { setRequestLocale } from "next-intl/server";
import { VoicesScreen } from "@/components/voices/voices-screen";
import type { AppLocale } from "@/i18n/routing";

export default async function VoicesPage({ params }: { params: Promise<{ locale: AppLocale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <VoicesScreen />;
}
