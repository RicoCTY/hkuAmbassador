import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { AdminConsole } from "@/components/admin/admin-console";
import { currentAdmin } from "@/lib/auth";
import type { AppLocale } from "@/i18n/routing";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin",
};

export default async function AdminPage({ params }: { params: Promise<{ locale: AppLocale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await currentAdmin();
  return <AdminConsole signedIn={Boolean(admin)} locale={locale} />;
}
