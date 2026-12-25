"use client";

import { useState } from "react";
import { UserPlus, CheckCircle2, Copy, Check, Eye, EyeOff, KeyRound } from "lucide-react";

interface CreatedMarketerResult {
  fullName: string;
  username: string;
  password: string;
  referralCode: string;
  referralLink: string;
}

export function AdminCreateMarketerForm({
  locale,
  existingMarketers = [],
  onCreated,
}: {
  locale: "ar" | "en";
  existingMarketers?: Array<{ id: string; fullName: string; code?: string }>;
  onCreated: () => void;
}) {
  const isAr = locale === "ar";
  const [form, setForm] = useState({
    fullName: "",
    username: "",
    password: "",
    phone: "",
    city: "",
    referralCode: "",
    referredByMarketerId: "",
    activateImmediately: true,
  });
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [created, setCreated] = useState<CreatedMarketerResult | null>(null);
  const [copied, setCopied] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("loading");
    setErrorMsg("");
    setCreated(null);

    try {
      const res = await fetch("/api/admin/marketers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || (isAr ? "تعذر إنشاء الحساب." : "Failed to create marketer."));
        setStatus("error");
        return;
      }

      setCreated({
        fullName: data.marketer.fullName,
        username: data.marketer.username,
        password: form.password,
        referralCode: data.marketer.referralCode,
        referralLink: data.marketer.referralLink,
      });
      setForm({
        fullName: "",
        username: "",
        password: "",
        phone: "",
        city: "",
        referralCode: "",
        referredByMarketerId: "",
        activateImmediately: true,
      });
      setStatus("idle");
      onCreated();
    } catch {
      setErrorMsg(isAr ? "تعذر الاتصال بالخادم." : "Network error.");
      setStatus("error");
    }
  }

  function copyCredentials() {
    if (!created) return;
    const text = isAr
      ? `بيانات دخول المسوق (${created.fullName}):\nرابط الدخول: ${window.location.origin}/ar/marketer\nاسم المستخدم: ${created.username}\nكلمة المرور: ${created.password}\nرابط الإحالة الخاص بك: ${created.referralLink}`
      : `Marketer Credentials (${created.fullName}):\nLogin: ${window.location.origin}/en/marketer\nUsername: ${created.username}\nPassword: ${created.password}\nReferral Link: ${created.referralLink}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <div className="rounded-2xl border border-purple-300/60 dark:border-cyan-400/30 bg-white dark:bg-[#0B1026] p-6 space-y-5 shadow-sm">
      <div className="flex items-center gap-2.5">
        <div className="h-10 w-10 rounded-xl btn-brand-gradient text-white flex items-center justify-center shrink-0">
          <UserPlus className="h-5 w-5" />
        </div>
        <div>
          <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
            {isAr ? "إنشاء حساب مسوق جديد يدوياً (من الإدارة)" : "Create New Marketer Account Manually"}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {isAr
              ? "أنشئ حساب مسوق مباشرة باسم مستخدم وكلمة مرور ورابط إحالة جاهز، بالإضافة لإمكانية تسجيل المسوقين بأنفسهم."
              : "Create a marketer directly with username, password, and active referral link."}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              {isAr ? "الاسم الكامل للمسوق *" : "Full Name *"}
            </label>
            <input
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder={isAr ? "مثال: أحمد محمد السالم" : "e.g. Ahmed Salem"}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              {isAr ? "اسم المستخدم (أو البريد الإلكتروني) *" : "Username (or Email) *"}
            </label>
            <input
              required
              minLength={3}
              dir="ltr"
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="ahmed_sales"
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-mono text-slate-950 dark:text-cyan-300"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              {isAr ? "كلمة المرور *" : "Password *"}
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                dir="ltr"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="••••••"
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 pe-10 py-2.5 text-sm font-mono text-slate-950 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute top-2.5 end-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                aria-label="Toggle password"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              {isAr ? "رقم الجوال (اختياري)" : "Phone (optional)"}
            </label>
            <input
              dir="ltr"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="+966 5X XXX XXXX"
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              {isAr ? "المدينة (اختياري)" : "City (optional)"}
            </label>
            <input
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              placeholder={isAr ? "الرياض" : "Riyadh"}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              {isAr ? "كود الإحالة المخصص (اختياري — يُولّد تلقائياً)" : "Custom Referral Code (optional)"}
            </label>
            <input
              dir="ltr"
              value={form.referralCode}
              onChange={(e) => setForm({ ...form, referralCode: e.target.value })}
              placeholder="AHMED2026"
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-mono uppercase text-slate-950 dark:text-white"
            />
          </div>

          {existingMarketers.length > 0 && (
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                {isAr ? "المسوق الداعي / قائد الفريق (اختياري)" : "Sponsoring Marketer / Team Leader (optional)"}
              </label>
              <select
                value={form.referredByMarketerId}
                onChange={(e) => setForm({ ...form, referredByMarketerId: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm font-medium"
              >
                <option value="">{isAr ? "بدون مسوق داعي (مسوق مستقل)" : "No Sponsor (Independent Marketer)"}</option>
                {existingMarketers.map((em) => (
                  <option key={em.id} value={em.id}>
                    {em.fullName} {em.code ? `(${em.code})` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.activateImmediately}
              onChange={(e) => setForm({ ...form, activateImmediately: e.target.checked })}
              className="h-4 w-4 accent-purple-600"
            />
            <span>{isAr ? "تفعيل الحساب ورابط الإحالة فوراً" : "Activate account & referral link immediately"}</span>
          </label>

          <button
            type="submit"
            disabled={status === "loading"}
            className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-6 py-2.5 text-sm shadow-md shadow-purple-500/20 disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            <span>
              {status === "loading"
                ? isAr
                  ? "جاري الإنشاء..."
                  : "Creating..."
                : isAr
                  ? "إنشاء حساب المسوق الآن"
                  : "Create Marketer Account"}
            </span>
          </button>
        </div>

        {status === "error" && errorMsg && (
          <p className="text-xs font-bold text-red-600 dark:text-red-400">{errorMsg}</p>
        )}
      </form>

      {/* Instant Copyable Credentials Box */}
      {created && (
        <div className="rounded-2xl border border-emerald-400/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              {isAr ? `تم إنشاء حساب المسوق «${created.fullName}» بنجاح!` : `Marketer "${created.fullName}" created!`}
            </span>
            <button
              type="button"
              onClick={copyCredentials}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 text-xs font-bold"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? (isAr ? "تم النسخ!" : "Copied!") : isAr ? "نسخ بيانات الدخول والرابط" : "Copy Credentials"}</span>
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-3 text-xs font-mono bg-white/80 dark:bg-slate-900/70 rounded-xl p-3 text-slate-900 dark:text-slate-100" dir="ltr">
            <div>
              <span className="text-slate-500">Username: </span>
              <strong>{created.username}</strong>
            </div>
            <div>
              <span className="text-slate-500">Password: </span>
              <strong>{created.password}</strong>
            </div>
            <div className="truncate">
              <span className="text-slate-500">Link: </span>
              <strong className="text-purple-700 dark:text-cyan-300">{created.referralLink}</strong>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
