"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AlertCircle } from "lucide-react";

function LoginFormInner() {
  const params = useParams<{ locale: string }>();
  const searchParams = useSearchParams();
  const locale = params?.locale === "en" ? "en" : "ar";
  const isAr = locale === "ar";
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handoffState = searchParams.get("handoff");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    setLoading(false);
    if (!res.ok) {
      setError(
        isAr
          ? "بيانات الدخول غير صحيحة. يمكنك الدخول برقم الجوال أو البريد المسجل في البرنامج أو الموقع."
          : "Invalid credentials. Use your registered phone number or email."
      );
      return;
    }
    const data = await res.json();
    const role = data?.user?.role;
    if (role === "MARKETER") {
      router.push(`/${locale}/marketer`);
    } else if (role && role !== "CUSTOMER") {
      router.push(`/${locale}/admin`);
    } else {
      router.push(`/${locale}/account`);
    }
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1026] p-8 space-y-5 shadow-sm">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "تسجيل الدخول" : "Sign In"}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {isAr
              ? "حساب واحد للبرنامج والموقع — ادخل بنفس رقم الجوال أو البريد وكلمة المرور."
              : "One unified account for Desktop POS and Web Portal."}
          </p>
        </div>

        {(handoffState === "expired" || handoffState === "invalid") && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3.5 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              {isAr
                ? "انتهت صلاحية رابط الدخول المؤقت من البرنامج (صالح لدقيقتين). سجّل الدخول برقم جوالك أدناه أو اضغط زر الاشتراك مجدداً من داخل البرنامج."
                : "Your one-time desktop sign-in link has expired (valid for 2 minutes). Sign in below or click Subscribe again from the desktop app."}
            </span>
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">
              {isAr ? "رقم الجوال أو البريد الإلكتروني" : "Phone Number or Email"}
            </label>
            <input
              type="text"
              required
              dir="ltr"
              placeholder={isAr ? "05xxxxxxxx أو name@domain.com" : "Phone or email"}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-4 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">{isAr ? "كلمة المرور" : "Password"}</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-4 py-2.5 text-sm"
            />
          </div>
          {error && <p className="text-sm text-red-600 font-medium">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl btn-brand-gradient text-white font-semibold py-2.5 text-sm disabled:opacity-50"
          >
            {loading ? "..." : isAr ? "دخول" : "Sign In"}
          </button>
        </form>
        <p className="pt-2 text-sm text-center text-slate-600 dark:text-slate-400">
          {isAr ? "ليس لديك حساب؟ " : "Don't have an account? "}
          <Link href={`/${locale}/register`} className="text-purple-700 dark:text-cyan-400 font-semibold hover:underline">
            {isAr ? "إنشاء حساب" : "Register"}
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md px-4 py-16" />}>
      <LoginFormInner />
    </Suspense>
  );
}
