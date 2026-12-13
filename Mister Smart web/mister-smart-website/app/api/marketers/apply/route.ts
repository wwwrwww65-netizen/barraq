import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { hashPassword } from "@/lib/auth/session";
import { marketerApplySchema } from "@/lib/validation/schemas";
import { checkRateLimit } from "@/lib/security/rate-limit";

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`marketer_apply:${ip}`, 5, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = marketerApplySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
    }

    const existing = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
    if (existing) {
      return NextResponse.json({ error: "Unable to submit application" }, { status: 400 });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const refCode = `MS${crypto.randomBytes(5).toString("hex").toUpperCase()}`;

    const user = await prisma.user.create({
      data: {
        email: parsed.data.email.toLowerCase(),
        phone: parsed.data.phone,
        fullName: parsed.data.fullName,
        passwordHash,
        role: "MARKETER",
        marketerProfile: {
          create: {
            status: "PENDING_REVIEW",
            city: parsed.data.city,
            country: parsed.data.country,
            preferredContact: parsed.data.preferredContact,
            referralCodes: {
              create: { code: refCode, isActive: false },
            },
          },
        },
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "MARKETER_APPLIED",
        entityType: "MarketerProfile",
        entityId: user.id,
      },
    });

    return NextResponse.json({ ok: true, status: "PENDING_REVIEW" }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Application failed" }, { status: 500 });
  }
}
