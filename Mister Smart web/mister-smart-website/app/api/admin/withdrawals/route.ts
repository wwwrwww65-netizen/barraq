import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";

export async function GET() {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const withdrawals = await prisma.withdrawalRequest.findMany({
    include: {
      marketer: { include: { user: { select: { fullName: true, email: true, phone: true } } } },
      payouts: true,
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return NextResponse.json({
    withdrawals: withdrawals.map((w) => ({
      id: w.id,
      marketerName: w.marketer.user.fullName,
      marketerEmail: w.marketer.user.email,
      amount: String(w.amount),
      currency: w.currency,
      paymentMethod: w.paymentMethod,
      paymentDetail: w.paymentDetail,
      status: w.status,
      reviewNote: w.reviewNote || "",
      createdAt: w.createdAt.toISOString(),
    })),
  });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const id = String(body?.id || "");
    const status = String(body?.status || "");
    const reviewNote = body?.reviewNote ? String(body.reviewNote) : undefined;
    const paymentReference = body?.paymentReference ? String(body.paymentReference) : undefined;

    if (!id || !["APPROVED", "PAID", "REJECTED"].includes(status)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      const existing = await tx.withdrawalRequest.findUnique({ where: { id } });
      if (!existing) throw new Error("NOT_FOUND");
      if (existing.status === "PAID") throw new Error("ALREADY_PAID");

      await tx.withdrawalRequest.update({
        where: { id },
        data: {
          status,
          reviewedBy: session.fullName,
          reviewNote,
        },
      });

      if (status === "PAID") {
        await tx.payout.create({
          data: {
            withdrawalRequestId: id,
            amount: existing.amount,
            currency: existing.currency,
            paymentReference: paymentReference || `PAY-${id.slice(0, 8).toUpperCase()}`,
            executedBy: session.fullName,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          action: `WITHDRAWAL_${status}`,
          entityType: "WithdrawalRequest",
          entityId: id,
          details: `By ${session.fullName}${reviewNote ? ` — ${reviewNote}` : ""}`,
        },
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "ALREADY_PAID") {
      return NextResponse.json({ error: "Already paid" }, { status: 409 });
    }
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }
}
