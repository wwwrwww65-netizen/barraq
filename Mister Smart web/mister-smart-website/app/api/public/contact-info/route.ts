import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { DEFAULT_CONTACT_INFO, type SiteContactInfo } from "@/lib/contact-config";

const SETTING_KEY = "site_contact_info";

export async function GET() {
  try {
    const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    if (row) {
      return NextResponse.json({ contact: { ...DEFAULT_CONTACT_INFO, ...JSON.parse(row.value) } });
    }
  } catch {
    // fallback
  }
  return NextResponse.json({ contact: DEFAULT_CONTACT_INFO });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Partial<SiteContactInfo>;
    const cleanWa = String(body.whatsappNumber || DEFAULT_CONTACT_INFO.whatsappNumber).replace(/[^\d]/g, "");
    const updated: SiteContactInfo = {
      whatsappNumber: cleanWa || DEFAULT_CONTACT_INFO.whatsappNumber,
      whatsappDisplay: String(body.whatsappDisplay || DEFAULT_CONTACT_INFO.whatsappDisplay).trim(),
      phoneNumber: String(body.phoneNumber || DEFAULT_CONTACT_INFO.phoneNumber).trim(),
      phoneDisplay: String(body.phoneDisplay || DEFAULT_CONTACT_INFO.phoneDisplay).trim(),
      email: String(body.email || DEFAULT_CONTACT_INFO.email).trim(),
    };

    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(updated) },
      create: { key: SETTING_KEY, value: JSON.stringify(updated) },
    });

    await prisma.auditLog.create({
      data: {
        action: "CONTACT_INFO_UPDATED",
        entityType: "Setting",
        entityId: SETTING_KEY,
        details: `Updated by ${session.fullName}`,
      },
    });

    return NextResponse.json({ ok: true, contact: updated });
  } catch {
    return NextResponse.json({ error: "Failed to save contact info" }, { status: 500 });
  }
}
