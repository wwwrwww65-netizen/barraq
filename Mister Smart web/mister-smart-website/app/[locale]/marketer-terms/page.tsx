import type { Metadata } from "next";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo-server";
import { notFound } from "next/navigation";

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
    descriptionAr: "سياسات الإحالة واحتساب العمولات والسحوبات في برنامج مسوقي MISTER SMART.",
    descriptionEn: "Attribution, commission calculation, and withdrawal terms for MISTER SMART marketers.",
  });
}

export default async function MarketerTermsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";
  return (
    <div className="mx-auto max-w-4xl px-4 py-16 space-y-4">
      <h1 className="text-3xl font-extrabold">{isAr ? "شروط برنامج المسوقين" : "Marketer Program Terms"}</h1>
      <p className="text-slate-600 dark:text-slate-300">
        {isAr
          ? "لا تحتسب العمولة لمجرد زيارة أو تسجيل، وإنما فقط عند تأكيد تحويل تجاري وفق قواعد العمولة وسياسة الإسناد والإلغاء المعتمدة من المالك."
          : "Commissions are earned only on verified commercial conversions according to owner-approved attribution, commission, and refund policies."}
      </p>
    </div>
  );
}
