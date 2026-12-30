import { unstable_cache } from "next/cache";
import { cache } from "react";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_SEO_CONFIG, type SeoConfig } from "@/lib/seo-config";
import { DEFAULT_PRICING_USD, PRICING_SETTING_KEY, type EditablePricing } from "@/lib/currency";
import { DEFAULT_CONTACT_INFO, type SiteContactInfo } from "@/lib/contact-config";
import { DEFAULT_DOWNLOAD_CONFIG, type AppDownloadConfig } from "@/lib/download-config";

export const SITE_SETTINGS_TAG = "site-settings";

export interface PublicSiteSettings {
  seo: SeoConfig;
  pricing: EditablePricing;
  contact: SiteContactInfo;
  download: AppDownloadConfig;
}

const KEYS = [
  "seo_search_console_config",
  PRICING_SETTING_KEY,
  "site_contact_info",
  "app_download_config",
] as const;

async function fetchPublicSiteSettingsFromDb(): Promise<PublicSiteSettings> {
  let seo: SeoConfig = {
    ...DEFAULT_SEO_CONFIG,
    siteUrl: DEFAULT_SEO_CONFIG.siteUrl.replace(/\/$/, ""),
  };
  let pricing: EditablePricing = DEFAULT_PRICING_USD;
  let contact: SiteContactInfo = DEFAULT_CONTACT_INFO;
  let download: AppDownloadConfig = DEFAULT_DOWNLOAD_CONFIG;

  try {
    const rows = await prisma.setting.findMany({
      where: { key: { in: [...KEYS] } },
    });
    const map = new Map(rows.map((r) => [r.key, r.value]));

    const seoRaw = map.get("seo_search_console_config");
    if (seoRaw) {
      const parsed = JSON.parse(seoRaw) as Partial<SeoConfig>;
      seo = {
        ...DEFAULT_SEO_CONFIG,
        ...parsed,
        siteUrl: (parsed.siteUrl || DEFAULT_SEO_CONFIG.siteUrl).replace(/\/$/, ""),
        socialLinks: {
          ...DEFAULT_SEO_CONFIG.socialLinks,
          ...(parsed.socialLinks || {}),
        },
      };
    }

    const pricingRaw = map.get(PRICING_SETTING_KEY);
    if (pricingRaw) {
      pricing = { ...DEFAULT_PRICING_USD, ...(JSON.parse(pricingRaw) as Partial<EditablePricing>) };
    }

    const contactRaw = map.get("site_contact_info");
    if (contactRaw) {
      contact = { ...DEFAULT_CONTACT_INFO, ...(JSON.parse(contactRaw) as Partial<SiteContactInfo>) };
    }

    const downloadRaw = map.get("app_download_config");
    if (downloadRaw) {
      download = { ...DEFAULT_DOWNLOAD_CONFIG, ...(JSON.parse(downloadRaw) as Partial<AppDownloadConfig>) };
    }
  } catch {
    // Graceful fallback if DB is not initialized yet
  }

  return { seo, pricing, contact, download };
}

const getCachedSettings = unstable_cache(
  fetchPublicSiteSettingsFromDb,
  ["public-site-settings-v2-usd"],
  {
    revalidate: 300,
    tags: [SITE_SETTINGS_TAG],
  }
);

export const getPublicSiteSettings = cache(async (): Promise<PublicSiteSettings> => {
  return getCachedSettings();
});
