import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo-server";
import { cleanStoredDocumentText, getSitePageBySlug } from "@/lib/site-pages-server";
import { LegalDocumentView } from "@/components/ui/LegalDocumentView";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";

const RESERVED_SLUGS = new Set([
  "",
  "home",
  "about",
  "pricing",
  "download",
  "install",
  "products",
  "services",
  "articles",
  "support",
  "contact",
  "checkout",
  "marketer",
  "privacy",
  "terms",
  "marketer-terms",
  "login",
  "register",
  "account",
  "admin",
]);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isValidLocale(locale) || RESERVED_SLUGS.has(slug.toLowerCase())) {
    return { robots: { index: false, follow: false } };
  }

  const page = await getSitePageBySlug(slug);
  if (!page) {
    return { robots: { index: false, follow: false } };
  }

  const contentAr = cleanStoredDocumentText(page.contentAr || "", true);
  const contentEn = cleanStoredDocumentText(page.contentEn || "", false);
  const activeContent = locale === "en" ? contentEn : contentAr;
  if (activeContent.trim().length < 40) {
    return { robots: { index: false, follow: false } };
  }

  return buildPageMetadata({
    locale,
    path: `/${slug}`,
    titleAr: page.seoTitleAr || page.titleAr,
    titleEn: page.seoTitleEn || page.titleEn,
    descriptionAr: page.seoDescriptionAr || page.titleAr,
    descriptionEn: page.seoDescriptionEn || page.titleEn,
  });
}

export default async function CustomSitePage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!isValidLocale(locale)) notFound();
  if (RESERVED_SLUGS.has(slug.toLowerCase())) notFound();

  const page = await getSitePageBySlug(slug);
  if (!page) notFound();

  const isAr = locale === "ar";
  const title = isAr ? page.titleAr : page.titleEn;
  const content = cleanStoredDocumentText(isAr ? page.contentAr || "" : page.contentEn || "", isAr);

  // Never serve thin/empty custom pages as HTTP 200 Soft 404
  if (content.trim().length < 40) notFound();

  return (
    <section className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-14">
      <BreadcrumbSchema locale={locale} items={[{ name: title, path: `/${slug}` }]} />
      <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-8 sm:p-10 space-y-6 shadow-sm">
        <h1 className="text-2xl sm:text-4xl font-black text-slate-950 dark:text-white border-b border-slate-200 dark:border-white/10 pb-4">
          {title}
        </h1>
        <LegalDocumentView content={content} />
      </div>
    </section>
  );
}
