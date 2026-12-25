import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { getMarketerTiersConfig, wouldCreateSponsorCycle } from "@/lib/sub-affiliate";

export async function GET() {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const [
      customersCount,
      ordersCount,
      ticketsCount,
      marketersCount,
      commissionsCount,
      withdrawalsCount,
      leads,
      orders,
      tickets,
      rawMarketers,
      subCommissions,
      tiersConfig,
      auditLogs,
    ] = await Promise.all([
      prisma.user.count({ where: { role: "CUSTOMER" } }),
      prisma.order.count(),
      prisma.supportTicket.count(),
      prisma.marketerProfile.count(),
      prisma.commission.count(),
      prisma.withdrawalRequest.count(),
      prisma.lead.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
      prisma.order.findMany({
        include: { user: { select: { fullName: true, email: true } }, items: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.supportTicket.findMany({
        include: { user: { select: { fullName: true, email: true } } },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.marketerProfile.findMany({
        include: {
          user: { select: { fullName: true, email: true, phone: true } },
          referralCodes: true,
          referredByMarketer: {
            select: {
              id: true,
              user: { select: { fullName: true } },
            },
          },
          referredMarketers: {
            select: {
              id: true,
              status: true,
              _count: {
                select: {
                  conversions: { where: { status: "CONFIRMED" } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.commission.findMany({
        where: {
          commissionType: "SUB_AFFILIATE",
          status: { notIn: ["REJECTED", "REVERSED"] },
        },
        select: { marketerId: true, amount: true },
      }),
      getMarketerTiersConfig(),
      prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 25 }),
    ]);

    const teamEarningsMap = new Map<string, number>();
    for (const sc of subCommissions) {
      teamEarningsMap.set(
        sc.marketerId,
        Number(((teamEarningsMap.get(sc.marketerId) || 0) + Number(sc.amount || 0)).toFixed(2))
      );
    }

    const subCfg = tiersConfig.subAffiliate;
    const marketers = rawMarketers.map((m) => {
      let activeTeamCount = 0;
      let qualifiedTeamCount = 0;
      for (const sub of m.referredMarketers) {
        if (sub.status === "ACTIVE") {
          activeTeamCount++;
          if (!subCfg.requireSubConversion || sub._count.conversions > 0) {
            qualifiedTeamCount++;
          }
        }
      }
      return {
        id: m.id,
        status: m.status,
        city: m.city,
        user: m.user,
        referralCodes: m.referralCodes,
        referredByMarketerId: m.referredByMarketerId,
        sponsorName: m.referredByMarketer?.user?.fullName || null,
        totalTeamCount: m.referredMarketers.length,
        activeTeamCount,
        qualifiedTeamCount,
        isTeamLeaderUnlocked: subCfg.enabled && qualifiedTeamCount >= subCfg.minActiveMarketers,
        teamEarningsSar: teamEarningsMap.get(m.id) || 0,
      };
    });

    return NextResponse.json({
      kpis: {
        customers: customersCount,
        orders: ordersCount,
        tickets: ticketsCount,
        marketers: marketersCount,
        commissions: commissionsCount,
        withdrawals: withdrawalsCount,
      },
      subAffiliateConfig: subCfg,
      leads,
      orders,
      tickets,
      marketers,
      auditLogs,
    });
  } catch {
    return NextResponse.json({
      kpis: { customers: 0, orders: 0, tickets: 0, marketers: 0, commissions: 0, withdrawals: 0 },
      leads: [],
      orders: [],
      tickets: [],
      marketers: [],
      auditLogs: [],
    });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    if (body?.entity === "marketer" && body?.id && body?.status) {
      await prisma.marketerProfile.update({
        where: { id: body.id },
        data: { status: body.status, reviewedBy: session.fullName },
      });
      if (body.status === "ACTIVE") {
        await prisma.referralCode.updateMany({
          where: { marketerId: body.id },
          data: { isActive: true },
        });
      } else if (body.status === "REJECTED" || body.status === "SUSPENDED") {
        await prisma.referralCode.updateMany({
          where: { marketerId: body.id },
          data: { isActive: false },
        });
      }
      await prisma.auditLog.create({
        data: {
          action: `MARKETER_${body.status}`,
          entityType: "MarketerProfile",
          entityId: body.id,
          details: `Updated by ${session.fullName}`,
        },
      });
      return NextResponse.json({ ok: true });
    }

    if (body?.entity === "marketer_sponsor" && body?.id) {
      const targetId = String(body.id);
      const sponsorIdRaw = body.referredByMarketerId ? String(body.referredByMarketerId).trim() : null;

      if (sponsorIdRaw) {
        const hasCycle = await wouldCreateSponsorCycle(targetId, sponsorIdRaw);
        if (hasCycle) {
          return NextResponse.json(
            { error: "لا يمكن ربط المسوق بنفسه أو بمسوق يندرج ضمن فريقه (تجنباً للحلقة الدائرية)." },
            { status: 400 }
          );
        }
        const sponsorExists = await prisma.marketerProfile.findUnique({
          where: { id: sponsorIdRaw },
          select: { id: true, user: { select: { fullName: true } } },
        });
        if (!sponsorExists) {
          return NextResponse.json({ error: "المسوق الداعي المحدد غير موجود." }, { status: 404 });
        }

        await prisma.marketerProfile.update({
          where: { id: targetId },
          data: { referredByMarketerId: sponsorExists.id },
        });
        await prisma.auditLog.create({
          data: {
            action: "MARKETER_SPONSOR_UPDATED",
            entityType: "MarketerProfile",
            entityId: targetId,
            details: `Sponsor set to ${sponsorExists.user.fullName} by ${session.fullName}`,
          },
        });
      } else {
        await prisma.marketerProfile.update({
          where: { id: targetId },
          data: { referredByMarketerId: null },
        });
        await prisma.auditLog.create({
          data: {
            action: "MARKETER_SPONSOR_CLEARED",
            entityType: "MarketerProfile",
            entityId: targetId,
            details: `Sponsor cleared by ${session.fullName}`,
          },
        });
      }

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }
}
