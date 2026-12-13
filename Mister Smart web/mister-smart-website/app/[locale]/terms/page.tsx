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
    path: "/terms",
    titleAr: "الشروط والأحكام",
    titleEn: "Terms & Conditions",
    descriptionAr: "الشروط والأحكام الرسمية لاستخدام موقع ونظام MISTER SMART.",
    descriptionEn: "Official terms and conditions for using MISTER SMART website and software.",
  });
}

export default async function TermsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";
  return (
    <div className="mx-auto max-w-4xl px-4 py-16 space-y-4">
      <h1 className="text-3xl font-extrabold">{isAr ? "الشروط والأحكام" : "Terms & Conditions"}</h1>
      <p className="text-slate-600 dark:text-slate-300">
        {isAr
          ? "تُعرض هنا الشروط والأحكام الرسمية المعتمدة من مالك MISTER SMART."
          : "Official terms and conditions as approved by MISTER SMART."}
      </p>
    </div>
  );
}
