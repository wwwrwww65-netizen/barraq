import type { Metadata } from "next";
import {
  ShieldCheck,
  ArrowLeft,
  ArrowRight,
  Layers,
  Cloud,
  FileCheck2,
  Sparkles,
} from "lucide-react";
import { InstantLink } from "@/components/ui/InstantLink";
import { isValidLocale } from "@/lib/i18n";
import { getPublicSiteSettings } from "@/lib/site-settings";
import { notFound } from "next/navigation";
import { SYSTEM_MODULES } from "@/lib/data/mister-smart-catalog";
import { PricingSection } from "@/components/pricing/PricingSection";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const isAr = locale !== "en";
  const { seo } = await getPublicSiteSettings();
  return {
    title: {
      absolute: isAr ? seo.defaultTitleAr : seo.defaultTitleEn,
    },
    description: isAr ? seo.defaultDescriptionAr : seo.defaultDescriptionEn,
    alternates: {
      canonical: `/${isAr ? "ar" : "en"}`,
      languages: { ar: "/ar", en: "/en", "x-default": "/ar" },
    },
  };
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";
  const Arrow = isAr ? ArrowLeft : ArrowRight;
  const { seo, pricing, download } = await getPublicSiteSettings();
  const logoUrl = seo.logoUrl || "/brand/logo.png?v=2";
  const siteName = isAr ? seo.siteNameAr : seo.siteNameEn;

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: isAr
          ? "هل يعمل نظام مستر سمارت (MISTER SMART) بدون إنترنت؟"
          : "Does MISTER SMART work offline without internet?",
        acceptedAnswer: {
          "@type": "Answer",
          text: isAr
            ? "نعم، يعمل النظام بمعمارية Offline-First مع قاعدة بيانات محلية سريعة ومزامنة بين أجهزة الكاشير عبر الشبكة المحلية (LAN Sync)، بالإضافة إلى النسخ الاحتياطي السحابي المباشر."
            : "Yes, MISTER SMART is Offline-First with fast local SQLite, instant LAN Sync across terminals, and direct cloud backups.",
        },
      },
      {
        "@type": "Question",
        name: isAr
          ? "هل نظام مستر سمارت متوافق مع هيئة الزكاة والضريبة والجمارك (ZATCA) المرحلة الثانية؟"
          : "Is MISTER SMART compliant with ZATCA Phase 2 e-invoicing?",
        acceptedAnswer: {
          "@type": "Answer",
          text: isAr
            ? "نعم، النظام متوافق تماماً مع متطلبات المرحلة الثانية للفوترة الإلكترونية في السعودية (توليد المفاتيح، CSID، UBL XML، ورموز QR المشفرة)."
            : "Yes, it is fully compliant with Saudi ZATCA Phase 2 requirements including cryptographic keys, CSID, UBL XML signing, and encrypted QR codes.",
        },
      },
      {
        "@type": "Question",
        name: isAr
          ? "هل توجد تجربة مجانية وهل جميع المميزات مفتوحة؟"
          : "Is there a free trial and are all features unlocked?",
        acceptedAnswer: {
          "@type": "Answer",
          text: isAr
            ? "نعم، تتوفر تجربة مجانية لمدة 7 أيام، وجميع الوحدات الـ 16 مفتوحة بالكامل في كل الباقات الشهرية والسنوية والدائمة."
            : "Yes, a 7-day free trial is available and all 16 modules are unlocked across every plan.",
        },
      },
    ],
  };

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      {/* 1. Hero — Adaptive Light & Dark Neon Identity */}
      <section className="relative overflow-hidden bg-gradient-to-b from-slate-100/70 via-white/60 to-sky-50/50 dark:bg-none dark:bg-[#070B1E]/60 text-slate-950 dark:text-white py-20 sm:py-28 border-b border-slate-200 dark:border-white/10">
        <div className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-fuchsia-500/15 dark:bg-fuchsia-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-cyan-500/15 dark:bg-cyan-500/20 blur-3xl" />

        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 text-center">
          <div className="mx-auto mb-7 h-[220px] w-[220px] sm:h-[240px] sm:w-[240px]">
            <img
              src={logoUrl}
              alt={siteName}
              width={240}
              height={240}
              loading="eager"
              fetchPriority="high"
              decoding="async"
              className="h-full w-full object-contain"
            />
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight max-w-4xl mx-auto leading-tight text-slate-950 dark:text-white">
            {isAr ? (
              <>
                نظام <span className="text-brand-gradient">مستر سمارت (MISTER SMART)</span> — منظومة واحدة لإدارة أعمالك
              </>
            ) : (
              <>
                <span className="text-brand-gradient">MISTER SMART POS & ERP</span> — One Unified System to Run Your Business
              </>
            )}
          </h1>
          <p className="mt-6 text-base sm:text-lg text-slate-700 dark:text-slate-200 max-w-3xl mx-auto leading-relaxed font-medium">
            {isAr
              ? "نظام شامل ومتقدم لإدارة المطاعم والمقاهي والمنشآت التجارية يجمع نقاط البيع، المحاسبة، المخزون، الموارد البشرية، شاشات المطبخ (KDS)، الواتساب المدمج، وشركات التوصيل — يعمل دون إنترنت مع مزامنة محلية وتخزين سحابي مباشر."
              : "A complete POS & ERP platform for restaurants, cafes, and commercial businesses combining sales, accounting, inventory, HR, KDS, built-in WhatsApp, and delivery apps — Offline-First with LAN Sync and direct cloud storage."}
          </p>
          <div className="mt-10 flex flex-col items-center gap-4">
            {/* Featured Primary CTA — Above Secondary Options */}
            <InstantLink
              href={`/${locale}/install`}
              prefetch={true}
              pendingLabel={isAr ? "جاري الانتقال..." : "Opening..."}
              className="group relative inline-flex items-center justify-center gap-3 rounded-2xl btn-brand-gradient text-white font-extrabold text-base sm:text-lg px-10 py-4 shadow-2xl shadow-purple-600/35 dark:shadow-cyan-500/25 ring-4 ring-purple-500/20 dark:ring-cyan-400/25 hover:scale-[1.02] transition-all duration-200"
            >
              <Sparkles className="h-5 w-5 text-cyan-200 transition-transform duration-200 group-hover:rotate-12" />
              <span>{isAr ? "ابدأ الآن مجاناً" : "Start Free Now"}</span>
              <Arrow className="h-5 w-5 transition-transform duration-200 group-hover:-translate-x-0.5 rtl:group-hover:-translate-x-1 ltr:group-hover:translate-x-1" />
            </InstantLink>

            {/* Secondary Action Buttons Row */}
            <div className="flex flex-wrap justify-center gap-3.5">
              <InstantLink
                href={`/${locale}/products`}
                prefetch={true}
                pendingLabel={isAr ? "جاري الفتح..." : "Opening..."}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-cyan-400/40 bg-white dark:bg-cyan-500/10 hover:bg-slate-100 dark:hover:bg-cyan-500/20 text-slate-900 dark:text-cyan-200 font-bold px-6 py-3.5 transition-colors"
              >
                {isAr ? "استعرض المواصفات الكاملة" : "Explore Full Specs"}
                <Arrow className="h-4 w-4" />
              </InstantLink>
              <InstantLink
                href={`/${locale}/marketer`}
                prefetch={true}
                pendingLabel={isAr ? "جاري الفتح..." : "Opening..."}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-white/20 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-900 dark:text-white font-semibold px-6 py-3.5 transition-colors"
              >
                {isAr ? "انضم كمسوق" : "Join as Marketer"}
              </InstantLink>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Key Highlights Strip */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 -mt-8 relative z-10">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: FileCheck2,
              ar: "الربط مع ZATCA المرحلة الثانية",
              en: "ZATCA Phase 2 Ready",
              subAr: "توقيع UBL XML ورموز QR مشفرة",
              subEn: "CSID, UBL XML & QR Code",
            },
            {
              icon: Layers,
              ar: "جميع المميزات مفتوحة",
              en: "All Features Unlocked",
              subAr: "16 وحدة متكاملة في كل الباقات",
              subEn: "All 16 modules in every plan",
            },
            {
              icon: Cloud,
              ar: "محلي (Offline) + سحابي",
              en: "Offline-First + Cloud",
              subAr: "مزامنة LAN Sync ونسخ سحابي مباشر",
              subEn: "LAN Sync & direct cloud backup",
            },
            {
              icon: ShieldCheck,
              ar: "يعمل في مطاعم فعلية",
              en: "Field-Proven System",
              subAr: "مجرّب تشغيلياً في السعودية والخليج",
              subEn: "Running in live restaurants",
            },
          ].map((item) => (
            <div
              key={item.en}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm flex items-start gap-3"
            >
              <div className="h-10 w-10 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-brand-blue dark:text-sky-400 flex items-center justify-center shrink-0">
                <item.icon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-bold text-sm text-slate-900 dark:text-white">{isAr ? item.ar : item.en}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{isAr ? item.subAr : item.subEn}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Pricing Packages (Live Editable + Multi-Currency) */}
      <PricingSection locale={locale} initialPricing={pricing} />

      {/* 4. Core Modules Overview */}
      <section className="bg-slate-50 dark:bg-slate-900/50 py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white">
              {isAr ? "وحدات ومميزات نظام مستر سمارت" : "MISTER SMART Core Modules"}
            </h2>
            <p className="mt-3 text-slate-600 dark:text-slate-300">
              {isAr
                ? "منظومة متكاملة تغنيك عن أي برامج محاسبية أو إدارية إضافية."
                : "An all-in-one suite that eliminates the need for separate accounting or management software."}
            </p>
          </div>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {SYSTEM_MODULES.map((mod) => (
              <div key={mod.id} className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6">
                <div className="text-xs font-bold text-purple-700 dark:text-cyan-400 mb-2">0{mod.id}</div>
                <h3 className="font-bold text-base text-slate-900 dark:text-white mb-3">{isAr ? mod.titleAr : mod.titleEn}</h3>
                <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {(isAr ? mod.pointsAr : mod.pointsEn).slice(0, 3).map((pt) => (
                    <li key={pt}>• {pt}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="text-center mt-10">
            <InstantLink
              href={`/${locale}/products`}
              prefetch={true}
              pendingLabel={isAr ? "جاري الفتح..." : "Opening..."}
              className="inline-flex items-center gap-2 rounded-xl bg-brand-navy dark:bg-sky-500 text-white dark:text-slate-950 font-semibold px-6 py-3 text-sm"
            >
              {isAr ? "عرض الدليل الفني والمواصفات الكاملة" : "View Full Technical Guide"}
              <Arrow className="h-4 w-4" />
            </InstantLink>
          </div>
        </div>
      </section>

      {/* 5. CTA */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <div className="rounded-2xl bg-brand-navy text-white p-10 text-center">
          <h2 className="text-2xl sm:text-3xl font-bold">
            {isAr ? "جرّب نظام مستر سمارت مجاناً لمدة 7 أيام" : "Try MISTER SMART Free for 7 Days"}
          </h2>
          <p className="mt-3 text-slate-300 max-w-xl mx-auto">
            {isAr
              ? "حمّل النسخة التجريبية المجانية لمدة 7 أيام بجميع المميزات مفتوحة، أو انضم إلى برنامج المسوقين."
              : "Download the 7-day free trial with all features unlocked, or join our affiliate marketer program."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-4">
            <InstantLink
              href={`/${locale}/install`}
              prefetch={true}
              pendingLabel={isAr ? "جاري الانتقال..." : "Opening..."}
              className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-extrabold px-7 py-3 shadow-lg shadow-purple-500/30"
            >
              <Sparkles className="h-4 w-4 text-cyan-200" />
              <span>{isAr ? "ابدأ الآن مجاناً" : "Start Free Now"}</span>
            </InstantLink>
            <InstantLink
              href={`/${locale}/marketer`}
              prefetch={true}
              pendingLabel={isAr ? "جاري الفتح..." : "Opening..."}
              className="rounded-xl border border-white/25 hover:bg-white/10 px-6 py-3 font-semibold"
            >
              {isAr ? "انضم كمسوق" : "Join as Marketer"}
            </InstantLink>
          </div>
        </div>
      </section>
    </div>
  );
}
