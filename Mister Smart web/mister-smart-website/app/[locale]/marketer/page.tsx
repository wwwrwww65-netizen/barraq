"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { CheckCircle2, LogIn, UserPlus } from "lucide-react";
import type { MarketerDetails } from "@/components/marketer/MarketerDashboard";
import MarketerLoading from "./loading";

const MarketerDashboard = dynamic(() =>
  import("@/components/marketer/MarketerDashboard").then((m) => m.MarketerDashboard)
);

function MarketerPageContent() {
  const params = useParams<{ locale: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const locale = params?.locale === "en" ? "en" : "ar";
  const isAr = locale === "ar";

  const [dashboard, setDashboard] = useState<{
    isMarketer: boolean;
    status: string;
    referralLink: string | null;
    isLinkActive: boolean;
    stats: { visits: number; downloads?: number; uniqueVisitors?: number; attributions: number; conversions: number; commissions: number; withdrawals: number };
    details?: MarketerDetails;
  } | null>(null);
  const [userName, setUserName] = useState("");
  const [authTab, setAuthTab] = useState<"register" | "login">("register");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [loginError, setLoginError] = useState("");
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });

  const [form, setForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    password: "",
    city: "",
    country: "",
    preferredContact: "",
    termsAccepted: false,
  });
  const [googleVerified, setGoogleVerified] = useState(false);
  const [googleNotConfigured, setGoogleNotConfigured] = useState(false);

  useEffect(() => {
    const gVerified = searchParams.get("google_verified") === "1";
    const gEmail = searchParams.get("google_email");
    const gMissing = searchParams.get("google_not_configured") === "1";
    if (gVerified && gEmail) {
      setGoogleVerified(true);
      setGoogleNotConfigured(false);
      setForm((prev) => ({ ...prev, email: gEmail }));
      setAuthTab("register");
    } else if (gMissing) {
      setGoogleNotConfigured(true);
      setAuthTab("register");
    }
  }, [searchParams]);

  useEffect(() => {
    Promise.all([
      fetch("/api/account/me").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/marketer/dashboard").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([me, dash]) => {
        if (me?.user?.fullName) setUserName(me.user.fullName);
        if (dash?.isMarketer) setDashboard(dash);
      })
      .catch(() => {});
  }, []);

  if (dashboard?.isMarketer) {
    return (
      <MarketerDashboard
        locale={locale}
        fullName={userName || "Marketer"}
        status={dashboard.status}
        referralLink={dashboard.referralLink}
        isLinkActive={dashboard.isLinkActive}
        stats={dashboard.stats}
        details={dashboard.details}
      />
    );
  }

  async function onRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!googleVerified || !form.email) {
      setStatus("error");
      return;
    }
    setStatus("loading");
    const res = await fetch("/api/marketers/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    if (!res.ok) {
      setStatus("error");
      return;
    }
    setStatus("success");
  }

  async function onLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoginError("");
    setStatus("loading");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(loginForm),
    });
    setStatus("idle");
    if (!res.ok) {
      setLoginError(isAr ? "البريد الإلكتروني أو كلمة المرور غير صحيحة." : "Invalid email or password.");
      return;
    }
    window.location.reload();
  }

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-14 space-y-10">
      <div className="text-center space-y-3">
        <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950 dark:text-white">
          {isAr ? "بوابة المسوقين والإحالات — MISTER SMART" : "MISTER SMART Marketer Portal"}
        </h1>
        <p className="text-slate-600 dark:text-slate-300 max-w-2xl mx-auto text-sm sm:text-base">
          {isAr
            ? "سجّل دخولك إلى لوحة المسوق أو أنشئ حساب مسوق جديد لتحصل على رابط إحالة فريد وعمولات تلقائية."
            : "Sign in to your marketer dashboard or create a new marketer account to get your unique referral link."}
        </p>
      </div>

      {/* Mode Switcher Tabs: Create Account / Sign In */}
      <div className="flex justify-center gap-3">
        <button
          type="button"
          onClick={() => setAuthTab("register")}
          className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition-all ${
            authTab === "register"
              ? "btn-brand-gradient text-white shadow-md shadow-purple-500/25"
              : "border border-slate-300 dark:border-white/15 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
          }`}
        >
          <UserPlus className="h-4 w-4" />
          {isAr ? "إنشاء حساب مسوق جديد" : "Create Marketer Account"}
        </button>
        <button
          type="button"
          onClick={() => setAuthTab("login")}
          className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition-all ${
            authTab === "login"
              ? "btn-brand-gradient text-white shadow-md shadow-purple-500/25"
              : "border border-slate-300 dark:border-white/15 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
          }`}
        >
          <LogIn className="h-4 w-4" />
          {isAr ? "تسجيل الدخول للمسوق" : "Marketer Sign In"}
        </button>
      </div>

      {authTab === "login" ? (
        <form
          onSubmit={onLoginSubmit}
          className="mx-auto max-w-md rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 sm:p-8 space-y-5 shadow-sm"
        >
          <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "تسجيل الدخول إلى لوحة المسوق" : "Sign In to Marketer Panel"}
          </h2>
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              {isAr ? "اسم المستخدم أو البريد الإلكتروني" : "Username or Email"}
            </label>
            <input
              type="text"
              required
              dir="ltr"
              value={loginForm.email}
              onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              {isAr ? "كلمة المرور" : "Password"}
            </label>
            <input
              type="password"
              required
              value={loginForm.password}
              onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
            />
          </div>
          {loginError && <p className="text-sm font-semibold text-red-600">{loginError}</p>}
          <button
            type="submit"
            disabled={status === "loading"}
            className="w-full rounded-xl btn-brand-gradient text-white font-bold py-3 text-sm shadow-md"
          >
            {status === "loading" ? "..." : isAr ? "دخول إلى لوحة المسوق" : "Sign In"}
          </button>
        </form>
      ) : (
        <form
          onSubmit={onRegisterSubmit}
          className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 sm:p-8 space-y-5 shadow-sm"
        >
          <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "إنشاء حساب مسوق جديد" : "Create New Marketer Account"}
          </h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                {isAr ? "الاسم الرباعي *" : "Full Quadruple Name *"}
              </label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder={isAr ? "الاسم الأول الثاني الثالث الرابع" : "Full 4-part legal name"}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                {isAr ? "رقم الهاتف *" : "Phone Number *"}
              </label>
              <input
                required
                dir="ltr"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+966 5X XXX XXXX"
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                {isAr ? "كلمة المرور (8 أحرف على الأقل) *" : "Password (min 8 chars) *"}
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                {isAr ? "المدينة / البلد" : "City / Country"}
              </label>
              <input
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
              />
            </div>
          </div>

          {/* Mandatory Google Verification (placed at bottom, without extra heading text) */}
          <div className="space-y-2.5">
            {googleVerified ? (
              <div className="flex items-center gap-3">
                <input
                  readOnly
                  dir="ltr"
                  value={form.email}
                  className="flex-1 rounded-xl border border-emerald-400/60 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-mono font-bold text-slate-950 dark:text-emerald-300"
                />
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 px-3 py-1.5 text-xs font-bold shrink-0">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {isAr ? "تم التحقق" : "Verified"}
                </span>
              </div>
            ) : (
              <a
                href={`/api/auth/google?locale=${locale}`}
                className="w-full inline-flex items-center justify-center gap-3 rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-white font-bold px-5 py-3 text-sm shadow-sm transition-all"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
                </svg>
                <span>{isAr ? "المتابعة باستخدام Google" : "Continue with Google"}</span>
              </a>
            )}
          </div>

          <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              required
              checked={form.termsAccepted}
              onChange={(e) => setForm({ ...form, termsAccepted: e.target.checked })}
              className="h-4 w-4 accent-purple-600"
            />
            <span>{isAr ? "أوافق على شروط برنامج المسوقين وسياسة الخصوصية." : "I agree to the Marketer Program Terms and Privacy Policy."}</span>
          </label>

          <button
            type="submit"
            disabled={status === "loading" || !googleVerified}
            className="rounded-xl btn-brand-gradient text-white font-bold px-7 py-3 text-sm shadow-md disabled:opacity-45"
          >
            {status === "loading" ? "..." : isAr ? "إرسال طلب إنشاء حساب المسوق" : "Submit Marketer Application"}
          </button>

          {googleNotConfigured && (
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              {isAr
                ? "لم يتم تفعيل مفاتيح Google OAuth في لوحة الإدارة بعد."
                : "Google OAuth keys have not been configured in the Admin Panel yet."}
            </p>
          )}
          {!googleVerified && !googleNotConfigured && (
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              {isAr ? "يجب الضغط على «المتابعة باستخدام Google» أولاً لتأكيد بريدك الإلكتروني قبل إرسال الطلب." : "Please click 'Continue with Google' first to verify your email."}
            </p>
          )}
          {status === "success" && (
            <p className="text-sm text-emerald-600 dark:text-emerald-400 font-semibold">
              {isAr ? "تم استلام طلبك بنجاح وهو الآن بانتظار مراجعة وتفعيل الإدارة." : "Application received and is now pending admin review."}
            </p>
          )}
          {status === "error" && (
            <p className="text-sm text-red-600 font-semibold">
              {isAr ? "تعذر إرسال الطلب، تحقق من البيانات أو أن البريد غير مسجل مسبقاً." : "Could not submit application."}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

export default function MarketerPage() {
  return (
    <Suspense fallback={<MarketerLoading />}>
      <MarketerPageContent />
    </Suspense>
  );
}
