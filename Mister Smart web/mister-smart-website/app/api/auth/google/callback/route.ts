import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_GOOGLE_AUTH_CONFIG, type GoogleAuthConfig } from "@/lib/google-auth-config";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const locale = req.nextUrl.searchParams.get("state") === "en" ? "en" : "ar";
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
  const fallbackRedirect = new URL(`/${locale}/marketer`, siteUrl);

  if (!code) {
    return NextResponse.redirect(fallbackRedirect.toString());
  }

  try {
    let config: GoogleAuthConfig = DEFAULT_GOOGLE_AUTH_CONFIG;
    const row = await prisma.setting.findUnique({ where: { key: "google_auth_config" } });
    if (row) config = { ...DEFAULT_GOOGLE_AUTH_CONFIG, ...JSON.parse(row.value) };

    const clientId = config.clientId || process.env.GOOGLE_CLIENT_ID || "";
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET || "";
    const redirectUri = `${siteUrl}/api/auth/google/callback`;

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      return NextResponse.redirect(fallbackRedirect.toString());
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      return NextResponse.redirect(fallbackRedirect.toString());
    }

    const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const userInfo = (await userRes.json()) as { email?: string };

    if (userInfo.email) {
      fallbackRedirect.searchParams.set("google_verified", "1");
      fallbackRedirect.searchParams.set("google_email", userInfo.email);
    }
  } catch {
    // Graceful redirect
  }

  return NextResponse.redirect(fallbackRedirect.toString());
}
