import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo-server";
import { cleanStoredDocumentText, getSitePageBySlug } from "@/lib/site-pages-server";
import { LegalDocumentView } from "@/components/ui/LegalDocumentView";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";

const FALLBACK_PRIVACY_AR = `## 1. مقدمة
ترحب بكم شركة BasmaSoft في نظام Mister Smart POS & ERP. نلتزم بحماية خصوصية بيانات المنشآت والعملاء والمسوقين واتخاذ التدابير التقنية والتنظيمية اللازمة لضمان سريتها وأمنها.

## 2. البيانات التي تتم معالجتها
- بيانات الحساب والتواصل: الاسم، رقم الهاتف، البريد الإلكتروني، وبيانات المنشأة والفروع.
- بيانات النشاط التجاري داخل النظام: الفواتير، المبيعات، الأصناف، المخزون، الموردين، والحسابات المالية وفق إعدادات العميل.
- البيانات التقنية: معلومات الإصدار، وسجلات الأخطاء والمزامنة لتحسين الاستقرار والدعم الفني.

## 3. التخزين المحلي والخدمات السحابية
يعمل نظام Mister Smart بمعمارية Offline-First حيث تُحفظ بياناتك محلياً على جهازك، وعند تفعيل النسخ الاحتياطي السحابي تتم المزامنة عبر قنوات مشفرة وآمنة. لا نقوم ببيع أو مشاركة بياناتك التجارية أو بيانات عملائك لأي جهة خارجية.

## 4. حقوقك والتواصل معنا
يمكنك طلب الاطلاع على بيانات حسابك أو تصحيحها أو حذفها في أي وقت عبر البريد الرسمي: info@basmasoft.com.`;

const FALLBACK_PRIVACY_EN = `## 1. Introduction
BasmaSoft welcomes you to Mister Smart POS & ERP. We are committed to protecting the privacy and confidentiality of business, customer, and partner data using robust technical and organizational safeguards.

## 2. Information We Process
- Account & Contact Details: Full name, phone number, email address, and business branch profile.
- Commercial Operations Data: Sales, invoices, menus, inventory, suppliers, and accounting ledgers controlled by the business owner.
- Technical Diagnostics: Software version and synchronization logs used exclusively for support and reliability.

## 3. Local-First Storage & Cloud Backups
Mister Smart runs on an Offline-First architecture storing operational data locally on your POS hardware, with optional encrypted cloud backups. We never sell or disclose your commercial or customer data to third parties for marketing.

## 4. Your Rights & Contact
To request access, correction, or deletion of your account data, contact us at info@basmasoft.com.`;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildPageMetadata({
    locale,
    path: "/privacy",
    titleAr: "سياسة الخصوصية وحماية البيانات",
    titleEn: "Privacy Policy & Data Protection",
    descriptionAr:
      "سياسة الخصوصية وحماية بيانات المنشآت والعملاء والمسوقين في نظام مستر سمارت (MISTER SMART POS & ERP) من BasmaSoft.",
    descriptionEn:
      "Privacy policy and data protection standards for businesses, customers, and partners using MISTER SMART POS & ERP by BasmaSoft.",
  });
}

export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";

  const stored = await getSitePageBySlug("privacy");
  const rawContent = isAr ? stored?.contentAr || "" : stored?.contentEn || "";
  const cleaned = cleanStoredDocumentText(rawContent, isAr);
  const content = cleaned.length >= 80 ? cleaned : isAr ? FALLBACK_PRIVACY_AR : FALLBACK_PRIVACY_EN;

  return (
    <section className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-14">
      <BreadcrumbSchema
        locale={locale}
        items={[{ name: isAr ? "سياسة الخصوصية" : "Privacy Policy", path: "/privacy" }]}
      />
      <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-8 sm:p-10 space-y-6 shadow-sm">
        <div className="border-b border-slate-200 dark:border-white/10 pb-5 space-y-2">
          <p className="text-xs font-bold text-purple-700 dark:text-cyan-400">
            BasmaSoft — MISTER SMART POS &amp; ERP
          </p>
          <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "سياسة الخصوصية وحماية البيانات" : "Privacy Policy & Data Protection"}
          </h1>
        </div>
        <LegalDocumentView content={content} />
      </div>
    </section>
  );
}
