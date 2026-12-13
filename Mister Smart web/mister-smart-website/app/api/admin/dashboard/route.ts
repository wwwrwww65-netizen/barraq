import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { checkExistingPlatformHealth } from "@/server/integrations/platform-adapter";

export async function GET() {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const [customers, orders, tickets, marketers, commissions, withdrawals, platformHealth] =
    await Promise.all([
      prisma.user.count({ where: { role: "CUSTOMER" } }),
      prisma.order.count(),
      prisma.supportTicket.count(),
      prisma.marketerProfile.count(),
      prisma.commission.count(),
      prisma.withdrawalRequest.count(),
      checkExistingPlatformHealth(),
    ]);

  return NextResponse.json({
    kpis: { customers, orders, tickets, marketers, commissions, withdrawals },
    platformHealth,
  });
}
