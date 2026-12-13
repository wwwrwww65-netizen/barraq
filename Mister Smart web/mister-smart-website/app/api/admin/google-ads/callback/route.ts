import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { seal, unseal } from "@/lib/google-ads/credentials";

export async function GET(req: NextRequest) {
  const locale = "ar"; const session=await getSession();
  if(!session||!isAdminRole(session.role)) return NextResponse.redirect(new URL(`/${locale}/admin?ads_error=unauthorized`,req.url));
  const state=String(req.nextUrl.searchParams.get("state")||""); const [nonce,sig]=state.split("."); const key=process.env.SESSION_SECRET||process.env.AUTH_SECRET;
  if(!key||!nonce||!sig||!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(crypto.createHmac("sha256",key).update(nonce).digest("base64url")))) return NextResponse.redirect(new URL(`/${locale}/admin?ads_error=state`,req.url));
  const code=req.nextUrl.searchParams.get("code"); if(!code) return NextResponse.redirect(new URL(`/${locale}/admin?ads_error=oauth`,req.url));
  try {
    const setting=await prisma.setting.findUnique({where:{key:"google_ads_config"}}); const config=setting?JSON.parse(setting.value):{}; const clientId=config.clientId||"", clientSecret=unseal(config.clientSecretEnc||"");
    const result=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:clientId,client_secret:clientSecret,redirect_uri:`${req.nextUrl.origin}/api/admin/google-ads/callback`,grant_type:"authorization_code"})});
    const tokens=await result.json(); if(!result.ok||!tokens.refresh_token) throw new Error(tokens.error_description||"No refresh token returned; revoke app access and reconnect with consent.");
    await prisma.setting.upsert({where:{key:"google_ads_config"},update:{value:JSON.stringify({...config,clientId,refreshTokenEnc:seal(tokens.refresh_token)})},create:{key:"google_ads_config",value:JSON.stringify({clientId,refreshTokenEnc:seal(tokens.refresh_token)})}});
    return NextResponse.redirect(new URL(`/${locale}/admin?ads_connected=1`,req.url));
  } catch(error) { console.error("Google Ads OAuth callback",error);return NextResponse.redirect(new URL(`/${locale}/admin?ads_error=token`,req.url)); }
}
