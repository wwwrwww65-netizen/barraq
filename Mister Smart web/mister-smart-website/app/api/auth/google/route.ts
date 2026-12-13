import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_GOOGLE_AUTH_CONFIG, type GoogleAuthConfig } from "@/lib/google-auth-config";

export async function GET(req: NextRequest) {
  const locale = req.nextUrl.searchParams.get("locale") === "en" ? "en" : "ar";
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");

  let config: GoogleAuthConfig = DEFAULT_GOOGLE_AUTH_CONFIG;
  try {
    const row = await prisma.setting.findUnique({ where: { key: "google_auth_config" } });
    if (row) config = { ...DEFAULT_GOOGLE_AUTH_CONFIG, ...JSON.parse(row.value) };
  } catch {
    // fallback
  }

  const clientId = config.clientId || process.env.GOOGLE_CLIENT_ID || "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || "";

  if (clientId && clientSecret) {
    const redirectUri = `${siteUrl}/api/auth/google/callback`;
    const googleUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    googleUrl.searchParams.set("client_id", clientId);
    googleUrl.searchParams.set("redirect_uri", redirectUri);
    googleUrl.searchParams.set("response_type", "code");
    googleUrl.searchParams.set("scope", "openid email profile");
    googleUrl.searchParams.set("state", locale);
    return NextResponse.redirect(googleUrl.toString());
  }

  // Do not invent fake emails: redirect cleanly with unconfigured notice
  const noticeUrl = new URL(`/${locale}/marketer`, siteUrl);
  noticeUrl.searchParams.set("google_not_configured", "1");
  return NextResponse.redirect(noticeUrl.toString());
}
