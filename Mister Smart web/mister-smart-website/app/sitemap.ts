import type { MetadataRoute } from "next";
import { prisma } from "@/lib/db/prisma";
import { getSeoConfig } from "@/lib/seo-server";

export const dynamic = "force-dynamic";

// Fixed release baseline date so static pages never emit fake constantly-changing <lastmod> timestamps
const STATIC_CONTENT_LASTMOD = new Date("2026-12-24T00:00:00.000Z");

const PUBLIC_PATHS = [
  { path: "", priority: 1.0, changeFrequency: "weekly" as const },
  { path: "/install", priority: 0.95, changeFrequency: "weekly" as const },
  { path: "/products", priority: 0.95, changeFrequency: "weekly" as const },
  { path: "/services", priority: 0.85, changeFrequency: "monthly" as const },
  { path: "/about", priority: 0.8, changeFrequency: "monthly" as const },
  { path: "/articles", priority: 0.85, changeFrequency: "weekly" as const },
  { path: "/marketer", priority: 0.8, changeFrequency: "monthly" as const },
  { path: "/contact", priority: 0.8, changeFrequency: "monthly" as const },
  { path: "/support", priority: 0.75, changeFrequency: "monthly" as const },
  { path: "/privacy", priority: 0.3, changeFrequency: "yearly" as const },
  { path: "/terms", priority: 0.3, changeFrequency: "yearly" as const },
  { path: "/marketer-terms", priority: 0.3, changeFrequency: "yearly" as const },
];

const MIN_INDEXABLE_ARTICLE_CHARS = 120;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const config = await getSeoConfig();
  if (!config.enabled || !config.allowIndexing) {
    return [];
  }

  const baseUrl = config.siteUrl.replace(/\/$/, "");
  const includeEn = Boolean(config.sitemapIncludeEnglish);
  const locales: Array<"ar" | "en"> = includeEn ? ["ar", "en"] : ["ar"];

  const entries: MetadataRoute.Sitemap = [];

  for (const locale of locales) {
    for (const item of PUBLIC_PATHS) {
      const arUrl = `${baseUrl}/ar${item.path}`;
      const enUrl = `${baseUrl}/en${item.path}`;
      entries.push({
        url: `${baseUrl}/${locale}${item.path}`,
        lastModified: STATIC_CONTENT_LASTMOD,
        changeFrequency: item.changeFrequency,
        priority: item.priority,
        ...(includeEn
          ? {
              alternates: {
                languages: {
                  ar: arUrl,
                  en: enUrl,
                  "x-default": arUrl,
                },
              },
            }
          : {}),
      });
    }
  }

  try {
    const articles = await prisma.article.findMany({
      where: { isPublished: true },
      select: {
        slug: true,
        contentAr: true,
        contentEn: true,
        updatedAt: true,
      },
      orderBy: [{ publishedAt: "desc" }, { updatedAt: "desc" }],
    });

    for (const article of articles) {
      const slug = (article.slug || "").trim();
      if (!slug) continue;

      const hasQualityAr = (article.contentAr || "").trim().length >= MIN_INDEXABLE_ARTICLE_CHARS;
      const hasQualityEn =
        includeEn && (article.contentEn || "").trim().length >= MIN_INDEXABLE_ARTICLE_CHARS;

      const arUrl = `${baseUrl}/ar/articles/${slug}`;
      const enUrl = `${baseUrl}/en/articles/${slug}`;
      const bothQuality = hasQualityAr && hasQualityEn;
      const alternates = bothQuality
        ? {
            languages: {
              ar: arUrl,
              en: enUrl,
              "x-default": arUrl,
            },
          }
        : undefined;

      if (hasQualityAr) {
        entries.push({
          url: arUrl,
          lastModified: article.updatedAt,
          changeFrequency: "monthly",
          priority: 0.75,
          ...(alternates ? { alternates } : {}),
        });
      }

      if (hasQualityEn) {
        entries.push({
          url: enUrl,
          lastModified: article.updatedAt,
          changeFrequency: "monthly",
          priority: 0.75,
          ...(alternates ? { alternates } : {}),
        });
      }
    }
  } catch {
    // Graceful fallback if DB is empty/uninitialized
  }

  return entries;
}
