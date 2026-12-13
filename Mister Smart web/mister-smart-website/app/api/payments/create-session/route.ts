import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_PAYMENT_GATEWAY, type PaymentGatewayConfig } from "@/lib/payment-config";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const referenceCode = `MS-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const referralCode = req.cookies.get("ms_ref")?.value || null;

    let gateway: PaymentGatewayConfig = DEFAULT_PAYMENT_GATEWAY;
    try {
      const row = await prisma.setting.findUnique({ where: { key: "payment_gateway_config" } });
      if (row) gateway = { ...DEFAULT_PAYMENT_GATEWAY, ...JSON.parse(row.value) };
    } catch {
      // fallback
    }

    const secretKey = process.env.PAYMENT_GATEWAY_SECRET_KEY;

    // Always record the pending order request first (never mark as PAID until verified webhook)
    await prisma.lead.create({
      data: {
        fullName: String(body?.fullName || "Customer"),
        contact: String(body?.phone || ""),
        subject: `دفع إلكتروني [${referenceCode}] — ${String(body?.planName || "Plan")}`,
        message: `البوابة: ${gateway.provider} (${gateway.mode}) | المبلغ: ${String(body?.amountDisplay || "")}${referralCode ? ` | كود الإحالة: ${referralCode}` : ""}`,
        referralCode,
        status: "PENDING_PAYMENT",
      },
    });

    if (!gateway.enabled || !secretKey) {
      return NextResponse.json({
        ok: true,
        configured: false,
        provider: gateway.provider,
        referenceCode,
        message:
          "Payment gateway keys are not yet configured in .env (PAYMENT_GATEWAY_SECRET_KEY). Order recorded as pending.",
      });
    }

    // Ready adapter hook for Moyasar / Tap / Stripe live API call
    return NextResponse.json({
      ok: true,
      configured: true,
      provider: gateway.provider,
      mode: gateway.mode,
      referenceCode,
      checkoutUrl: null,
    });
  } catch {
    return NextResponse.json({ error: "Could not create payment session" }, { status: 500 });
  }
}
