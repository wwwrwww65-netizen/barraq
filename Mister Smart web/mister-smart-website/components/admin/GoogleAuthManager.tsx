"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, Save, CheckCircle2, MailCheck } from "lucide-react";
import { DEFAULT_GOOGLE_AUTH_CONFIG, type GoogleAuthConfig } from "@/lib/google-auth-config";

export function GoogleAuthManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [form, setForm] = useState<GoogleAuthConfig>(DEFAULT_GOOGLE_AUTH_CONFIG);
  const [hasSecret, setHasSecret] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    fetch("/api/admin/google-auth")
      .then((r) => r.json())
      .then((d) => {
        if (d?.config) setForm(d.config);
        setHasSecret(Boolean(d?.hasClientSecret));
      })
      .catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    try {
      const res = await fetch("/api/admin/google-auth", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setHasSecret(Boolean(data?.hasClientSecret));
      setForm((prev) => ({ ...prev, clientSecret: "" }));
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MailCheck className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">
            {isAr ? "تفعيل التحقق والدخول عبر Google (OAuth 2.0)" : "Google Sign-In & Verification (OAuth 2.0)"}
          </h2>
        </div>
        <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            className="h-4 w-4 accent-purple-600"
          />
          <span>{isAr ? "تفعيل التحقق الإجباري عبر Google للمسوقين" : "Require Google Verification for Marketers"}</span>
        </label>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
          {isAr ? "معرف العميل من Google Cloud (Google Client ID)" : "Google Client ID"}
        </label>
        <input
          type="text"
          dir="ltr"
          value={form.clientId}
          onChange={(e) => setForm({ ...form, clientId: e.target.value })}
          placeholder="xxxxxxxxxxxx-xxxxxxxxxxxxxxxx.apps.googleusercontent.com"
          className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-cyan-300"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
          {isAr ? "المفتاح السري من Google Cloud (Google Client Secret)" : "Google Client Secret"}
        </label>
        <input
          type="password"
          dir="ltr"
          value={form.clientSecret}
          onChange={(e) => setForm({ ...form, clientSecret: e.target.value })}
          placeholder={
            hasSecret
              ? isAr
                ? "•••••••••••• (محفوظ ومشفر — اتركه فارغاً للإبقاء عليه)"
                : "•••••••••••• (Saved & encrypted — leave blank to keep)"
              : "GOCSPX-xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
          }
          className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-cyan-300"
        />
      </div>

      <div className="rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 p-4 space-y-1.5 text-xs">
        <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          <span>
            {hasSecret
              ? isAr
                ? "المفتاح السري (GOOGLE_CLIENT_SECRET) مُعدّ بنجاح في الخادم."
                : "GOOGLE_CLIENT_SECRET is configured on the server."
              : isAr
                ? "أضف GOOGLE_CLIENT_SECRET في ملف .env عند تفعيل Google Cloud للإنتاج."
                : "Add GOOGLE_CLIENT_SECRET in .env when activating Google Cloud in production."}
          </span>
        </div>
        <p className="font-mono text-slate-600 dark:text-slate-300" dir="ltr">
          Authorized Redirect URI: /api/auth/google/callback
        </p>
      </div>

      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={status === "saving"}
          className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-semibold px-6 py-2.5 text-sm disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {status === "saving" ? "..." : isAr ? "حفظ إعدادات Google" : "Save Google Settings"}
        </button>
        {status === "saved" && (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            {isAr ? "تم حفظ إعدادات Google بنجاح." : "Google settings saved."}
          </span>
        )}
        {status === "error" && (
          <span className="text-sm font-semibold text-red-600">{isAr ? "تعذر الحفظ." : "Failed to save."}</span>
        )}
      </div>
    </form>
  );
}
