import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { withdrawalSchema } from "@/lib/validation/schemas";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const profile = await prisma.marketerProfile.findUnique({
    where: { userId: session.userId },
    include: {
      commissions: { where: { status: { in: ["APPROVED", "AVAILABLE"] } } },
      withdrawalRequests: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!profile) return NextResponse.json({ error: "Not a marketer" }, { status: 403 });

  const approvedTotal = profile.commissions.reduce((sum, c) => sum + Number(c.amount), 0);
  const reservedOrPaid = profile.withdrawalRequests
    .filter((w) => ["NEW", "IN_REVIEW", "APPROVED", "PROCESSING", "PAID"].includes(w.status))
    .reduce((sum, w) => sum + Number(w.amount), 0);

  const availableBalance = Math.max(0, Number((approvedTotal - reservedOrPaid).toFixed(2)));

  return NextResponse.json({
    availableBalance,
    currency: "USD",
    withdrawals: profile.withdrawalRequests.map((w) => ({
      id: w.id,
      amount: String(w.amount),
      currency: w.currency,
      paymentMethod: w.paymentMethod,
      status: w.status,
      reviewNote: w.reviewNote || "",
      createdAt: w.createdAt.toISOString(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = withdrawalSchema.safeParse({
    amount: Number(body?.amount),
    paymentMethod: body?.paymentMethod,
    paymentDetail: body?.paymentDetail,
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid withdrawal request" }, { status: 400 });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const profile = await tx.marketerProfile.findUnique({
        where: { userId: session.userId },
        include: {
          commissions: { where: { status: { in: ["APPROVED", "AVAILABLE"] } } },
          withdrawalRequests: true,
        },
      });

      if (!profile || profile.status !== "ACTIVE") {
        throw new Error("INACTIVE_MARKETER");
      }

      const approvedTotal = profile.commissions.reduce((sum, c) => sum + Number(c.amount), 0);
      const reservedOrPaid = profile.withdrawalRequests
        .filter((w) => ["NEW", "IN_REVIEW", "APPROVED", "PROCESSING", "PAID"].includes(w.status))
        .reduce((sum, w) => sum + Number(w.amount), 0);

      const available = Number((approvedTotal - reservedOrPaid).toFixed(2));
      if (parsed.data.amount > available) {
        throw new Error("INSUFFICIENT_BALANCE");
      }

      const created = await tx.withdrawalRequest.create({
        data: {
          marketerId: profile.id,
          amount: parsed.data.amount,
          currency: "USD",
          paymentMethod: parsed.data.paymentMethod,
          paymentDetail: parsed.data.paymentDetail,
          status: "NEW",
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.userId,
          action: "WITHDRAWAL_REQUESTED",
          entityType: "WithdrawalRequest",
          entityId: created.id,
          details: `$${parsed.data.amount} USD via ${parsed.data.paymentMethod}`,
        },
      });

      return created;
    });

    return NextResponse.json({ ok: true, id: result.id }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "INSUFFICIENT_BALANCE") {
      return NextResponse.json({ error: "Insufficient available balance" }, { status: 400 });
    }
    if (msg === "INACTIVE_MARKETER") {
      return NextResponse.json({ error: "Marketer account is not active" }, { status: 403 });
    }
    return NextResponse.json({ error: "Could not create withdrawal request" }, { status: 500 });
  }
}
