import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import {
  DEFAULT_MARKETER_LANDING_CONFIG,
  type MarketerLandingConfig,
} from "@/lib/marketer-landing-config";

const SETTING_KEY = "marketer_landing_config";

export async function GET() {
  let config: MarketerLandingConfig = DEFAULT_MARKETER_LANDING_CONFIG;
  try {
    const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    if (row) {
      config = { ...DEFAULT_MARKETER_LANDING_CONFIG, ...JSON.parse(row.value) };
    }
  } catch {
    // fallback to defaults
  }

  return NextResponse.json({ config });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Partial<MarketerLandingConfig>;
    const updated: MarketerLandingConfig = {
      arContent: String(body.arContent ?? DEFAULT_MARKETER_LANDING_CONFIG.arContent).trim(),
      enContent: String(body.enContent ?? DEFAULT_MARKETER_LANDING_CONFIG.enContent).trim(),
      arCtaLabel: String(body.arCtaLabel || DEFAULT_MARKETER_LANDING_CONFIG.arCtaLabel).trim(),
      enCtaLabel: String(body.enCtaLabel || DEFAULT_MARKETER_LANDING_CONFIG.enCtaLabel).trim(),
    };

    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(updated) },
      create: { key: SETTING_KEY, value: JSON.stringify(updated) },
    });

    await prisma.auditLog.create({
      data: {
        action: "MARKETER_LANDING_UPDATED",
        entityType: "Setting",
        entityId: SETTING_KEY,
        details: `Updated by ${session.fullName}`,
      },
    });

    return NextResponse.json({ ok: true, config: updated });
  } catch {
    return NextResponse.json({ error: "Failed to save marketer landing config" }, { status: 500 });
  }
}
