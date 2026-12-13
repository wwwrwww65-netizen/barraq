import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";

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
      marketers,
      auditLogs,
    ] = await Promise.all([
      prisma.user.count({ where: { role: "CUSTOMER" } }),
      prisma.order.count(),
      prisma.supportTicket.count(),
      prisma.marketerProfile.count(),
      prisma.commission.count(),
      prisma.withdrawalRequest.count(),
      prisma.lead.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
      prisma.order.findMany({ include: { user: { select: { fullName: true, email: true } }, items: true }, orderBy: { createdAt: "desc" }, take: 20 }),
      prisma.supportTicket.findMany({ include: { user: { select: { fullName: true, email: true } } }, orderBy: { createdAt: "desc" }, take: 20 }),
      prisma.marketerProfile.findMany({ include: { user: { select: { fullName: true, email: true, phone: true } }, referralCodes: true }, orderBy: { createdAt: "desc" }, take: 20 }),
      prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 25 }),
    ]);

    return NextResponse.json({
      kpis: {
        customers: customersCount,
        orders: ordersCount,
        tickets: ticketsCount,
        marketers: marketersCount,
        commissions: commissionsCount,
        withdrawals: withdrawalsCount,
      },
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
    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }
}
