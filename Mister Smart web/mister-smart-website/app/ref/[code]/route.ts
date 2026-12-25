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
  const toParam = (req.nextUrl.searchParams.get("to") || "").toLowerCase();
  const langParam = (req.nextUrl.searchParams.get("lang") || "ar").toLowerCase();
  const safeLocale = langParam === "en" ? "en" : "ar";
  const isMarketerInvite = toParam === "marketer" || toParam === "join" || toParam === "team";

  const redirectUrl = isMarketerInvite
    ? new URL(`/${safeLocale}/marketer?auth=1&ref=${encodeURIComponent(code)}`, baseUrl)
    : new URL(`/${safeLocale}`, baseUrl);

  try {
    const cleanCode = code.trim();
    const candidates = Array.from(new Set([cleanCode, cleanCode.toUpperCase(), cleanCode.toLowerCase()]));
    let refCode = null;
    for (const candidate of candidates) {
      refCode = await prisma.referralCode.findUnique({
        where: { code: candidate },
        include: { marketer: true },
      });
      if (refCode) break;
    }

    if (refCode && refCode.isActive && refCode.marketer.status === "ACTIVE") {
      // Prevent self-referral by the same logged-in marketer
      const session = await getSession();
      if (session && session.userId === refCode.marketer.userId) {
        return NextResponse.redirect(redirectUrl);
      }

      const { attributionPolicy, cookieDays } = await getReferralSettings();
      const existingRefCookie = req.cookies.get("ms_ref")?.value;
      const existingSponsorCookie = req.cookies.get("ms_sponsor")?.value;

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
          landingPath: isMarketerInvite ? "/marketer" : "/",
        },
      });

      const finalRedirect = isMarketerInvite
        ? new URL(`/${safeLocale}/marketer?auth=1&ref=${encodeURIComponent(refCode.code)}`, baseUrl)
        : redirectUrl;

      // Respect FIRST_TOUCH policy for customer referral cookie
      const shouldSetRefCookie = !(
        attributionPolicy === "FIRST_TOUCH" &&
        existingRefCookie &&
        existingRefCookie !== refCode.code
      );
      // For sponsor cookie: marketer invite link sets it unless FIRST_TOUCH already locked another sponsor;
      // normal customer link also populates ms_sponsor as smart fallback if none exists (or LAST_TOUCH).
      const shouldSetSponsorCookie = !(
        attributionPolicy === "FIRST_TOUCH" &&
        existingSponsorCookie &&
        existingSponsorCookie !== refCode.code
      );

      const maxAgeSeconds = Math.max(1, cookieDays) * 24 * 60 * 60;
      const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000);

      if (shouldSetRefCookie) {
        await prisma.referralAttribution.create({
          data: {
            marketerId: refCode.marketerId,
            visitorHash,
            policy: attributionPolicy,
            expiresAt,
          },
        });
      }

      const res = NextResponse.redirect(finalRedirect);
      const cookieOpts = {
        httpOnly: true,
        sameSite: "lax" as const,
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: maxAgeSeconds,
      };
      if (shouldSetRefCookie) {
        res.cookies.set("ms_ref", refCode.code, cookieOpts);
      }
      if (shouldSetSponsorCookie) {
        res.cookies.set("ms_sponsor", refCode.code, cookieOpts);
      }
      return res;
    }
  } catch {
    // Fail gracefully to homepage if DB not initialized
  }

  return NextResponse.redirect(redirectUrl);
}
