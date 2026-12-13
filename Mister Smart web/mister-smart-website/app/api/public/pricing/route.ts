import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { DEFAULT_PRICING_SAR, type EditablePricing } from "@/lib/currency";

const SETTING_KEY = "pricing_plans_sar";

const pricingSchema = z.object({
  monthly: z.coerce.number().nonnegative(),
  yearly: z.coerce.number().nonnegative(),
  lifetimeLocal: z.coerce.number().nonnegative(),
  lifetimeCloud: z.coerce.number().nonnegative(),
  annualMaintenance: z.coerce.number().nonnegative(),
});

export async function GET() {
  try {
    const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    if (row) {
      const parsed = JSON.parse(row.value) as EditablePricing;
      return NextResponse.json({ pricing: { ...DEFAULT_PRICING_SAR, ...parsed } });
    }
  } catch {
    // Fallback to defaults if DB not initialized
  }
  return NextResponse.json({ pricing: DEFAULT_PRICING_SAR });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = pricingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid pricing values" }, { status: 400 });
    }

    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(parsed.data) },
      create: { key: SETTING_KEY, value: JSON.stringify(parsed.data) },
    });

    return NextResponse.json({ ok: true, pricing: parsed.data });
  } catch {
    return NextResponse.json({ error: "Failed to save pricing" }, { status: 500 });
  }
}
