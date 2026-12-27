"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  DollarSign,
  Eye,
  EyeOff,
  KeyRound,
  PlugZap,
  Receipt,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  DEFAULT_PAYMENT_GATEWAY,
  TAMQIN_DEFAULT_API_URL,
  type PaymentGatewayConfig,
  type PaymentProvider,
} from "@/lib/payment-config";
import { DEFAULT_PRICING_SAR, sarToUsdMinor, type EditablePricing } from "@/lib/currency";

interface LedgerTx {
  id: string;
  referenceCode: string;
  provider: string;
  mode: string;
  providerPaymentId: string | null;
  status: string;
  amountUsd: string;
  currency: string;
  sarAmount: number;
  planId: string;
  planName: string;
  customerName: string;
  customerPhone: string;
  businessName: string;
  referralCode: string | null;
  restaurantId: string | null;
  autoActivated: boolean;
  activationNote: string | null;
  webhookVerifiedAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

type SecretSource = "ADMIN_DB_ENCRYPTED" | "SERVER_ENV" | "NONE";

export function PaymentGatewayManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [form, setForm] = useState<PaymentGatewayConfig>(DEFAULT_PAYMENT_GATEWAY);
  const [usdRateInput, setUsdRateInput] = useState<string>(String(DEFAULT_PAYMENT_GATEWAY.usdSarRate));
  const [pricingSar, setPricingSar] = useState<EditablePricing>(DEFAULT_PRICING_SAR);
  const [effectiveMode, setEffectiveMode] = useState<"TEST" | "LIVE">("TEST");
  const [hasSecretKey, setHasSecretKey] = useState(false);
  const [apiKeyPreview, setApiKeyPreview] = useState("");
  const [keySource, setKeySource] = useState<SecretSource>("NONE");
  const [hasWebhookSecret, setHasWebhookSecret] = useState(false);
  const [webhookSecretPreview, setWebhookSecretPreview] = useState("");
  const [webhookSecretSource, setWebhookSecretSource] = useState<SecretSource>("NONE");

  // Ephemeral secret inputs (NEVER pre-filled from server)
  const [newApiKey, setNewApiKey] = useState("");
  const [newWebhookSecret, setNewWebhookSecret] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);

  const [transactions, setTransactions] = useState<LedgerTx[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveMessage, setSaveMessage] = useState("");

  const [testState, setTestState] = useState<"idle" | "testing" | "ok" | "error">("idle");
  const [testMessage, setTestMessage] = useState("");

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [recheckingId, setRecheckingId] = useState<string | null>(null);
  const [recheckFeedback, setRecheckFeedback] = useState<{ id: string; text: string; ok: boolean } | null>(null);

  const [siteOrigin, setSiteOrigin] = useState("https://mr-smart.basmasoft.com");

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.origin.startsWith("https://")) {
      setSiteOrigin(window.location.origin);
    }
  }, []);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetch("/api/admin/payment-gateway", { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      if (d?.config) {
        setForm(d.config);
        setUsdRateInput(String(d.config.usdSarRate ?? 3.75));
      }
      if (d?.pricingSar) setPricingSar(d.pricingSar);
      if (d?.effectiveMode === "LIVE" || d?.effectiveMode === "TEST") {
        setEffectiveMode(d.effectiveMode);
      }
      setHasSecretKey(Boolean(d?.hasSecretKey));
      setApiKeyPreview(String(d?.apiKeyPreview || ""));
      setKeySource((d?.keySource as SecretSource) || "NONE");
      setHasWebhookSecret(Boolean(d?.hasWebhookSecret));
      setWebhookSecretPreview(String(d?.webhookSecretPreview || ""));
      setWebhookSecretSource((d?.webhookSecretSource as SecretSource) || "NONE");
      if (Array.isArray(d?.transactions)) {
        setTransactions(d.transactions);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  function handleProviderChange(provider: PaymentProvider) {
    const defaultUrl =
      provider === "TAMQIN"
        ? TAMQIN_DEFAULT_API_URL
        : provider === "MOYASAR"
          ? "https://api.moyasar.com/v1"
          : provider === "TAP"
            ? "https://api.tap.company/v2"
            : "https://api.stripe.com/v1";
    setForm((prev) => ({
      ...prev,
      provider,
      apiBaseUrl: defaultUrl,
      gatewayCurrency: provider === "TAMQIN" ? "USD" : prev.gatewayCurrency,
    }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    setSaveMessage("");
    try {
      const parsedRate = Number(usdRateInput);
      const safeRate = Number.isFinite(parsedRate) && parsedRate > 0.5 && parsedRate < 50 ? parsedRate : 3.75;
      const payload: Record<string, unknown> = {
        ...form,
        usdSarRate: safeRate,
      };
      if (newApiKey.trim()) payload.apiKey = newApiKey.trim();
      if (newWebhookSecret.trim()) payload.webhookSecret = newWebhookSecret.trim();

      const res = await fetch("/api/admin/payment-gateway", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Save failed");

      if (data?.config) {
        setForm(data.config);
        setUsdRateInput(String(data.config.usdSarRate ?? 3.75));
      }
      if (data?.effectiveMode === "LIVE" || data?.effectiveMode === "TEST") {
        setEffectiveMode(data.effectiveMode);
      }
      setHasSecretKey(Boolean(data?.hasSecretKey));
      setApiKeyPreview(String(data?.apiKeyPreview || ""));
      setKeySource((data?.keySource as SecretSource) || "NONE");
      setHasWebhookSecret(Boolean(data?.hasWebhookSecret));
      setWebhookSecretPreview(String(data?.webhookSecretPreview || ""));
      setWebhookSecretSource((data?.webhookSecretSource as SecretSource) || "NONE");

      // Wipe ephemeral plaintext secret fields from React state immediately
      setNewApiKey("");
      setNewWebhookSecret("");
      setShowApiKey(false);
      setShowWebhookSecret(false);

      setStatus("saved");
      setSaveMessage(
        typeof data?.modeOverrideNotice === "string" && data.modeOverrideNotice
          ? data.modeOverrideNotice
          : isAr
            ? "تم حفظ الإعدادات والمفاتيح المشفّرة (AES-256-GCM) بنجاح."
            : "Payment settings & AES-256-GCM encrypted keys saved successfully."
      );
    } catch (err) {
      setStatus("error");
      setSaveMessage(err instanceof Error ? err.message : isAr ? "تعذر الحفظ." : "Failed to save.");
    }
  }

  async function handleClearSecret(which: "apiKey" | "webhookSecret") {
    const confirmed = window.confirm(
      which === "apiKey"
        ? isAr
          ? "هل تريد مسح مفتاح API المحفوظ في قاعدة البيانات؟"
          : "Remove the saved API key from the database?"
        : isAr
          ? "هل تريد مسح سر توقيع Webhook المحفوظ في قاعدة البيانات؟"
          : "Remove the saved Webhook secret from the database?"
    );
    if (!confirmed) return;

    setStatus("saving");
    try {
      const res = await fetch("/api/admin/payment-gateway", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          clearApiKey: which === "apiKey",
          clearWebhookSecret: which === "webhookSecret",
        }),
      });
      if (!res.ok) throw new Error();
      await loadData(true);
      setStatus("saved");
      setSaveMessage(isAr ? "تم مسح المفتاح بنجاح." : "Secret cleared.");
    } catch {
      setStatus("error");
      setSaveMessage(isAr ? "تعذر مسح المفتاح." : "Failed to clear secret.");
    }
  }

  async function handleTestConnection() {
    setTestState("testing");
    setTestMessage("");
    try {
      const res = await fetch("/api/admin/payment-gateway", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_connection" }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setTestState("error");
        setTestMessage(data?.error || (isAr ? "فشل الاتصال ببوابة الدفع." : "Connection test failed."));
        return;
      }
      setTestState("ok");
      const whNote = data.hasWebhookSecret
        ? isAr
          ? " — سر توقيع Webhook مُعدّ وجاهز."
          : " — Webhook signing secret is configured."
        : isAr
          ? " — تنبيه: لم يتم إدخال سر توقيع Webhook بعد."
          : " — Warning: Webhook signing secret is not configured yet.";
      setTestMessage(`${data.message || "Connected"}${whNote}`);
    } catch {
      setTestState("error");
      setTestMessage(isAr ? "تعذر الوصول إلى الخادم لاختبار الاتصال." : "Network error testing gateway.");
    }
  }

  async function handleRecheckTransaction(txId: string) {
    setRecheckingId(txId);
    setRecheckFeedback(null);
    try {
      const res = await fetch("/api/admin/payment-gateway", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "recheck_payment", transactionId: txId }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setRecheckFeedback({
          id: txId,
          ok: false,
          text: data?.error || (isAr ? "فشل فحص الحالة" : "Recheck failed"),
        });
      } else {
        setRecheckFeedback({
          id: txId,
          ok: true,
          text: isAr
            ? `الحالة المحدثة: ${data.status}${data.autoActivated ? " (تم التفعيل تلقائياً ✓)" : ""}`
            : `Updated: ${data.status}${data.autoActivated ? " (Auto-activated ✓)" : ""}`,
        });
        await loadData(true);
      }
    } catch {
      setRecheckFeedback({
        id: txId,
        ok: false,
        text: isAr ? "خطأ اتصال" : "Network error",
      });
    } finally {
      setRecheckingId(null);
    }
  }

  function copyText(id: string, text: string) {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  const webhookUrl = `${siteOrigin}/api/payments/tamqin/webhook`;

  const methodOptions: { key: keyof PaymentGatewayConfig["methods"]; ar: string; en: string }[] = [
    { key: "visa", ar: "فيزا (Visa)", en: "Visa" },
    { key: "mastercard", ar: "ماستركارد (Mastercard)", en: "Mastercard" },
    { key: "applePay", ar: "Apple Pay / Google Pay", en: "Apple Pay / Google Pay" },
    { key: "mada", ar: "بطاقة مدى (mada)", en: "mada Card" },
    { key: "bankTransfer", ar: "التحويل البنكي الرسمي", en: "Bank Transfer" },
    { key: "whatsappDirect", ar: "التفعيل المباشر عبر واتساب", en: "WhatsApp Direct" },
  ];

  const parsedRatePreview = Number(usdRateInput);
  const previewRate =
    Number.isFinite(parsedRatePreview) && parsedRatePreview > 0.5 && parsedRatePreview < 50
      ? parsedRatePreview
      : 3.75;

  const planPreviews = [
    { id: "monthly", ar: "الشهرية", en: "Monthly", sar: pricingSar.monthly },
    { id: "yearly", ar: "السنوية", en: "Annual", sar: pricingSar.yearly },
    { id: "lifetime-local", ar: "الدائمة المحلية", en: "Lifetime Local", sar: pricingSar.lifetimeLocal },
    { id: "lifetime-cloud", ar: "الدائمة الشاملة", en: "Lifetime Cloud", sar: pricingSar.lifetimeCloud },
    { id: "annual-maintenance", ar: "الصيانة السنوية", en: "Annual Maint.", sar: pricingSar.annualMaintenance },
  ];

  const paidLiveTxs = transactions.filter((t) => t.status === "PAID" && t.mode === "LIVE");
  const paidTestTxs = transactions.filter((t) => t.status === "PAID" && t.mode !== "LIVE");
  const pendingTxs = transactions.filter((t) => t.status === "PENDING" || t.status === "INITIATED");
  const totalLiveUsd = paidLiveTxs.reduce((acc, t) => acc + Number(t.amountUsd || 0), 0);
  const totalLiveSar = paidLiveTxs.reduce((acc, t) => acc + Number(t.sarAmount || 0), 0);

  function renderSourceBadge(source: SecretSource) {
    if (source === "ADMIN_DB_ENCRYPTED") {
      return (
        <span className="rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 text-[11px] font-bold">
          {isAr ? "مشفّر بالقاعدة (AES-256)" : "DB Encrypted (AES-256)"}
        </span>
      );
    }
    if (source === "SERVER_ENV") {
      return (
        <span className="rounded-full bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 px-2 py-0.5 text-[11px] font-bold">
          {isAr ? "ملف .env على السيرفر" : "Server .env"}
        </span>
      );
    }
    return (
      <span className="rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 px-2 py-0.5 text-[11px] font-bold">
        {isAr ? "غير مُعدّ" : "Not configured"}
      </span>
    );
  }

  function renderStatusBadge(txStatus: string) {
    switch (txStatus) {
      case "PAID":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 px-2.5 py-0.5 text-xs font-bold">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {isAr ? "مدفوع ومؤكّد" : "PAID"}
          </span>
        );
      case "PENDING":
      case "INITIATED":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 px-2.5 py-0.5 text-xs font-bold">
            <Clock className="h-3.5 w-3.5" />
            {isAr ? "قيد الانتظار" : "PENDING"}
          </span>
        );
      case "CANCELLED":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300 px-2.5 py-0.5 text-xs font-bold">
            <XCircle className="h-3.5 w-3.5" />
            {isAr ? "ملغي" : "CANCELLED"}
          </span>
        );
      case "REFUNDED":
      case "DISPUTED":
      case "FAILED":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300 px-2.5 py-0.5 text-xs font-bold">
            <AlertTriangle className="h-3.5 w-3.5" />
            {txStatus}
          </span>
        );
      default:
        return (
          <span className="rounded-full bg-slate-100 dark:bg-white/10 px-2.5 py-0.5 text-xs font-bold">
            {txStatus}
          </span>
        );
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-6"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-white/10 pb-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <CreditCard className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
            <h2 className="text-lg font-bold text-slate-950 dark:text-white">
              {isAr ? "بوابة الدفع الإلكتروني (تمكين — Tamqin)" : "Online Payment Gateway (Tamqin)"}
            </h2>
            {!loading && (
              <span
                className={`rounded-full px-3 py-0.5 text-xs font-extrabold ${
                  effectiveMode === "LIVE"
                    ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300"
                    : "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300"
                }`}
              >
                {effectiveMode === "LIVE"
                  ? isAr
                    ? "وضع الإنتاج الفعلي (LIVE)"
                    : "PRODUCTION LIVE"
                  : isAr
                    ? "وضع الاختبار (TEST / Sandbox)"
                    : "TEST / SANDBOX"}
              </span>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              className="h-4 w-4 accent-purple-600"
            />
            <span>{isAr ? "تفعيل الدفع الإلكتروني للعملاء" : "Enable Online Payments"}</span>
          </label>
        </div>

        {/* 1. Provider & Encrypted Credentials */}
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-purple-700 dark:text-cyan-400" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {isAr ? "1. ربط بوابة الدفع والمفاتيح المشفّرة (Server-Side Only)" : "1. Gateway Provider & Encrypted Server Keys"}
            </h3>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? "مزود بوابة الدفع" : "Payment Provider"}
              </label>
              <select
                value={form.provider}
                onChange={(e) => handleProviderChange(e.target.value as PaymentProvider)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-2.5 text-sm font-semibold"
              >
                <option value="TAMQIN">
                  {isAr
                    ? "تمكين (Tamqin — Visa / Mastercard / Apple Pay — USD)"
                    : "Tamqin (Visa / Mastercard / Apple Pay — USD)"}
                </option>
                <option value="MOYASAR">{isAr ? "مُيسّر (Moyasar)" : "Moyasar"}</option>
                <option value="TAP">{isAr ? "تاب (Tap Payments)" : "Tap Payments"}</option>
                <option value="STRIPE">{isAr ? "سترايب (Stripe)" : "Stripe"}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {form.provider === "TAMQIN"
                  ? isAr
                    ? "وضع التشغيل (يتحدد تلقائياً حسب نوع مفتاح تمكين)"
                    : "Environment Mode (Auto-locked by Tamqin key prefix)"
                  : isAr
                    ? "وضع التشغيل"
                    : "Environment Mode"}
              </label>

              {form.provider === "TAMQIN" ? (() => {
                const pasted = newApiKey.trim();
                const previewMode: "TEST" | "LIVE" = pasted.startsWith("tmq_live_")
                  ? "LIVE"
                  : pasted.startsWith("tmq_test_")
                    ? "TEST"
                    : effectiveMode;
                const willSwitchOnSave =
                  (pasted.startsWith("tmq_live_") && effectiveMode !== "LIVE") ||
                  (pasted.startsWith("tmq_test_") && effectiveMode !== "TEST");

                return (
                  <div className="space-y-1.5">
                    <div
                      className={`w-full rounded-xl border px-4 py-2.5 text-sm font-bold flex items-center justify-between gap-2 ${
                        previewMode === "LIVE"
                          ? "border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                          : "border-amber-300 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-500/10 text-amber-900 dark:text-amber-300"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 shrink-0" />
                        {previewMode === "LIVE"
                          ? isAr
                            ? "إنتاج فعلي (LIVE — تفعيل فوري وعمولات حقيقية)"
                            : "Production Live (Instant activation & real billing)"
                          : isAr
                            ? "تجريبي (TEST / Sandbox — معزول عن التراخيص الفعلية)"
                            : "Test / Sandbox (Isolated from live licenses)"}
                      </span>
                      {willSwitchOnSave && (
                        <span className="rounded-full bg-white/80 dark:bg-slate-900/70 px-2 py-0.5 text-[10px] font-extrabold">
                          {isAr ? "يتفعّل عند الحفظ" : "Applies on save"}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {isAr
                        ? "يتبدل الوضع تلقائياً عند لصق المفتاح: tmq_test_ = تجريبي | tmq_live_ = إنتاج فعلي (للانتقال للإنتاج الصق مفتاح tmq_live_... وسر Webhook الإنتاجي ثم اضغط حفظ)."
                        : "Mode switches automatically by key prefix: tmq_test_ = Sandbox | tmq_live_ = Production Live. Paste your tmq_live_ key & live webhook secret then save."}
                    </p>
                  </div>
                );
              })() : (
                <select
                  value={form.mode}
                  onChange={(e) => setForm({ ...form, mode: e.target.value as "TEST" | "LIVE" })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-2.5 text-sm font-semibold"
                >
                  <option value="TEST">{isAr ? "تجريبي (Test / Sandbox — لا يمس التراخيص الفعلية)" : "Test / Sandbox (Safe — no live licenses mutated)"}</option>
                  <option value="LIVE">{isAr ? "إنتاج فعلي (Live — تفعيل فوري وعمولات حقيقية)" : "Production Live (Instant activation & real billing)"}</option>
                </select>
              )}
            </div>

            {/* Secret API Key */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {isAr ? "مفتاح API السري (Tamqin API Key)" : "Secret API Key (Tamqin)"}
                </label>
                <div className="flex items-center gap-1.5">
                  {renderSourceBadge(keySource)}
                  {keySource === "ADMIN_DB_ENCRYPTED" && (
                    <button
                      type="button"
                      onClick={() => handleClearSecret("apiKey")}
                      title={isAr ? "مسح المفتاح المحفوظ" : "Clear saved key"}
                      className="text-red-500 hover:text-red-600 p-0.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="relative">
                <input
                  type={showApiKey ? "text" : "password"}
                  dir="ltr"
                  autoComplete="new-password"
                  value={newApiKey}
                  onChange={(e) => setNewApiKey(e.target.value)}
                  placeholder={
                    hasSecretKey
                      ? isAr
                        ? `محفوظ (${apiKeyPreview}) — اتركه فارغاً أو الصق مفتاحاً جديداً`
                        : `Saved (${apiKeyPreview}) — leave blank or paste new key`
                      : "tmq_test_... / tmq_live_..."
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 pe-10 text-sm font-mono text-slate-950 dark:text-cyan-300"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  className="absolute inset-y-0 end-2.5 flex items-center text-slate-500 hover:text-slate-800 dark:hover:text-white"
                  aria-label="Toggle visibility"
                >
                  {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Webhook Signing Secret */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {isAr ? "سر توقيع الإشعارات (X-Tamqin-Signature Secret)" : "Webhook Signing Secret (wh_tmq_...)"}
                </label>
                <div className="flex items-center gap-1.5">
                  {renderSourceBadge(webhookSecretSource)}
                  {webhookSecretSource === "ADMIN_DB_ENCRYPTED" && (
                    <button
                      type="button"
                      onClick={() => handleClearSecret("webhookSecret")}
                      title={isAr ? "مسح سر التوقيع" : "Clear webhook secret"}
                      className="text-red-500 hover:text-red-600 p-0.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="relative">
                <input
                  type={showWebhookSecret ? "text" : "password"}
                  dir="ltr"
                  autoComplete="new-password"
                  value={newWebhookSecret}
                  onChange={(e) => setNewWebhookSecret(e.target.value)}
                  placeholder={
                    hasWebhookSecret
                      ? isAr
                        ? `محفوظ (${webhookSecretPreview}) — اتركه فارغاً أو الصق سراً جديداً`
                        : `Saved (${webhookSecretPreview}) — leave blank or paste new secret`
                      : "wh_tmq_..."
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 pe-10 text-sm font-mono text-slate-950 dark:text-cyan-300"
                />
                <button
                  type="button"
                  onClick={() => setShowWebhookSecret((v) => !v)}
                  className="absolute inset-y-0 end-2.5 flex items-center text-slate-500 hover:text-slate-800 dark:hover:text-white"
                  aria-label="Toggle visibility"
                >
                  {showWebhookSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* API Endpoint URL */}
            <div className={form.provider === "TAMQIN" ? "sm:col-span-2" : ""}>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {isAr ? "نقطة إنشاء الدفعة (API Endpoint URL)" : "Payments API Endpoint URL"}
                </label>
                {form.provider === "TAMQIN" && form.apiBaseUrl !== TAMQIN_DEFAULT_API_URL && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, apiBaseUrl: TAMQIN_DEFAULT_API_URL })}
                    className="text-[11px] font-bold text-purple-700 dark:text-cyan-400 hover:underline"
                  >
                    {isAr ? "استعادة الرابط الافتراضي لتمكين" : "Reset to Tamqin default"}
                  </button>
                )}
              </div>
              <input
                type="text"
                dir="ltr"
                value={form.apiBaseUrl}
                onChange={(e) => setForm({ ...form, apiBaseUrl: e.target.value })}
                placeholder={TAMQIN_DEFAULT_API_URL}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-white"
              />
            </div>

            {form.provider !== "TAMQIN" && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "المفتاح العام (Publishable Key)" : "Publishable API Key"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.publishableKey}
                  onChange={(e) => setForm({ ...form, publishableKey: e.target.value })}
                  placeholder="pk_test_... / pk_live_..."
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-cyan-300"
                />
              </div>
            )}
          </div>
        </div>

        {/* 2. USD Exchange Rate & Live Conversion Preview */}
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {isAr ? "2. عملة التحصيل وسعر صرف الدولار (USD Settlement)" : "2. USD Settlement & Exchange Rate"}
              </h3>
            </div>
            <span className="rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 px-3 py-0.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
              {isAr ? "العملة المعتمدة في تمكين: USD فقط (حد أدنى $2.00)" : "Tamqin Settlement Currency: USD Only (Min $2.00)"}
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-3 items-start">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? "سعر صرف 1 دولار بالريال (SAR / 1 USD)" : "Exchange Rate (SAR per 1 USD)"}
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                max="20"
                dir="ltr"
                value={usdRateInput}
                onChange={(e) => setUsdRateInput(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-mono font-bold text-slate-950 dark:text-white"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {isAr
                  ? "السعر الرسمي الثابت 3.75 ريال/دولار. يُحتسب المبلغ في الخادم فقط لمنع أي تلاعب."
                  : "Official peg is 3.75 SAR/USD. All amounts are calculated strictly server-side."}
              </p>
            </div>

            <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-5 gap-2">
              {planPreviews.map((p) => {
                const conv = sarToUsdMinor(p.sar, previewRate);
                return (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 p-2.5 text-center"
                  >
                    <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 truncate">
                      {isAr ? p.ar : p.en}
                    </p>
                    <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 font-mono mt-1" dir="ltr">
                      ${conv.usdFormatted}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono" dir="ltr">
                      {p.sar} SAR
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 3. Enabled Checkout Payment Methods */}
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-white/10">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            {isAr ? "3. خيارات الدفع المفعّلة في صفحة الدفع" : "3. Enabled Checkout Payment Options"}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {methodOptions.map((m) => (
              <label
                key={m.key}
                className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-white/15 px-3.5 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <input
                  type="checkbox"
                  checked={form.methods[m.key]}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      methods: { ...form.methods, [m.key]: e.target.checked },
                    })
                  }
                  className="h-4 w-4 accent-purple-600"
                />
                <span>{isAr ? m.ar : m.en}</span>
              </label>
            ))}
          </div>
        </div>

        {/* 4. Official Bank Transfer Details */}
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-purple-700 dark:text-cyan-400" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {isAr ? "4. بيانات الحساب البنكي للتحويل (اختياري)" : "4. Official Bank Transfer Details (Optional)"}
            </h3>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? "اسم البنك" : "Bank Name"}
              </label>
              <input
                type="text"
                value={form.bankInfo.bankName}
                onChange={(e) => setForm({ ...form, bankInfo: { ...form.bankInfo, bankName: e.target.value } })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? "اسم المستفيد" : "Account Holder"}
              </label>
              <input
                type="text"
                value={form.bankInfo.accountHolder}
                onChange={(e) => setForm({ ...form, bankInfo: { ...form.bankInfo, accountHolder: e.target.value } })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? "رقم الآيبان (IBAN)" : "IBAN"}
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.bankInfo.iban}
                onChange={(e) => setForm({ ...form, bankInfo: { ...form.bankInfo, iban: e.target.value } })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-mono text-slate-950 dark:text-white"
              />
            </div>
          </div>
        </div>

        {/* 5. Webhook Security & Live Connection Test Box */}
        <div className="rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>
                {isAr
                  ? "رابط إشعارات الدفع الموثّق (Webhook URL — يُرسل تلقائياً مع كل دفعة):"
                  : "Verified Webhook Endpoint (Sent automatically with every payment):"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => copyText("webhook_url", webhookUrl)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              {copiedId === "webhook_url" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  {isAr ? "تم النسخ" : "Copied"}
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  {isAr ? "نسخ الرابط" : "Copy URL"}
                </>
              )}
            </button>
          </div>
          <p
            className="font-mono text-slate-700 dark:text-cyan-300 bg-white dark:bg-slate-950/70 rounded-lg border border-slate-200 dark:border-white/10 px-3 py-2 break-all"
            dir="ltr"
          >
            POST {webhookUrl}
          </p>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
            {isAr
              ? "حماية مزدوجة: يتحقق الخادم من توقيع X-Tamqin-Signature (HMAC-SHA256) ثم يعيد التحقق المباشر من بوابة تمكين عبر GET /payments/{id} ومطابقة المبلغ والمرجع قبل التفعيل. المفاتيح تُحفظ مشفّرة بالكامل ولا تظهر أبداً في المتصفح."
              : "Defense-in-Depth: Every webhook is verified with constant-time X-Tamqin-Signature (HMAC-SHA256) AND server-to-server GET /payments/{id} amount/reference re-verification. Secrets stay encrypted on server."}
          </p>
        </div>

        {/* Save + Test Action Bar */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={status === "saving"}
            className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-semibold px-6 py-2.5 text-sm disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {status === "saving"
              ? isAr
                ? "جاري الحفظ والتشفير..."
                : "Encrypting & Saving..."
              : isAr
                ? "حفظ إعدادات ومفاتيح الدفع"
                : "Save Payment Settings & Keys"}
          </button>

          <button
            type="button"
            disabled={testState === "testing" || !hasSecretKey}
            onClick={handleTestConnection}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-white/10 text-slate-900 dark:text-white font-semibold px-5 py-2.5 text-sm disabled:opacity-50"
          >
            <PlugZap className={`h-4 w-4 text-purple-600 dark:text-cyan-400 ${testState === "testing" ? "animate-pulse" : ""}`} />
            {testState === "testing"
              ? isAr
                ? "جاري الفحص..."
                : "Testing..."
              : isAr
                ? "اختبار الاتصال ببوابة تمكين"
                : "Test Tamqin Connection"}
          </button>

          {status === "saved" && saveMessage && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {saveMessage}
            </span>
          )}
          {status === "error" && saveMessage && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600 dark:text-red-400">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {saveMessage}
            </span>
          )}
        </div>

        {testMessage && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-bold flex items-center gap-2 ${
              testState === "ok"
                ? "bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                : "bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300"
            }`}
          >
            {testState === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{testMessage}</span>
          </div>
        )}
      </form>

      {/* 6. Tamqin Payment Transactions Ledger */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <Receipt className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
            <div>
              <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                {isAr ? "سجل معاملات الدفع الإلكتروني (Tamqin Ledger)" : "Online Payment Transactions Ledger"}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? "آخر 40 معاملة دفع موثّقة مع حالة التفعيل التلقائي وإمكانية إعادة الفحص المباشر من بوابة تمكين"
                  : "Latest 40 verified transactions with auto-activation status and live Tamqin re-check"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {isAr ? "تحديث السجل" : "Refresh Ledger"}
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 p-3.5">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? "المدفوعات الفعلية المؤكّدة (LIVE)" : "Confirmed LIVE Revenue"}
            </p>
            <p className="mt-1 text-lg font-extrabold text-emerald-700 dark:text-emerald-400 font-mono" dir="ltr">
              ${totalLiveUsd.toFixed(2)} USD
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isAr
                ? `${paidLiveTxs.length} معاملة فعلية (≈ ${totalLiveSar.toLocaleString("en-US")} ريال)`
                : `${paidLiveTxs.length} live orders (≈ ${totalLiveSar.toLocaleString("en-US")} SAR)`}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 p-3.5">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? "المعاملات الاختبارية المؤكّدة (TEST)" : "Confirmed TEST Payments"}
            </p>
            <p className="mt-1 text-lg font-extrabold text-amber-600 dark:text-amber-400">
              {paidTestTxs.length}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isAr ? "معاملات Sandbox لا تمس التراخيص الفعلية" : "Sandbox tests (isolated from live licenses)"}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 p-3.5">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? "بانتظار التأكيد (PENDING)" : "Pending Confirmation"}
            </p>
            <p className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
              {pendingTxs.length}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isAr ? "يمكنك الضغط على «فحص الحالة» للتحقق فوراً" : "Click Re-check to sync directly from Tamqin"}
            </p>
          </div>
        </div>

        {/* Transactions Table */}
        {loading ? (
          <div className="py-10 text-center text-sm text-slate-500">
            {isAr ? "جاري تحميل سجل المدفوعات..." : "Loading payment transactions..."}
          </div>
        ) : transactions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/15 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {isAr
              ? "لا توجد معاملات دفع إلكتروني مسجّلة حتى الآن. بعد حفظ مفاتيح تمكين واختبار أول دفعة ستظهر هنا فوراً."
              : "No online payment transactions recorded yet."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3 font-bold text-start">{isAr ? "المرجع / تمكين" : "Ref / Tamqin ID"}</th>
                  <th className="py-2.5 px-3 font-bold text-start">{isAr ? "العميل / المطعم" : "Customer / Business"}</th>
                  <th className="py-2.5 px-3 font-bold text-start">{isAr ? "الباقة" : "Plan"}</th>
                  <th className="py-2.5 px-3 font-bold text-start">{isAr ? "المبلغ" : "Amount"}</th>
                  <th className="py-2.5 px-3 font-bold text-start">{isAr ? "الحالة والتفعيل" : "Status & Activation"}</th>
                  <th className="py-2.5 px-3 font-bold text-start">{isAr ? "التاريخ" : "Date"}</th>
                  <th className="py-2.5 px-3 font-bold text-start">{isAr ? "إجراء" : "Action"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.03]">
                    <td className="py-3 px-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-extrabold text-purple-700 dark:text-cyan-400" dir="ltr">
                          {tx.referenceCode}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                            tx.mode === "LIVE"
                              ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300"
                              : "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300"
                          }`}
                        >
                          {tx.mode}
                        </span>
                      </div>
                      {tx.providerPaymentId && (
                        <button
                          type="button"
                          onClick={() => copyText(tx.id, tx.providerPaymentId!)}
                          title={tx.providerPaymentId}
                          className="mt-1 inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white"
                          dir="ltr"
                        >
                          <span className="truncate max-w-[140px]">{tx.providerPaymentId}</span>
                          {copiedId === tx.id ? (
                            <Check className="h-3 w-3 text-emerald-500 shrink-0" />
                          ) : (
                            <Copy className="h-3 w-3 shrink-0" />
                          )}
                        </button>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {tx.businessName || tx.customerName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {tx.customerName} {tx.customerPhone ? `· ${tx.customerPhone}` : ""}
                      </p>
                      {tx.referralCode && (
                        <span className="inline-block mt-0.5 rounded bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-300 px-1.5 py-0.5 text-[10px] font-mono font-bold">
                          ref: {tx.referralCode}
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top font-semibold text-slate-800 dark:text-slate-200 max-w-[170px]">
                      {tx.planName}
                    </td>

                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <p className="font-mono font-extrabold text-slate-950 dark:text-white" dir="ltr">
                        ${tx.amountUsd} {tx.currency}
                      </p>
                      {tx.sarAmount > 0 && (
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400" dir="ltr">
                          {tx.sarAmount} SAR
                        </p>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top space-y-1">
                      <div>{renderStatusBadge(tx.status)}</div>
                      {tx.autoActivated && (
                        <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                          {isAr ? "مفعّل على الكاشير تلقائياً ✓" : "Auto-activated on POS ✓"}
                        </p>
                      )}
                      {tx.webhookVerifiedAt && (
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {isAr ? "مؤكّد عبر Webhook ✓" : "Webhook verified ✓"}
                        </p>
                      )}
                      {tx.activationNote && !tx.autoActivated && (
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 max-w-[210px] leading-snug">
                          {tx.activationNote}
                        </p>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top whitespace-nowrap text-slate-600 dark:text-slate-400">
                      {new Date(tx.createdAt).toLocaleString(isAr ? "ar-SA" : "en-US", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </td>

                    <td className="py-3 px-3 align-top">
                      {tx.providerPaymentId ? (
                        <div className="space-y-1">
                          <button
                            type="button"
                            disabled={recheckingId === tx.id}
                            onClick={() => handleRecheckTransaction(tx.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-white/15 px-2.5 py-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3 w-3 ${recheckingId === tx.id ? "animate-spin" : ""}`} />
                            {isAr ? "فحص الحالة" : "Re-check"}
                          </button>
                          {recheckFeedback?.id === tx.id && (
                            <p
                              className={`text-[10px] font-bold ${
                                recheckFeedback.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"
                              }`}
                            >
                              {recheckFeedback.text}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
