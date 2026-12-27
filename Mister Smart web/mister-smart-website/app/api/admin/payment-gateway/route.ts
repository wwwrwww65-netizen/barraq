import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { encryptSecret } from "@/lib/crypto/secret-box";
import {
  normalizePaymentGatewayConfig,
  type PaymentGatewayConfig,
} from "@/lib/payment-config";
import {
  fetchTamqinPayment,
  getPaymentGatewayRuntime,
  loadAuthoritativePricingSar,
  maskSecretPreview,
  syncAndFinalizeTamqinPayment,
} from "@/lib/tamqin";

const SETTING_KEY = "payment_gateway_config";

export async function GET() {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [runtime, pricingSar, transactions] = await Promise.all([
    getPaymentGatewayRuntime(),
    loadAuthoritativePricingSar(),
    prisma.paymentTransaction
      .findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
      })
      .catch(() => []),
  ]);

  // Strip encrypted blobs before sending to admin UI
  const safeConfig = {
    ...runtime.config,
    apiKeyEncrypted: undefined,
    webhookSecretEncrypted: undefined,
  };

  return NextResponse.json({
    config: safeConfig,
    pricingSar,
    effectiveMode: runtime.effectiveMode,
    hasSecretKey: Boolean(runtime.apiKey),
    apiKeyPreview: maskSecretPreview(runtime.apiKey),
    hasWebhookSecret: Boolean(runtime.webhookSecret),
    webhookSecretPreview: maskSecretPreview(runtime.webhookSecret),
    keySource: runtime.config.apiKeyEncrypted
      ? "ADMIN_DB_ENCRYPTED"
      : process.env.TAMQIN_API_KEY || process.env.PAYMENT_GATEWAY_SECRET_KEY
        ? "SERVER_ENV"
        : "NONE",
    webhookSecretSource: runtime.config.webhookSecretEncrypted
      ? "ADMIN_DB_ENCRYPTED"
      : process.env.TAMQIN_WEBHOOK_SECRET || process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET
        ? "SERVER_ENV"
        : "NONE",
    transactions: transactions.map((t) => ({
      id: t.id,
      referenceCode: t.referenceCode,
      provider: t.provider,
      mode: t.mode,
      providerPaymentId: t.providerPaymentId,
      status: t.status,
      amountUsd: (t.amountMinor / 100).toFixed(2),
      currency: t.currency,
      sarAmount: Number(t.sarAmount),
      planId: t.planId,
      planName: t.planName,
      customerName: t.customerName,
      customerPhone: t.customerPhone,
      businessName: t.businessName,
      referralCode: t.referralCode,
      restaurantId: t.restaurantId,
      autoActivated: t.autoActivated,
      activationNote: t.activationNote,
      webhookVerifiedAt: t.webhookVerifiedAt ? t.webhookVerifiedAt.toISOString() : null,
      paidAt: t.paidAt ? t.paidAt.toISOString() : null,
      createdAt: t.createdAt.toISOString(),
    })),
  });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Partial<PaymentGatewayConfig> & {
      apiKey?: string;
      webhookSecret?: string;
      clearApiKey?: boolean;
      clearWebhookSecret?: boolean;
    };

    const existingRuntime = await getPaymentGatewayRuntime();
    const existingCfg = existingRuntime.config;

    let apiKeyEncrypted = existingCfg.apiKeyEncrypted;
    if (body.clearApiKey) {
      apiKeyEncrypted = undefined;
    } else if (typeof body.apiKey === "string" && body.apiKey.trim()) {
      apiKeyEncrypted = encryptSecret(body.apiKey.trim());
    }

    let webhookSecretEncrypted = existingCfg.webhookSecretEncrypted;
    if (body.clearWebhookSecret) {
      webhookSecretEncrypted = undefined;
    } else if (typeof body.webhookSecret === "string" && body.webhookSecret.trim()) {
      webhookSecretEncrypted = encryptSecret(body.webhookSecret.trim());
    }

    // Derive final effective API key to guarantee config.mode matches key prefix (tmq_test_ vs tmq_live_)
    const finalKeyForMode =
      typeof body.apiKey === "string" && body.apiKey.trim()
        ? body.apiKey.trim()
        : body.clearApiKey
          ? (process.env.TAMQIN_API_KEY || process.env.PAYMENT_GATEWAY_SECRET_KEY || "").trim()
          : existingRuntime.apiKey;

    let nextMode: "TEST" | "LIVE" = body.mode === "LIVE" ? "LIVE" : "TEST";
    if (finalKeyForMode.startsWith("tmq_test_")) {
      nextMode = "TEST";
    } else if (finalKeyForMode.startsWith("tmq_live_")) {
      nextMode = "LIVE";
    }

    const updated = normalizePaymentGatewayConfig({
      ...body,
      mode: nextMode as "TEST" | "LIVE",
      apiKeyEncrypted,
      webhookSecretEncrypted,
    });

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
        details: `${updated.provider} (${updated.mode}) enabled=${updated.enabled} rate=${updated.usdSarRate} by ${session.fullName}`,
      },
    });

    const updatedRuntime = await getPaymentGatewayRuntime();

    return NextResponse.json({
      ok: true,
      config: {
        ...updated,
        apiKeyEncrypted: undefined,
        webhookSecretEncrypted: undefined,
      },
      effectiveMode: updatedRuntime.effectiveMode,
      hasSecretKey: Boolean(updatedRuntime.apiKey),
      apiKeyPreview: maskSecretPreview(updatedRuntime.apiKey),
      hasWebhookSecret: Boolean(updatedRuntime.webhookSecret),
      webhookSecretPreview: maskSecretPreview(updatedRuntime.webhookSecret),
      keySource: updatedRuntime.config.apiKeyEncrypted
        ? "ADMIN_DB_ENCRYPTED"
        : process.env.TAMQIN_API_KEY || process.env.PAYMENT_GATEWAY_SECRET_KEY
          ? "SERVER_ENV"
          : "NONE",
      webhookSecretSource: updatedRuntime.config.webhookSecretEncrypted
        ? "ADMIN_DB_ENCRYPTED"
        : process.env.TAMQIN_WEBHOOK_SECRET || process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET
          ? "SERVER_ENV"
          : "NONE",
    });
  } catch {
    return NextResponse.json({ error: "Failed to save payment gateway config" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const runtime = await getPaymentGatewayRuntime();

    if (action === "test_connection") {
      if (!runtime.apiKey) {
        return NextResponse.json(
          { ok: false, error: "لم يتم حفظ مفتاح API لبوابة تمكين بعد." },
          { status: 400 }
        );
      }

      // Safe non-creating auth probe: POST {} never creates a payment.
      // Valid Bearer key passes auth middleware and hits Tamqin payload validation (HTTP 422 with `errors`).
      // Invalid key fails auth before validation (HTTP 401/403/500).
      const base = runtime.config.apiBaseUrl.replace(/\/+$/, "");
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      let probeRes: Response;
      let probeBodyText = "";
      try {
        probeRes = await fetch(base, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Bearer ${runtime.apiKey}`,
          },
          body: "{}",
          signal: controller.signal,
        });
        probeBodyText = await probeRes.text();
      } finally {
        clearTimeout(timeout);
      }

      let probeJson: Record<string, unknown> = {};
      try {
        probeJson = JSON.parse(probeBodyText) as Record<string, unknown>;
      } catch {
        // non-JSON
      }

      const authVerifiedByValidation =
        probeRes.status === 422 &&
        typeof probeJson.errors === "object" &&
        probeJson.errors !== null;

      if (!authVerifiedByValidation) {
        return NextResponse.json(
          {
            ok: false,
            error: `فشل التحقق من مفتاح API في بوابة تمكين (HTTP ${probeRes.status}) — تأكد من صحة المفتاح ورابط API.`,
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        ok: true,
        mode: runtime.effectiveMode,
        hasWebhookSecret: Boolean(runtime.webhookSecret),
        httpStatus: probeRes.status,
        message:
          runtime.effectiveMode === "TEST"
            ? "تم التحقق من صحة مفتاح API والاتصال ببوابة تمكين بنجاح (وضع الاختبار TEST)."
            : "تم التحقق من صحة مفتاح API والاتصال ببوابة تمكين بنجاح (وضع الإنتاج LIVE).",
      });
    }

    if (action === "recheck_payment") {
      const txId = String(body?.transactionId || "").trim();
      if (!txId) return NextResponse.json({ error: "Missing transactionId" }, { status: 400 });

      const tx = await prisma.paymentTransaction.findUnique({ where: { id: txId } });
      if (!tx || !tx.providerPaymentId) {
        return NextResponse.json({ error: "Transaction or Tamqin payment ID not found" }, { status: 404 });
      }
      if (!runtime.apiKey) {
        return NextResponse.json({ error: "Tamqin API key not configured" }, { status: 400 });
      }

      const remote = await fetchTamqinPayment({
        apiKey: runtime.apiKey,
        apiBaseUrl: runtime.config.apiBaseUrl,
        paymentId: tx.providerPaymentId,
      });

      const outcome = await syncAndFinalizeTamqinPayment(tx.id, remote, "ADMIN_CHECK");
      return NextResponse.json({
        ok: true,
        status: outcome.status,
        autoActivated: outcome.autoActivated,
        remoteStatus: remote.status,
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Action failed" },
      { status: 500 }
    );
  }
}
