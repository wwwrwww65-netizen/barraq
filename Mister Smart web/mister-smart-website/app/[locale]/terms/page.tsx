import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo-server";
import { cleanStoredDocumentText, getSitePageBySlug } from "@/lib/site-pages-server";
import { LegalDocumentView } from "@/components/ui/LegalDocumentView";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";

const FALLBACK_TERMS_AR = `## 1. نطاق الاتفاقية
تحكم هذه الشروط والأحكام استخدامك للموقع الرسمي ومنظومة MISTER SMART POS & ERP المقدمة من شركة BasmaSoft، بما يشمل النسخة التجريبية والاشتراكات الشهرية والسنوية والتراخيص الدائمة.

## 2. التراخيص والتجربة المجانية
- يمنح النظام تجربة مجانية لمدة 7 أيام بجميع الوحدات الـ 16 مفتوحة لتقييم ملاءمته لنشاطك التجاري.
- يرتبط كل ترخيص بالمنشأة والأجهزة المصرح بها وفق الباقة المختارة، ولا يجوز إعادة بيع أو نسخ أو فك تشفير البرمجيات.
- في النسخة الدائمة الشاملة (محلي + سحابي)، يشمل الاشتراك السنوي الرمزي استمرارية خدمات التخزين السحابي والتحديثات والدعم الفني.

## 3. مسؤولية البيانات والفوترة الإلكترونية
- يمتلك العميل كامل بيانات مبيعاته ومخزونه وحساباته، ويُوصى بالاحتفاظ بنسخ احتياطية دورية وتفعيل النسخ السحابي.
- عند استخدام الربط مع هيئة الزكاة والضريبة والجمارك (ZATCA) المرحلة الثانية، يتحمل العميل مسؤولية دقة بيانات الرقم الضريبي والفواتير الصادرة عن منشأته.

## 4. الدعم الفني والتحديثات
تلتزم BasmaSoft بتقديم الدعم الفني عبر القنوات الرسمية (واتساب، الهاتف، التذاكر، والبريد الإلكتروني info@basmasoft.com) وإصدار تحديثات الأمان والتحسين المستمر وفق الباقة الفعّالة.`;

const FALLBACK_TERMS_EN = `## 1. Scope of Agreement
These Terms & Conditions govern your use of the official website and MISTER SMART POS & ERP software provided by BasmaSoft, including the 7-day free trial, recurring subscriptions, and lifetime licenses.

## 2. Licensing & Free Trial
- Every new business receives a full-featured 7-day free trial with all 16 enterprise modules unlocked.
- Software licenses are granted for the registered business and authorized POS terminals and may not be resold, redistributed, or reverse-engineered.
- For the Lifetime Local + Cloud license, the annual maintenance fee covers direct cloud backup infrastructure, software updates, and ongoing technical support.

## 3. Business Data & E-Invoicing Compliance
- Customers retain full ownership of their sales, inventory, and accounting data and are advised to maintain regular backups.
- When using Saudi ZATCA Phase 2 e-invoicing integration, the business owner is responsible for the accuracy of their VAT registration details and issued invoices.

## 4. Technical Support & Contact
BasmaSoft provides dedicated onboarding, migration assistance, and ongoing support via official WhatsApp, phone, ticketing, and email at info@basmasoft.com.`;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildPageMetadata({
    locale,
    path: "/terms",
    titleAr: "الشروط والأحكام",
    titleEn: "Terms & Conditions",
    descriptionAr:
      "الشروط والأحكام الرسمية لاستخدام موقع ونظام نقاط البيع والمحاسبة MISTER SMART POS & ERP من BasmaSoft.",
    descriptionEn:
      "Official terms and conditions governing the use of MISTER SMART POS & ERP software and services by BasmaSoft.",
  });
}

export default async function TermsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";

  const stored = await getSitePageBySlug("terms");
  const rawContent = isAr ? stored?.contentAr || "" : stored?.contentEn || "";
  const cleaned = cleanStoredDocumentText(rawContent, isAr);
  const content = cleaned.length >= 80 ? cleaned : isAr ? FALLBACK_TERMS_AR : FALLBACK_TERMS_EN;

  return (
    <section className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-14">
      <BreadcrumbSchema
        locale={locale}
        items={[{ name: isAr ? "الشروط والأحكام" : "Terms & Conditions", path: "/terms" }]}
      />
      <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-8 sm:p-10 space-y-6 shadow-sm">
        <div className="border-b border-slate-200 dark:border-white/10 pb-5 space-y-2">
          <p className="text-xs font-bold text-purple-700 dark:text-cyan-400">
            BasmaSoft — MISTER SMART POS &amp; ERP
          </p>
          <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "الشروط والأحكام" : "Terms & Conditions"}
          </h1>
        </div>
        <LegalDocumentView content={content} />
      </div>
    </section>
  );
}
