"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

export default function LoginPage() {
  const params = useParams<{ locale: string }>();
  const locale = params?.locale === "en" ? "en" : "ar";
  const isAr = locale === "ar";
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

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
      setError(isAr ? "بيانات الدخول غير صحيحة." : "Invalid email or password.");
      return;
    }
    const data = await res.json();
    if (data?.user?.role === "MARKETER") {
      router.push(`/${locale}/marketer`);
    } else {
      router.push(`/${locale}/account`);
    }
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-8">
        <h1 className="text-2xl font-extrabold mb-6">{isAr ? "تسجيل الدخول" : "Sign In"}</h1>
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">{isAr ? "اسم المستخدم أو البريد الإلكتروني" : "Username or Email"}</label>
            <input
              type="text"
              required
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
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-brand-blue hover:bg-blue-700 text-white font-semibold py-2.5 text-sm disabled:opacity-50"
          >
            {loading ? "..." : isAr ? "دخول" : "Sign In"}
          </button>
        </form>
        <p className="mt-6 text-sm text-center text-slate-600 dark:text-slate-400">
          {isAr ? "ليس لديك حساب؟ " : "Don't have an account? "}
          <Link href={`/${locale}/register`} className="text-brand-blue font-semibold hover:underline">
            {isAr ? "إنشاء حساب" : "Register"}
          </Link>
        </p>
      </div>
    </div>
  );
}
