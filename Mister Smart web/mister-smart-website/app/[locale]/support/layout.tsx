import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-server";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildPageMetadata({
    locale,
    path: "/support",
    titleAr: "الدعم الفني المباشر وتذاكر المساعدة",
    titleEn: "Technical Support & Ticketing Center",
    descriptionAr:
      "مركز الدعم الفني لنظام MISTER SMART: تواصل فوري عبر واتساب أو الهاتف أو افتح تذكرة دعم فني لإعداد الطابعات، شاشات المطبخ KDS، والربط مع ZATCA.",
    descriptionEn:
      "MISTER SMART Technical Support: instant WhatsApp & phone assistance or tracked tickets for printers, KDS, and ZATCA onboarding.",
  });
}

export default async function SupportLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const safeLocale: "ar" | "en" = locale === "en" ? "en" : "ar";
  return (
    <>
      <BreadcrumbSchema
        locale={safeLocale}
        items={[{ name: safeLocale === "ar" ? "الدعم الفني" : "Technical Support", path: "/support" }]}
      />
      {children}
    </>
  );
}
