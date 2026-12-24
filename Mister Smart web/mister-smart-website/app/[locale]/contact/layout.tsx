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
    path: "/contact",
    titleAr: "تواصل معنا — اطلب عرضاً توضيحياً وتجربة 7 أيام",
    titleEn: "Contact Us — Request a Live Demo & 7-Day Free Trial",
    descriptionAr:
      "تواصل مع فريق MISTER SMART عبر الواتساب أو الهاتف أو البريد الإلكتروني لطلب عرض توضيحي وتجربة عملية لنظام نقاط البيع والمحاسبة.",
    descriptionEn:
      "Contact MISTER SMART via WhatsApp, phone, or email to request a live demo and 7-day trial.",
  });
}

export default async function ContactLayout({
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
        items={[{ name: safeLocale === "ar" ? "تواصل معنا" : "Contact Us", path: "/contact" }]}
      />
      {children}
    </>
  );
}
