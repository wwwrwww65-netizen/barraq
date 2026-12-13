import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import {
  classifyReferrerHost,
  ensureAnalyticsSchema,
  getAnalyticsSettings,
  hashVisitorFingerprint,
  parseUserAgent,
} from "@/lib/analytics";

function sanitizeText(val: unknown, maxLen = 240): string {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
}

function clampInt(val: unknown, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

const ALLOWED_CONVERSION_TYPES = new Set([
  "APP_DOWNLOAD",
  "WHATSAPP_CLICK",
  "PHONE_CLICK",
  "EMAIL_CLICK",
  "PLAN_SELECT",
  "CHECKOUT_SUBMIT",
  "CONTACT_SUBMIT",
  "MARKETER_GOOGLE_CLICK",
]);

export async function POST(req: NextRequest) {
  try {
    await ensureAnalyticsSchema();
    const settings = await getAnalyticsSettings();
    if (!settings.enabled) {
      return NextResponse.json({ ok: true, skipped: "disabled" });
    }

    if (settings.excludeAdmins) {
      const session = await getSession();
      if (session && isAdminRole(session.role)) {
        return NextResponse.json({ ok: true, skipped: "admin" });
      }
    }

    const body = (await req.json()) as Record<string, unknown>;
    const mode =
      body.mode === "update" ? "update" : body.mode === "conversion" ? "conversion" : "pageview";

    const uaRaw = req.headers.get("user-agent") || "";
    const { deviceType, browser, os, isBot } = parseUserAgent(uaRaw);

    if (settings.excludeBots && isBot) {
      return NextResponse.json({ ok: true, skipped: "bot" });
    }

    const nowIso = new Date().toISOString();

    // 1. Fast heartbeat / engagement update on an existing pageview event
    if (mode === "update") {
      const eventId = sanitizeText(body.eventId, 64);
      if (!eventId) return NextResponse.json({ ok: false }, { status: 400 });

      const durationSec = clampInt(body.durationSec, 0, 86400);
      const maxScrollPct = settings.trackScrollAndClicks ? clampInt(body.maxScrollPct, 0, 100) : 0;
      const clickCount = settings.trackScrollAndClicks ? clampInt(body.clickCount, 0, 5000) : 0;
      const lastAction = settings.trackScrollAndClicks ? sanitizeText(body.lastAction, 120) : "";

      await prisma.$executeRawUnsafe(
        `UPDATE "SiteAnalyticsEvent"
         SET "durationSec" = CASE WHEN ? > "durationSec" THEN ? ELSE "durationSec" END,
             "maxScrollPct" = CASE WHEN ? > "maxScrollPct" THEN ? ELSE "maxScrollPct" END,
             "clickCount" = CASE WHEN ? > "clickCount" THEN ? ELSE "clickCount" END,
             "lastAction" = CASE WHEN ? != '' THEN ? ELSE "lastAction" END,
             "lastSeenAt" = ?
         WHERE "id" = ?`,
        durationSec,
        durationSec,
        maxScrollPct,
        maxScrollPct,
        clickCount,
        clickCount,
        lastAction,
        lastAction,
        nowIso,
        eventId
      );

      return NextResponse.json({ ok: true });
    }

    // Shared visitor / country / referral extraction for both pageviews and conversions
    const ip =
      (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
      req.headers.get("x-real-ip") ||
      "local";

    const clientVid = sanitizeText(body.visitorId, 48);
    const visitorId =
      clientVid && /^[a-zA-Z0-9_-]{8,48}$/.test(clientVid)
        ? clientVid
        : hashVisitorFingerprint(ip, uaRaw);

    const clientSid = sanitizeText(body.sessionId, 48);
    const sessionId =
      clientSid && /^[a-zA-Z0-9_-]{8,48}$/.test(clientSid)
        ? clientSid
        : `${visitorId}-${nowIso.slice(0, 13)}`;

    // Automatically read httpOnly `ms_ref` cookie so EVERY pageview, download & action
    // by a referred visitor is automatically linked to the marketer!
    const cookieRefCode = sanitizeText(req.cookies.get("ms_ref")?.value, 60);
    const bodyRefCode = sanitizeText(body.referralCode, 60);
    const referralCode = bodyRefCode || cookieRefCode;

    const referrer = sanitizeText(body.referrer, 360);
    const ownHost = req.headers.get("host") || "";
    const referrerHost = classifyReferrerHost(referrer, ownHost);

    const headerCountry =
      sanitizeText(req.headers.get("x-vercel-ip-country"), 8) ||
      sanitizeText(req.headers.get("cf-ipcountry"), 8);
    const tzCountry = sanitizeText(body.countryHint, 32);
    const country = headerCountry || tzCountry || "LOCAL";

    const rawHeaderCity =
      req.headers.get("x-vercel-ip-city") ||
      req.headers.get("cf-ipcity") ||
      "";
    let decodedHeaderCity = "";
    if (rawHeaderCity) {
      try {
        decodedHeaderCity = decodeURIComponent(rawHeaderCity);
      } catch {
        decodedHeaderCity = rawHeaderCity;
      }
    }
    const city = sanitizeText(decodedHeaderCity, 64) || sanitizeText(body.cityHint, 64) || "";

    const locale = body.locale === "en" ? "en" : "ar";
    const utmSource = sanitizeText(body.utmSource, 80);
    const utmMedium = sanitizeText(body.utmMedium, 80);
    const utmCampaign = sanitizeText(body.utmCampaign, 100);
    const rawPath = sanitizeText(body.path, 220) || "/";

    // 2. Commercial / Conversion Event (App Download, WhatsApp Click, Plan Click, Checkout, etc.)
    if (mode === "conversion") {
      const eventType = sanitizeText(body.eventType, 40);
      if (!ALLOWED_CONVERSION_TYPES.has(eventType)) {
        return NextResponse.json({ ok: false }, { status: 400 });
      }
      const targetLabel = sanitizeText(body.targetLabel, 180);
      const targetMeta = sanitizeText(body.targetMeta, 240);
      const cid = crypto.randomUUID();

      await prisma.$executeRawUnsafe(
        `INSERT INTO "SiteConversionEvent" (
          "id", "eventType", "visitorId", "sessionId", "path", "locale",
          "referralCode", "referrerHost", "utmSource", "utmCampaign",
          "deviceType", "browser", "os", "country", "city", "targetLabel", "targetMeta", "createdAt"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        cid,
        eventType,
        visitorId,
        sessionId,
        rawPath,
        locale,
        referralCode,
        referrerHost,
        utmSource,
        utmCampaign,
        deviceType,
        browser,
        os,
        country,
        city,
        targetLabel,
        targetMeta,
        nowIso
      );

      return NextResponse.json({ ok: true, conversionId: cid });
    }

    // 3. New Pageview Record
    if (rawPath.startsWith("/api/") || rawPath.includes("/admin")) {
      return NextResponse.json({ ok: true, skipped: "admin-path" });
    }

    const fullPath = sanitizeText(body.fullPath, 360) || rawPath;
    const pageTitle = sanitizeText(body.pageTitle, 180);
    const screenRes = sanitizeText(body.screenRes, 32);
    const language = sanitizeText(body.language, 24);
    const isNewVisitor = body.isNewVisitor ? 1 : 0;
    const isEntry = body.isEntry ? 1 : 0;
    const id = crypto.randomUUID();

    await prisma.$executeRawUnsafe(
      `INSERT INTO "SiteAnalyticsEvent" (
        "id", "visitorId", "sessionId", "path", "fullPath", "pageTitle", "locale",
        "referrer", "referrerHost", "utmSource", "utmMedium", "utmCampaign", "referralCode",
        "deviceType", "browser", "os", "country", "city", "screenRes", "language",
        "isNewVisitor", "isEntry", "isBot", "durationSec", "maxScrollPct", "clickCount", "lastAction",
        "createdAt", "lastSeenAt"
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, '', ?, ?)`,
      id,
      visitorId,
      sessionId,
      rawPath,
      fullPath,
      pageTitle,
      locale,
      referrer,
      referrerHost,
      utmSource,
      utmMedium,
      utmCampaign,
      referralCode,
      deviceType,
      browser,
      os,
      country,
      city,
      screenRes,
      language,
      isNewVisitor,
      isEntry,
      isBot ? 1 : 0,
      nowIso,
      nowIso
    );

    // Auto-prune old records occasionally if retentionDays > 0
    if (settings.retentionDays > 0 && Math.random() < 0.03) {
      const cutoff = new Date(Date.now() - settings.retentionDays * 86400 * 1000).toISOString();
      await prisma.$executeRawUnsafe(
        `DELETE FROM "SiteAnalyticsEvent" WHERE "createdAt" < ?`,
        cutoff
      );
      await prisma.$executeRawUnsafe(
        `DELETE FROM "SiteConversionEvent" WHERE "createdAt" < ?`,
        cutoff
      );
    }

    // If visitor entered any page directly with `?ref=CODE`, also set `ms_ref` cookie + record ReferralVisit!
    const res = NextResponse.json({ ok: true, eventId: id });
    if (bodyRefCode && bodyRefCode !== cookieRefCode) {
      try {
        const refRecord = await prisma.referralCode.findUnique({
          where: { code: bodyRefCode },
          include: { marketer: true },
        });
        if (refRecord && refRecord.isActive && refRecord.marketer.status === "ACTIVE") {
          const vHash = hashVisitorFingerprint(ip, uaRaw);
          await prisma.referralVisit.create({
            data: {
              referralCodeId: refRecord.id,
              visitorHash: vHash,
              landingPath: rawPath,
            },
          });
          await prisma.referralAttribution.create({
            data: {
              marketerId: refRecord.marketerId,
              visitorHash: vHash,
              policy: "LAST_TOUCH",
              expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
            },
          });
          res.cookies.set("ms_ref", refRecord.code, {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            path: "/",
            maxAge: 30 * 86400,
          });
        }
      } catch {
        // ignore
      }
    }

    return res;
  } catch {
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
