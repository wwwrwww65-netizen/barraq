import crypto from "crypto";
import { prisma } from "@/lib/db/prisma";

export interface AnalyticsSettings {
  enabled: boolean;
  excludeAdmins: boolean;
  excludeBots: boolean;
  trackScrollAndClicks: boolean;
  retentionDays: number; // 0 = keep forever, e.g. 30, 90, 180, 365
}

export const DEFAULT_ANALYTICS_SETTINGS: AnalyticsSettings = {
  enabled: true,
  excludeAdmins: true,
  excludeBots: true,
  trackScrollAndClicks: true,
  retentionDays: 180,
};

export const ANALYTICS_SETTINGS_KEY = "site_analytics_settings";

let initialized = false;
let initPromise: Promise<void> | null = null;

/**
 * Automatically creates the SiteAnalyticsEvent SQLite table + high-speed indexes
 * on first access so no manual CLI migration is ever required.
 */
export async function ensureAnalyticsSchema(): Promise<void> {
  if (initialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "SiteAnalyticsEvent" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "visitorId" TEXT NOT NULL,
          "sessionId" TEXT NOT NULL,
          "path" TEXT NOT NULL,
          "fullPath" TEXT NOT NULL,
          "pageTitle" TEXT NOT NULL DEFAULT '',
          "locale" TEXT NOT NULL DEFAULT 'ar',
          "referrer" TEXT NOT NULL DEFAULT '',
          "referrerHost" TEXT NOT NULL DEFAULT 'direct',
          "utmSource" TEXT NOT NULL DEFAULT '',
          "utmMedium" TEXT NOT NULL DEFAULT '',
          "utmCampaign" TEXT NOT NULL DEFAULT '',
          "referralCode" TEXT NOT NULL DEFAULT '',
          "deviceType" TEXT NOT NULL DEFAULT 'desktop',
          "browser" TEXT NOT NULL DEFAULT 'Other',
          "os" TEXT NOT NULL DEFAULT 'Other',
          "country" TEXT NOT NULL DEFAULT '',
          "city" TEXT NOT NULL DEFAULT '',
          "screenRes" TEXT NOT NULL DEFAULT '',
          "language" TEXT NOT NULL DEFAULT '',
          "isNewVisitor" INTEGER NOT NULL DEFAULT 0,
          "isEntry" INTEGER NOT NULL DEFAULT 0,
          "isBot" INTEGER NOT NULL DEFAULT 0,
          "durationSec" INTEGER NOT NULL DEFAULT 0,
          "maxScrollPct" INTEGER NOT NULL DEFAULT 0,
          "clickCount" INTEGER NOT NULL DEFAULT 0,
          "lastAction" TEXT NOT NULL DEFAULT '',
          "createdAt" TEXT NOT NULL,
          "lastSeenAt" TEXT NOT NULL
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "SiteConversionEvent" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "eventType" TEXT NOT NULL,
          "visitorId" TEXT NOT NULL,
          "sessionId" TEXT NOT NULL,
          "path" TEXT NOT NULL DEFAULT '',
          "locale" TEXT NOT NULL DEFAULT 'ar',
          "referralCode" TEXT NOT NULL DEFAULT '',
          "referrerHost" TEXT NOT NULL DEFAULT 'direct',
          "utmSource" TEXT NOT NULL DEFAULT '',
          "utmCampaign" TEXT NOT NULL DEFAULT '',
          "deviceType" TEXT NOT NULL DEFAULT 'desktop',
          "browser" TEXT NOT NULL DEFAULT 'Other',
          "os" TEXT NOT NULL DEFAULT 'Other',
          "country" TEXT NOT NULL DEFAULT '',
          "city" TEXT NOT NULL DEFAULT '',
          "targetLabel" TEXT NOT NULL DEFAULT '',
          "targetMeta" TEXT NOT NULL DEFAULT '',
          "createdAt" TEXT NOT NULL
        );
      `);
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_sae_createdAt" ON "SiteAnalyticsEvent"("createdAt");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_sae_lastSeenAt" ON "SiteAnalyticsEvent"("lastSeenAt");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_sae_path" ON "SiteAnalyticsEvent"("path");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_sae_visitorId" ON "SiteAnalyticsEvent"("visitorId");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_sae_sessionId" ON "SiteAnalyticsEvent"("sessionId");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_sae_refCode" ON "SiteAnalyticsEvent"("referralCode");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_sce_createdAt" ON "SiteConversionEvent"("createdAt");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_sce_eventType" ON "SiteConversionEvent"("eventType");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_sce_refCode" ON "SiteConversionEvent"("referralCode");`
      );
      // Safe backward-compatible column addition for existing dev.db tables
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "SiteAnalyticsEvent" ADD COLUMN "city" TEXT NOT NULL DEFAULT '';`
      ).catch(() => {});
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "SiteConversionEvent" ADD COLUMN "city" TEXT NOT NULL DEFAULT '';`
      ).catch(() => {});
      initialized = true;
    } catch {
      initPromise = null;
    }
  })();

  return initPromise;
}

export async function getAnalyticsSettings(): Promise<AnalyticsSettings> {
  try {
    const row = await prisma.setting.findUnique({
      where: { key: ANALYTICS_SETTINGS_KEY },
    });
    if (row) {
      return {
        ...DEFAULT_ANALYTICS_SETTINGS,
        ...(JSON.parse(row.value) as Partial<AnalyticsSettings>),
      };
    }
  } catch {
    // fallback
  }
  return DEFAULT_ANALYTICS_SETTINGS;
}

export function hashVisitorFingerprint(ip: string, ua: string): string {
  const salt = process.env.SESSION_SECRET || "ms-analytics-salt-v1";
  return crypto
    .createHash("sha256")
    .update(`${ip}|${ua}|${salt}`)
    .digest("hex")
    .slice(0, 20);
}

export function parseUserAgent(uaRaw: string): {
  deviceType: "mobile" | "tablet" | "desktop";
  browser: string;
  os: string;
  isBot: boolean;
} {
  const ua = (uaRaw || "").toLowerCase();

  const isBot =
    /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|headlesschrome|lighthouse|pagespeed|curl|wget|python-requests/i.test(
      ua
    );

  let deviceType: "mobile" | "tablet" | "desktop" = "desktop";
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) {
    deviceType = "tablet";
  } else if (/mobi|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(ua)) {
    deviceType = "mobile";
  }

  let browser = "Other";
  if (/edg\//i.test(ua)) browser = "Edge";
  else if (/opr\/|opera/i.test(ua)) browser = "Opera";
  else if (/samsungbrowser/i.test(ua)) browser = "Samsung Internet";
  else if (/firefox|fxios/i.test(ua)) browser = "Firefox";
  else if (/chrome|crios/i.test(ua) && !/edg\//i.test(ua)) browser = "Chrome";
  else if (/safari/i.test(ua) && !/chrome|crios/i.test(ua)) browser = "Safari";

  let os = "Other";
  if (/windows nt/i.test(ua)) os = "Windows";
  else if (/iphone|ipad|ipod/i.test(ua)) os = "iOS";
  else if (/android/i.test(ua)) os = "Android";
  else if (/mac os x|macintosh/i.test(ua)) os = "macOS";
  else if (/linux/i.test(ua)) os = "Linux";

  return { deviceType, browser, os, isBot };
}

export function classifyReferrerHost(referrerRaw: string, ownHost: string): string {
  if (!referrerRaw) return "direct";
  try {
    const url = new URL(referrerRaw);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const cleanOwn = (ownHost || "").toLowerCase().split(":")[0].replace(/^www\./, "");
    if (!host || host === cleanOwn || host === "localhost" || host === "127.0.0.1") {
      return "internal";
    }
    if (host.includes("google.")) return "Google Search";
    if (host.includes("bing.")) return "Bing Search";
    if (host.includes("wa.me") || host.includes("whatsapp.")) return "WhatsApp";
    if (host.includes("t.co") || host.includes("twitter.") || host.includes("x.com")) return "X (Twitter)";
    if (host.includes("facebook.") || host.includes("fb.")) return "Facebook";
    if (host.includes("instagram.")) return "Instagram";
    if (host.includes("tiktok.")) return "TikTok";
    if (host.includes("youtube.") || host.includes("youtu.be")) return "YouTube";
    if (host.includes("linkedin.")) return "LinkedIn";
    if (host.includes("t.me") || host.includes("telegram.")) return "Telegram";
    return host;
  } catch {
    return "direct";
  }
}

const PAGE_LABELS: Record<string, { ar: string; en: string }> = {
  "/": { ar: "الصفحة الرئيسية", en: "Home Page" },
  "/ar": { ar: "الصفحة الرئيسية (عربي)", en: "Home Page (AR)" },
  "/en": { ar: "الصفحة الرئيسية (إنجليزي)", en: "Home Page (EN)" },
  "/ar/install": { ar: "صفحة التثبيت والتجربة المجانية", en: "Install & 7-Day Free Trial" },
  "/en/install": { ar: "صفحة التثبيت والتجربة المجانية (EN)", en: "Install & 7-Day Free Trial (EN)" },
  "/ar/about": { ar: "من نحن", en: "About Us" },
  "/en/about": { ar: "من نحن (EN)", en: "About Us (EN)" },
  "/ar/products": { ar: "النظام والمميزات", en: "Products & Specs" },
  "/en/products": { ar: "النظام والمميزات (EN)", en: "Products & Specs (EN)" },
  "/ar/services": { ar: "خدمات التشغيل والدعم", en: "Onboarding Services" },
  "/en/services": { ar: "خدمات التشغيل والدعم (EN)", en: "Onboarding Services (EN)" },
  "/ar/checkout": { ar: "إتمام الاشتراك والدفع", en: "Checkout & Plans" },
  "/en/checkout": { ar: "إتمام الاشتراك والدفع (EN)", en: "Checkout & Plans (EN)" },
  "/ar/marketer": { ar: "بوابة المسوقين والإحالات", en: "Marketer Portal" },
  "/en/marketer": { ar: "بوابة المسوقين (EN)", en: "Marketer Portal (EN)" },
  "/ar/articles": { ar: "المقالات والأدلة", en: "Articles & Guides" },
  "/en/articles": { ar: "المقالات والأدلة (EN)", en: "Articles & Guides (EN)" },
  "/ar/support": { ar: "مركز الدعم الفني", en: "Support Center" },
  "/en/support": { ar: "مركز الدعم الفني (EN)", en: "Support Center (EN)" },
  "/ar/contact": { ar: "تواصل معنا", en: "Contact Us" },
  "/en/contact": { ar: "تواصل معنا (EN)", en: "Contact Us (EN)" },
  "/ar/login": { ar: "تسجيل الدخول", en: "Sign In" },
  "/en/login": { ar: "تسجيل الدخول (EN)", en: "Sign In (EN)" },
  "/ar/register": { ar: "إنشاء حساب عميل", en: "Register" },
  "/en/register": { ar: "إنشاء حساب عميل (EN)", en: "Register (EN)" },
  "/ar/account": { ar: "لوحة العميل", en: "Customer Account" },
  "/en/account": { ar: "لوحة العميل (EN)", en: "Customer Account (EN)" },
  "/ar/privacy": { ar: "سياسة الخصوصية", en: "Privacy Policy" },
  "/en/privacy": { ar: "سياسة الخصوصية (EN)", en: "Privacy Policy (EN)" },
  "/ar/terms": { ar: "الشروط والأحكام", en: "Terms & Conditions" },
  "/en/terms": { ar: "الشروط والأحكام (EN)", en: "Terms & Conditions (EN)" },
  "/ar/marketer-terms": { ar: "شروط برنامج المسوقين", en: "Marketer Terms" },
  "/en/marketer-terms": { ar: "شروط برنامج المسوقين (EN)", en: "Marketer Terms (EN)" },
};

export function resolveFriendlyPageLabel(path: string, locale: "ar" | "en"): string {
  const normalized = (path || "/").replace(/\/+$/, "") || "/";
  const exact = PAGE_LABELS[normalized];
  if (exact) return locale === "ar" ? exact.ar : exact.en;

  if (normalized.startsWith("/ar/articles/") || normalized.startsWith("/en/articles/")) {
    const slug = decodeURIComponent(normalized.split("/").pop() || "");
    return locale === "ar" ? `مقال: ${slug}` : `Article: ${slug}`;
  }
  if (normalized.startsWith("/ref/")) {
    const code = normalized.slice(5);
    return locale === "ar" ? `رابط إحالة مسوق (${code})` : `Referral Link (${code})`;
  }
  return normalized;
}
