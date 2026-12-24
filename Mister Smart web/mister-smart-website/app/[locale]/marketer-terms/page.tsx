import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo-server";
import { LegalDocumentView } from "@/components/ui/LegalDocumentView";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";

const MARKETER_TERMS_AR = `## 1. الأهلية والتسجيل في برنامج المسوقين
- يلتزم المتقدم بتقديم بيانات تسجيل صحيحة ودقيقة وتأكيد بريده الإلكتروني عبر Google.
- يحصل كل مسوق معتمد على حساب مستقل ورابط إحالة فريد لتتبع الزيارات والتحويلات بشفافية كاملة.

## 2. آلية الإسناد واحتساب العمولات
- لا تُحتسب العمولة لمجرد زيارة أو تسجيل حساب، وإنما فقط عند تأكيد اشتراك تجاري مدفوع وفعلي لعميل جديد مُسند عبر رابط الإحالة المعتمد.
- تُحتسب شرائح العمولات التصاعدية بناءً على عدد العملاء النشطين المؤهلين، مع تطبيق ترقية النسبة وفق قواعد الشرائح المعتمدة في لوحة المسوق.
- تتوقف العمولات المستقبلية للعميل عند انتهاء اشتراكه وعدم تجديده، وتستأنف تلقائياً عند التجديد.

## 3. السحب والمدفوعات
- تصبح العمولات المؤكدة قابلة لطلب السحب بعد مرور فترة التحقق المعتمدة (3 أيام من تأكيد الدفع) ووفق الحد الأدنى وقنوات التحويل المعتمدة.

## 4. ضوابط التسويق والالتزام
- يُمنع منعاً باتاً إنشاء حسابات وهمية أو التلاعب بروابط الإحالة أو تقديم وعود غير معتمدة باسم MISTER SMART.
- تحتفظ BasmaSoft بحق إيقاف أي حساب يخالف هذه الشروط ومراجعة أي تحويلات مشبوهة. للتواصل: info@basmasoft.com.`;

const MARKETER_TERMS_EN = `## 1. Eligibility & Enrollment
- Applicants must provide accurate registration details and verify their email via Google authentication.
- Each approved partner receives an independent marketer dashboard and a unique referral link to track visits, attributions, and conversions transparently.

## 2. Attribution & Commission Rules
- Commissions are earned exclusively on verified, paid commercial subscriptions from eligible new customers attributed through the approved referral flow—not merely clicks or signups.
- Tiered commission rates scale based on active eligible customers according to the published tier schedule inside the Marketer Dashboard.
- Recurring commissions pause if a referred customer's subscription expires and automatically resume upon renewal.

## 3. Verification & Payouts
- Verified commissions become eligible for withdrawal after the standard 3-day payment confirmation window via approved payout channels.

## 4. Marketing Integrity
- Fake accounts, self-referrals, referral manipulation, or misleading claims on behalf of MISTER SMART are strictly prohibited and may result in account suspension. For inquiries: info@basmasoft.com.`;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildPageMetadata({
    locale,
    path: "/marketer-terms",
    titleAr: "شروط برنامج المسوقين والعمولات",
    titleEn: "Marketer & Affiliate Program Terms",
    descriptionAr:
      "سياسات الإحالة واحتساب شرائح العمولات التصاعدية والسحوبات في برنامج مسوقي MISTER SMART.",
    descriptionEn:
      "Attribution, tiered commission rules, verification window, and withdrawal terms for MISTER SMART affiliate partners.",
  });
}

export default async function MarketerTermsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";

  return (
    <section className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-14">
      <BreadcrumbSchema
        locale={locale}
        items={[
          { name: isAr ? "برنامج المسوقين" : "Marketer Program", path: "/marketer" },
          { name: isAr ? "شروط برنامج المسوقين" : "Marketer Terms", path: "/marketer-terms" },
        ]}
      />
      <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-8 sm:p-10 space-y-6 shadow-sm">
        <div className="border-b border-slate-200 dark:border-white/10 pb-5 space-y-2">
          <p className="text-xs font-bold text-purple-700 dark:text-cyan-400">
            MISTER SMART Partner Program
          </p>
          <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "شروط برنامج المسوقين والعمولات" : "Marketer & Affiliate Program Terms"}
          </h1>
        </div>
        <LegalDocumentView content={isAr ? MARKETER_TERMS_AR : MARKETER_TERMS_EN} />
      </div>
    </section>
  );
}
