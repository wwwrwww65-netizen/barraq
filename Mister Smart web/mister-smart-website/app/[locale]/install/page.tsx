import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  Download,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  Cpu,
  WifiOff,
  FileCheck2,
  Layers,
  MonitorCheck,
  ArrowLeft,
  ArrowRight,
  Zap,
  MessageCircle,
} from "lucide-react";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo-server";
import { getPublicSiteSettings } from "@/lib/site-settings";
import { buildWhatsappUrl } from "@/lib/contact-config";
import { InstantLink } from "@/components/ui/InstantLink";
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
    path: "/install",
    titleAr: "تثبيت وتحميل نظام مستر سمارت — ابدأ تجربتك المجانية لـ 7 أيام بكامل المميزات",
    titleEn: "Download & Install MISTER SMART — Start Your 7-Day Full-Featured Free Trial",
    descriptionAr:
      "حمّل وثبّت نظام مستر سمارت (MISTER SMART POS & ERP) الآن وابدأ تجربتك المجانية لمدة 7 أيام بكامل المميزات والوحدات الـ 16 مفتوحة دون أي قيود.",
    descriptionEn:
      "Download and install MISTER SMART POS & ERP now and start your 7-day free trial with all 16 enterprise modules fully unlocked.",
  });
}

export default async function InstallPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";
  const BackArrow = isAr ? ArrowRight : ArrowLeft;
  const ForwardArrow = isAr ? ArrowLeft : ArrowRight;

  const { seo, download, contact } = await getPublicSiteSettings();
  const whatsappSupportUrl = buildWhatsappUrl(contact.whatsappNumber);
  const siteName = isAr ? seo.siteNameAr : seo.siteNameEn;
  const logoUrl = seo.logoUrl || "/brand/logo.png?v=2";
  const rawDownloadHref = download.downloadUrl || "/downloads/MisterSmart-Setup.exe";
  const isExternal = rawDownloadHref.startsWith("http");
  const downloadHref = isExternal ? rawDownloadHref : "/api/public/download-file";

  const trialHighlights = [
    {
      icon: Layers,
      titleAr: "جميع الوحدات الـ 16 مفتوحة بالكامل",
      titleEn: "All 16 Enterprise Modules Unlocked",
      descAr:
        "اختبر نقاط البيع، المحاسبة الختامية، المخزون، الموردين، شاشات المطبخ KDS، شؤون الموظفين والرواتب، والواتساب المدمج بلا أي قيود.",
      descEn:
        "Experience POS, full accounting, inventory, suppliers, KDS, HR & payroll, and built-in WhatsApp with zero feature locks.",
    },
    {
      icon: WifiOff,
      titleAr: "تشغيل فوري بدون إنترنت (Offline-First)",
      titleEn: "Instant Offline-First Operation",
      descAr:
        "قاعدة بيانات محلية فائقة السرعة ومزامنة ذكية عبر الشبكة المحلية (LAN Sync) تضمن استمرارية عملك تحت أي ظرف.",
      descEn:
        "High-speed local SQLite engine with automatic LAN Sync across terminals for uninterrupted daily performance.",
    },
    {
      icon: FileCheck2,
      titleAr: "متوافق مع الفوترة الإلكترونية ZATCA",
      titleEn: "ZATCA Phase 2 Ready",
      descAr:
        "مهيأ بالكامل لمتطلبات هيئة الزكاة والضريبة والجمارك للمرحلة الثانية مع دعم الطابعات الحرارية 80mm و 58mm.",
      descEn:
        "Engineered for Saudi ZATCA Phase 2 e-invoicing compliance with seamless 80mm/58mm thermal printing.",
    },
    {
      icon: ShieldCheck,
      titleAr: "بياناتك محفوظة عند الترقية للاشتراك",
      titleEn: "Keep All Your Data When Upgrading",
      descAr:
        "كل ما تدخله من أصناف وفواتير وإعدادات خلال فترة التجربة يبقى محفوظاً بالكامل عند تفعيل باقتك الرسمية دون إعادة إدخال.",
      descEn:
        "Every menu item, invoice, and setting you configure during your trial carries over seamlessly when you activate a plan.",
    },
  ];

  const installSteps = [
    {
      step: "01",
      titleAr: "حمّل ملف التثبيت الرسمي",
      titleEn: "Download the Official Installer",
      descAr:
        "اضغط على زر «تحميل النظام الآن» بالأسفل لتنزيل مثبت النسخة الرسمية المباشر والآمن لجهاز الكمبيوتر أو الكاشير.",
      descEn:
        "Click 'Download System Now' to get the official signed Windows installer for your PC or POS terminal.",
    },
    {
      step: "02",
      titleAr: "فك الضغط وثبّت النظام خلال دقيقة",
      titleEn: "Extract & Install in Under 60 Seconds",
      descAr:
        "افتح الملف المضغوط (.zip) ثم شغّل ملف التثبيت واتبع معالج الإعداد السريع؛ سيجهّز النظام قاعدة البيانات المحلية تلقائياً.",
      descEn:
        "Extract the downloaded .zip archive and run the setup wizard—MISTER SMART automatically configures your local POS database.",
    },
    {
      step: "03",
      titleAr: "انطلق بتجربتك المجانية لـ 7 أيام",
      titleEn: "Launch Your 7-Day Free Trial",
      descAr:
        "افتح النظام وابدأ فوراً بإدارة المبيعات والمحاسبة والمخزون والطابعات بكامل الصلاحيات والمميزات مجاناً لمدة 7 أيام كاملة.",
      descEn:
        "Open MISTER SMART and start running live sales, accounting, inventory, and receipts free for 7 full days.",
    },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-14">
      <BreadcrumbSchema
        locale={locale}
        items={[{ name: isAr ? "تحميل وتثبيت النظام" : "Download & Install", path: "/install" }]}
      />
      {/* Top Breadcrumb Return */}
      <div>
        <InstantLink
          href={`/${locale}`}
          prefetch={true}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-700 dark:text-cyan-400 hover:underline"
        >
          <BackArrow className="h-3.5 w-3.5" />
          {isAr ? "العودة إلى الصفحة الرئيسية" : "Back to Home Page"}
        </InstantLink>
      </div>

      {/* Main Hero Installation Card */}
      <section className="relative overflow-hidden rounded-3xl border border-purple-300/70 dark:border-cyan-400/30 bg-gradient-to-b from-white via-purple-50/35 to-sky-50/40 dark:from-[#0B1026] dark:via-[#0D1330] dark:to-[#070B1E] p-8 sm:p-12 text-center shadow-2xl shadow-purple-500/10">
        <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-fuchsia-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-cyan-400/15 blur-3xl" />

        <div className="relative max-w-3xl mx-auto space-y-6">
          <div className="mx-auto h-24 w-24 sm:h-28 sm:w-28">
            <BrandLogo
              src={logoUrl}
              alt={siteName}
              width={112}
              height={112}
              priority={true}
              className="h-full w-full object-contain"
            />
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/50 bg-emerald-500/10 px-4 py-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {isAr
                ? "نسخة رسمية كاملة — بدون بطاقة بنكية وبدون التزام مسبق"
                : "Full Official Edition — No Credit Card Required"}
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight text-slate-950 dark:text-white">
            {isAr ? (
              <>
                ابدأ تجربتك المجانية لمدة <span className="text-brand-gradient">7 أيام</span> بكامل المميزات
              </>
            ) : (
              <>
                Start Your <span className="text-brand-gradient">7-Day Free Trial</span> With All Features Unlocked
              </>
            )}
          </h1>

          <p className="text-base sm:text-lg text-slate-700 dark:text-slate-200 leading-relaxed font-medium">
            {isAr
              ? "اختبر القوة الحقيقية لمنظومة مستر سمارت (MISTER SMART POS & ERP) في منشأتك على أرض الواقع؛ استمتع بوصول كامل ومفتوح إلى جميع الوحدات المحاسبية والتشغيلية بأعلى درجات السرعة والاستقرار وأيضا قم بنسخ بيانات مطعمك من نظامك السابق الى نظام مستر سمارت وقم باستخدام النظام مباشرة ."
              : "Experience the full power of MISTER SMART POS & ERP in your own business with unrestricted access to all accounting and operational modules at peak speed and stability—and copy your restaurant data from your previous system into MISTER SMART and start using it right away."}
          </p>

          <div>
            <a
              href={whatsappSupportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/60 dark:border-emerald-500/40 bg-emerald-50/85 dark:bg-emerald-950/35 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 font-bold px-5 py-2.5 text-sm shadow-sm transition-all"
            >
              <MessageCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>{isAr ? "لطلب الدعم عبر واتس اب" : "Request Support on WhatsApp"}</span>
            </a>
          </div>

          {/* Primary Download Action Button */}
          <div className="pt-4 flex flex-col items-center gap-4">
            {download.enabled && downloadHref ? (
              <a
                href={downloadHref}
                data-analytics-download="1"
                download={!isExternal ? true : undefined}
                target={isExternal ? "_blank" : undefined}
                rel={isExternal ? "noopener noreferrer" : undefined}
                className="group relative inline-flex items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 hover:brightness-110 text-white font-extrabold text-lg sm:text-xl px-10 py-4.5 py-4 shadow-xl shadow-emerald-600/30 ring-4 ring-emerald-500/20 active:scale-[0.98] transition-all"
              >
                <Download className="h-6 w-6 transition-transform duration-200 group-hover:translate-y-0.5" />
                <span>{isAr ? "تحميل النظام الآن" : "Download System Now"}</span>
              </a>
            ) : (
              <span className="rounded-2xl border border-amber-400/50 bg-amber-50 dark:bg-amber-950/30 px-6 py-3 text-sm font-bold text-amber-800 dark:text-amber-300">
                {isAr ? "رابط التحميل قيد التحديث حالياً." : "Download link is currently being updated."}
              </span>
            )}

            {/* Version, OS & Security Badges */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 pt-1">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-white/80 dark:bg-white/5 px-3 py-1.5">
                <MonitorCheck className="h-3.5 w-3.5 text-purple-700 dark:text-cyan-400" />
                <span dir="ltr">{download.platform || "Windows 10 / 11 (64-bit)"}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-white/80 dark:bg-white/5 px-3 py-1.5">
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                <span>
                  {isAr ? `الإصدار الرسمي v${download.version}` : `Official Release v${download.version}`}
                </span>
              </span>
              {download.fileSize && (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-white/80 dark:bg-white/5 px-3 py-1.5" dir="ltr">
                  {download.fileSize}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/60 dark:border-emerald-500/30 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 px-3 py-1.5">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{isAr ? "فحص آمن ومُعتمد 100%" : "100% Verified & Safe Installer"}</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 3 Simple Steps to Get Started */}
      <section className="space-y-6">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "ثلاث خطوات بسيطة لبدء التشغيل الفوري" : "Three Simple Steps to Launch"}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-2">
            {isAr
              ? "صُمم معالج التثبيت ليعمل بسلاسة تامة دون الحاجة لأي إعدادات تقنية معقدة."
              : "Designed for effortless installation with zero complex technical setup."}
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {installSteps.map((s) => (
            <div
              key={s.step}
              className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-3 shadow-sm"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl btn-brand-gradient text-white font-mono text-sm font-extrabold shadow-md shadow-purple-500/20">
                {s.step}
              </span>
              <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
                {isAr ? s.titleAr : s.titleEn}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {isAr ? s.descAr : s.descEn}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* What You Get in Your 7-Day Free Trial */}
      <section className="space-y-6">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "ماذا تشمل تجربتك المجانية لـ 7 أيام؟" : "What's Included in Your 7-Day Free Trial?"}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-2">
            {isAr
              ? "نمنحك النسخة الكاملة غير المحدودة لتختبر كل تفصيلة بنفسك بثقة وشفافية تامة."
              : "We give you the unrestricted full edition so you can test every capability firsthand."}
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {trialHighlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.titleEn}
                className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 flex items-start gap-4 shadow-sm"
              >
                <div className="h-12 w-12 rounded-2xl bg-purple-100 dark:bg-cyan-500/15 text-purple-800 dark:text-cyan-400 flex items-center justify-center shrink-0">
                  <Icon className="h-6 w-6" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-extrabold text-base text-slate-950 dark:text-white">
                    {isAr ? item.titleAr : item.titleEn}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {isAr ? item.descAr : item.descEn}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* System Requirements & Ready Upgrade Bar */}
      <section className="rounded-3xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B1026] p-6 sm:p-8 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-extrabold text-purple-700 dark:text-cyan-400">
            <Cpu className="h-4 w-4" />
            <span>{isAr ? "متطلبات التشغيل الموصى بها" : "Recommended System Specs"}</span>
          </div>
          <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
            {isAr
              ? "يعمل بكفاءة عالية على جميع أجهزة الكمبيوتر وأنظمة الكاشير (POS)"
              : "Runs Smoothly on Standard PCs & All-in-One POS Terminals"}
          </h3>
          <ul className="grid gap-2 sm:grid-cols-2 text-xs font-semibold text-slate-700 dark:text-slate-300 pt-1">
            <li className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>{isAr ? "نظام التشغيل: Windows 10 أو Windows 11" : "OS: Windows 10 or Windows 11"}</span>
            </li>
            <li className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>{isAr ? "الذاكرة: 4GB RAM فأعلى (يدعم الأجهزة الاقتصادية)" : "RAM: 4GB+ (Optimized for POS hardware)"}</span>
            </li>
            <li className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>{isAr ? "الطابعات: جميع طابعات الفواتير الحرارية 80mm / 58mm" : "Printers: All 80mm / 58mm thermal printers"}</span>
            </li>
            <li className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>{isAr ? "الشاشات: يدعم شاشات اللمس والباركود وشاشات KDS" : "Peripherals: Touchscreens, barcode scanners & KDS"}</span>
            </li>
          </ul>
        </div>

        <div className="flex flex-wrap gap-3 shrink-0">
          <InstantLink
            href={`/${locale}#pricing`}
            prefetch={true}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 px-5 py-3 text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white transition-colors"
          >
            <span>{isAr ? "استعراض باقات الاشتراك" : "View Subscription Plans"}</span>
            <ForwardArrow className="h-4 w-4" />
          </InstantLink>
        </div>
      </section>
    </div>
  );
}
