import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Target,
  Compass,
  ShieldCheck,
  Cpu,
  FileCheck2,
  Layers,
  DatabaseZap,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo-server";
import { getPublicSiteSettings } from "@/lib/site-settings";
import { DownloadButton } from "@/components/download/DownloadButton";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildPageMetadata({
    locale,
    path: "/about",
    titleAr: "من نحن — رؤيتنا ورسالتنا في حلول نقاط البيع والمحاسبة",
    titleEn: "About Us — Vision & Mission in POS & ERP Solutions",
    descriptionAr:
      "تعرف على نظام مستر سمارت (MISTER SMART POS & ERP) ورؤيتنا ورسالتنا في تمكين المطاعم والمقاهي والمنشآت التجارية بمنظومة متكاملة تعمل دون إنترنت وتدعم ZATCA المرحلة الثانية.",
    descriptionEn:
      "Learn about MISTER SMART POS & ERP, our vision and mission empowering restaurants, cafes, and retail businesses with Offline-First and ZATCA Phase 2 technology.",
  });
}

export default async function AboutPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";
  const Arrow = isAr ? ArrowLeft : ArrowRight;
  const { seo, download } = await getPublicSiteSettings();
  const logoUrl = seo.logoUrl || "/brand/logo.png?v=2";
  const siteName = isAr ? seo.siteNameAr : seo.siteNameEn;

  const pillars = [
    {
      icon: Target,
      ar: "رؤيتنا",
      en: "Our Vision",
      descAr:
        "تمكين أصحاب المطاعم والمقاهي والمنشآت التجارية في السعودية والخليج والعالم العربي بمنظومة تقنية واحدة متكاملة تغنيهم عن تعدد البرامج وتعقيدها.",
      descEn:
        "Empowering restaurants, cafes, and commercial enterprises across Saudi Arabia, the Gulf, and worldwide with one unified platform that replaces fragmented tools.",
    },
    {
      icon: Compass,
      ar: "رسالتنا",
      en: "Our Mission",
      descAr:
        "تقديم نظام نقاط بيع وتخطيط موارد (POS & ERP) فائق السرعة والاستقرار، يعمل دون إنترنت مع مزامنة محلية وتخزين سحابي مباشر، ومتوافق مع المعايير الضريبية والحكومية.",
      descEn:
        "Delivering a fast, resilient Offline-First POS & ERP system with instant LAN Sync, direct cloud storage, and full regulatory compliance.",
    },
    {
      icon: ShieldCheck,
      ar: "قيمنا",
      en: "Our Values",
      descAr:
        "الشفافية الكاملة بفتح جميع المميزات في كل الباقات دون قيود خفية، حماية البيانات والصلاحيات، والالتزام بدعم فني حقيقي يرافق نمو مشروعك.",
      descEn:
        "Full transparency with all features unlocked across every plan, uncompromising data security, and dedicated technical support that grows with your business.",
    },
  ];

  const strengths = [
    {
      icon: Cpu,
      ar: "معمارية Offline-First + LAN Sync",
      en: "Offline-First & Smart LAN Sync",
      descAr:
        "استمرارية كاملة للعمل حتى عند انقطاع الإنترنت بفضل قاعدة بيانات محلية سريعة ومزامنة فورية بين الأجهزة، مع نسخ احتياطي سحابي مباشر.",
      descEn:
        "Uninterrupted operations even without internet via high-speed local storage, instant terminal-to-terminal LAN sync, and direct cloud backups.",
    },
    {
      icon: FileCheck2,
      ar: "جاهزية ZATCA المرحلة الثانية",
      en: "ZATCA Phase 2 Compliance",
      descAr:
        "دعم متكامل لمنظومة الفوترة الإلكترونية السعودية «فاتورة» وتوقيع UBL XML واستخراج الشهادات الرقمية (CSID) ورموز QR المشفرة.",
      descEn:
        "Built-in Saudi ZATCA Phase 2 e-invoicing with cryptographic keys, CSID certificates, UBL XML signing, and compliant QR codes.",
    },
    {
      icon: Layers,
      ar: "منظومة متكاملة تجمع عشرات الخدمات في مكان واحد",
      en: "All-in-One Unified Business Suite",
      descAr:
        "تجمع نقاط البيع، المحاسبة الختامية، المخازن والموردين، شؤون الموظفين والرواتب، شاشات المطبخ (KDS)، شركات التوصيل، والتكامل المباشر مع واتساب لإرسال سندات المصروفات وسلف الموظفين وتقارير الإقفال تلقائياً خلال ثوانٍ معدودة — إلى جانب العديد من المزايا المتقدمة التي تجعل إدارة أعمالك أسهل وأكثر كفاءة.",
      descEn:
        "Unifies POS, full accounting, inventory & suppliers, HR & payroll, Kitchen Display (KDS), delivery apps, and direct WhatsApp integration to automatically send expense vouchers, staff advances, and shift reports in seconds — plus many more advanced capabilities that make managing your business effortless.",
    },
    {
      icon: DatabaseZap,
      ar: "مُجرّب ميدانياً مع ترحيل سلس للبيانات",
      en: "Field-Proven & Seamless Migration",
      descAr:
        "النظام يعمل فعلياً في مطاعم ومنشآت قائمة، مع خدمة نقل بياناتك من نظامك السابق بسلاسة وأمان وتجربة مجانية لمدة 7 أيام.",
      descEn:
        "Running in live restaurants today, backed by seamless data migration from legacy systems and a full 7-day free trial.",
    },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 space-y-16">
      <BreadcrumbSchema
        locale={locale}
        items={[{ name: isAr ? "من نحن" : "About Us", path: "/about" }]}
      />
      {/* Hero */}
      <section className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white/85 dark:bg-[#0B1026]/85 backdrop-blur-md p-8 sm:p-12 text-center space-y-6 shadow-sm">
        <div className="mx-auto h-28 w-28 sm:h-32 sm:w-32">
          <BrandLogo
            src={logoUrl}
            alt={siteName}
            width={128}
            height={128}
            priority={true}
            className="h-full w-full object-contain"
          />
        </div>
        <h1 className="text-3xl sm:text-5xl font-extrabold text-slate-950 dark:text-white tracking-tight">
          {isAr ? (
            <>
              من نحن — <span className="text-brand-gradient">{siteName}</span>
            </>
          ) : (
            <>
              About <span className="text-brand-gradient">{siteName}</span>
            </>
          )}
        </h1>
        <p className="text-base sm:text-lg text-slate-700 dark:text-slate-300 max-w-3xl mx-auto leading-relaxed">
          {isAr
            ? "مستر سمارت (MISTER SMART POS & ERP) هي منظومة برمجية متكاملة صُممت بعناية لرواد الأعمال وأصحاب المطاعم والمقاهي والمنشآت التجارية، لتمنحك السيطرة الكاملة على المبيعات والمحاسبة والمخزون والموظفين والمطبخ في نظام واحد عصري وموثوق."
            : "MISTER SMART POS & ERP is a comprehensive software platform engineered for restaurants, cafes, and retail businesses—giving you complete control over sales, accounting, inventory, HR, and kitchen operations in one modern system."}
        </p>
      </section>

      {/* Vision, Mission, Values */}
      <section className="grid gap-6 md:grid-cols-3">
        {pillars.map((item) => (
          <div
            key={item.en}
            className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-[#0B1026]/90 p-7 space-y-4 shadow-sm hover:border-purple-400 dark:hover:border-cyan-400/50 transition-all"
          >
            <div className="h-12 w-12 rounded-2xl btn-brand-gradient text-white flex items-center justify-center shadow-md shadow-purple-500/25">
              <item.icon className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
              {isAr ? item.ar : item.en}
            </h2>
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {isAr ? item.descAr : item.descEn}
            </p>
          </div>
        ))}
      </section>

      {/* Engineering & Business Strengths */}
      <section className="space-y-8">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "لماذا يختار رواد الأعمال مستر سمارت؟" : "Why Businesses Choose MISTER SMART"}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-2">
            {isAr
              ? "بنية تقنية متينة وتجربة استخدام مصممة لسرعة الأداء ووضوح القرارات المالية."
              : "Solid engineering and a streamlined user experience built for speed and financial clarity."}
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {strengths.map((s) => (
            <div
              key={s.en}
              className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-[#0B1026]/90 p-6 flex items-start gap-4"
            >
              <div className="h-11 w-11 rounded-xl bg-purple-100 dark:bg-cyan-500/15 text-purple-800 dark:text-cyan-400 flex items-center justify-center shrink-0">
                <s.icon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-950 dark:text-white mb-1.5">
                  {isAr ? s.ar : s.en}
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {isAr ? s.descAr : s.descEn}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="rounded-3xl bg-[#0B1026] text-white p-8 sm:p-12 text-center space-y-5 border border-white/10 shadow-xl">
        <h2 className="text-2xl sm:text-3xl font-extrabold">
          {isAr ? "ابدأ تجربتك المجانية لنظام مستر سمارت اليوم" : "Start Your Free MISTER SMART Trial Today"}
        </h2>
        <p className="text-sm sm:text-base text-slate-300 max-w-2xl mx-auto">
          {isAr
            ? "اكتشف جميع الوحدات الـ 16 مجاناً لمدة 7 أيام، أو تواصل مع فريقنا لطلب عرض توضيحي مباشر ونقل بياناتك من نظامك السابق."
            : "Explore all 16 modules free for 7 days, or talk to our team for a live demo and data migration."}
        </p>
        <div className="flex flex-wrap justify-center gap-4 pt-2">
          <DownloadButton locale={locale} initialConfig={download} />
          <Link
            href={`/${locale}/products`}
            className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm"
          >
            {isAr ? "استعرض النظام والمميزات" : "Explore System & Features"}
            <Arrow className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </div>
  );
}
