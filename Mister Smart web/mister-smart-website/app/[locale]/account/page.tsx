import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { isValidLocale } from "@/lib/i18n";
import { notFound } from "next/navigation";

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
        <h1 className="text-2xl font-bold">{isAr ? "لوحة العميل" : "Customer Portal"}</h1>
        <p className="text-slate-600 dark:text-slate-400">
          {isAr ? "يرجى تسجيل الدخول لمتابعة طلباتك وتذاكر الدعم والإشعارات." : "Please sign in to access your orders, support tickets, and notifications."}
        </p>
        <Link href={`/${locale}/login`} className="inline-block rounded-xl bg-brand-blue text-white px-6 py-2.5 text-sm font-semibold">
          {isAr ? "تسجيل الدخول" : "Sign In"}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div>
          <h1 className="text-2xl font-extrabold">{isAr ? `مرحباً، ${session.fullName}` : `Welcome, ${session.fullName}`}</h1>
          <p className="text-sm text-slate-500">{session.email} — {session.role}</p>
        </div>
        <div className="flex gap-3">
          <Link href={`/${locale}/support`} className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium">
            {isAr ? "فتح تذكرة دعم" : "Open Ticket"}
          </Link>
          <form action="/api/auth/logout" method="POST">
            <button type="submit" className="rounded-xl bg-slate-900 dark:bg-slate-800 text-white px-4 py-2 text-sm font-medium">
              {isAr ? "تسجيل الخروج" : "Sign Out"}
            </button>
          </form>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        {[
          { titleAr: "طلبات البرامج والخدمات", titleEn: "Orders & Requests", descAr: "تابع حالة طلباتك وأرقامها المرجعية.", descEn: "Track order statuses and reference codes." },
          { titleAr: "تذاكر الدعم الفني", titleEn: "Support Tickets", descAr: "عرض التذاكر والردود والمرفقات.", descEn: "View tickets, replies, and attachments." },
          { titleAr: "الإشعارات", titleEn: "Notifications", descAr: "تنبيهات تحديث الطلبات والتذاكر.", descEn: "Updates on your orders and tickets." },
        ].map((card) => (
          <div key={card.titleEn} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-6">
            <h2 className="font-bold text-lg mb-2">{isAr ? card.titleAr : card.titleEn}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{isAr ? card.descAr : card.descEn}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
