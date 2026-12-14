import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getSession } from "@/lib/auth/session";
import { isValidLocale } from "@/lib/i18n";
import { notFound } from "next/navigation";
import { OwnerPortalClient } from "@/components/account/OwnerPortalClient";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";
  const session = await getSession();

  if (!session) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
        <h1 className="text-2xl font-extrabold text-slate-950 dark:text-white">
          {isAr ? "بوابة صاحب المطعم" : "Restaurant Owner Portal"}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          {isAr
            ? "سجّل الدخول بنفس رقم جوالك أو بريدك المسجل في البرنامج لإدارة باقتك وتجديد اشتراكك والأجهزة المرتبطة."
            : "Sign in with your registered POS phone or email to manage your subscription, renewals, and linked devices."}
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href={`/${locale}/login`}
            className="inline-block rounded-xl btn-brand-gradient text-white px-6 py-2.5 text-sm font-bold"
          >
            {isAr ? "تسجيل الدخول" : "Sign In"}
          </Link>
          <Link
            href={`/${locale}/install`}
            className="inline-block rounded-xl border border-slate-300 dark:border-white/15 px-6 py-2.5 text-sm font-bold text-slate-800 dark:text-slate-200"
          >
            {isAr ? "تحميل البرنامج أولاً" : "Download POS First"}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-16 text-center text-sm text-slate-600 dark:text-slate-300">
          {isAr ? "جاري تحميل بوابة المالك..." : "Loading owner portal..."}
        </div>
      }
    >
      <OwnerPortalClient locale={locale as "ar" | "en"} />
    </Suspense>
  );
}
