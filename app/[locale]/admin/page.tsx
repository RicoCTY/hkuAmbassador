import { setRequestLocale } from "next-intl/server";
import { AdminConsole } from "@/components/admin/admin-console";
import { auth } from "@/lib/auth";
import type { AppLocale } from "@/i18n/routing";

export const dynamic = "force-dynamic";

export default async function AdminPage({ params }: { params: Promise<{ locale: AppLocale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const session = await auth();
  return <AdminConsole signedIn={Boolean(session?.user)} locale={locale} />;
}
