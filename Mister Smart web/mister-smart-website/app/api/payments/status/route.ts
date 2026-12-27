import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  fetchTamqinPayment,
  getPaymentGatewayRuntime,
  syncAndFinalizeTamqinPayment,
} from "@/lib/tamqin";

export const dynamic = "force-dynamic";

/**
 * Returns non-sensitive payment verification state for /checkout/success and /checkout/cancel.
 * NEVER trusts return URL parameters as proof of payment — always verifies server-to-server via Tamqin GET API
 * if the webhook has not arrived yet.
 */
export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`pay_status:${ip}`, 30, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const ref = (req.nextUrl.searchParams.get("ref") || "").trim();
  if (!ref || ref.length < 4 || ref.length > 64) {
    return NextResponse.json({ error: "Missing reference code" }, { status: 400 });
  }

  let tx = await prisma.paymentTransaction.findUnique({ where: { referenceCode: ref } });
  if (!tx) {
    return NextResponse.json({ error: "Payment transaction not found" }, { status: 404 });
  }

  // If still PENDING/INITIATED and we have a Tamqin payment ID, perform server-to-server GET check
  // Throttle per-transaction remote checks to at most once every 2.5s to respect Tamqin's 20 req/min limit
  if (
    (tx.status === "PENDING" || tx.status === "INITIATED") &&
    tx.provider === "TAMQIN" &&
    tx.providerPaymentId &&
    checkRateLimit(`tamqin_poll:${tx.id}`, 1, 2500)
  ) {
    try {
      const runtime = await getPaymentGatewayRuntime();
      if (runtime.apiKey) {
        const remote = await fetchTamqinPayment({
          apiKey: runtime.apiKey,
          apiBaseUrl: runtime.config.apiBaseUrl,
          paymentId: tx.providerPaymentId,
        });
        await syncAndFinalizeTamqinPayment(tx.id, remote, "STATUS_POLL");
        const refreshed = await prisma.paymentTransaction.findUnique({ where: { id: tx.id } });
        if (refreshed) tx = refreshed;
      }
    } catch {
      // Return current DB status gracefully if Tamqin API is momentarily slow
    }
  }

  return NextResponse.json({
    ok: true,
    transaction: {
      referenceCode: tx.referenceCode,
      provider: tx.provider,
      mode: tx.mode,
      providerPaymentId: tx.providerPaymentId,
      status: tx.status,
      amountUsd: (tx.amountMinor / 100).toFixed(2),
      currency: tx.currency,
      sarAmount: Number(tx.sarAmount),
      planId: tx.planId,
      planName: tx.planName,
      actionType: tx.actionType,
      autoActivated: tx.autoActivated,
      hasLinkedRestaurant: Boolean(tx.restaurantId),
      paidAt: tx.paidAt ? tx.paidAt.toISOString() : null,
      createdAt: tx.createdAt.toISOString(),
    },
  });
}

/**
 * Allows /checkout/cancel to record a user cancellation cleanly ONLY if payment is still PENDING
 * (never downgrades a PAID transaction).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ref = String(body?.referenceCode || "").trim();
    if (!ref) return NextResponse.json({ error: "Missing referenceCode" }, { status: 400 });

    const tx = await prisma.paymentTransaction.findUnique({ where: { referenceCode: ref } });
    if (!tx) return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (tx.status === "PENDING" || tx.status === "INITIATED") {
      // Double-check Tamqin API first so we never mark an already-paid tx as cancelled
      const runtime = await getPaymentGatewayRuntime();
      if (tx.providerPaymentId && runtime.apiKey) {
        try {
          const remote = await fetchTamqinPayment({
            apiKey: runtime.apiKey,
            apiBaseUrl: runtime.config.apiBaseUrl,
            paymentId: tx.providerPaymentId,
          });
          const res = await syncAndFinalizeTamqinPayment(tx.id, remote, "STATUS_POLL");
          if (res.status === "PAID") {
            return NextResponse.json({ ok: true, status: "PAID" });
          }
        } catch {
          // ignore
        }
      }

      await prisma.paymentTransaction.updateMany({
        where: { id: tx.id, status: { in: ["PENDING", "INITIATED"] } },
        data: { status: "CANCELLED" },
      });
    }

    return NextResponse.json({ ok: true, status: tx.status === "PAID" ? "PAID" : "CANCELLED" });
  } catch {
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
