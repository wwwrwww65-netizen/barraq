"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

export default function RegisterPage() {
  const params = useParams<{ locale: string }>();
  const locale = params?.locale === "en" ? "en" : "ar";
  const isAr = locale === "ar";
  const router = useRouter();
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    setLoading(false);
    if (!res.ok) {
      setError(isAr ? "تعذر إنشاء الحساب. تحقق من البيانات." : "Registration failed.");
      return;
    }
    router.push(`/${locale}/account`);
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-8">
        <h1 className="text-2xl font-extrabold mb-6">{isAr ? "إنشاء حساب عميل" : "Create Account"}</h1>
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">{isAr ? "الاسم الكامل" : "Full Name"}</label>
            <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-4 py-2.5 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">{isAr ? "البريد الإلكتروني" : "Email"}</label>
            <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-4 py-2.5 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">{isAr ? "رقم الهاتف (اختياري)" : "Phone (optional)"}</label>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-4 py-2.5 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">{isAr ? "كلمة المرور (8 أحرف على الأقل)" : "Password (min 8 chars)"}</label>
            <input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-4 py-2.5 text-sm" />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={loading} className="w-full rounded-xl bg-brand-blue hover:bg-blue-700 text-white font-semibold py-2.5 text-sm">
            {loading ? "..." : isAr ? "إنشاء الحساب" : "Create Account"}
          </button>
        </form>
        <p className="mt-6 text-sm text-center text-slate-600 dark:text-slate-400">
          {isAr ? "لديك حساب بالفعل؟ " : "Already have an account? "}
          <Link href={`/${locale}/login`} className="text-brand-blue font-semibold hover:underline">
            {isAr ? "تسجيل الدخول" : "Sign In"}
          </Link>
        </p>
      </div>
    </div>
  );
}
