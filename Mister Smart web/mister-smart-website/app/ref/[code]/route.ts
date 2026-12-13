import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { DEFAULT_TIERS_CONFIG, type MarketerTiersConfig } from "@/lib/commissions-config";

async function getReferralSettings(): Promise<Pick<MarketerTiersConfig, "attributionPolicy" | "cookieDays">> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: "marketer_tiers_config" } });
    if (row) {
      const parsed = JSON.parse(row.value) as Partial<MarketerTiersConfig>;
      return {
        attributionPolicy: parsed.attributionPolicy || DEFAULT_TIERS_CONFIG.attributionPolicy,
        cookieDays: parsed.cookieDays || DEFAULT_TIERS_CONFIG.cookieDays,
      };
    }
  } catch {
    // fallback
  }
  return {
    attributionPolicy: DEFAULT_TIERS_CONFIG.attributionPolicy,
    cookieDays: DEFAULT_TIERS_CONFIG.cookieDays,
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const redirectUrl = new URL("/ar", baseUrl);

  try {
    const refCode = await prisma.referralCode.findUnique({
      where: { code },
      include: { marketer: true },
    });

    if (refCode && refCode.isActive && refCode.marketer.status === "ACTIVE") {
      // Prevent self-referral by the same logged-in marketer
      const session = await getSession();
      if (session && session.userId === refCode.marketer.userId) {
        return NextResponse.redirect(redirectUrl);
      }

      const { attributionPolicy, cookieDays } = await getReferralSettings();
      const existingRefCookie = req.cookies.get("ms_ref")?.value;

      const ip = req.headers.get("x-forwarded-for") || "unknown";
      const ua = req.headers.get("user-agent") || "unknown";
      const visitorHash = crypto
        .createHash("sha256")
        .update(`${ip}:${ua}`)
        .digest("hex")
        .slice(0, 32);

      // Always record the visit for this specific marketer's referral code
      await prisma.referralVisit.create({
        data: {
          referralCodeId: refCode.id,
          visitorHash,
          landingPath: "/",
        },
      });

      // Respect FIRST_TOUCH policy: do not overwrite an existing valid referral attribution
      if (attributionPolicy === "FIRST_TOUCH" && existingRefCookie && existingRefCookie !== refCode.code) {
        return NextResponse.redirect(redirectUrl);
      }

      const maxAgeSeconds = Math.max(1, cookieDays) * 24 * 60 * 60;
      const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000);

      await prisma.referralAttribution.create({
        data: {
          marketerId: refCode.marketerId,
          visitorHash,
          policy: attributionPolicy,
          expiresAt,
        },
      });

      const res = NextResponse.redirect(redirectUrl);
      res.cookies.set("ms_ref", refCode.code, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: maxAgeSeconds,
      });
      return res;
    }
  } catch {
    // Fail gracefully to homepage if DB not initialized
  }

  return NextResponse.redirect(redirectUrl);
}
