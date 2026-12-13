import type { Metadata } from "next";
import { type SeoConfig } from "@/lib/seo-config";
import { getPublicSiteSettings } from "@/lib/site-settings";

export async function getSeoConfig(): Promise<SeoConfig> {
  const { seo } = await getPublicSiteSettings();
  return seo;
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
