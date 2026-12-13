import type { Metadata } from "next";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { isValidLocale } from "@/lib/i18n";
import { notFound } from "next/navigation";
import { AdminLoginForm } from "@/components/admin/AdminLoginForm";
import { AdminDashboardClient } from "@/components/admin/AdminDashboardClient";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const session = await getSession();

  if (!session || !isAdminRole(session.role)) {
    return <AdminLoginForm locale={locale} />;
  }

  return (
    <AdminDashboardClient
      locale={locale}
      adminName={session.fullName}
      adminRole={session.role}
    />
  );
}
