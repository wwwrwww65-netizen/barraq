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
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  sitemapIncludeEnglish: true,

  siteNameAr: "MISTER SMART",
  siteNameEn: "MISTER SMART",
  taglineAr: "منظومة واحدة لإدارة أعمالك — POS & ERP",
  taglineEn: "One Unified System to Run Your Business — POS & ERP",
  logoUrl: "/brand/logo.png?v=2",
  faviconUrl: "/icon.png",
  ogImageUrl: "/brand/logo.png?v=2",
  themeColor: "#0B1026",

  defaultTitleAr: "MISTER SMART — نظام نقاط البيع والمحاسبة المتكامل (POS & ERP)",
  defaultTitleEn: "MISTER SMART — Enterprise POS & ERP Software",
  titleTemplateAr: "%s | MISTER SMART",
  titleTemplateEn: "%s | MISTER SMART",
  defaultDescriptionAr:
    "نظام مستر سمارت (MISTER SMART) لإدارة المطاعم والمقاهي والمنشآت التجارية: نقاط البيع، المحاسبة الختامية، المخزون والموردين، الموارد البشرية، شاشات المطبخ KDS، الفوترة الإلكترونية ZATCA المرحلة الثانية، الواتساب المدمج، وشركات التوصيل.",
  defaultDescriptionEn:
    "MISTER SMART POS & ERP system for restaurants, cafes, and commercial enterprises: point of sale, accounting, inventory, HR & payroll, Kitchen Display (KDS), ZATCA Phase 2 e-invoicing, built-in WhatsApp, and delivery apps.",
  keywordsAr:
    "مستر سمارت, MISTER SMART, برنامج كاشير, نظام نقاط البيع, نظام محاسبة للمطاعم, برنامج كاشير للمقاهي, الفوترة الإلكترونية ZATCA المرحلة الثانية, نظام ERP, شاشة مطبخ KDS, برنامج إدارة المطاعم, كاشير بدون نت",
  keywordsEn:
    "MISTER SMART, POS software, ERP system, restaurant POS, cafe POS, ZATCA phase 2 e-invoicing, offline POS, kitchen display system KDS, inventory accounting HR software",

  verificationMetaToken: "",
  verificationFileName: "",
  verificationFileContent: "",
  bingVerificationToken: "",
  googleAnalyticsId: "",
  googleTagManagerId: "",

  businessLegalName: "MISTER SMART",
  country: "SA",
  city: "",
  streetAddress: "",
  postalCode: "",
  priceRange: "100 SAR - 1000 SAR",
  socialLinks: {
    twitter: "",
    facebook: "",
    instagram: "",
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
