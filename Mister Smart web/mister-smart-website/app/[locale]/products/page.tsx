import type { Metadata } from "next";
import { CheckCircle2, MessageCircle } from "lucide-react";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo-server";
import { notFound } from "next/navigation";
import { SYSTEM_MODULES, WHATSAPP_URL } from "@/lib/data/mister-smart-catalog";
import { PricingSection } from "@/components/pricing/PricingSection";
import { DownloadButton } from "@/components/download/DownloadButton";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildPageMetadata({
    locale,
    path: "/products",
    titleAr: "النظام والمميزات — الدليل الشامل لنظام نقاط البيع والمحاسبة",
    titleEn: "System & Features — Complete POS & ERP Technical Guide",
    descriptionAr:
      "استعرض المميزات والوحدات الكاملة لنظام مستر سمارت: نقاط البيع POS، المحاسبة الختامية، المخازن والموردون، شاشات المطبخ KDS، الرواتب، ZATCA المرحلة الثانية، والباقات.",
    descriptionEn:
      "Explore all MISTER SMART modules: POS, full accounting, inventory & suppliers, KDS, HR & payroll, ZATCA Phase 2 e-invoicing, WhatsApp integration, and pricing plans.",
  });
}

export default async function ProductsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 space-y-16">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-8">
        <div className="max-w-3xl">
          <span className="inline-block rounded-full bg-sky-100 dark:bg-sky-900/40 text-brand-blue dark:text-sky-300 px-3 py-1 text-xs font-semibold mb-3">
            MISTER SMART POS & ERP
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold">
            {isAr ? "نظام مستر سمارت — الدليل الشامل والمواصفات الفنية" : "MISTER SMART — Full Technical Specifications"}
          </h1>
          <p className="text-slate-600 dark:text-slate-400 mt-3 leading-relaxed">
            {isAr
              ? "نظام متكامل لإدارة المطاعم والمقاهي والمنشآت التجارية في السعودية والخليج والعالم العربي، يجمع نقاط البيع والمحاسبة والمخزون والموارد البشرية وإدارة المطبخ والربط مع ZATCA والواتساب وشركات التوصيل."
              : "Comprehensive POS & ERP software for restaurants, cafes, and retail businesses across Saudi Arabia, the Gulf, and the Arab world."}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <DownloadButton locale={locale} />
          <a
            href={WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-5 py-3 text-sm"
          >
            <MessageCircle className="h-5 w-5" />
            {isAr ? "تواصل عبر واتساب" : "Chat on WhatsApp"}
          </a>
        </div>
      </div>

      {/* Modules Grid */}
      <div className="grid gap-6 md:grid-cols-2">
        {SYSTEM_MODULES.map((mod) => (
          <div key={mod.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-6 bg-white dark:bg-slate-900 space-y-3">
            <h2 className="font-bold text-lg text-brand-navy dark:text-sky-400">
              {mod.id}. {isAr ? mod.titleAr : mod.titleEn}
            </h2>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
              {(isAr ? mod.pointsAr : mod.pointsEn).map((pt) => (
                <li key={pt} className="flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-1" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Pricing Summary */}
      <PricingSection locale={locale} />
    </div>
  );
}
