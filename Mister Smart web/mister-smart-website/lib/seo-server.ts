import type { Metadata } from "next";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_SEO_CONFIG, type SeoConfig } from "@/lib/seo-config";

const SETTING_KEY = "seo_search_console_config";

export async function getSeoConfig(): Promise<SeoConfig> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    if (row) {
      const parsed = JSON.parse(row.value) as Partial<SeoConfig>;
      return {
        ...DEFAULT_SEO_CONFIG,
        ...parsed,
        siteUrl: (parsed.siteUrl || DEFAULT_SEO_CONFIG.siteUrl).replace(/\/$/, ""),
        socialLinks: {
          ...DEFAULT_SEO_CONFIG.socialLinks,
          ...(parsed.socialLinks || {}),
        },
      };
    }
  } catch {
    // Fallback to defaults if DB is not initialized yet
  }
  return {
    ...DEFAULT_SEO_CONFIG,
    siteUrl: DEFAULT_SEO_CONFIG.siteUrl.replace(/\/$/, ""),
  };
}

export async function buildPageMetadata({
  locale,
  path,
  titleAr,
  titleEn,
  descriptionAr,
  descriptionEn,
  noIndex = false,
}: {
  locale: string;
  path: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  noIndex?: boolean;
}): Promise<Metadata> {
  const isAr = locale !== "en";
  const seo = await getSeoConfig();
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const normalizedPath = cleanPath === "/" ? "" : cleanPath;

  const title = isAr ? titleAr : titleEn;
  const description = isAr ? descriptionAr : descriptionEn;
  const siteName = isAr ? seo.siteNameAr : seo.siteNameEn;
  const ogImage = seo.ogImageUrl || seo.logoUrl || "/brand/logo.png";

  return {
    title,
    description,
    alternates: {
      canonical: `/${isAr ? "ar" : "en"}${normalizedPath}`,
      languages: {
        ar: `/ar${normalizedPath}`,
        en: `/en${normalizedPath}`,
        "x-default": `/ar${normalizedPath}`,
      },
    },
    openGraph: {
      title,
      description,
      url: `${seo.siteUrl}/${isAr ? "ar" : "en"}${normalizedPath}`,
      siteName,
      type: "website",
      locale: isAr ? "ar_SA" : "en_US",
      images: [{ url: ogImage, alt: siteName }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage],
    },
    robots:
      noIndex || !seo.enabled || !seo.allowIndexing
        ? { index: false, follow: false }
        : {
            index: true,
            follow: true,
            googleBot: {
              index: true,
              follow: true,
              "max-snippet": -1,
              "max-image-preview": "large",
              "max-video-preview": -1,
            },
          },
  };
}
