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
    path: "/privacy",
    titleAr: "سياسة الخصوصية وحماية البيانات",
    titleEn: "Privacy Policy & Data Protection",
    descriptionAr: "سياسة الخصوصية وحماية بيانات العملاء والمسوقين في MISTER SMART.",
    descriptionEn: "Privacy policy and data protection standards at MISTER SMART.",
  });
}

export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";
  return (
    <div className="mx-auto max-w-4xl px-4 py-16 space-y-4">
      <h1 className="text-3xl font-extrabold">{isAr ? "سياسة الخصوصية" : "Privacy Policy"}</h1>
      <p className="text-slate-600 dark:text-slate-300">
        {isAr
          ? "تلتزم MISTER SMART بتقليل جمع البيانات وحمايتها وتوفير إجراءات الوصول والتصحيح والحذف وفق السياسة المعتمدة من المالك."
          : "MISTER SMART minimizes data collection and protects user privacy in accordance with the owner-approved policy."}
      </p>
    </div>
  );
}
