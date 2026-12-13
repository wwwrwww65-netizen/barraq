import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import { unseal } from "@/lib/google-ads/credentials";

const secret = () => process.env.SESSION_SECRET || process.env.AUTH_SECRET;
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) return NextResponse.json({error:"Unauthorized"},{status:401});
  const row=await prisma.setting.findUnique({where:{key:"google_ads_config"}});const config=row?JSON.parse(row.value):{};
  if (!config.clientId || !config.clientSecretEnc || !secret()) return NextResponse.json({error:"احفظ Client ID وClient Secret في إعدادات Google Ads أولًا."},{status:400});
  const state = crypto.randomBytes(24).toString("base64url");
  const sig = crypto.createHmac("sha256", secret()!).update(state).digest("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", `${req.nextUrl.origin}/api/admin/google-ads/callback`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "https://www.googleapis.com/auth/adwords");
  url.searchParams.set("access_type", "offline"); url.searchParams.set("prompt", "consent"); url.searchParams.set("state", `${state}.${sig}`);
  return NextResponse.redirect(url);
}
