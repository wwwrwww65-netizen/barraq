import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { DEFAULT_TIERS_CONFIG, getTierRenewalValue, type MarketerTiersConfig } from "@/lib/commissions-config";

const SETTING_KEY = "marketer_tiers_config";

function normalizeConfig(raw: Partial<MarketerTiersConfig>): MarketerTiersConfig {
  const merged: MarketerTiersConfig = { ...DEFAULT_TIERS_CONFIG, ...raw };
  merged.tiers = (merged.tiers || DEFAULT_TIERS_CONFIG.tiers).map((t) => ({
    ...t,
    renewalValue: getTierRenewalValue(t),
  }));
  return merged;
}

export async function GET() {
  try {
    const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    if (row) {
      const parsed = JSON.parse(row.value) as MarketerTiersConfig;
      return NextResponse.json({ config: normalizeConfig(parsed) });
    }
  } catch {
    // Fallback to defaults
  }
  return NextResponse.json({ config: DEFAULT_TIERS_CONFIG });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as MarketerTiersConfig;
    if (!body || !Array.isArray(body.tiers) || body.tiers.length === 0) {
      return NextResponse.json({ error: "Invalid tiers config" }, { status: 400 });
    }

    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(body) },
      create: { key: SETTING_KEY, value: JSON.stringify(body) },
    });

    await prisma.auditLog.create({
      data: {
        action: "COMMISSION_TIERS_UPDATED",
        entityType: "Setting",
        entityId: SETTING_KEY,
        details: `Updated by ${session.fullName}`,
      },
    });

    return NextResponse.json({ ok: true, config: body });
  } catch {
    return NextResponse.json({ error: "Failed to save tiers config" }, { status: 500 });
  }
}
