export interface SeoConfig {
  // Search Engine & Indexing Controls
  enabled: boolean;
  allowIndexing: boolean;
  siteUrl: string;
  sitemapIncludeEnglish: boolean;

  // Site Identity & Branding
  siteNameAr: string;
  siteNameEn: string;
  taglineAr: string;
  taglineEn: string;
  logoUrl: string;
  faviconUrl: string;
  ogImageUrl: string;
  themeColor: string;

  // Core SEO Titles, Descriptions & Keywords
  defaultTitleAr: string;
  defaultTitleEn: string;
  titleTemplateAr: string;
  titleTemplateEn: string;
  defaultDescriptionAr: string;
  defaultDescriptionEn: string;
  keywordsAr: string;
  keywordsEn: string;

  // Verification & Analytics
  verificationMetaToken: string;
  verificationFileName: string;
  verificationFileContent: string;
  bingVerificationToken: string;
  googleAnalyticsId: string;
  googleTagManagerId: string;

  // Business Address & Social Links (for Schema.org / JSON-LD)
  businessLegalName: string;
  country: string;
  city: string;
  streetAddress: string;
  postalCode: string;
  priceRange: string;
  socialLinks: {
    twitter: string;
    facebook: string;
    instagram: string;
    linkedin: string;
    youtube: string;
  };
}

export const DEFAULT_SEO_CONFIG: SeoConfig = {
  enabled: true,
  allowIndexing: true,
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "https://mr-smart.basmasoft.com",
  sitemapIncludeEnglish: true,

  siteNameAr: "مستر سمارت",
  siteNameEn: "MISTER SMART",
  taglineAr: "منظومة واحدة لإدارة أعمالك — POS & ERP",
  taglineEn: "One Unified System to Run Your Business — POS & ERP",
  logoUrl: "/brand/logo.png?v=2",
  faviconUrl: "/api/public/icon?size=32",
  ogImageUrl: "/api/public/og-image",
  themeColor: "#0B1026",

  defaultTitleAr: "مستر سمارت | أفضل برنامج كاشير للمطاعم والكافيهات POS و ERP",
  defaultTitleEn: "MISTER SMART | Restaurant & Cafe POS & ERP System (ZATCA)",
  titleTemplateAr: "%s | مستر سمارت — نظام كاشير وERP",
  titleTemplateEn: "%s | MISTER SMART POS & ERP",
  defaultDescriptionAr:
    "أفضل برنامج كاشير ونقاط بيع POS ومحاسبة ERP للمطاعم والكافيهات والمتاجر. يعمل بدون نت، شاشة مطبخ KDS، مخزون، وفوترة ZATCA المرحلة الثانية. جربه مجاناً 7 أيام!",
  defaultDescriptionEn:
    "All-in-one Restaurant & Cafe POS & ERP system. Works offline with KDS kitchen display, accounting, inventory & ZATCA Phase 2 e-invoicing. 7-day free trial!",
  keywordsAr:
    "مستر سمارت, MISTER SMART, برنامج كاشير, برنامج كاشير للمطاعم, نظام نقاط البيع POS, أفضل برنامج كاشير في السعودية, كاشير للمقاهي والكافيهات, الفوترة الإلكترونية ZATCA المرحلة الثانية, نظام محاسبة للمطاعم, نظام ERP عربي, شاشة مطبخ KDS, كاشير بدون نت",
  keywordsEn:
    "MISTER SMART, restaurant POS system Saudi Arabia, cafe POS software, best POS system KSA, offline POS software, ZATCA phase 2 e-invoicing POS, kitchen display system KDS, restaurant ERP accounting software",

  verificationMetaToken: "",
  verificationFileName: "",
  verificationFileContent: "",
  bingVerificationToken: "",
  googleAnalyticsId: "",
  googleTagManagerId: "",

  businessLegalName: "BasmaSoft — MISTER SMART",
  country: "SA",
  city: "",
  streetAddress: "",
  postalCode: "",
  priceRange: "100 SAR - 1000 SAR",
  socialLinks: {
    twitter: "",
    facebook: "https://www.facebook.com/share/1CUyGwivKp/",
    instagram: "https://www.instagram.com/mister_smart_pos/",
    linkedin: "",
    youtube: "",
  },
};

export function extractGoogleVerificationToken(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const match = trimmed.match(/content=["']([^"']+)["']/i);
  return match ? match[1].trim() : trimmed;
}

export function isValidGoogleVerificationFileName(name: string): boolean {
  return /^google[a-zA-Z0-9_-]+\.html$/i.test(name.trim());
}
