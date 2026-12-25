import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getSession, hashPassword } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";

const adminCreateMarketerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  username: z.string().trim().min(3).max(120),
  password: z.string().min(6).max(128),
  phone: z.string().trim().max(30).optional().default(""),
  city: z.string().trim().max(100).optional().default(""),
  referralCode: z.string().trim().max(32).optional().default(""),
  referredByMarketerId: z.string().trim().max(64).optional().default(""),
  activateImmediately: z.boolean().optional().default(true),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = adminCreateMarketerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "يرجى إدخال الاسم الكامل، اسم المستخدم (3 أحرف على الأقل)، وكلمة المرور (6 أحرف على الأقل)." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const normalizedIdentifier = d.username.toLowerCase();

    // Check uniqueness
    const existing = await prisma.user.findUnique({ where: { email: normalizedIdentifier } });
    if (existing) {
      return NextResponse.json(
        { error: "اسم المستخدم أو البريد الإلكتروني مسجل مسبقاً. اختر اسماً آخر." },
        { status: 409 }
      );
    }

    // Generate or sanitize custom referral code
    let refCode = d.referralCode
      ? d.referralCode.replace(/[^a-zA-Z0-9_-]/g, "").toUpperCase().slice(0, 24)
      : `MS${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    if (!refCode) {
      refCode = `MS${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    }

    const existingCode = await prisma.referralCode.findUnique({ where: { code: refCode } });
    if (existingCode) {
      return NextResponse.json(
        { error: "كود الإحالة هذا مستخدم مسبقاً، يرجى اختيار كود آخر أو تركه فارغاً لتوليده تلقائياً." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(d.password);
    const isActiveStatus = d.activateImmediately !== false;

    let sponsorRecord: { id: string; user: { fullName: string } } | null = null;
    if (d.referredByMarketerId) {
      sponsorRecord = await prisma.marketerProfile.findUnique({
        where: { id: d.referredByMarketerId },
        select: { id: true, user: { select: { fullName: true } } },
      });
      if (!sponsorRecord) {
        return NextResponse.json(
          { error: "المسوق الداعي المحدد غير موجود." },
          { status: 400 }
        );
      }
    }

    const user = await prisma.user.create({
      data: {
        email: normalizedIdentifier,
        phone: d.phone || null,
        fullName: d.fullName,
        passwordHash,
        role: "MARKETER",
        isActive: true,
        marketerProfile: {
          create: {
            status: isActiveStatus ? "ACTIVE" : "PENDING_REVIEW",
            city: d.city || null,
            reviewedBy: isActiveStatus ? session.fullName : null,
            referredByMarketerId: sponsorRecord?.id || null,
            referralCodes: {
              create: {
                code: refCode,
                isActive: isActiveStatus,
              },
            },
          },
        },
      },
      include: {
        marketerProfile: {
          include: { referralCodes: true },
        },
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId: session.userId === "admin-owner" ? undefined : session.userId,
        action: "ADMIN_CREATED_MARKETER",
        entityType: "MarketerProfile",
        entityId: user.marketerProfile?.id || user.id,
        details: `${d.fullName} (${normalizedIdentifier}) | Ref: ${refCode}${sponsorRecord ? ` | Sponsor: ${sponsorRecord.user.fullName}` : ""} by ${session.fullName}`,
      },
    });

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");

    return NextResponse.json(
      {
        ok: true,
        marketer: {
          id: user.marketerProfile?.id,
          fullName: user.fullName,
          username: user.email,
          phone: user.phone,
          status: user.marketerProfile?.status,
          referralCode: refCode,
          referralLink: `${siteUrl}/ref/${refCode}`,
        },
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: "تعذر إنشاء حساب المسوق." }, { status: 500 });
  }
}
