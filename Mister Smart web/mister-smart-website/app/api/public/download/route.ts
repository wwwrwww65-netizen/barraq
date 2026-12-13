import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { DEFAULT_DOWNLOAD_CONFIG, type AppDownloadConfig } from "@/lib/download-config";
import { getPublicSiteSettings, SITE_SETTINGS_TAG } from "@/lib/site-settings";

const SETTING_KEY = "app_download_config";

export async function GET() {
  const { download } = await getPublicSiteSettings();
  return NextResponse.json(
    { config: download },
    {
      headers: {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
      },
    }
  );
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Partial<AppDownloadConfig>;
    const updated: AppDownloadConfig = {
      ...DEFAULT_DOWNLOAD_CONFIG,
      ...body,
      downloadUrl: String(body.downloadUrl || DEFAULT_DOWNLOAD_CONFIG.downloadUrl).trim(),
      version: String(body.version || DEFAULT_DOWNLOAD_CONFIG.version).trim(),
    };

    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(updated) },
      create: { key: SETTING_KEY, value: JSON.stringify(updated) },
    });

    revalidateTag(SITE_SETTINGS_TAG);

    await prisma.auditLog.create({
      data: {
        action: "APP_DOWNLOAD_UPDATED",
        entityType: "Setting",
        entityId: SETTING_KEY,
        details: `v${updated.version} by ${session.fullName}`,
      },
    });

    return NextResponse.json({ ok: true, config: updated });
  } catch {
    return NextResponse.json({ error: "Failed to save download settings" }, { status: 500 });
  }
}
