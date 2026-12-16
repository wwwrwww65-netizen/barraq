import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { isValidLocale } from "@/lib/i18n";
import { DEFAULT_SITE_PAGES, type SitePageItem } from "@/lib/site-pages-config";

export default async function CustomSitePage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!isValidLocale(locale)) notFound();

  let pages: SitePageItem[] = DEFAULT_SITE_PAGES;
  try {
    const row = await prisma.setting.findUnique({ where: { key: "site_pages_config" } });
    if (row) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) pages = parsed;
    }
  } catch {
    // fallback
  }

  const page = pages.find((p) => p.slug === slug && p.status === "PUBLISHED");
  if (!page) notFound();

  const isAr = locale === "ar";
  const title = isAr ? page.titleAr : page.titleEn;
  const content = isAr ? page.contentAr || "" : page.contentEn || "";

  return (
    <section className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-14">
      <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-8 sm:p-10 space-y-6 shadow-sm">
        <h1 className="text-2xl sm:text-4xl font-black text-slate-950 dark:text-white border-b border-slate-200 dark:border-white/10 pb-4">
          {title}
        </h1>
        <div className="space-y-4 text-sm sm:text-base leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line">
          {content || (isAr ? "لا يوجد محتوى مضاف لهذه الصفحة بعد." : "No content added for this page yet.")}
        </div>
      </div>
    </section>
  );
}
