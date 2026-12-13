"use client";

import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { DEFAULT_PRICING_SAR, type EditablePricing } from "@/lib/currency";

export function PricingManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [form, setForm] = useState<EditablePricing>(DEFAULT_PRICING_SAR);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    fetch("/api/public/pricing")
      .then((r) => r.json())
      .then((data) => {
        if (data?.pricing) setForm(data.pricing);
      })
      .catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    setErrorMsg("");
    try {
      const res = await fetch("/api/public/pricing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        if (res.status === 401) {
          setErrorMsg(
            isAr
              ? "انتهت جلسة المدير (أو تم تسجيل الدخول بحساب مسوق). حدّث الصفحة وسجّل الدخول كمدير."
              : "Admin session expired. Refresh and sign in as admin."
          );
        } else {
          setErrorMsg(isAr ? "تعذر حفظ الأسعار." : "Failed to save prices.");
        }
        setStatus("error");
        return;
      }
      setStatus("saved");
    } catch {
      setErrorMsg(isAr ? "تعذر الاتصال بالخادم." : "Network error.");
      setStatus("error");
    }
  }

  const fields: { key: keyof EditablePricing; ar: string; en: string }[] = [
    { key: "monthly", ar: "الباقة الشهرية (ر.س)", en: "Monthly Plan (SAR)" },
    { key: "yearly", ar: "الباقة السنوية (ر.س)", en: "Annual Plan (SAR)" },
    { key: "lifetimeLocal", ar: "النسخة الدائمة المحلية (ر.س)", en: "Lifetime Local (SAR)" },
    { key: "lifetimeCloud", ar: "النسخة الدائمة الشاملة محلي + سحابي (ر.س)", en: "Lifetime Local + Cloud (SAR)" },
    { key: "annualMaintenance", ar: "رسوم الصيانة والدعم السنوية للنسخة الشاملة (ر.س)", en: "Annual Maintenance & Support Fee (SAR)" },
  ];

  return (
    <form onSubmit={handleSave} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 bg-white dark:bg-slate-900 space-y-5">
      <div>
        <h2 className="text-xl font-bold">
          {isAr ? "التحكم بأسعار الباقات (بالريال السعودي — تُحوّل تلقائياً لباقي العملات)" : "Manage Package Pricing (Base SAR — Auto-converted to all currencies)"}
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          {isAr
            ? "أي تعديل تحفظه هنا ينعكس فوراً في الصفحة الرئيسية وصفحة البرامج وبجميع العملات الدولية."
            : "Any saved change reflects immediately on the Home & Products pages across all supported currencies."}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map((f) => (
          <div key={f.key}>
            <label className="block text-sm font-medium mb-1">{isAr ? f.ar : f.en}</label>
            <input
              type="number"
              min={0}
              step="1"
              required
              value={form[f.key]}
              onChange={(e) => setForm({ ...form, [f.key]: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-4 py-2.5 text-sm font-semibold"
            />
          </div>
        ))}
      </div>

      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={status === "saving"}
          className="inline-flex items-center gap-2 rounded-xl bg-brand-blue hover:bg-blue-700 text-white font-semibold px-6 py-2.5 text-sm disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {status === "saving" ? (isAr ? "جاري الحفظ..." : "Saving...") : isAr ? "حفظ الأسعار" : "Save Prices"}
        </button>

        {status === "saved" && (
          <span className="text-sm font-medium text-emerald-600">
            {isAr ? "تم حفظ الأسعار وتحديث الموقع بنجاح." : "Prices saved and updated live."}
          </span>
        )}
        {status === "error" && (
          <span className="text-sm font-medium text-red-600">
            {errorMsg || (isAr ? "تعذر حفظ الأسعار." : "Failed to save prices.")}
          </span>
        )}
      </div>
    </form>
  );
}
