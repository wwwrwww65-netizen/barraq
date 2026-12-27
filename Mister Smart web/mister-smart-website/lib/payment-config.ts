import { DEFAULT_USD_SAR_RATE } from "@/lib/currency";

export type PaymentProvider = "TAMQIN" | "MOYASAR" | "TAP" | "STRIPE";

export interface PaymentGatewayConfig {
  provider: PaymentProvider;
  mode: "TEST" | "LIVE";
  enabled: boolean;
  publishableKey: string;
  apiBaseUrl: string;
  /** Settlement currency sent to the online gateway (Tamqin supports USD). */
  gatewayCurrency: "USD" | "SAR";
  /** SAR per 1 USD conversion rate used when converting SAR catalog prices to USD minor units. */
  usdSarRate: number;
  /** AES-256-GCM encrypted server-only API key (never returned to clients). */
  apiKeyEncrypted?: string;
  /** AES-256-GCM encrypted server-only Webhook signing secret (never returned to clients). */
  webhookSecretEncrypted?: string;
  methods: {
    mada: boolean;
    visa: boolean;
    mastercard: boolean;
    applePay: boolean;
    bankTransfer: boolean;
    whatsappDirect: boolean;
  };
  bankInfo: {
    bankName: string;
    accountHolder: string;
    iban: string;
  };
}

export interface PublicPaymentOptions {
  provider: PaymentProvider;
  mode: "TEST" | "LIVE";
  onlineCardAvailable: boolean;
  gatewayCurrency: "USD" | "SAR";
  usdSarRate: number;
  methods: PaymentGatewayConfig["methods"];
  bankInfo: PaymentGatewayConfig["bankInfo"];
}

export const TAMQIN_DEFAULT_API_URL = "https://dashboard.tamqin.online/api/v1/payment-api/payments";

export const DEFAULT_PAYMENT_GATEWAY: PaymentGatewayConfig = {
  provider: "TAMQIN",
  mode: "TEST",
  enabled: true,
  publishableKey: "",
  apiBaseUrl: TAMQIN_DEFAULT_API_URL,
  gatewayCurrency: "USD",
  usdSarRate: DEFAULT_USD_SAR_RATE,
  methods: {
    mada: false,
    visa: true,
    mastercard: true,
    applePay: true,
    bankTransfer: true,
    whatsappDirect: true,
  },
  bankInfo: {
    bankName: "",
    accountHolder: "",
    iban: "",
  },
};

export function normalizePaymentGatewayConfig(
  raw?: Partial<PaymentGatewayConfig> | null
): PaymentGatewayConfig {
  const src = raw || {};
  const provider: PaymentProvider =
    src.provider === "MOYASAR" || src.provider === "TAP" || src.provider === "STRIPE" || src.provider === "TAMQIN"
      ? src.provider
      : DEFAULT_PAYMENT_GATEWAY.provider;

  const usdSarRate =
    typeof src.usdSarRate === "number" && Number.isFinite(src.usdSarRate) && src.usdSarRate > 0.5 && src.usdSarRate < 50
      ? Number(src.usdSarRate.toFixed(4))
      : DEFAULT_USD_SAR_RATE;

  const gatewayCurrency: "USD" | "SAR" =
    provider === "TAMQIN" ? "USD" : src.gatewayCurrency === "SAR" ? "SAR" : "USD";

  const defaultUrl =
    provider === "TAMQIN"
      ? TAMQIN_DEFAULT_API_URL
      : provider === "MOYASAR"
        ? "https://api.moyasar.com/v1"
        : provider === "TAP"
          ? "https://api.tap.company/v2"
          : "https://api.stripe.com/v1";

  return {
    provider,
    mode: src.mode === "LIVE" ? "LIVE" : "TEST",
    enabled: typeof src.enabled === "boolean" ? src.enabled : DEFAULT_PAYMENT_GATEWAY.enabled,
    publishableKey: String(src.publishableKey || "").trim(),
    apiBaseUrl: String(src.apiBaseUrl || defaultUrl).trim() || defaultUrl,
    gatewayCurrency,
    usdSarRate,
    apiKeyEncrypted: src.apiKeyEncrypted || undefined,
    webhookSecretEncrypted: src.webhookSecretEncrypted || undefined,
    methods: {
      ...DEFAULT_PAYMENT_GATEWAY.methods,
      ...(src.methods || {}),
    },
    bankInfo: {
      bankName: String(src.bankInfo?.bankName || "").trim(),
      accountHolder: String(src.bankInfo?.accountHolder || "").trim(),
      iban: String(src.bankInfo?.iban || "").trim(),
    },
  };
}
