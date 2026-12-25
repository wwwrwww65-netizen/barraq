import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { ensureAnalyticsSchema } from "@/lib/analytics";
import { getMarketerTiersConfig } from "@/lib/sub-affiliate";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [profile, tiersConfig] = await Promise.all([
    prisma.marketerProfile.findUnique({
      where: { userId: session.userId },
      include: {
        referredByMarketer: {
          select: {
            id: true,
            user: { select: { fullName: true } },
          },
        },
        referredMarketers: {
          orderBy: { createdAt: "desc" },
          include: {
            user: { select: { fullName: true } },
            _count: {
              select: {
                conversions: { where: { status: "CONFIRMED" } },
              },
            },
          },
        },
        referralCodes: {
          include: {
            visits: { orderBy: { createdAt: "desc" }, take: 50 },
            _count: { select: { visits: true } },
          },
        },
        attributions: { orderBy: { createdAt: "desc" }, take: 50 },
        conversions: { orderBy: { createdAt: "desc" }, take: 50 },
        commissions: { orderBy: { createdAt: "desc" }, take: 100 },
        _count: {
          select: {
            attributions: true,
            conversions: true,
            commissions: true,
            withdrawalRequests: true,
          },
        },
      },
    }),
    getMarketerTiersConfig(),
  ]);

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
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");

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

  // Aggregate Tier-2 team commissions per sub-marketer (all non-reversed/rejected)
  const teamCommissionsAll = await prisma.commission.findMany({
    where: {
      marketerId: profile.id,
      commissionType: "SUB_AFFILIATE",
      status: { notIn: ["REJECTED", "REVERSED"] },
    },
    select: {
      amount: true,
      ruleSnapshotJson: true,
    },
  });

  const earningsBySubId = new Map<string, number>();
  let totalTeamEarningsSar = 0;
  for (const tc of teamCommissionsAll) {
    const amt = Number(tc.amount || 0);
    totalTeamEarningsSar += amt;
    try {
      const snap = JSON.parse(tc.ruleSnapshotJson || "{}");
      if (typeof snap.sourceMarketerId === "string" && snap.sourceMarketerId) {
        earningsBySubId.set(
          snap.sourceMarketerId,
          Number(((earningsBySubId.get(snap.sourceMarketerId) || 0) + amt).toFixed(2))
        );
      }
    } catch {
      // ignore snapshot parse error
    }
  }
  totalTeamEarningsSar = Number(totalTeamEarningsSar.toFixed(2));

  const subCfg = tiersConfig.subAffiliate;
  let activeCount = 0;
  let qualifiedCount = 0;

  const teamMembers = profile.referredMarketers.map((sub) => {
    const confirmedConversions = sub._count.conversions;
    const isActive = sub.status === "ACTIVE";
    if (isActive) activeCount++;
    const isQualified = isActive && (!subCfg.requireSubConversion || confirmedConversions > 0);
    if (isQualified) qualifiedCount++;

    return {
      id: sub.id,
      fullName: sub.user.fullName,
      status: sub.status,
      confirmedConversions,
      teamEarningsFromMember: earningsBySubId.get(sub.id) || 0,
      isQualified,
      joinedAt: sub.createdAt.toISOString(),
    };
  });

  const isUnlocked = subCfg.enabled && qualifiedCount >= subCfg.minActiveMarketers;
  const remainingToUnlock = Math.max(0, subCfg.minActiveMarketers - qualifiedCount);

  return NextResponse.json({
    isMarketer: true,
    status: profile.status,
    referralCode: primaryCode?.code || null,
    referralLink: primaryCode ? `${siteUrl}/ref/${primaryCode.code}` : null,
    teamInviteLink: primaryCode ? `${siteUrl}/ref/${primaryCode.code}?to=marketer` : null,
    isLinkActive: primaryCode?.isActive ?? false,
    sponsorName: profile.referredByMarketer?.user?.fullName || null,
    stats: {
      visits: visitsCount,
      downloads,
      uniqueVisitors,
      attributions: profile._count.attributions,
      conversions: profile._count.conversions,
      commissions: profile._count.commissions,
      withdrawals: profile._count.withdrawalRequests,
      teamMembers: teamMembers.length,
      qualifiedTeamMembers: qualifiedCount,
      teamEarnings: totalTeamEarningsSar,
    },
    team: {
      config: subCfg,
      totalInvited: teamMembers.length,
      activeCount,
      qualifiedCount,
      remainingToUnlock,
      isUnlocked,
      totalTeamEarningsSar,
      teamCommissionsCount: teamCommissionsAll.length,
      inviteLink: primaryCode ? `${siteUrl}/ref/${primaryCode.code}?to=marketer` : null,
      members: teamMembers,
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
        let sourceMarketerName: string | null = null;
        try {
          const snap = JSON.parse(cm.ruleSnapshotJson || "{}");
          isRenewal = Boolean(snap.isRenewal);
          restaurantName = typeof snap.restaurantName === "string" ? snap.restaurantName : null;
          sourceMarketerName = typeof snap.sourceMarketerName === "string" ? snap.sourceMarketerName : null;
        } catch {
          // ignore snapshot parse error
        }
        return {
          id: cm.id,
          amount: String(cm.amount),
          currency: cm.currency,
          status: cm.status,
          commissionType: cm.commissionType || "DIRECT",
          reason: cm.statusReason || "",
          isRenewal,
          restaurantName,
          sourceMarketerName,
          createdAt: cm.createdAt.toISOString(),
        };
      }),
    },
  });
}
