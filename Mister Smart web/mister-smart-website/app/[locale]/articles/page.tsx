import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { isValidLocale } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isValidLocale(locale)) return {};
  const ar = locale === "ar";
  return { title: ar ? "المقالات" : "Articles", description: ar ? "مقالات ونصائح حول خدمات Mister Smart والتسويق الرقمي." : "Articles and guides about Mister Smart services and digital marketing.", alternates: { canonical: `/${locale}/articles` } };
}

export default async function ArticlesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const ar = locale === "ar";
  const articles = await prisma.article.findMany({ where: { isPublished: true }, orderBy: [{ publishedAt: "desc" }, { updatedAt: "desc" }] });
  return <main className="mx-auto min-h-[60vh] max-w-6xl px-5 py-14"><p className="mb-2 font-bold text-purple-700">MISTER SMART</p><h1 className="mb-8 text-3xl font-extrabold text-slate-950 dark:text-white">{ar ? "المقالات والأدلة" : "Articles & Guides"}</h1>{articles.length ? <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">{articles.map(article => <Link key={article.id} href={`/${locale}/articles/${article.slug}`} className="rounded-2xl border border-slate-200 bg-white p-6 transition hover:-translate-y-1 hover:shadow-lg dark:border-white/10 dark:bg-[#0B1026]"><h2 className="mb-3 text-xl font-extrabold text-slate-950 dark:text-white">{ar ? article.titleAr : article.titleEn}</h2><p className="line-clamp-4 text-sm leading-7 text-slate-600 dark:text-slate-300">{ar ? article.excerptAr : article.excerptEn}</p><span className="mt-4 inline-block text-sm font-bold text-purple-700">{ar ? "اقرأ المقال ←" : "Read article →"}</span></Link>)}</div> : <p className="text-slate-600 dark:text-slate-300">{ar ? "لا توجد مقالات منشورة حاليًا." : "No articles have been published yet."}</p>}</main>;
}
