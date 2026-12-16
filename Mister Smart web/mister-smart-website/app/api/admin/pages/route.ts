import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { DEFAULT_SITE_PAGES, type SitePageItem } from "@/lib/site-pages-config";

const SETTING_KEY = "site_pages_config";

export async function GET() {
  let pages: SitePageItem[] = DEFAULT_SITE_PAGES;
  try {
    const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    if (row) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        pages = parsed;
      }
    }
  } catch {
    // fallback
  }
  return NextResponse.json({ pages });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as { pages?: SitePageItem[] };
    if (!Array.isArray(body.pages)) {
      return NextResponse.json({ error: "Invalid pages payload" }, { status: 400 });
    }

    const sanitized: SitePageItem[] = body.pages.map((p) => ({
      id: String(p.id || "").trim() || `page-${Date.now()}`,
      slug: String(p.slug ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-/]+/g, "-")
        .replace(/^-+|-+$/g, ""),
      titleAr: String(p.titleAr || "").trim(),
      titleEn: String(p.titleEn || "").trim(),
      status: p.status === "DRAFT" || p.status === "ARCHIVED" ? p.status : "PUBLISHED",
      isSystem: Boolean(p.isSystem),
      seoTitleAr: String(p.seoTitleAr || "").trim(),
      seoTitleEn: String(p.seoTitleEn || "").trim(),
      seoDescriptionAr: String(p.seoDescriptionAr || "").trim(),
      seoDescriptionEn: String(p.seoDescriptionEn || "").trim(),
      contentAr: String(p.contentAr || ""),
      contentEn: String(p.contentEn || ""),
      updatedAt: new Date().toISOString(),
    }));

    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(sanitized) },
      create: { key: SETTING_KEY, value: JSON.stringify(sanitized) },
    });

    await prisma.auditLog.create({
      data: {
        action: "SITE_PAGES_UPDATED",
        entityType: "Setting",
        entityId: SETTING_KEY,
        details: `Updated ${sanitized.length} pages by ${session.fullName}`,
      },
    });

    return NextResponse.json({ ok: true, pages: sanitized });
  } catch {
    return NextResponse.json({ error: "Failed to save pages" }, { status: 500 });
  }
}
