import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata, getSeoConfig, resolveOgImage } from "@/lib/seo-server";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";
import { LegalDocumentView } from "@/components/ui/LegalDocumentView";

export const revalidate = 60;

const MIN_INDEXABLE_ARTICLE_CHARS = 120;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isValidLocale(locale)) return {};
  const article = await prisma.article.findFirst({ where: { slug, isPublished: true } });
  if (!article) return {};

  const ar = locale === "ar";
  const activeBody = ((ar ? article.contentAr : article.contentEn) || "").trim();
  const otherBody = ((ar ? article.contentEn : article.contentAr) || "").trim();
  const isThin = activeBody.length < MIN_INDEXABLE_ARTICLE_CHARS;
  const bothQuality =
    activeBody.length >= MIN_INDEXABLE_ARTICLE_CHARS &&
    otherBody.length >= MIN_INDEXABLE_ARTICLE_CHARS;

  const titleAr = article.seoTitleAr || article.titleAr;
  const titleEn = article.seoTitleEn || article.titleEn;
  const descriptionAr = article.seoDescriptionAr || article.excerptAr || article.titleAr;
  const descriptionEn = article.seoDescriptionEn || article.excerptEn || article.titleEn;

  return buildPageMetadata({
    locale,
    path: `/articles/${slug}`,
    titleAr,
    titleEn,
    descriptionAr,
    descriptionEn,
    noIndex: isThin,
    ogType: "article",
    publishedTime: article.publishedAt?.toISOString() || article.createdAt.toISOString(),
    modifiedTime: article.updatedAt.toISOString(),
    includeAlternateLanguages: bothQuality,
  });
}

export default async function ArticlePage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!isValidLocale(locale)) notFound();
  const article = await prisma.article.findFirst({ where: { slug, isPublished: true } });
  if (!article) notFound();

  const ar = locale === "ar";
  const title = ar ? article.titleAr : article.titleEn;
  const excerpt = ar ? article.excerptAr : article.excerptEn;
  const content = ar ? article.contentAr : article.contentEn;
  const seo = await getSeoConfig();
  const baseUrl = seo.siteUrl.replace(/\/$/, "");
  const canonicalUrl = `${baseUrl}/${locale}/articles/${slug}`;
  const ogImage = resolveOgImage(seo, locale);
  const wordCount = content.trim().split(/\s+/).filter(Boolean).length;
  const publishedIso = (article.publishedAt || article.createdAt).toISOString();
  const modifiedIso = article.updatedAt.toISOString();

  const schema = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: title,
    description: excerpt,
    image: ogImage.url,
    datePublished: publishedIso,
    dateModified: modifiedIso,
    inLanguage: ar ? "ar-SA" : "en-US",
    wordCount,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": canonicalUrl,
    },
    author: {
      "@type": "Organization",
      name: "MISTER SMART — BasmaSoft",
      url: `${baseUrl}/${locale}`,
    },
    publisher: {
      "@type": "Organization",
      "@id": `${baseUrl}/#organization`,
      name: ar ? seo.siteNameAr : seo.siteNameEn,
      logo: {
        "@type": "ImageObject",
        url: `${baseUrl}/api/public/icon?size=512`,
      },
    },
  };

  return (
    <section className="mx-auto min-h-[60vh] max-w-3xl px-5 py-14 space-y-8">
      <BreadcrumbSchema
        locale={locale}
        items={[
          { name: ar ? "المقالات والأدلة" : "Articles & Guides", path: "/articles" },
          { name: title, path: `/articles/${slug}` },
        ]}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
      />

      <div>
        <Link
          href={`/${locale}/articles`}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-700 dark:text-cyan-400 hover:underline"
        >
          {ar ? "→ العودة إلى المقالات والأدلة" : "← Back to Articles & Guides"}
        </Link>
      </div>

      <article className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-7 sm:p-10 shadow-sm space-y-6">
        <header className="space-y-4 border-b border-slate-200 dark:border-white/10 pb-6">
          <h1 className="text-2xl sm:text-4xl font-extrabold leading-tight text-slate-950 dark:text-white">
            {title}
          </h1>
          {excerpt && (
            <p className="text-base sm:text-lg leading-8 text-slate-600 dark:text-slate-300">
              {excerpt}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>MISTER SMART — BasmaSoft</span>
            <span>•</span>
            <time dateTime={modifiedIso}>
              {new Date(modifiedIso).toLocaleDateString(ar ? "ar-SA" : "en-US", {
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </time>
          </div>
        </header>

        <LegalDocumentView content={content} />
      </article>

      {/* Conversion CTA */}
      <div className="rounded-3xl bg-brand-navy text-white p-8 text-center space-y-4">
        <h2 className="text-xl sm:text-2xl font-extrabold">
          {ar ? "جرّب نظام مستر سمارت مجاناً لمدة 7 أيام" : "Try MISTER SMART Free for 7 Days"}
        </h2>
        <p className="text-sm text-slate-300 max-w-xl mx-auto">
          {ar
            ? "اختبر نقاط البيع بدون نت، الفوترة الإلكترونية ZATCA المرحلة الثانية، وشاشات المطبخ KDS بجميع الوحدات مفتوحة."
            : "Test Offline-First POS, Saudi ZATCA Phase 2 e-invoicing, and KDS kitchen displays with all 16 modules unlocked."}
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-1">
          <Link
            href={`/${locale}/install`}
            className="inline-flex items-center rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm"
          >
            {ar ? "ابدأ التجربة المجانية الآن" : "Start Free Trial Now"}
          </Link>
          <Link
            href={`/${locale}/products`}
            className="inline-flex items-center rounded-xl border border-white/25 hover:bg-white/10 px-6 py-3 text-sm font-semibold"
          >
            {ar ? "استعرض المواصفات الكاملة" : "Explore Full Specs"}
          </Link>
        </div>
      </div>
    </section>
  );
}
