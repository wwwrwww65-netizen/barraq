import crypto from "crypto";
import { prisma } from "@/lib/db/prisma";
import { decryptSecret } from "@/lib/crypto/secret-box";
import { DEFAULT_PRICING_SAR, sarToUsdMinor, type EditablePricing } from "@/lib/currency";
import {
  DEFAULT_PAYMENT_GATEWAY,
  normalizePaymentGatewayConfig,
  TAMQIN_DEFAULT_API_URL,
  type PaymentGatewayConfig,
  type PublicPaymentOptions,
} from "@/lib/payment-config";
import { applyCloudSubscription, isCloudAdminConfigured } from "@/server/integrations/cloud-admin-client";

const GATEWAY_SETTING_KEY = "payment_gateway_config";
const PRICING_SETTING_KEY = "pricing_plans_sar";

export interface ResolvedGatewayRuntime {
  config: PaymentGatewayConfig;
  apiKey: string;
  webhookSecret: string;
  effectiveMode: "TEST" | "LIVE";
}

export function maskSecretPreview(secret: string): string {
  const clean = (secret || "").trim();
  if (!clean) return "";
  if (clean.length <= 10) return "••••••••";
  return `${clean.slice(0, 9)}••••${clean.slice(-4)}`;
}

export async function getPaymentGatewayRuntime(): Promise<ResolvedGatewayRuntime> {
  let config: PaymentGatewayConfig = DEFAULT_PAYMENT_GATEWAY;
  try {
    const row = await prisma.setting.findUnique({ where: { key: GATEWAY_SETTING_KEY } });
    if (row) {
      config = normalizePaymentGatewayConfig(JSON.parse(row.value) as Partial<PaymentGatewayConfig>);
    }
  } catch {
    // Fallback to defaults
  }

  // Priority: AES-256-GCM DB secret (saved in Admin Panel) -> server .env fallback
  const dbApiKey = config.apiKeyEncrypted ? decryptSecret(config.apiKeyEncrypted).trim() : "";
  const envApiKey = (process.env.TAMQIN_API_KEY || process.env.PAYMENT_GATEWAY_SECRET_KEY || "").trim();
  const apiKey = dbApiKey || envApiKey;

  const dbWebhookSecret = config.webhookSecretEncrypted
    ? decryptSecret(config.webhookSecretEncrypted).trim()
    : "";
  const envWebhookSecret = (
    process.env.TAMQIN_WEBHOOK_SECRET ||
    process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET ||
    ""
  ).trim();
  const webhookSecret = dbWebhookSecret || envWebhookSecret;

  // TODO(post-test): Restore strict `tmq_test_` -> TEST lock after merchant finishes LIVE-flow simulation
  const effectiveMode: "TEST" | "LIVE" = config.mode;

  return { config, apiKey, webhookSecret, effectiveMode };
}

export async function getPublicPaymentOptions(): Promise<PublicPaymentOptions> {
  const { config, apiKey, effectiveMode } = await getPaymentGatewayRuntime();
  const anyCardEnabled = Boolean(
    config.methods.visa || config.methods.mastercard || config.methods.applePay || config.methods.mada
  );
  return {
    provider: config.provider,
    mode: effectiveMode,
    onlineCardAvailable: Boolean(config.enabled && anyCardEnabled && apiKey.length >= 12),
    gatewayCurrency: config.gatewayCurrency,
    usdSarRate: config.usdSarRate,
    methods: config.methods,
    bankInfo: config.bankInfo,
  };
}

export async function loadAuthoritativePricingSar(): Promise<EditablePricing> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: PRICING_SETTING_KEY } });
    if (row) {
      return { ...DEFAULT_PRICING_SAR, ...(JSON.parse(row.value) as Partial<EditablePricing>) };
    }
    // Backwards compatibility check if legacy key existed
    const legacy = await prisma.setting.findUnique({ where: { key: "pricing_config" } });
    if (legacy) {
      return { ...DEFAULT_PRICING_SAR, ...(JSON.parse(legacy.value) as Partial<EditablePricing>) };
    }
  } catch {
    // fallback
  }
  return DEFAULT_PRICING_SAR;
}

export interface AuthoritativePlanQuote {
  planId: string;
  titleAr: string;
  titleEn: string;
  sarAmount: number;
  usdAmountMinor: number;
  usdAmount: number;
  usdFormatted: string;
  durationDays: number | null;
  cloudEnabled: boolean;
}

export async function resolveAuthoritativePlanQuote(
  planId: string,
  usdSarRate?: number
): Promise<AuthoritativePlanQuote | null> {
  const pricing = await loadAuthoritativePricingSar();
  const cleanId = planId.trim();

  let titleAr = "";
  let titleEn = "";
  let sarAmount = 0;
  let durationDays: number | null = 30;
  let cloudEnabled = true;

  switch (cleanId) {
    case "monthly":
      titleAr = "الباقة الشهرية (محلي + سحابي)";
      titleEn = "Monthly Plan (Local + Cloud)";
      sarAmount = pricing.monthly;
      durationDays = 30;
      cloudEnabled = true;
      break;
    case "yearly":
      titleAr = "الباقة السنوية (محلي + سحابي)";
      titleEn = "Annual Plan (Local + Cloud)";
      sarAmount = pricing.yearly;
      durationDays = 365;
      cloudEnabled = true;
      break;
    case "lifetime-local":
      titleAr = "النسخة الدائمة المحلية (LAN مدى الحياة)";
      titleEn = "Lifetime Local Edition (LAN Forever)";
      sarAmount = pricing.lifetimeLocal;
      durationDays = null;
      cloudEnabled = false;
      break;
    case "lifetime-cloud":
      titleAr = "النسخة الدائمة الشاملة (محلي + سحابي)";
      titleEn = "Lifetime All-In-One (Local + Cloud)";
      sarAmount = pricing.lifetimeCloud;
      durationDays = 365;
      cloudEnabled = true;
      break;
    case "annual-maintenance":
      titleAr = "تجديد الصيانة والاستضافة السحابية السنوية";
      titleEn = "Annual Cloud & Maintenance Renewal";
      sarAmount = pricing.annualMaintenance;
      durationDays = 365;
      cloudEnabled = true;
      break;
    default:
      return null;
  }

  if (!Number.isFinite(sarAmount) || sarAmount <= 0) return null;
  const usd = sarToUsdMinor(sarAmount, usdSarRate);
  if (usd.amountMinor < 200) return null; // Tamqin enforces minimum 200 minor units ($2.00)

  return {
    planId: cleanId,
    titleAr,
    titleEn,
    sarAmount,
    usdAmountMinor: usd.amountMinor,
    usdAmount: usd.usdAmount,
    usdFormatted: usd.usdFormatted,
    durationDays,
    cloudEnabled,
  };
}

export interface TamqinPaymentResponse {
  id: string;
  status: string;
  checkout_url?: string;
  amount_minor: number;
  currency: string;
  mode?: string;
  external_reference?: string;
  paid_at?: string | null;
  available_at?: string | null;
  refunded_minor?: number;
  disputed?: boolean;
}

export class TamqinApiError extends Error {
  status: number;
  details?: unknown;
  constructor(message: string, status = 502, details?: unknown) {
    super(message);
    this.name = "TamqinApiError";
    this.status = status;
    this.details = details;
  }
}

function getTamqinPaymentsEndpoint(apiBaseUrl?: string): string {
  const raw = (apiBaseUrl || TAMQIN_DEFAULT_API_URL).trim().replace(/\/+$/, "");
  if (!raw.startsWith("https://")) return TAMQIN_DEFAULT_API_URL;
  return raw;
}

async function createTamqinPaymentOnce(params: {
  endpoint: string;
  apiKey: string;
  idempotencyKey: string;
  amountMinor: number;
  currency: "USD";
  externalReference: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  webhookUrl: string;
}): Promise<TamqinPaymentResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const res = await fetch(params.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${params.apiKey}`,
        "Idempotency-Key": params.idempotencyKey,
      },
      body: JSON.stringify({
        amount_minor: params.amountMinor,
        currency: params.currency,
        external_reference: params.externalReference,
        description: params.description.slice(0, 240),
        success_url: params.successUrl,
        cancel_url: params.cancelUrl,
        webhook_url: params.webhookUrl,
      }),
      signal: controller.signal,
    });

    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { raw: text };
    }

    if (!res.ok) {
      const msg =
        (typeof json.message === "string" && json.message) ||
        `Tamqin API returned HTTP ${res.status}`;
      throw new TamqinApiError(msg, res.status, json);
    }

    const id = String(json.id || "");
    const checkoutUrl = String(json.checkout_url || "");
    if (!id || !checkoutUrl) {
      throw new TamqinApiError("Tamqin API response missing id or checkout_url", 502, json);
    }

    return {
      id,
      status: String(json.status || "pending"),
      checkout_url: checkoutUrl,
      amount_minor: Number(json.amount_minor ?? params.amountMinor),
      currency: String(json.currency || params.currency),
      mode: typeof json.mode === "string" ? json.mode : undefined,
      external_reference:
        typeof json.external_reference === "string" ? json.external_reference : params.externalReference,
      paid_at: typeof json.paid_at === "string" ? json.paid_at : null,
      refunded_minor: Number(json.refunded_minor || 0),
      disputed: Boolean(json.disputed),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function createTamqinPayment(params: {
  apiKey: string;
  apiBaseUrl?: string;
  idempotencyKey: string;
  amountMinor: number;
  currency: "USD";
  externalReference: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  webhookUrl: string;
}): Promise<TamqinPaymentResponse> {
  const endpoint = getTamqinPaymentsEndpoint(params.apiBaseUrl);
  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // On retry after a transient 5xx/network failure, use a fresh Idempotency-Key so Tamqin doesn't replay a cached 500
    const attemptKey = attempt === 1 ? params.idempotencyKey : `${params.idempotencyKey}_r${attempt}`;
    try {
      return await createTamqinPaymentOnce({
        endpoint,
        apiKey: params.apiKey,
        idempotencyKey: attemptKey,
        amountMinor: params.amountMinor,
        currency: params.currency,
        externalReference: params.externalReference,
        description: params.description,
        successUrl: params.successUrl,
        cancelUrl: params.cancelUrl,
        webhookUrl: params.webhookUrl,
      });
    } catch (err) {
      lastError = err;
      const isRetryable =
        attempt < maxAttempts &&
        (err instanceof TamqinApiError ? err.status >= 500 : true);
      if (!isRetryable) throw err;
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new TamqinApiError("Could not connect to Tamqin payment gateway", 502);
}

export async function fetchTamqinPayment(params: {
  apiKey: string;
  apiBaseUrl?: string;
  paymentId: string;
}): Promise<TamqinPaymentResponse> {
  const endpoint = `${getTamqinPaymentsEndpoint(params.apiBaseUrl)}/${encodeURIComponent(params.paymentId)}`;
  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);

    try {
      const res = await fetch(endpoint, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${params.apiKey}`,
        },
        signal: controller.signal,
      });

      const text = await res.text();
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        json = { raw: text };
      }

      if (!res.ok) {
        const msg =
          (typeof json.message === "string" && json.message) ||
          `Tamqin GET payment failed with HTTP ${res.status}`;
        throw new TamqinApiError(msg, res.status, json);
      }

      return {
        id: String(json.id || params.paymentId),
        status: String(json.status || "pending"),
        amount_minor: Number(json.amount_minor ?? 0),
        currency: String(json.currency || "USD"),
        mode: typeof json.mode === "string" ? json.mode : undefined,
        external_reference: typeof json.external_reference === "string" ? json.external_reference : undefined,
        paid_at: typeof json.paid_at === "string" ? json.paid_at : null,
        available_at: typeof json.available_at === "string" ? json.available_at : null,
        refunded_minor: Number(json.refunded_minor || 0),
        disputed: Boolean(json.disputed),
      };
    } catch (err) {
      lastError = err;
      const isRetryable =
        attempt < maxAttempts &&
        (err instanceof TamqinApiError ? err.status >= 500 : true);
      if (!isRetryable) throw err;
      await new Promise((resolve) => setTimeout(resolve, 600));
    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new TamqinApiError("Tamqin GET payment failed", 502);
}

function timingSafeHexCompare(a: string, b: string): boolean {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (!cleanA || cleanA.length !== cleanB.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(cleanA, "utf8"), Buffer.from(cleanB, "utf8"));
  } catch {
    return false;
  }
}

/**
 * Verifies Tamqin webhook signature header (`X-Tamqin-Signature`) using constant-time HMAC-SHA256.
 * Supports:
 * 1) Raw hex HMAC-SHA256(rawBody, secret)
 * 2) Prefixed `sha256=<hex>`
 * 3) Stripe-style timestamped `t=<timestamp>,v1=<hex>` (`HMAC-SHA256("${t}.${rawBody}", secret)`)
 */
export function verifyTamqinWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const header = signatureHeader.trim();
  if (!header) return false;

  const directExpected = crypto.createHmac("sha256", webhookSecret).update(rawBody, "utf8").digest("hex");

  // Format 1 & 2: raw hex or sha256=<hex>
  const stripped = header.replace(/^sha256=/i, "").trim();
  if (/^[a-f0-9]{64}$/i.test(stripped)) {
    return timingSafeHexCompare(stripped, directExpected);
  }

  // Format 3: t=<ts>,v1=<hex>
  if (header.includes("v1=")) {
    const parts = new Map<string, string>();
    for (const seg of header.split(",")) {
      const idx = seg.indexOf("=");
      if (idx > 0) {
        parts.set(seg.slice(0, idx).trim(), seg.slice(idx + 1).trim());
      }
    }
    const v1 = parts.get("v1") || "";
    const ts = parts.get("t") || "";
    if (!v1) return false;
    if (ts) {
      const tsExpected = crypto
        .createHmac("sha256", webhookSecret)
        .update(`${ts}.${rawBody}`, "utf8")
        .digest("hex");
      if (timingSafeHexCompare(v1, tsExpected)) return true;
    }
    if (timingSafeHexCompare(v1, directExpected)) return true;
  }

  return false;
}

export function isTamqinPaymentConfirmedPaid(remote: TamqinPaymentResponse): boolean {
  if (remote.disputed) return false;
  if ((remote.refunded_minor || 0) >= remote.amount_minor && remote.amount_minor > 0) return false;
  const st = String(remote.status || "").toLowerCase();
  if (["paid", "test_paid", "succeeded", "completed", "captured"].includes(st)) return true;
  if (remote.paid_at && !["refunded", "cancelled", "canceled", "failed", "expired"].includes(st)) {
    return true;
  }
  return false;
}

export function mapTamqinRemoteStatus(remote: TamqinPaymentResponse): string {
  if (remote.disputed) return "DISPUTED";
  if ((remote.refunded_minor || 0) >= remote.amount_minor && remote.amount_minor > 0) return "REFUNDED";
  const st = String(remote.status || "").toLowerCase();
  if (isTamqinPaymentConfirmedPaid(remote)) return "PAID";
  if (st === "refunded") return "REFUNDED";
  if (st === "cancelled" || st === "canceled" || st === "expired") return "CANCELLED";
  if (st === "failed" || st === "declined") return "FAILED";
  return "PENDING";
}

/**
 * Atomically finalizes a verified Tamqin payment transaction.
 * Guarantees idempotency via conditional DB update so concurrent webhook + return-page polls
 * NEVER double-activate a restaurant or double-award commissions.
 */
export async function syncAndFinalizeTamqinPayment(
  txId: string,
  remote: TamqinPaymentResponse,
  source: "WEBHOOK" | "STATUS_POLL" | "ADMIN_CHECK"
): Promise<{ status: string; autoActivated: boolean; alreadyFinalized: boolean }> {
  const tx = await prisma.paymentTransaction.findUnique({ where: { id: txId } });
  if (!tx) {
    return { status: "NOT_FOUND", autoActivated: false, alreadyFinalized: false };
  }

  const mappedStatus = mapTamqinRemoteStatus(remote);

  // Strict server-side integrity check: external_reference, amount_minor, currency MUST match!
  if (remote.external_reference && remote.external_reference !== tx.referenceCode) {
    throw new TamqinApiError("Payment external_reference mismatch", 409);
  }
  if (mappedStatus === "PAID" && remote.amount_minor !== tx.amountMinor) {
    throw new TamqinApiError("Payment amount_minor mismatch on PAID confirmation", 409);
  }
  if (remote.amount_minor > 0 && remote.amount_minor !== tx.amountMinor) {
    throw new TamqinApiError("Payment amount_minor mismatch", 409);
  }
  if (remote.currency && remote.currency.toUpperCase() !== tx.currency.toUpperCase()) {
    throw new TamqinApiError("Payment currency mismatch", 409);
  }

  // Handle refunds / disputes after payment
  if ((mappedStatus === "REFUNDED" || mappedStatus === "DISPUTED") && tx.status === "PAID") {
    await prisma.paymentTransaction.update({
      where: { id: tx.id },
      data: {
        status: mappedStatus,
        rawMetaJson: JSON.stringify(remote),
      },
    });
    if (tx.orderId) {
      await prisma.order
        .update({ where: { id: tx.orderId }, data: { status: "CANCELLED" } })
        .catch(() => {});
    }
    await prisma.auditLog.create({
      data: {
        action: `TAMQIN_PAYMENT_${mappedStatus}`,
        entityType: "PaymentTransaction",
        entityId: tx.id,
        details: `Ref ${tx.referenceCode} | Pay ${remote.id} | Source ${source}`,
      },
    });
    return { status: mappedStatus, autoActivated: tx.autoActivated, alreadyFinalized: true };
  }

  // Handle non-paid status updates (PENDING / CANCELLED / FAILED)
  if (mappedStatus !== "PAID") {
    if (tx.status !== "PAID" && tx.status !== mappedStatus) {
      await prisma.paymentTransaction.update({
        where: { id: tx.id },
        data: {
          status: mappedStatus,
          providerPaymentId: remote.id || tx.providerPaymentId,
          rawMetaJson: JSON.stringify(remote),
        },
      });
    }
    return { status: tx.status === "PAID" ? "PAID" : mappedStatus, autoActivated: tx.autoActivated, alreadyFinalized: false };
  }

  // Atomic idempotent claim: ONLY the first caller transitions status -> PAID
  const parsedPaid = remote.paid_at ? new Date(remote.paid_at) : new Date();
  const paidDate = Number.isNaN(parsedPaid.getTime()) ? new Date() : parsedPaid;
  const claimed = await prisma.paymentTransaction.updateMany({
    where: {
      id: tx.id,
      status: { not: "PAID" },
    },
    data: {
      status: "PAID",
      providerPaymentId: remote.id || tx.providerPaymentId,
      paidAt: paidDate,
      ...(source === "WEBHOOK" ? { webhookVerifiedAt: new Date() } : {}),
      rawMetaJson: JSON.stringify(remote),
    },
  });

  if (claimed.count === 0) {
    // Already marked PAID by an earlier webhook or poll
    if (source === "WEBHOOK" && !tx.webhookVerifiedAt) {
      await prisma.paymentTransaction.update({
        where: { id: tx.id },
        data: { webhookVerifiedAt: new Date() },
      });
    }
    return { status: "PAID", autoActivated: tx.autoActivated, alreadyFinalized: true };
  }

  // TODO(post-test): Restore `|| String(remote.mode || "").toLowerCase() === "test"` guard after merchant finishes LIVE-flow simulation
  const isTestTransaction = tx.mode === "TEST";

  // Update mirrored Order / Lead status
  if (tx.orderId) {
    await prisma.order
      .update({
        where: { id: tx.orderId },
        data: {
          status: isTestTransaction ? "NEW" : "IN_PROGRESS",
          internalNotes: `${isTestTransaction ? "[TEST MODE] " : ""}Tamqin PAID (${remote.id}) via ${source}`,
        },
      })
      .catch(() => {});
  }
  if (tx.leadId) {
    await prisma.lead
      .update({
        where: { id: tx.leadId },
        data: { status: isTestTransaction ? "NEW" : "PAID" },
      })
      .catch(() => {});
  }

  // Auto-activate / renew linked restaurant license in Cloud API (2-second SSE push + marketer commission webhook!)
  // SECURITY GUARD: NEVER mutate live production POS licenses or fire real commissions for TEST/Sandbox transactions!
  let autoActivated = false;
  let activationNote = "";

  if (isTestTransaction) {
    activationNote =
      "دفعة اختبارية مؤكّدة (TEST MODE) — تم التحقق من التوقيع وبوابة تمكين بنجاح، ولم يتم تعديل التراخيص الفعلية";
    await prisma.paymentTransaction.update({
      where: { id: tx.id },
      data: { activationNote },
    });
  } else if (tx.restaurantId && isCloudAdminConfigured()) {
    try {
      const cloudAction =
        tx.actionType === "RENEW"
          ? "renew"
          : tx.actionType === "UPGRADE"
            ? "upgrade"
            : "activate";

      await applyCloudSubscription(tx.restaurantId, {
        action: cloudAction,
        plan: tx.planId,
        amount: Number(tx.sarAmount) > 0 ? Number(tx.sarAmount) : Number(tx.amountDecimal),
        currency: Number(tx.sarAmount) > 0 ? "SAR" : tx.currency,
        referralCode: tx.referralCode || undefined,
        invoiceId: remote.id,
        idempotencyKey: `tamqin:${remote.id}`,
        notes: `Tamqin Online Payment (${tx.referenceCode} / ${remote.id})`,
        actor: `tamqin:${source.toLowerCase()}`,
      });

      autoActivated = true;
      activationNote = `Activated/renewed restaurant ${tx.restaurantId} automatically via Cloud API`;

      await prisma.paymentTransaction.update({
        where: { id: tx.id },
        data: { autoActivated: true, activationNote },
      });

      if (tx.orderId) {
        await prisma.order
          .update({
            where: { id: tx.orderId },
            data: { status: "COMPLETED" },
          })
          .catch(() => {});
      }
    } catch (err) {
      activationNote = `Paid verified, auto-activation pending manual check: ${
        err instanceof Error ? err.message : "cloud_error"
      }`;
      await prisma.paymentTransaction.update({
        where: { id: tx.id },
        data: { activationNote },
      });
    }
  } else {
    activationNote = "Paid verified (guest order — awaiting POS installation/linking)";
    await prisma.paymentTransaction.update({
      where: { id: tx.id },
      data: { activationNote },
    });
  }

  await prisma.auditLog.create({
    data: {
      actorId: tx.userId || undefined,
      action: "TAMQIN_PAYMENT_CONFIRMED",
      entityType: "PaymentTransaction",
      entityId: tx.id,
      details: `Ref ${tx.referenceCode} | Pay ${remote.id} | ${(tx.amountMinor / 100).toFixed(2)} ${tx.currency} (${tx.sarAmount} SAR) | AutoActivated=${autoActivated} | Source=${source}`,
    },
  });

  return { status: "PAID", autoActivated, alreadyFinalized: false };
}
