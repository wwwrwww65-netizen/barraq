import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { isValidLocale } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo-server";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";

export const revalidate = 60;

const MIN_VISIBLE_ARTICLE_CHARS = 120;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isValidLocale(locale)) return {};

  return buildPageMetadata({
    locale,
    path: "/articles",
    titleAr: "المقالات والأدلة — إدارة المطاعم ونقاط البيع POS والفوترة الإلكترونية ZATCA",
    titleEn: "Articles & Guides — Restaurant POS, ERP & ZATCA Phase 2 Insights",
    descriptionAr:
      "مقالات وأدلة عملية حول اختيار أفضل برنامج كاشير للمطاعم والكافيهات، الفوترة الإلكترونية ZATCA المرحلة الثانية، شاشات المطبخ KDS، والمحاسبة الختامية.",
    descriptionEn:
      "Practical guides on choosing restaurant & cafe POS software, Saudi ZATCA Phase 2 e-invoicing, Kitchen Display Systems (KDS), and ERP accounting.",
  });
}

export default async function ArticlesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const ar = locale === "ar";

  const rawArticles = await prisma.article.findMany({
    where: { isPublished: true },
    orderBy: [{ publishedAt: "desc" }, { updatedAt: "desc" }],
  });

  // Only surface articles that have real editorial content in the active language
  const articles = rawArticles.filter((article) => {
    const body = (ar ? article.contentAr : article.contentEn) || "";
    return body.trim().length >= MIN_VISIBLE_ARTICLE_CHARS;
  });

  return (
    <section className="mx-auto min-h-[60vh] max-w-6xl px-5 py-14 space-y-10">
      <BreadcrumbSchema
        locale={locale}
        items={[{ name: ar ? "المقالات والأدلة" : "Articles & Guides", path: "/articles" }]}
      />
      <div className="max-w-3xl space-y-3">
        <p className="font-bold text-xs uppercase tracking-wider text-purple-700 dark:text-cyan-400">
          MISTER SMART — {ar ? "مركز المعرفة" : "Knowledge Hub"}
        </p>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950 dark:text-white">
          {ar ? "المقالات والأدلة العملية لإدارة المطاعم ونقاط البيع" : "Articles & Practical Guides for POS & ERP"}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          {ar
            ? "شروحات متخصصة حول أنظمة الكاشير بدون إنترنت، الربط مع هيئة الزكاة والضريبة ZATCA المرحلة الثانية، شاشات المطبخ KDS، وإدارة المخزون والمحاسبة."
            : "In-depth guides on Offline-First POS systems, Saudi ZATCA Phase 2 compliance, Kitchen Display Systems (KDS), and restaurant ERP profitability."}
        </p>
      </div>

      {articles.length > 0 ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {articles.map((article) => (
            <Link
              key={article.id}
              href={`/${locale}/articles/${article.slug}`}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 transition hover:-translate-y-1 hover:border-purple-400 hover:shadow-lg dark:border-white/10 dark:bg-[#0B1026] dark:hover:border-cyan-400/50"
            >
              <div>
                <h2 className="mb-3 text-xl font-extrabold text-slate-950 group-hover:text-purple-700 dark:text-white dark:group-hover:text-cyan-300 transition-colors">
                  {ar ? article.titleAr : article.titleEn}
                </h2>
                <p className="line-clamp-4 text-sm leading-7 text-slate-600 dark:text-slate-300">
                  {ar ? article.excerptAr : article.excerptEn}
                </p>
              </div>
              <span className="mt-5 inline-block text-sm font-bold text-purple-700 dark:text-cyan-400">
                {ar ? "اقرأ المقال الكامل ←" : "Read full guide →"}
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-8 text-center space-y-4">
          <p className="text-slate-600 dark:text-slate-300">
            {ar ? "سيتم نشر أحدث الأدلة والمقالات المتخصصة قريباً." : "New technical guides and articles are being published soon."}
          </p>
          <Link
            href={`/${locale}/products`}
            className="inline-flex items-center rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm"
          >
            {ar ? "استعرض مواصفات نظام مستر سمارت" : "Explore MISTER SMART Specifications"}
          </Link>
        </div>
      )}
    </section>
  );
}
