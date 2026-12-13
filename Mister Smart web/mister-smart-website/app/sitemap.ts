import type { MetadataRoute } from "next";
import { prisma } from "@/lib/db/prisma";
import { getSeoConfig } from "@/lib/seo-server";

export const dynamic = "force-dynamic";

const PUBLIC_PATHS = [
  { path: "", priority: 1.0, changeFrequency: "daily" as const },
  { path: "/install", priority: 0.95, changeFrequency: "weekly" as const },
  { path: "/about", priority: 0.8, changeFrequency: "weekly" as const },
  { path: "/products", priority: 0.9, changeFrequency: "weekly" as const },
  { path: "/services", priority: 0.85, changeFrequency: "weekly" as const },
  { path: "/articles", priority: 0.75, changeFrequency: "weekly" as const },
  { path: "/support", priority: 0.7, changeFrequency: "monthly" as const },
  { path: "/contact", priority: 0.8, changeFrequency: "monthly" as const },
  { path: "/checkout", priority: 0.85, changeFrequency: "weekly" as const },
  { path: "/marketer", priority: 0.8, changeFrequency: "weekly" as const },
  { path: "/privacy", priority: 0.4, changeFrequency: "yearly" as const },
  { path: "/terms", priority: 0.4, changeFrequency: "yearly" as const },
  { path: "/marketer-terms", priority: 0.4, changeFrequency: "yearly" as const },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const config = await getSeoConfig();
  if (!config.enabled || !config.allowIndexing) {
    return [];
  }

  const baseUrl = config.siteUrl.replace(/\/$/, "");
  const now = new Date();
  const locales = config.sitemapIncludeEnglish ? ["ar", "en"] : ["ar"];

  const entries: MetadataRoute.Sitemap = [];

  for (const locale of locales) {
    for (const item of PUBLIC_PATHS) {
      entries.push({
        url: `${baseUrl}/${locale}${item.path}`,
        lastModified: now,
        changeFrequency: item.changeFrequency,
        priority: item.priority,
      });
    }
  }

  try {
    const [products, services, articles] = await Promise.all([
      prisma.product.findMany({
        where: { isPublished: true, deletedAt: null },
        select: { slug: true, updatedAt: true },
      }),
      prisma.service.findMany({
        where: { isPublished: true, deletedAt: null },
        select: { slug: true, updatedAt: true },
      }),
      prisma.article.findMany({ where: { isPublished: true }, select: { slug: true, updatedAt: true } }),
    ]);

    for (const locale of locales) {
      for (const p of products) {
        entries.push({
          url: `${baseUrl}/${locale}/products/${p.slug}`,
          lastModified: p.updatedAt,
          changeFrequency: "weekly",
          priority: 0.75,
        });
      }
      for (const s of services) {
        entries.push({
          url: `${baseUrl}/${locale}/services/${s.slug}`,
          lastModified: s.updatedAt,
          changeFrequency: "weekly",
          priority: 0.7,
        });
      }
      for (const article of articles) {
        entries.push({
          url: `${baseUrl}/${locale}/articles/${article.slug}`,
          lastModified: article.updatedAt,
          changeFrequency: "monthly",
          priority: 0.65,
        });
      }
    }
  } catch {
    // Graceful fallback if DB is empty/uninitialized
  }

  return entries;
}
