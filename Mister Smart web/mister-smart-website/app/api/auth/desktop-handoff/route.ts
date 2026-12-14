import { NextRequest, NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth/session";
import { consumeDesktopHandoff } from "@/server/integrations/cloud-admin-client";
import {
  syncUnifiedOwnerAccount,
  validateActiveReferralCode,
} from "@/server/auth/owner-account-sync";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = String(searchParams.get("code") || "").trim();
  const locale = searchParams.get("locale") === "en" ? "en" : "ar";
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin;

  if (code.length < 20) {
    return NextResponse.redirect(new URL(`/${locale}/login?handoff=invalid`, baseUrl));
  }

  try {
    const rawRefCookie = req.cookies.get("ms_ref")?.value || "";
    const validRef = await validateActiveReferralCode(rawRefCookie);

    const handoff = await consumeDesktopHandoff(code, {
      referralCode: validRef || undefined,
    });

    const user = await syncUnifiedOwnerAccount(handoff.restaurant, {
      referralCookieCode: validRef || undefined,
    });

    await setSessionCookie({
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
    });

    const intent = handoff.intent || "billing";
    const tabParam = intent === "devices" ? "devices" : "billing";
    const dest = new URL(`/${locale}/account`, baseUrl);
    dest.searchParams.set("tab", tabParam);
    dest.searchParams.set("from", "desktop");
    if (intent === "renew" || intent === "upgrade") {
      dest.searchParams.set("intent", intent);
    }

    return NextResponse.redirect(dest);
  } catch {
    return NextResponse.redirect(new URL(`/${locale}/login?handoff=expired`, baseUrl));
  }
}
