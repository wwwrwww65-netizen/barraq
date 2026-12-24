import type { Metadata } from "next";
import { CheckCircle2 } from "lucide-react";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo-server";
import { getPublicSiteSettings } from "@/lib/site-settings";
import { notFound } from "next/navigation";
import { DownloadButton } from "@/components/download/DownloadButton";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildPageMetadata({
    locale,
    path: "/services",
    titleAr: "خدمات التشغيل والدعم — التثبيت، ترحيل البيانات، والربط مع ZATCA",
    titleEn: "Onboarding & Support Services — Setup, Migration & ZATCA",
    descriptionAr:
      "خدمات تشغيل نظام مستر سمارت: التثبيت الميداني، ترحيل البيانات من النظام السابق، الربط مع هيئة الزكاة والضريبة ZATCA في السعودية، التخزين السحابي، وتدريب الفريق.",
    descriptionEn:
      "MISTER SMART deployment services: POS setup, seamless data migration from legacy systems, ZATCA Phase 2 onboarding in Saudi Arabia, cloud backup, and staff training.",
  });
}

export default async function ServicesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";
  const { download } = await getPublicSiteSettings();

  const items = [
    {
      ar: "التثبيت والتشغيل الميداني لنظام مستر سمارت",
      en: "MISTER SMART Installation & Setup",
      descAr: "تثبيت النظام على أجهزة الكاشير وضبط الطابعات الحرارية (80mm / 58mm) وشاشات المطبخ (KDS) والمزامنة المحلية (LAN Sync).",
      descEn: "Full setup on POS terminals, 80mm/58mm thermal printers, KDS screens, and local LAN Sync.",
    },
    {
      ar: "ترحيل ونقل بياناتك من نظامك السابق بسلاسة وأمان",
      en: "Seamless & Secure Data Migration",
      descAr: "نقل احترافي لبيانات منشأتك من نظامك السابق (قوائم الأصناف والمنيو، قواعد بيانات العملاء والموردين، الأرصدة الافتتاحية، والمخزون) إلى نظام مستر سمارت بدقة كاملة ودون توقف لعملك.",
      descEn: "End-to-end migration of your existing business data—including menus, items, customer & supplier records, inventory, and opening balances—into MISTER SMART with zero downtime.",
    },
    {
      ar: "الربط والتفعيل مع هيئة الزكاة والضريبة (ZATCA) في المملكة العربية السعودية",
      en: "ZATCA Phase 2 Onboarding in Saudi Arabia",
      descAr: "توليد المفاتيح التشفيرية واستخراج الشهادات الرقمية (CSID) وتفعيل الفوترة الإلكترونية للمرحلة الثانية داخل نظام مستر سمارت.",
      descEn: "Cryptographic key generation, CSID certificates, and Phase 2 e-invoicing activation inside MISTER SMART.",
    },
    {
      ar: "إعداد التخزين السحابي والنسخ الاحتياطي",
      en: "Cloud Storage & Backup Configuration",
      descAr: "ربط النسخ الاحتياطي المباشر على سيرفراتنا السحابية أو Google Drive لضمان أمان بيانات منشأتك.",
      descEn: "Direct cloud server backup or Google Drive setup to keep your business data safe.",
    },
    {
      ar: "تدريب الفريق والدعم الفني المستمر",
      en: "Staff Training & Ongoing Support",
      descAr: "تدريب الكاشيرين والمحاسبين والمديرين على استخدام نظام مستر سمارت مع دعم فني مباشر وتحديثات مستمرة.",
      descEn: "Hands-on training for cashiers, accountants, and managers with continuous technical support.",
    },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-16 space-y-10">
      <BreadcrumbSchema
        locale={locale}
        items={[{ name: isAr ? "خدمات التشغيل والدعم" : "Onboarding & Support Services", path: "/services" }]}
      />
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div>
          <h1 className="text-3xl font-extrabold">
            {isAr ? "خدمات التشغيل والدعم لنظام مستر سمارت" : "MISTER SMART Onboarding & Support"}
          </h1>
          <p className="text-slate-600 dark:text-slate-400 mt-2 max-w-2xl">
            {isAr
              ? "جميع خدماتنا مخصصة حصرياً لتشغيل ودعم وتدريب عملاء نظام مستر سمارت (MISTER SMART POS & ERP)."
              : "All our services are exclusively dedicated to deploying, onboarding, and supporting MISTER SMART POS & ERP."}
          </p>
        </div>
        <DownloadButton locale={locale} initialConfig={download} />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {items.map((item) => (
          <div key={item.en} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-sky-500 shrink-0 mt-0.5" />
              <h2 className="font-bold text-lg">{isAr ? item.ar : item.en}</h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {isAr ? item.descAr : item.descEn}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
