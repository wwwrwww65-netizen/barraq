import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { hashPassword } from "@/lib/auth/session";
import { marketerApplySchema } from "@/lib/validation/schemas";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { normalizePhoneDigits, resolveActiveSponsorByCode } from "@/lib/sub-affiliate";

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

    const normalizedEmail = parsed.data.email.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      return NextResponse.json({ error: "Unable to submit application" }, { status: 400 });
    }

    // Resolve sponsoring marketer: explicit form code > ms_sponsor cookie > ms_ref cookie
    const sponsorCandidate =
      (await resolveActiveSponsorByCode(parsed.data.sponsorCode)) ||
      (await resolveActiveSponsorByCode(req.cookies.get("ms_sponsor")?.value)) ||
      (await resolveActiveSponsorByCode(req.cookies.get("ms_ref")?.value));

    // Anti-fraud: prevent self-referral via matching email or phone digits
    let validSponsor = sponsorCandidate;
    if (validSponsor) {
      const applicantDigits = normalizePhoneDigits(parsed.data.phone);
      const sponsorDigits = normalizePhoneDigits(validSponsor.phone);
      const sameEmail = validSponsor.email.toLowerCase() === normalizedEmail;
      const samePhone = Boolean(applicantDigits.length >= 7 && applicantDigits === sponsorDigits);
      if (sameEmail || samePhone) {
        validSponsor = null;
      }
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const refCode = `MS${crypto.randomBytes(5).toString("hex").toUpperCase()}`;

    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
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
            referredByMarketerId: validSponsor?.marketerId || null,
            referralCodes: {
              create: { code: refCode, isActive: false },
            },
          },
        },
      },
      include: {
        marketerProfile: { select: { id: true } },
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "MARKETER_APPLIED",
        entityType: "MarketerProfile",
        entityId: user.marketerProfile?.id || user.id,
        details: validSponsor
          ? `Invited by sponsor ${validSponsor.fullName} (${validSponsor.code})`
          : undefined,
      },
    });

    if (validSponsor && user.marketerProfile?.id) {
      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: "SUB_AFFILIATE_LINKED",
          entityType: "MarketerProfile",
          entityId: user.marketerProfile.id,
          details: `Sub-marketer ${parsed.data.fullName} linked to sponsor ${validSponsor.fullName} (${validSponsor.code})`,
        },
      });
    }

    return NextResponse.json(
      {
        ok: true,
        status: "PENDING_REVIEW",
        sponsorLinked: Boolean(validSponsor),
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: "Application failed" }, { status: 500 });
  }
}
