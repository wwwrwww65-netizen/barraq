import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import {
  ANALYTICS_SETTINGS_KEY,
  DEFAULT_ANALYTICS_SETTINGS,
  ensureAnalyticsSchema,
  getAnalyticsSettings,
  type AnalyticsSettings,
} from "@/lib/analytics";

interface RawAnalyticsRow {
  id: string;
  visitorId: string;
  sessionId: string;
  path: string;
  fullPath: string;
  pageTitle: string;
  locale: string;
  referrer: string;
  referrerHost: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  referralCode: string;
  deviceType: string;
  browser: string;
  os: string;
  country: string;
  city: string;
  screenRes: string;
  language: string;
  isNewVisitor: number;
  isEntry: number;
  isBot: number;
  durationSec: number;
  maxScrollPct: number;
  clickCount: number;
  lastAction: string;
  createdAt: string;
  lastSeenAt: string;
}

interface RawConversionRow {
  id: string;
  eventType: string;
  visitorId: string;
  sessionId: string;
  path: string;
  locale: string;
  referralCode: string;
  referrerHost: string;
  utmSource: string;
  utmCampaign: string;
  deviceType: string;
  browser: string;
  os: string;
  country: string;
  city: string;
  targetLabel: string;
  targetMeta: string;
  createdAt: string;
}

function getStartDateForRange(range: string): string {
  const now = new Date();
  if (range === "today") {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return start.toISOString();
  }
  if (range === "24h") {
    return new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
  }
  if (range === "7d") {
    return new Date(now.getTime() - 7 * 86400 * 1000).toISOString();
  }
  if (range === "30d") {
    return new Date(now.getTime() - 30 * 86400 * 1000).toISOString();
  }
  if (range === "90d") {
    return new Date(now.getTime() - 90 * 86400 * 1000).toISOString();
  }
  return "1970-01-01T00:00:00.000Z";
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await ensureAnalyticsSchema();
  const settings = await getAnalyticsSettings();

  const url = req.nextUrl;
  const range = url.searchParams.get("range") || "7d";
  const deviceFilter = url.searchParams.get("device") || "all";
  const pageFilter = (url.searchParams.get("page") || "").trim();
  const sourceFilter = (url.searchParams.get("source") || "").trim();
  const marketerFilter = (url.searchParams.get("marketer") || "").trim();
  const searchQuery = (url.searchParams.get("q") || "").trim().toLowerCase();

  const startIso = getStartDateForRange(range);
  const startDateObj = new Date(startIso);
  const liveCutoffIso = new Date(Date.now() - 3 * 60 * 1000).toISOString();

  const [rows, liveRows, conversionRows, marketerProfiles, leadsInRange] = await Promise.all([
    prisma.$queryRawUnsafe<RawAnalyticsRow[]>(
      `SELECT * FROM "SiteAnalyticsEvent" WHERE "createdAt" >= ? ORDER BY "createdAt" DESC LIMIT 12000`,
      startIso
    ),
    prisma.$queryRawUnsafe<RawAnalyticsRow[]>(
      `SELECT * FROM "SiteAnalyticsEvent" WHERE "lastSeenAt" >= ? ORDER BY "lastSeenAt" DESC LIMIT 250`,
      liveCutoffIso
    ),
    prisma.$queryRawUnsafe<RawConversionRow[]>(
      `SELECT * FROM "SiteConversionEvent" WHERE "createdAt" >= ? ORDER BY "createdAt" DESC LIMIT 6000`,
      startIso
    ),
    prisma.marketerProfile
      .findMany({
        include: {
          user: { select: { fullName: true, email: true, phone: true } },
          referralCodes: {
            include: {
              _count: { select: { visits: true } },
            },
          },
          _count: {
            select: { attributions: true, conversions: true, commissions: true },
          },
        },
        orderBy: { createdAt: "desc" },
      })
      .catch(() => []),
    prisma.lead
      .findMany({
        where: { createdAt: { gte: startDateObj } },
        orderBy: { createdAt: "desc" },
        take: 500,
      })
      .catch(() => []),
  ]);

  // Build ReferralCode -> Marketer lookup map (code -> full marketer identity)
  const codeToMarketer = new Map<
    string,
    {
      marketerId: string;
      marketerName: string;
      marketerEmail: string;
      marketerPhone: string;
      status: string;
      code: string;
    }
  >();

  for (const mp of marketerProfiles) {
    for (const rc of mp.referralCodes) {
      codeToMarketer.set(rc.code, {
        marketerId: mp.id,
        marketerName: mp.user.fullName,
        marketerEmail: mp.user.email,
        marketerPhone: mp.user.phone || "",
        status: mp.status,
        code: rc.code,
      });
    }
  }

  const resolveMarketerName = (code?: string | null) => {
    if (!code) return "";
    return codeToMarketer.get(code)?.marketerName || "";
  };

  // Apply interactive user filters on Pageview Rows
  const filtered = rows.filter((r) => {
    if (settings.excludeBots && Number(r.isBot) === 1) return false;
    if (deviceFilter !== "all" && r.deviceType !== deviceFilter) return false;
    if (pageFilter && r.path !== pageFilter) return false;
    if (sourceFilter && r.referrerHost !== sourceFilter) return false;
    if (marketerFilter) {
      if (marketerFilter === "__REFERRED_ONLY__") {
        if (!r.referralCode) return false;
      } else if (r.referralCode !== marketerFilter) {
        return false;
      }
    }
    if (searchQuery) {
      const mName = resolveMarketerName(r.referralCode);
      const hay = `${r.path} ${r.fullPath} ${r.pageTitle} ${r.referrerHost} ${r.country} ${r.city || ""} ${r.browser} ${r.os} ${r.utmCampaign} ${r.utmSource} ${r.referralCode} ${mName} ${r.lastAction} ${r.visitorId}`.toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  });

  // Apply matching filters on Conversion Event Rows
  const filteredConversions = conversionRows.filter((c) => {
    if (deviceFilter !== "all" && c.deviceType !== deviceFilter) return false;
    if (pageFilter && c.path !== pageFilter) return false;
    if (sourceFilter && c.referrerHost !== sourceFilter) return false;
    if (marketerFilter) {
      if (marketerFilter === "__REFERRED_ONLY__") {
        if (!c.referralCode) return false;
      } else if (c.referralCode !== marketerFilter) {
        return false;
      }
    }
    if (searchQuery) {
      const mName = resolveMarketerName(c.referralCode);
      const hay = `${c.eventType} ${c.path} ${c.targetLabel} ${c.targetMeta} ${c.referralCode} ${mName} ${c.country} ${c.city || ""} ${c.browser} ${c.visitorId}`.toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  });

  // Live active visitors right now
  const liveByVisitor = new Map<string, RawAnalyticsRow>();
  for (const lr of liveRows) {
    if (settings.excludeBots && Number(lr.isBot) === 1) continue;
    if (!liveByVisitor.has(lr.visitorId)) {
      liveByVisitor.set(lr.visitorId, lr);
    }
  }
  const activeVisitorsNow = Array.from(liveByVisitor.values()).map((r) => ({
    visitorId: r.visitorId.slice(0, 8),
    path: r.path,
    fullPath: r.fullPath,
    pageTitle: r.pageTitle,
    referralCode: r.referralCode,
    marketerName: resolveMarketerName(r.referralCode),
    deviceType: r.deviceType,
    browser: r.browser,
    os: r.os,
    country: r.country,
    city: r.city || "",
    referrerHost: r.referrerHost,
    durationSec: Number(r.durationSec || 0),
    maxScrollPct: Number(r.maxScrollPct || 0),
    clickCount: Number(r.clickCount || 0),
    lastAction: r.lastAction,
    lastSeenAt: r.lastSeenAt,
  }));

  // Core KPIs & Session Grouping
  const uniqueVisitors = new Set<string>();
  const newVisitors = new Set<string>();
  const referredUniqueVisitors = new Set<string>();

  const sessionsMap = new Map<
    string,
    {
      sessionId: string;
      visitorId: string;
      pages: RawAnalyticsRow[];
      totalDuration: number;
    }
  >();

  let totalDuration = 0;
  let totalScroll = 0;
  let totalClicks = 0;

  for (let i = filtered.length - 1; i >= 0; i--) {
    const r = filtered[i];
    uniqueVisitors.add(r.visitorId);
    if (Number(r.isNewVisitor) === 1) newVisitors.add(r.visitorId);
    if (r.referralCode) referredUniqueVisitors.add(r.visitorId);

    const dur = Number(r.durationSec || 0);
    const scr = Number(r.maxScrollPct || 0);
    const clk = Number(r.clickCount || 0);
    totalDuration += dur;
    totalScroll += scr;
    totalClicks += clk;

    let sess = sessionsMap.get(r.sessionId);
    if (!sess) {
      sess = { sessionId: r.sessionId, visitorId: r.visitorId, pages: [], totalDuration: 0 };
      sessionsMap.set(r.sessionId, sess);
    }
    sess.pages.push(r);
    sess.totalDuration += dur;
  }

  const totalViews = filtered.length;
  const totalSessions = sessionsMap.size;
  let singlePageSessions = 0;

  const entryCounts = new Map<string, number>();
  const exitCounts = new Map<string, number>();

  for (const sess of sessionsMap.values()) {
    if (sess.pages.length === 1) singlePageSessions++;
    const first = sess.pages[0];
    const last = sess.pages[sess.pages.length - 1];
    if (first) entryCounts.set(first.path, (entryCounts.get(first.path) || 0) + 1);
    if (last) exitCounts.set(last.path, (exitCounts.get(last.path) || 0) + 1);
  }

  const bounceRate = totalSessions > 0 ? Math.round((singlePageSessions / totalSessions) * 100) : 0;
  const avgDurationSec = totalViews > 0 ? Math.round(totalDuration / totalViews) : 0;
  const avgScrollPct = totalViews > 0 ? Math.round(totalScroll / totalViews) : 0;
  const pagesPerSession = totalSessions > 0 ? Number((totalViews / totalSessions).toFixed(2)) : 0;

  // Conversion & Download Counters
  const downloadEvents = filteredConversions.filter((c) => c.eventType === "APP_DOWNLOAD");
  const uniqueDownloaders = new Set(downloadEvents.map((d) => d.visitorId)).size;
  const whatsappClicks = filteredConversions.filter((c) => c.eventType === "WHATSAPP_CLICK").length;
  const phoneClicks = filteredConversions.filter((c) => c.eventType === "PHONE_CLICK").length;
  const emailClicks = filteredConversions.filter((c) => c.eventType === "EMAIL_CLICK").length;
  const planSelects = filteredConversions.filter((c) => c.eventType === "PLAN_SELECT").length;
  const checkoutSubmits = filteredConversions.filter((c) => c.eventType === "CHECKOUT_SUBMIT").length;
  const contactSubmits = filteredConversions.filter((c) => c.eventType === "CONTACT_SUBMIT").length;

  // Also include DB leads/orders in range for complete funnel visibility
  const filteredLeads = leadsInRange.filter((l) => {
    if (!marketerFilter) return true;
    if (marketerFilter === "__REFERRED_ONLY__") return Boolean(l.referralCode);
    return l.referralCode === marketerFilter;
  });
  const orderLeadsCount = filteredLeads.filter((l) =>
    l.subject.includes("طلب اشتراك") || l.subject.includes("دفع إلكتروني")
  ).length;
  const totalOrdersSubmitted = Math.max(checkoutSubmits, orderLeadsCount);

  // Per-Page Breakdown (enriched with downloads & conversions originating from each page!)
  const pageDownloadsMap = new Map<string, number>();
  const pageWhatsAppMap = new Map<string, number>();
  for (const c of filteredConversions) {
    if (c.eventType === "APP_DOWNLOAD") {
      pageDownloadsMap.set(c.path, (pageDownloadsMap.get(c.path) || 0) + 1);
    } else if (c.eventType === "WHATSAPP_CLICK") {
      pageWhatsAppMap.set(c.path, (pageWhatsAppMap.get(c.path) || 0) + 1);
    }
  }

  const pageStatsMap = new Map<
    string,
    {
      path: string;
      views: number;
      visitors: Set<string>;
      referredVisitors: Set<string>;
      totalDuration: number;
      totalScroll: number;
      totalClicks: number;
      entries: number;
      exits: number;
    }
  >();

  for (const r of filtered) {
    let ps = pageStatsMap.get(r.path);
    if (!ps) {
      ps = {
        path: r.path,
        views: 0,
        visitors: new Set(),
        referredVisitors: new Set(),
        totalDuration: 0,
        totalScroll: 0,
        totalClicks: 0,
        entries: entryCounts.get(r.path) || 0,
        exits: exitCounts.get(r.path) || 0,
      };
      pageStatsMap.set(r.path, ps);
    }
    ps.views++;
    ps.visitors.add(r.visitorId);
    if (r.referralCode) ps.referredVisitors.add(r.visitorId);
    ps.totalDuration += Number(r.durationSec || 0);
    ps.totalScroll += Number(r.maxScrollPct || 0);
    ps.totalClicks += Number(r.clickCount || 0);
  }

  const topPages = Array.from(pageStatsMap.values())
    .map((p) => ({
      path: p.path,
      views: p.views,
      uniqueVisitors: p.visitors.size,
      referredVisitors: p.referredVisitors.size,
      downloads: pageDownloadsMap.get(p.path) || 0,
      whatsappClicks: pageWhatsAppMap.get(p.path) || 0,
      sharePct: totalViews > 0 ? Math.round((p.views / totalViews) * 100) : 0,
      avgDurationSec: p.views > 0 ? Math.round(p.totalDuration / p.views) : 0,
      avgScrollPct: p.views > 0 ? Math.round(p.totalScroll / p.views) : 0,
      clicks: p.totalClicks,
      entries: p.entries,
      exits: p.exits,
    }))
    .sort((a, b) => b.views - a.views);

  // Full Marketer & Affiliate Analytics Breakdown (with Marketer Full Name, Code, Visitors, Pages, Downloads, Orders!)
  const marketerAnalyticsMap = new Map<
    string,
    {
      code: string;
      marketerId: string;
      marketerName: string;
      marketerEmail: string;
      marketerPhone: string;
      status: string;
      linkClicksDb: number;
      pageviews: number;
      uniqueVisitors: Set<string>;
      downloads: number;
      whatsappClicks: number;
      planSelects: number;
      ordersSubmitted: number;
      confirmedConversionsDb: number;
      topPagesMap: Map<string, number>;
    }
  >();

  // Pre-seed all registered marketers so admin sees every marketer (even with 0 visits so far)
  for (const mp of marketerProfiles) {
    const primaryCode = mp.referralCodes[0]?.code || `NO-CODE-${mp.id.slice(0, 6)}`;
    const totalDbLinkVisits = mp.referralCodes.reduce((acc, rc) => acc + (rc._count?.visits || 0), 0);
    marketerAnalyticsMap.set(primaryCode, {
      code: primaryCode,
      marketerId: mp.id,
      marketerName: mp.user.fullName,
      marketerEmail: mp.user.email,
      marketerPhone: mp.user.phone || "",
      status: mp.status,
      linkClicksDb: totalDbLinkVisits,
      pageviews: 0,
      uniqueVisitors: new Set(),
      downloads: 0,
      whatsappClicks: 0,
      planSelects: 0,
      ordersSubmitted: 0,
      confirmedConversionsDb: mp._count?.conversions || 0,
      topPagesMap: new Map(),
    });
  }

  // Aggregate pageviews per referral code
  for (const r of filtered) {
    if (!r.referralCode) continue;
    let entry = marketerAnalyticsMap.get(r.referralCode);
    if (!entry) {
      const info = codeToMarketer.get(r.referralCode);
      entry = {
        code: r.referralCode,
        marketerId: info?.marketerId || "",
        marketerName: info?.marketerName || `كود إحالة (${r.referralCode})`,
        marketerEmail: info?.marketerEmail || "",
        marketerPhone: info?.marketerPhone || "",
        status: info?.status || "EXTERNAL",
        linkClicksDb: 0,
        pageviews: 0,
        uniqueVisitors: new Set(),
        downloads: 0,
        whatsappClicks: 0,
        planSelects: 0,
        ordersSubmitted: 0,
        confirmedConversionsDb: 0,
        topPagesMap: new Map(),
      };
      marketerAnalyticsMap.set(r.referralCode, entry);
    }
    entry.pageviews++;
    entry.uniqueVisitors.add(r.visitorId);
    entry.topPagesMap.set(r.path, (entry.topPagesMap.get(r.path) || 0) + 1);
  }

  // Aggregate downloads, WhatsApp clicks & plan clicks per referral code
  for (const c of filteredConversions) {
    if (!c.referralCode) continue;
    let entry = marketerAnalyticsMap.get(c.referralCode);
    if (!entry) {
      const info = codeToMarketer.get(c.referralCode);
      entry = {
        code: c.referralCode,
        marketerId: info?.marketerId || "",
        marketerName: info?.marketerName || `كود إحالة (${c.referralCode})`,
        marketerEmail: info?.marketerEmail || "",
        marketerPhone: info?.marketerPhone || "",
        status: info?.status || "EXTERNAL",
        linkClicksDb: 0,
        pageviews: 0,
        uniqueVisitors: new Set(),
        downloads: 0,
        whatsappClicks: 0,
        planSelects: 0,
        ordersSubmitted: 0,
        confirmedConversionsDb: 0,
        topPagesMap: new Map(),
      };
      marketerAnalyticsMap.set(c.referralCode, entry);
    }
    if (c.eventType === "APP_DOWNLOAD") entry.downloads++;
    else if (c.eventType === "WHATSAPP_CLICK") entry.whatsappClicks++;
    else if (c.eventType === "PLAN_SELECT") entry.planSelects++;
  }

  // Aggregate submitted leads/orders per referral code
  for (const l of filteredLeads) {
    if (!l.referralCode) continue;
    const entry = marketerAnalyticsMap.get(l.referralCode);
    if (entry) {
      entry.ordersSubmitted++;
    }
  }

  const marketerReferrals = Array.from(marketerAnalyticsMap.values())
    .map((m) => {
      const topVisitedPages = Array.from(m.topPagesMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([path, views]) => ({ path, views }));
      return {
        code: m.code,
        marketerId: m.marketerId,
        marketerName: m.marketerName,
        marketerEmail: m.marketerEmail,
        marketerPhone: m.marketerPhone,
        status: m.status,
        linkClicksDb: m.linkClicksDb,
        uniqueVisitors: m.uniqueVisitors.size,
        pageviews: m.pageviews,
        downloads: m.downloads,
        whatsappClicks: m.whatsappClicks,
        planSelects: m.planSelects,
        ordersSubmitted: m.ordersSubmitted,
        confirmedConversionsDb: m.confirmedConversionsDb,
        topVisitedPages,
      };
    })
    .sort((a, b) => b.uniqueVisitors - a.uniqueVisitors || b.linkClicksDb - a.linkClicksDb);

  // Breakdown helpers
  function buildBreakdown(getter: (r: RawAnalyticsRow) => string) {
    const counts = new Map<string, number>();
    for (const r of filtered) {
      const k = getter(r) || "Unknown";
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({
        name,
        count,
        pct: totalViews > 0 ? Math.round((count / totalViews) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }

  const sources = buildBreakdown((r) => {
    if (r.referralCode) {
      const mName = resolveMarketerName(r.referralCode);
      return mName ? `إحالة مسوق: ${mName}` : `رابط إحالة (${r.referralCode})`;
    }
    return r.referrerHost === "internal" ? "direct" : r.referrerHost || "direct";
  });
  const devices = buildBreakdown((r) => r.deviceType || "desktop");
  const browsers = buildBreakdown((r) => r.browser || "Other");
  const operatingSystems = buildBreakdown((r) => r.os || "Other");
  const countries = buildBreakdown((r) => r.country || "LOCAL");
  const cities = buildBreakdown((r) =>
    r.city ? `${r.city}${r.country && r.country !== "LOCAL" ? ` (${r.country})` : ""}` : ""
  ).filter((c) => c.name && c.name !== "Unknown");
  const languages = buildBreakdown((r) => r.locale || "ar");

  const campaigns = buildBreakdown((r) => {
    if (r.referralCode) {
      const mName = resolveMarketerName(r.referralCode);
      return mName ? `${mName} (${r.referralCode})` : `Ref: ${r.referralCode}`;
    }
    if (r.utmCampaign) return `${r.utmCampaign}${r.utmSource ? ` (${r.utmSource})` : ""}`;
    if (r.utmSource) return r.utmSource;
    return "";
  }).filter((c) => c.name && c.name !== "Unknown");

  // Plan popularity breakdown from PLAN_SELECT & CHECKOUT_SUBMIT
  const planInterestCounts = new Map<string, number>();
  for (const c of filteredConversions) {
    if (c.eventType === "PLAN_SELECT" || c.eventType === "CHECKOUT_SUBMIT") {
      const key = c.targetMeta || c.targetLabel || "Plan";
      planInterestCounts.set(key, (planInterestCounts.get(key) || 0) + 1);
    }
  }
  const popularPlans = Array.from(planInterestCounts.entries())
    .map(([plan, clicks]) => ({ plan, clicks }))
    .sort((a, b) => b.clicks - a.clicks);

  // Recent Download & Conversion Events Log (latest 80)
  const recentConversions = filteredConversions.slice(0, 80).map((c) => ({
    id: c.id,
    eventType: c.eventType,
    visitorId: c.visitorId.slice(0, 8),
    path: c.path,
    referralCode: c.referralCode,
    marketerName: resolveMarketerName(c.referralCode),
    deviceType: c.deviceType,
    browser: c.browser,
    os: c.os,
    country: c.country,
    city: c.city || "",
    targetLabel: c.targetLabel,
    targetMeta: c.targetMeta,
    createdAt: c.createdAt,
  }));

  // Time-series chart (hourly for today/24h, daily otherwise)
  const isHourly = range === "today" || range === "24h";
  const timelineMap = new Map<
    string,
    { label: string; views: number; visitors: Set<string>; downloads: number }
  >();

  for (let i = filtered.length - 1; i >= 0; i--) {
    const r = filtered[i];
    const key = isHourly ? `${r.createdAt.slice(0, 13)}:00` : r.createdAt.slice(0, 10);
    let slot = timelineMap.get(key);
    if (!slot) {
      const label = isHourly ? `${r.createdAt.slice(11, 13)}:00` : r.createdAt.slice(5, 10);
      slot = { label, views: 0, visitors: new Set(), downloads: 0 };
      timelineMap.set(key, slot);
    }
    slot.views++;
    slot.visitors.add(r.visitorId);
  }

  for (const d of downloadEvents) {
    const key = isHourly ? `${d.createdAt.slice(0, 13)}:00` : d.createdAt.slice(0, 10);
    const slot = timelineMap.get(key);
    if (slot) slot.downloads++;
  }

  const timeline = Array.from(timelineMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, v]) => ({
      label: v.label,
      views: v.views,
      visitors: v.visitors.size,
      downloads: v.downloads,
    }));

  // Recent visitor journeys & detailed log (latest 80 events)
  const sessionJourneys = new Map<string, string[]>();
  for (const [sid, s] of sessionsMap.entries()) {
    sessionJourneys.set(
      sid,
      s.pages.map((p) => p.path)
    );
  }

  // Track which visitors downloaded or clicked WhatsApp during their visit
  const visitorActionsSummary = new Map<string, Set<string>>();
  for (const c of filteredConversions) {
    let set = visitorActionsSummary.get(c.visitorId);
    if (!set) {
      set = new Set();
      visitorActionsSummary.set(c.visitorId, set);
    }
    set.add(c.eventType);
  }

  const recentVisits = filtered.slice(0, 80).map((r) => ({
    id: r.id,
    visitorId: r.visitorId.slice(0, 8),
    sessionId: r.sessionId.slice(0, 8),
    path: r.path,
    fullPath: r.fullPath,
    pageTitle: r.pageTitle,
    locale: r.locale,
    referrerHost: r.referrerHost === "internal" ? "direct" : r.referrerHost,
    referrer: r.referrer,
    utmSource: r.utmSource,
    utmCampaign: r.utmCampaign,
    referralCode: r.referralCode,
    marketerName: resolveMarketerName(r.referralCode),
    deviceType: r.deviceType,
    browser: r.browser,
    os: r.os,
    country: r.country,
    city: r.city || "",
    screenRes: r.screenRes,
    isNewVisitor: Number(r.isNewVisitor) === 1,
    durationSec: Number(r.durationSec || 0),
    maxScrollPct: Number(r.maxScrollPct || 0),
    clickCount: Number(r.clickCount || 0),
    lastAction: r.lastAction,
    conversionBadges: Array.from(visitorActionsSummary.get(r.visitorId) || []),
    createdAt: r.createdAt,
    lastSeenAt: r.lastSeenAt,
    journey: sessionJourneys.get(r.sessionId) || [r.path],
  }));

  const availablePages = Array.from(new Set(rows.map((r) => r.path))).sort();
  const availableSources = Array.from(
    new Set(rows.map((r) => (r.referrerHost === "internal" ? "direct" : r.referrerHost)))
  ).sort();
  const availableMarketers = marketerReferrals
    .filter((m) => m.code && !m.code.startsWith("NO-CODE-"))
    .map((m) => ({
      code: m.code,
      name: m.marketerName,
    }));

  // Conversion Funnel Summary
  const checkoutPageVisitors = new Set(
    filtered.filter((r) => r.path.endsWith("/checkout")).map((r) => r.visitorId)
  ).size;

  const funnel = {
    totalVisitors: uniqueVisitors.size,
    referredVisitors: referredUniqueVisitors.size,
    appDownloads: downloadEvents.length,
    uniqueDownloaders,
    whatsappClicks,
    phoneClicks,
    emailClicks,
    planSelects,
    checkoutVisitors: checkoutPageVisitors,
    ordersSubmitted: totalOrdersSubmitted,
    contactMessages: Math.max(
      contactSubmits,
      filteredLeads.filter((l) => !l.subject.includes("طلب اشتراك") && !l.subject.includes("دفع إلكتروني")).length
    ),
  };

  return NextResponse.json({
    settings,
    kpis: {
      liveNow: activeVisitorsNow.length,
      totalViews,
      uniqueVisitors: uniqueVisitors.size,
      newVisitors: newVisitors.size,
      returningVisitors: Math.max(0, uniqueVisitors.size - newVisitors.size),
      referredVisitors: referredUniqueVisitors.size,
      appDownloads: downloadEvents.length,
      uniqueDownloaders,
      whatsappClicks,
      ordersSubmitted: totalOrdersSubmitted,
      totalSessions,
      pagesPerSession,
      avgDurationSec,
      avgScrollPct,
      bounceRate,
      totalClicks,
    },
    funnel,
    popularPlans,
    marketerReferrals,
    recentConversions,
    activeVisitorsNow,
    timeline,
    topPages,
    sources,
    devices,
    browsers,
    operatingSystems,
    countries,
    cities,
    languages,
    campaigns,
    recentVisits,
    filterOptions: {
      pages: availablePages,
      sources: availableSources,
      marketers: availableMarketers,
    },
  });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Partial<AnalyticsSettings>;
    const updated: AnalyticsSettings = {
      enabled: Boolean(body.enabled ?? DEFAULT_ANALYTICS_SETTINGS.enabled),
      excludeAdmins: Boolean(body.excludeAdmins ?? DEFAULT_ANALYTICS_SETTINGS.excludeAdmins),
      excludeBots: Boolean(body.excludeBots ?? DEFAULT_ANALYTICS_SETTINGS.excludeBots),
      trackScrollAndClicks: Boolean(
        body.trackScrollAndClicks ?? DEFAULT_ANALYTICS_SETTINGS.trackScrollAndClicks
      ),
      retentionDays: [0, 30, 90, 180, 365].includes(Number(body.retentionDays))
        ? Number(body.retentionDays)
        : DEFAULT_ANALYTICS_SETTINGS.retentionDays,
    };

    await prisma.setting.upsert({
      where: { key: ANALYTICS_SETTINGS_KEY },
      update: { value: JSON.stringify(updated) },
      create: { key: ANALYTICS_SETTINGS_KEY, value: JSON.stringify(updated) },
    });

    await prisma.auditLog.create({
      data: {
        actorId: session.userId === "admin-owner" ? undefined : session.userId,
        action: "ANALYTICS_SETTINGS_UPDATED",
        entityType: "Setting",
        entityId: ANALYTICS_SETTINGS_KEY,
        details: `enabled=${updated.enabled}, retention=${updated.retentionDays}d by ${session.fullName}`,
      },
    });

    return NextResponse.json({ ok: true, settings: updated });
  } catch {
    return NextResponse.json({ error: "Failed to save analytics settings" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await ensureAnalyticsSchema();
    const scope = req.nextUrl.searchParams.get("scope") || "all";

    if (scope === "older_than_30d") {
      const cutoff = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
      await prisma.$executeRawUnsafe(
        `DELETE FROM "SiteAnalyticsEvent" WHERE "createdAt" < ?`,
        cutoff
      );
      await prisma.$executeRawUnsafe(
        `DELETE FROM "SiteConversionEvent" WHERE "createdAt" < ?`,
        cutoff
      );
    } else if (scope === "bots") {
      await prisma.$executeRawUnsafe(`DELETE FROM "SiteAnalyticsEvent" WHERE "isBot" = 1`);
    } else {
      await prisma.$executeRawUnsafe(`DELETE FROM "SiteAnalyticsEvent"`);
      await prisma.$executeRawUnsafe(`DELETE FROM "SiteConversionEvent"`);
    }

    await prisma.auditLog.create({
      data: {
        actorId: session.userId === "admin-owner" ? undefined : session.userId,
        action: "ANALYTICS_DATA_CLEARED",
        entityType: "SiteAnalyticsEvent",
        entityId: scope,
        details: `Scope=${scope} cleared by ${session.fullName}`,
      },
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Failed to clear analytics data" }, { status: 500 });
  }
}
