import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { POST as handleTamqinWebhook } from "@/app/api/payments/tamqin/webhook/route";

/**
 * Unified Payment Gateway Webhook.
 * Automatically routes Tamqin webhooks (X-Tamqin-Signature) to the Tamqin handler,
 * while preserving Moyasar / Tap / Stripe compatibility.
 */
export async function POST(req: NextRequest) {
  if (req.headers.get("x-tamqin-signature")) {
    return handleTamqinWebhook(req);
  }

  const secret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Payment webhook secret not configured" }, { status: 503 });
  }

  const rawBody = await req.text();
  const signature = req.headers.get("x-payment-signature") || "";
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

  const a = Buffer.from(signature.replace(/^sha256=/i, "").trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Invalid payment signature" }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawBody) as { id?: string; status?: string; metadata?: { referenceCode?: string } };
    const eventId = `pay_${payload.id || crypto.randomBytes(6).toString("hex")}`;

    const existing = await prisma.integrationEvent.findUnique({ where: { idempotencyKey: eventId } });
    if (existing) {
      return NextResponse.json({ ok: true, duplicate: true });
    }

    await prisma.integrationEvent.create({
      data: {
        idempotencyKey: eventId,
        source: "PAYMENT_GATEWAY",
        eventType: payload.status || "payment.event",
        payloadJson: rawBody,
        status: "PROCESSED",
      },
    });

    await prisma.auditLog.create({
      data: {
        action: "PAYMENT_WEBHOOK_RECEIVED",
        entityType: "IntegrationEvent",
        entityId: eventId,
        details: `Status: ${payload.status || "unknown"} | Ref: ${payload.metadata?.referenceCode || "N/A"}`,
      },
    });

    // Auto-activate subscription in the Existing Platform when payment is verified as paid
    const platformApi = process.env.EXISTING_PLATFORM_API_BASE_URL;
    const platformKey = process.env.EXISTING_PLATFORM_API_KEY;
    if (payload.status === "paid" && platformApi && platformKey) {
      try {
        await fetch(`${platformApi.replace(/\/$/, "")}/subscriptions/activate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${platformKey}`,
          },
          body: JSON.stringify({
            referenceCode: payload.metadata?.referenceCode,
            paymentEventId: eventId,
          }),
        });
        await prisma.auditLog.create({
          data: {
            action: "SUBSCRIPTION_AUTO_ACTIVATION_DISPATCHED",
            entityType: "IntegrationEvent",
            entityId: eventId,
            details: `Synced to platform for ref ${payload.metadata?.referenceCode || "N/A"}`,
          },
        });
      } catch {
        // Platform unreachable: payment event is safely stored for retry
      }
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid webhook payload" }, { status: 400 });
  }
}
