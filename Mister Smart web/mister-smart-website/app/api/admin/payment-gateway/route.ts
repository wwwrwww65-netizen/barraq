import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { DEFAULT_PAYMENT_GATEWAY, type PaymentGatewayConfig } from "@/lib/payment-config";

const SETTING_KEY = "payment_gateway_config";

export async function GET() {
  let config: PaymentGatewayConfig = DEFAULT_PAYMENT_GATEWAY;
  try {
    const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    if (row) {
      const parsed = JSON.parse(row.value) as Partial<PaymentGatewayConfig>;
      config = {
        ...DEFAULT_PAYMENT_GATEWAY,
        ...parsed,
        methods: { ...DEFAULT_PAYMENT_GATEWAY.methods, ...(parsed.methods || {}) },
        bankInfo: { ...DEFAULT_PAYMENT_GATEWAY.bankInfo, ...(parsed.bankInfo || {}) },
      };
    }
  } catch {
    // fallback
  }

  return NextResponse.json({
    config,
    hasSecretKey: Boolean(process.env.PAYMENT_GATEWAY_SECRET_KEY),
    hasWebhookSecret: Boolean(process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET),
  });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Partial<PaymentGatewayConfig>;
    const updated: PaymentGatewayConfig = {
      provider: body.provider === "TAP" || body.provider === "STRIPE" ? body.provider : "MOYASAR",
      mode: body.mode === "LIVE" ? "LIVE" : "TEST",
      enabled: Boolean(body.enabled),
      publishableKey: String(body.publishableKey || "").trim(),
      apiBaseUrl: String(body.apiBaseUrl || DEFAULT_PAYMENT_GATEWAY.apiBaseUrl).trim(),
      methods: {
        mada: Boolean(body.methods?.mada),
        visa: Boolean(body.methods?.visa),
        mastercard: Boolean(body.methods?.mastercard),
        applePay: Boolean(body.methods?.applePay),
        bankTransfer: Boolean(body.methods?.bankTransfer),
        whatsappDirect: Boolean(body.methods?.whatsappDirect),
      },
      bankInfo: {
        bankName: String(body.bankInfo?.bankName || "").trim(),
        accountHolder: String(body.bankInfo?.accountHolder || "").trim(),
        iban: String(body.bankInfo?.iban || "").trim(),
      },
    };

    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(updated) },
      create: { key: SETTING_KEY, value: JSON.stringify(updated) },
    });

    await prisma.auditLog.create({
      data: {
        action: "PAYMENT_GATEWAY_UPDATED",
        entityType: "Setting",
        entityId: SETTING_KEY,
        details: `${updated.provider} (${updated.mode}) enabled=${updated.enabled} by ${session.fullName}`,
      },
    });

    return NextResponse.json({ ok: true, config: updated });
  } catch {
    return NextResponse.json({ error: "Failed to save payment gateway config" }, { status: 500 });
  }
}
