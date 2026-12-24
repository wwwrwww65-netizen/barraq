import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_SITE_PAGES, type SitePageItem } from "@/lib/site-pages-config";
import { SITE_SETTINGS_TAG } from "@/lib/site-settings";

async function fetchSitePagesFromDb(): Promise<SitePageItem[]> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: "site_pages_config" } });
    if (row) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as SitePageItem[];
      }
    }
  } catch {
    // Graceful fallback
  }
  return DEFAULT_SITE_PAGES;
}

const getCachedSitePages = unstable_cache(fetchSitePagesFromDb, ["site-pages-config-v1"], {
  revalidate: 300,
  tags: [SITE_SETTINGS_TAG],
});

export async function getSitePages(): Promise<SitePageItem[]> {
  return getCachedSitePages();
}

export async function getSitePageBySlug(slug: string): Promise<SitePageItem | null> {
  const pages = await getSitePages();
  return pages.find((p) => p.slug === slug && p.status === "PUBLISHED") || null;
}

/**
 * Sanitizes stored policy text (removes accidental AI translation preambles and fixes
 * domain-in-email typos before rendering cleanly to visitors and search engines).
 */
export function cleanStoredDocumentText(raw: string, isAr: boolean): string {
  if (!raw) return "";
  let text = raw.trim();

  if (!isAr) {
    text = text.replace(/^فيما يلي الترجمة الإنجليزية الكاملة[^\n]*\n*/i, "").trim();
  }

  text = text
    .replace(/(\*{0,2}البريد الإلكتروني:\*{0,2}\s*)mr-smart\.basmasoft\.com/gi, "$1info@basmasoft.com")
    .replace(/(\*{0,2}Email:\*{0,2}\s*)mr-smart\.basmasoft\.com/gi, "$1info@basmasoft.com");

  return text;
}
