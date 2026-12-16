import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_GOOGLE_AUTH_CONFIG, type GoogleAuthConfig } from "@/lib/google-auth-config";
import { decryptSecret } from "@/lib/crypto/secret-box";
import { SESSION_COOKIE_NAME, signSession } from "@/lib/auth/session";

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const stateParam = req.nextUrl.searchParams.get("state") || "";
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");

  const txCookie = req.cookies.get("google_oauth_tx")?.value;
  let tx: { state?: string; codeVerifier?: string; locale?: string } | null = null;
  if (txCookie) {
    try {
      tx = JSON.parse(txCookie);
    } catch {
      tx = null;
    }
  }

  const locale = tx?.locale === "en" ? "en" : "ar";
  const fallbackRedirect = new URL(`/${locale}/marketer`, siteUrl);

  const clearAndRedirect = (url: URL) => {
    const res = NextResponse.redirect(url.toString());
    res.cookies.delete("google_oauth_tx");
    return res;
  };

  if (!code || !tx?.state || !tx?.codeVerifier || !safeEqual(stateParam, tx.state)) {
    return clearAndRedirect(fallbackRedirect);
  }

  try {
    let config: GoogleAuthConfig = DEFAULT_GOOGLE_AUTH_CONFIG;
    const row = await prisma.setting.findUnique({ where: { key: "google_auth_config" } });
    if (row) config = { ...DEFAULT_GOOGLE_AUTH_CONFIG, ...JSON.parse(row.value) };

    const clientId = config.clientId || process.env.GOOGLE_CLIENT_ID || "";
    const clientSecret = decryptSecret(config.clientSecret) || process.env.GOOGLE_CLIENT_SECRET || "";
    const redirectUri = `${siteUrl}/api/auth/google/callback`;

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code_verifier: tx.codeVerifier,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      return clearAndRedirect(fallbackRedirect);
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      return clearAndRedirect(fallbackRedirect);
    }

    const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const userInfo = (await userRes.json()) as { email?: string };

    if (userInfo.email) {
      const normalizedEmail = userInfo.email.trim().toLowerCase();
      const existingUser = await prisma.user.findUnique({
        where: { email: normalizedEmail },
        include: { marketerProfile: true },
      });

      if (existingUser?.marketerProfile) {
        const token = signSession({
          userId: existingUser.id,
          email: existingUser.email,
          fullName: existingUser.fullName,
          role: existingUser.role,
        });
        const res = NextResponse.redirect(fallbackRedirect.toString());
        res.cookies.delete("google_oauth_tx");
        res.cookies.set(SESSION_COOKIE_NAME, token, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60 * 24 * 7,
        });
        return res;
      }

      fallbackRedirect.searchParams.set("google_verified", "1");
      fallbackRedirect.searchParams.set("google_email", normalizedEmail);
    }
  } catch {
    // Graceful redirect
  }

  return clearAndRedirect(fallbackRedirect);
}
