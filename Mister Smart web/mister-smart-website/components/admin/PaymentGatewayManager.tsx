"use client";

import { useEffect, useState } from "react";
import { CreditCard, Save, CheckCircle2, ShieldCheck, Building2 } from "lucide-react";
import { DEFAULT_PAYMENT_GATEWAY, type PaymentGatewayConfig, type PaymentProvider } from "@/lib/payment-config";

export function PaymentGatewayManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [form, setForm] = useState<PaymentGatewayConfig>(DEFAULT_PAYMENT_GATEWAY);
  const [hasSecretKey, setHasSecretKey] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    fetch("/api/admin/payment-gateway")
      .then((r) => r.json())
      .then((d) => {
        if (d?.config) setForm(d.config);
        setHasSecretKey(Boolean(d?.hasSecretKey));
      })
      .catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    try {
      const res = await fetch("/api/admin/payment-gateway", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error();
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  const methodOptions: { key: keyof PaymentGatewayConfig["methods"]; ar: string; en: string }[] = [
    { key: "mada", ar: "بطاقة مدى (mada)", en: "mada Card" },
    { key: "visa", ar: "فيزا (Visa)", en: "Visa" },
    { key: "mastercard", ar: "ماستركارد (Mastercard)", en: "Mastercard" },
    { key: "applePay", ar: "Apple Pay", en: "Apple Pay" },
    { key: "bankTransfer", ar: "التحويل البنكي الرسمي", en: "Bank Transfer" },
    { key: "whatsappDirect", ar: "التفعيل المباشر عبر واتساب", en: "WhatsApp Direct" },
  ];

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-white/10 pb-4">
        <div className="flex items-center gap-2">
          <CreditCard className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">
            {isAr ? "خيارات الدفع وربط مفاتيح الدفع (API)" : "Payment Options & Gateway API Keys"}
          </h2>
        </div>
        <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            className="h-4 w-4 accent-purple-600"
          />
          <span>{isAr ? "تفعيل بوابة الدفع الإلكتروني" : "Enable Online Payment Gateway"}</span>
        </label>
      </div>

      {/* 1. Enabled Payment Methods */}
      <div className="space-y-3">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
          {isAr ? "1. خيارات الدفع المفعّلة في صفحة الدفع" : "1. Enabled Checkout Payment Options"}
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

      {/* 2. API Keys & Provider */}
      <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-white/10">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
          {isAr ? "2. ربط مفاتيح بوابة الدفع (API)" : "2. Payment Gateway API Connection"}
        </h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "مزود بوابة الدفع" : "Payment Provider"}
            </label>
            <select
              value={form.provider}
              onChange={(e) => setForm({ ...form, provider: e.target.value as PaymentProvider })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-2.5 text-sm font-semibold"
            >
              <option value="MOYASAR">{isAr ? "مُيسّر (Moyasar — مدى / Apple Pay / Visa)" : "Moyasar (Mada / Apple Pay / Visa)"}</option>
              <option value="TAP">{isAr ? "تاب (Tap Payments — الخليج والعالم)" : "Tap Payments (GCC & Global)"}</option>
              <option value="STRIPE">{isAr ? "سترايب (Stripe — دولي)" : "Stripe (International)"}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "وضع التشغيل" : "Environment Mode"}
            </label>
            <select
              value={form.mode}
              onChange={(e) => setForm({ ...form, mode: e.target.value as "TEST" | "LIVE" })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-2.5 text-sm font-semibold"
            >
              <option value="TEST">{isAr ? "تجريبي (Test / Sandbox)" : "Test / Sandbox"}</option>
              <option value="LIVE">{isAr ? "إنتاج فعلي (Live)" : "Production Live"}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "المفتاح العام للبوابة (Publishable API Key)" : "Publishable API Key"}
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

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? "رابط API الأساسي (API Base URL)" : "API Base URL"}
            </label>
            <input
              type="text"
              dir="ltr"
              value={form.apiBaseUrl}
              onChange={(e) => setForm({ ...form, apiBaseUrl: e.target.value })}
              placeholder="https://api.moyasar.com/v1"
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-white"
            />
          </div>
        </div>
      </div>

      {/* 3. Official Bank Transfer Details */}
      <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-white/10">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-purple-700 dark:text-cyan-400" />
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            {isAr ? "3. بيانات الحساب البنكي للتحويل (اختياري)" : "3. Official Bank Transfer Details (Optional)"}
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

      {/* Security Status Box */}
      <div className="rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 p-4 space-y-1.5 text-xs">
        <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          <span>
            {hasSecretKey
              ? isAr
                ? "المفتاح السري (PAYMENT_GATEWAY_SECRET_KEY) مُعدّ بنجاح في الخادم."
                : "PAYMENT_GATEWAY_SECRET_KEY is configured on the server."
              : isAr
                ? "المفتاح السري (PAYMENT_GATEWAY_SECRET_KEY) يُضاف في ملف .env على الخادم فقط لأعلى درجات الأمان."
                : "Add PAYMENT_GATEWAY_SECRET_KEY in .env on the server for maximum security."}
          </span>
        </div>
        <p className="font-mono text-slate-600 dark:text-slate-300" dir="ltr">
          Webhook URL: POST /api/payments/webhook
        </p>
      </div>

      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={status === "saving"}
          className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-semibold px-6 py-2.5 text-sm disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {status === "saving" ? "..." : isAr ? "حفظ خيارات الدفع والمفاتيح" : "Save Payment Options & Keys"}
        </button>
        {status === "saved" && (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            {isAr ? "تم حفظ إعدادات الدفع بنجاح." : "Payment settings saved."}
          </span>
        )}
        {status === "error" && (
          <span className="text-sm font-semibold text-red-600">{isAr ? "تعذر الحفظ." : "Failed to save."}</span>
        )}
      </div>
    </form>
  );
}
