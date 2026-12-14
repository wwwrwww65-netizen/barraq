import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { ensureAnalyticsSchema } from "@/lib/analytics";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const profile = await prisma.marketerProfile.findUnique({
    where: { userId: session.userId },
    include: {
      referralCodes: {
        include: {
          visits: { orderBy: { createdAt: "desc" }, take: 50 },
          _count: { select: { visits: true } },
        },
      },
      attributions: { orderBy: { createdAt: "desc" }, take: 50 },
      conversions: { orderBy: { createdAt: "desc" }, take: 50 },
      commissions: { orderBy: { createdAt: "desc" }, take: 50 },
      _count: {
        select: {
          attributions: true,
          conversions: true,
          commissions: true,
          withdrawalRequests: true,
        },
      },
    },
  });

  if (!profile) {
    return NextResponse.json({ isMarketer: false });
  }

  const primaryCode = profile.referralCodes[0];
  const visitsList = profile.referralCodes.flatMap((c) =>
    c.visits.map((v) => ({
      id: v.id,
      code: c.code,
      landingPath: v.landingPath,
      visitorHash: v.visitorHash,
      createdAt: v.createdAt.toISOString(),
    }))
  );
  const visitsCount = profile.referralCodes.reduce((sum, c) => sum + c._count.visits, 0);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

  // Downloads & unique visitors brought by this marketer (from analytics tables)
  let downloads = 0;
  let uniqueVisitors = 0;
  try {
    await ensureAnalyticsSchema();
    const codes = profile.referralCodes.map((c) => c.code);
    if (codes.length) {
      const ph = codes.map(() => "?").join(",");
      const d = await prisma.$queryRawUnsafe<Array<{ n: number | bigint }>>(
        `SELECT COUNT(*) as n FROM "SiteConversionEvent" WHERE "eventType"='APP_DOWNLOAD' AND "referralCode" IN (${ph})`,
        ...codes
      );
      const u = await prisma.$queryRawUnsafe<Array<{ n: number | bigint }>>(
        `SELECT COUNT(DISTINCT "visitorId") as n FROM "SiteAnalyticsEvent" WHERE "referralCode" IN (${ph})`,
        ...codes
      );
      downloads = Number(d[0]?.n || 0);
      uniqueVisitors = Number(u[0]?.n || 0);
    }
  } catch {
    // analytics optional
  }

  return NextResponse.json({
    isMarketer: true,
    status: profile.status,
    referralCode: primaryCode?.code || null,
    referralLink: primaryCode ? `${siteUrl.replace(/\/$/, "")}/ref/${primaryCode.code}` : null,
    isLinkActive: primaryCode?.isActive ?? false,
    stats: {
      visits: visitsCount,
      downloads,
      uniqueVisitors,
      attributions: profile._count.attributions,
      conversions: profile._count.conversions,
      commissions: profile._count.commissions,
      withdrawals: profile._count.withdrawalRequests,
    },
    details: {
      visits: visitsList,
      attributions: profile.attributions.map((a) => ({
        id: a.id,
        policy: a.policy,
        expiresAt: a.expiresAt.toISOString(),
        createdAt: a.createdAt.toISOString(),
      })),
      conversions: profile.conversions.map((c) => ({
        id: c.id,
        externalRef: c.externalRef || c.id.slice(0, 8),
        amount: String(c.amount),
        currency: c.currency,
        status: c.status,
        note: c.verificationNote || "",
        createdAt: c.createdAt.toISOString(),
      })),
      commissions: profile.commissions.map((cm) => {
        let isRenewal = false;
        let restaurantName: string | null = null;
        try {
          const snap = JSON.parse(cm.ruleSnapshotJson || "{}");
          isRenewal = Boolean(snap.isRenewal);
          restaurantName = typeof snap.restaurantName === "string" ? snap.restaurantName : null;
        } catch {
          // ignore snapshot parse error
        }
        return {
          id: cm.id,
          amount: String(cm.amount),
          currency: cm.currency,
          status: cm.status,
          reason: cm.statusReason || "",
          isRenewal,
          restaurantName,
          createdAt: cm.createdAt.toISOString(),
        };
      }),
    },
  });
}
