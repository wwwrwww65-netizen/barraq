import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { isValidLocale } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isValidLocale(locale)) return {};
  const article = await prisma.article.findFirst({ where: { slug, isPublished: true } });
  if (!article) return {};
  const ar = locale === "ar";
  const title = (ar ? article.seoTitleAr : article.seoTitleEn) || (ar ? article.titleAr : article.titleEn);
  const description = (ar ? article.seoDescriptionAr : article.seoDescriptionEn) || (ar ? article.excerptAr : article.excerptEn);
  return { title, description, alternates: { canonical: `/${locale}/articles/${slug}`, languages: { ar: `/ar/articles/${slug}`, en: `/en/articles/${slug}` } }, openGraph: { title, description, type: "article", publishedTime: article.publishedAt?.toISOString(), modifiedTime: article.updatedAt.toISOString() } };
}

export default async function ArticlePage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!isValidLocale(locale)) notFound();
  const article = await prisma.article.findFirst({ where: { slug, isPublished: true } });
  if (!article) notFound();
  const ar = locale === "ar";
  const title = ar ? article.titleAr : article.titleEn;
  const excerpt = ar ? article.excerptAr : article.excerptEn;
  const content = ar ? article.contentAr : article.contentEn;
  const schema = { "@context": "https://schema.org", "@type": "Article", headline: title, description: excerpt, datePublished: article.publishedAt?.toISOString(), dateModified: article.updatedAt.toISOString(), inLanguage: locale, publisher: { "@type": "Organization", name: "MISTER SMART" } };
  return <main className="mx-auto min-h-[60vh] max-w-3xl px-5 py-14"><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} /><article><h1 className="mb-4 text-3xl font-extrabold leading-tight text-slate-950 dark:text-white">{title}</h1><p className="mb-8 border-b border-slate-200 pb-6 text-lg leading-8 text-slate-600 dark:border-white/10 dark:text-slate-300">{excerpt}</p><div className="whitespace-pre-wrap text-base leading-8 text-slate-800 dark:text-slate-200">{content}</div></article></main>;
}
