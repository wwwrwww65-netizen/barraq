import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import {
  DEFAULT_SEO_CONFIG,
  extractGoogleVerificationToken,
  isValidGoogleVerificationFileName,
  type SeoConfig,
} from "@/lib/seo-config";
import { getSeoConfig } from "@/lib/seo-server";
import { SITE_SETTINGS_TAG } from "@/lib/site-settings";

const SETTING_KEY = "seo_search_console_config";

export async function GET() {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const config = await getSeoConfig();
  return NextResponse.json({ config });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Partial<SeoConfig>;
    const rawFileName = String(body.verificationFileName || "").trim();
    const safeFileName = rawFileName ? path.basename(rawFileName) : "";

    if (safeFileName && !isValidGoogleVerificationFileName(safeFileName)) {
      return NextResponse.json(
        {
          error:
            "Invalid verification filename. It must match Google Search Console format (e.g., google1234567890abcdef.html).",
        },
        { status: 400 }
      );
    }

    const cleanSiteUrl = String(body.siteUrl || DEFAULT_SEO_CONFIG.siteUrl)
      .trim()
      .replace(/\/$/, "");

    const updated: SeoConfig = {
      enabled: Boolean(body.enabled),
      allowIndexing: Boolean(body.allowIndexing),
      siteUrl: cleanSiteUrl || DEFAULT_SEO_CONFIG.siteUrl,
      sitemapIncludeEnglish: Boolean(body.sitemapIncludeEnglish ?? true),

      siteNameAr: String(body.siteNameAr || DEFAULT_SEO_CONFIG.siteNameAr).trim(),
      siteNameEn: String(body.siteNameEn || DEFAULT_SEO_CONFIG.siteNameEn).trim(),
      taglineAr: String(body.taglineAr ?? DEFAULT_SEO_CONFIG.taglineAr).trim(),
      taglineEn: String(body.taglineEn ?? DEFAULT_SEO_CONFIG.taglineEn).trim(),
      logoUrl: String(body.logoUrl || DEFAULT_SEO_CONFIG.logoUrl).trim(),
      faviconUrl: String(body.faviconUrl || DEFAULT_SEO_CONFIG.faviconUrl).trim(),
      ogImageUrl: String(body.ogImageUrl || DEFAULT_SEO_CONFIG.ogImageUrl).trim(),
      themeColor: String(body.themeColor || DEFAULT_SEO_CONFIG.themeColor).trim(),

      defaultTitleAr: String(body.defaultTitleAr || DEFAULT_SEO_CONFIG.defaultTitleAr).trim(),
      defaultTitleEn: String(body.defaultTitleEn || DEFAULT_SEO_CONFIG.defaultTitleEn).trim(),
      titleTemplateAr: String(body.titleTemplateAr || DEFAULT_SEO_CONFIG.titleTemplateAr).trim(),
      titleTemplateEn: String(body.titleTemplateEn || DEFAULT_SEO_CONFIG.titleTemplateEn).trim(),
      defaultDescriptionAr: String(body.defaultDescriptionAr || DEFAULT_SEO_CONFIG.defaultDescriptionAr).trim(),
      defaultDescriptionEn: String(body.defaultDescriptionEn || DEFAULT_SEO_CONFIG.defaultDescriptionEn).trim(),
      keywordsAr: String(body.keywordsAr ?? DEFAULT_SEO_CONFIG.keywordsAr).trim(),
      keywordsEn: String(body.keywordsEn ?? DEFAULT_SEO_CONFIG.keywordsEn).trim(),

      verificationMetaToken: extractGoogleVerificationToken(String(body.verificationMetaToken || "")),
      verificationFileName: safeFileName,
      verificationFileContent: String(body.verificationFileContent || "").trim(),
      bingVerificationToken: String(body.bingVerificationToken || "").trim(),
      googleAnalyticsId: String(body.googleAnalyticsId || "").trim(),
      googleTagManagerId: String(body.googleTagManagerId || "").trim(),

      businessLegalName: String(body.businessLegalName || DEFAULT_SEO_CONFIG.businessLegalName).trim(),
      country: String(body.country || DEFAULT_SEO_CONFIG.country).trim(),
      city: String(body.city || "").trim(),
      streetAddress: String(body.streetAddress || "").trim(),
      postalCode: String(body.postalCode || "").trim(),
      priceRange: String(body.priceRange || DEFAULT_SEO_CONFIG.priceRange).trim(),
      socialLinks: {
        twitter: String(body.socialLinks?.twitter || "").trim(),
        facebook: String(body.socialLinks?.facebook || "").trim(),
        instagram: String(body.socialLinks?.instagram || "").trim(),
        linkedin: String(body.socialLinks?.linkedin || "").trim(),
        youtube: String(body.socialLinks?.youtube || "").trim(),
      },
    };

    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(updated) },
      create: { key: SETTING_KEY, value: JSON.stringify(updated) },
    });

    revalidateTag(SITE_SETTINGS_TAG);

    // Also persist physical HTML verification file into public/ when writable (local / VPS)
    if (updated.enabled && updated.verificationFileName && updated.verificationFileContent) {
      try {
        const publicDir = path.join(process.cwd(), "public");
        await fs.mkdir(publicDir, { recursive: true });
        await fs.writeFile(
          path.join(publicDir, updated.verificationFileName),
          updated.verificationFileContent,
          "utf8"
        );
      } catch {
        // Read-only serverless filesystem fallback is handled by /api/public/google-verify
      }
    }

    await prisma.auditLog.create({
      data: {
        actorId: session.userId === "admin-owner" ? undefined : session.userId,
        action: "SEO_AND_SITE_SETTINGS_UPDATED",
        entityType: "Setting",
        entityId: SETTING_KEY,
        details: `site=${updated.siteNameEn}, url=${updated.siteUrl}, indexing=${updated.allowIndexing} by ${session.fullName}`,
      },
    });

    return NextResponse.json({ ok: true, config: updated });
  } catch {
    return NextResponse.json({ error: "Failed to save SEO & site settings" }, { status: 500 });
  }
}
