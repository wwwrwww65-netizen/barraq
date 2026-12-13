"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Lock } from "lucide-react";

export function AdminLoginForm({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        setError(isAr ? "اسم المستخدم أو كلمة المرور غير صحيحة." : "Invalid username or password.");
        setLoading(false);
        return;
      }
      router.refresh();
    } catch {
      setError(isAr ? "تعذر تسجيل الدخول." : "Login failed.");
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-20">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <img
            src="/brand/logo.png?v=2"
            alt="MISTER SMART"
            width={56}
            height={56}
            className="h-14 w-14 object-contain shrink-0"
          />
          <div>
            <h1 className="text-xl font-extrabold text-slate-950 dark:text-white">{isAr ? "دخول لوحة التحكم" : "Admin Panel Login"}</h1>
            <p className="text-xs text-slate-500">MISTER SMART</p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">{isAr ? "اسم المستخدم" : "Username"}</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={isAr ? "أدخل اسم المستخدم" : "Enter username"}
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
              placeholder="••••••"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-4 py-2.5 text-sm"
            />
          </div>
          {error && <p className="text-sm text-red-600 font-medium">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-brand-blue hover:bg-blue-700 text-white font-semibold py-2.5 text-sm disabled:opacity-50"
          >
            {loading ? "..." : isAr ? "دخول إلى لوحة التحكم" : "Sign In to Admin Panel"}
          </button>
        </form>
      </div>
    </div>
  );
}
