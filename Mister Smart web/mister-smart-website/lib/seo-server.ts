import type { Metadata } from "next";
import { DEFAULT_SEO_CONFIG, type SeoConfig } from "@/lib/seo-config";
import { getPublicSiteSettings } from "@/lib/site-settings";

export async function getSeoConfig(): Promise<SeoConfig> {
  const { seo } = await getPublicSiteSettings();
  return seo;
}

export function resolveOgImage(seo: SeoConfig, locale: "ar" | "en"): {
  url: string;
  width?: number;
  height?: number;
} {
  const baseUrl = seo.siteUrl.replace(/\/$/, "");
  const raw = (seo.ogImageUrl || "").trim();
  const isLegacyUncompressedLogo =
    !raw ||
    raw === "/brand/logo.png" ||
    raw === "/brand/logo.png?v=2" ||
    raw === "/api/public/og-image";

  if (isLegacyUncompressedLogo) {
    return {
      url: `${baseUrl}/api/public/og-image?locale=${locale}`,
      width: 1200,
      height: 630,
    };
  }

  return {
    url: raw.startsWith("http") ? raw : `${baseUrl}${raw.startsWith("/") ? "" : "/"}${raw}`,
  };
}

export function resolveFaviconUrl(seo: SeoConfig): string {
  const raw = (seo.faviconUrl || "").trim();
  if (!raw || raw === "/icon.png" || raw === "/brand/logo.png" || raw === "/brand/logo.png?v=2") {
    return "/api/public/icon?size=32";
  }
  return raw;
}

export function resolveTitleTemplate(seo: SeoConfig, locale: "ar" | "en"): string {
  const isAr = locale === "ar";
  const siteName = (isAr ? seo.siteNameAr : seo.siteNameEn) || (isAr ? "مستر سمارت" : "MISTER SMART");
  const raw = (isAr ? seo.titleTemplateAr : seo.titleTemplateEn || "").trim();
  const isLegacyVerboseTemplate =
    !raw ||
    !raw.includes("%s") ||
    raw === "%s | مستر سمارت — نظام كاشير وERP" ||
    raw === "%s | MISTER SMART POS & ERP";
  if (isLegacyVerboseTemplate) {
    return `%s | ${siteName}`;
  }
  return raw;
}

export function resolveSocialSameAs(seo: SeoConfig): string[] {
  const merged = {
    twitter: seo.socialLinks?.twitter || DEFAULT_SEO_CONFIG.socialLinks.twitter,
    facebook: seo.socialLinks?.facebook || DEFAULT_SEO_CONFIG.socialLinks.facebook,
    instagram: seo.socialLinks?.instagram || DEFAULT_SEO_CONFIG.socialLinks.instagram,
    linkedin: seo.socialLinks?.linkedin || DEFAULT_SEO_CONFIG.socialLinks.linkedin,
    youtube: seo.socialLinks?.youtube || DEFAULT_SEO_CONFIG.socialLinks.youtube,
  };

  return Object.values(merged)
    .map((u) => {
      const trimmed = (u || "").trim();
      if (!trimmed || !trimmed.startsWith("http")) return "";
      try {
        const parsed = new URL(trimmed);
        if (parsed.hostname.includes("instagram.com")) {
          parsed.search = "";
        }
        return parsed.toString();
      } catch {
        return trimmed;
      }
    })
    .filter(Boolean);
}

export async function buildPageMetadata({
  locale,
  path,
  titleAr,
  titleEn,
  descriptionAr,
  descriptionEn,
  noIndex = false,
  ogType = "website",
  publishedTime,
  modifiedTime,
  includeAlternateLanguages = true,
}: {
  locale: string;
  path: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  noIndex?: boolean;
  ogType?: "website" | "article";
  publishedTime?: string;
  modifiedTime?: string;
  includeAlternateLanguages?: boolean;
}): Promise<Metadata> {
  const safeLocale: "ar" | "en" = locale === "en" ? "en" : "ar";
  const isAr = safeLocale === "ar";
  const seo = await getSeoConfig();
  const baseUrl = seo.siteUrl.replace(/\/$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const normalizedPath = cleanPath === "/" ? "" : cleanPath;

  const title = isAr ? titleAr : titleEn;
  const description = isAr ? descriptionAr : descriptionEn;
  const siteName = isAr ? seo.siteNameAr : seo.siteNameEn;
  const ogImage = resolveOgImage(seo, safeLocale);
  const canonicalUrl = `${baseUrl}/${safeLocale}${normalizedPath}`;

  const shouldIndex = !noIndex && seo.enabled && seo.allowIndexing;
  const resolvedTitle: Metadata["title"] =
    ogType === "article" && title.length >= 56 ? { absolute: title } : title;

  return {
    title: resolvedTitle,
    description,
    ...(shouldIndex
      ? {
          alternates: {
            canonical: `/${safeLocale}${normalizedPath}`,
            ...(includeAlternateLanguages
              ? {
                  languages: {
                    ar: `/ar${normalizedPath}`,
                    en: `/en${normalizedPath}`,
                    "x-default": `/ar${normalizedPath}`,
                  },
                }
              : {}),
          },
        }
      : {}),
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName,
      type: ogType,
      locale: isAr ? "ar_SA" : "en_US",
      alternateLocale: isAr ? ["en_US"] : ["ar_SA"],
      ...(ogType === "article"
        ? {
            ...(publishedTime ? { publishedTime } : {}),
            ...(modifiedTime ? { modifiedTime } : {}),
          }
        : {}),
      images: [
        {
          url: ogImage.url,
          ...(ogImage.width ? { width: ogImage.width } : {}),
          ...(ogImage.height ? { height: ogImage.height } : {}),
          alt: siteName,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage.url],
    },
    robots: shouldIndex
      ? {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-snippet": -1,
            "max-image-preview": "large",
            "max-video-preview": -1,
          },
        }
      : {
          index: false,
          follow: false,
          googleBot: {
            index: false,
            follow: false,
          },
        },
  };
}
