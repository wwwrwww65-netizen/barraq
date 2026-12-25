import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import {
  DEFAULT_TIERS_CONFIG,
  normalizeMarketerTiersConfig,
  type MarketerTiersConfig,
} from "@/lib/commissions-config";

const SETTING_KEY = "marketer_tiers_config";

export async function GET() {
  try {
    const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    if (row) {
      const parsed = JSON.parse(row.value) as Partial<MarketerTiersConfig>;
      return NextResponse.json({ config: normalizeMarketerTiersConfig(parsed) });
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
    const body = (await req.json()) as Partial<MarketerTiersConfig>;
    if (!body || !Array.isArray(body.tiers) || body.tiers.length === 0) {
      return NextResponse.json({ error: "Invalid tiers config" }, { status: 400 });
    }

    const normalized = normalizeMarketerTiersConfig(body);

    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(normalized) },
      create: { key: SETTING_KEY, value: JSON.stringify(normalized) },
    });

    await prisma.auditLog.create({
      data: {
        action: "COMMISSION_TIERS_UPDATED",
        entityType: "Setting",
        entityId: SETTING_KEY,
        details: `Updated by ${session.fullName} | Sub-Affiliate: ${normalized.subAffiliate.enabled ? `ON (${normalized.subAffiliate.commissionRate}% @ ${normalized.subAffiliate.minActiveMarketers}+ marketers, ${normalized.subAffiliate.calculationBase})` : "OFF"}`,
      },
    });

    revalidatePath("/ar/marketer");
    revalidatePath("/en/marketer");

    return NextResponse.json({ ok: true, config: normalized });
  } catch {
    return NextResponse.json({ error: "Failed to save tiers config" }, { status: 500 });
  }
}
