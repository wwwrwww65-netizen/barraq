import { NextRequest, NextResponse } from "next/server";
import { getMarketerTiersConfig, resolveActiveSponsorByCode } from "@/lib/sub-affiliate";

export async function GET(req: NextRequest) {
  try {
    const queryCode = req.nextUrl.searchParams.get("code") || req.nextUrl.searchParams.get("ref") || "";
    const sponsorCookie = req.cookies.get("ms_sponsor")?.value || "";
    const refCookie = req.cookies.get("ms_ref")?.value || "";

    const [tiersConfig, fromQuery, fromSponsorCookie, fromRefCookie] = await Promise.all([
      getMarketerTiersConfig(),
      resolveActiveSponsorByCode(queryCode),
      resolveActiveSponsorByCode(sponsorCookie),
      resolveActiveSponsorByCode(refCookie),
    ]);

    const sponsor = fromQuery || fromSponsorCookie || fromRefCookie;

    const res = NextResponse.json({
      found: Boolean(sponsor),
      code: sponsor?.code || null,
      sponsorName: sponsor?.fullName || null,
      subAffiliate: tiersConfig.subAffiliate,
    });

    // Persist sponsor cookie across Google OAuth redirects when arriving directly via ?ref=CODE
    if (fromQuery) {
      const shouldSet = !(
        tiersConfig.attributionPolicy === "FIRST_TOUCH" &&
        sponsorCookie &&
        sponsorCookie !== fromQuery.code
      );
      if (shouldSet) {
        const maxAge = Math.max(1, tiersConfig.cookieDays || 30) * 24 * 60 * 60;
        res.cookies.set("ms_sponsor", fromQuery.code, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge,
        });
      }
    }

    return res;
  } catch {
    return NextResponse.json({ found: false, code: null, sponsorName: null });
  }
}
