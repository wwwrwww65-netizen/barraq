import { createHash, randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_GOOGLE_AUTH_CONFIG, type GoogleAuthConfig } from "@/lib/google-auth-config";
import { decryptSecret } from "@/lib/crypto/secret-box";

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
  const clientSecret = decryptSecret(config.clientSecret) || process.env.GOOGLE_CLIENT_SECRET || "";

  if (clientId && clientSecret) {
    const state = randomBytes(32).toString("hex");
    const codeVerifier = randomBytes(32).toString("base64url");
    const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");

    const redirectUri = `${siteUrl}/api/auth/google/callback`;
    const googleUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    googleUrl.searchParams.set("client_id", clientId);
    googleUrl.searchParams.set("redirect_uri", redirectUri);
    googleUrl.searchParams.set("response_type", "code");
    googleUrl.searchParams.set("scope", "openid email profile");
    googleUrl.searchParams.set("state", state);
    googleUrl.searchParams.set("code_challenge", codeChallenge);
    googleUrl.searchParams.set("code_challenge_method", "S256");

    const res = NextResponse.redirect(googleUrl.toString());
    res.cookies.set(
      "google_oauth_tx",
      JSON.stringify({ state, codeVerifier, locale }),
      {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 600,
      }
    );
    return res;
  }

  const noticeUrl = new URL(`/${locale}/marketer`, siteUrl);
  noticeUrl.searchParams.set("google_not_configured", "1");
  return NextResponse.redirect(noticeUrl.toString());
}
