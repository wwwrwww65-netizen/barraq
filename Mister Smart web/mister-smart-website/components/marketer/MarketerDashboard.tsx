"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Copy,
  Check,
  Link2,
  BarChart3,
  Users,
  BadgeDollarSign,
  LogOut,
  Award,
  LayoutDashboard,
  Wallet,
} from "lucide-react";
import { getTierRenewalValue, type MarketerTiersConfig } from "@/lib/commissions-config";

type MarketerTab = "overview" | "visits" | "attributions" | "conversions" | "commissions" | "withdrawals";

export interface MarketerDetails {
  visits: Array<{ id: string; code: string; landingPath: string; visitorHash: string; createdAt: string }>;
  attributions: Array<{ id: string; policy: string; expiresAt: string; createdAt: string }>;
  conversions: Array<{ id: string; externalRef: string; amount: string; currency: string; status: string; note: string; createdAt: string }>;
  commissions: Array<{ id: string; amount: string; currency: string; status: string; reason: string; isRenewal?: boolean; restaurantName?: string | null; createdAt: string }>;
}

interface MarketerDashboardProps {
  locale: "ar" | "en";
  fullName: string;
  status: string;
  referralLink: string | null;
  isLinkActive: boolean;
  stats: {
    visits: number;
    downloads?: number;
    uniqueVisitors?: number;
    attributions: number;
    conversions: number;
    commissions: number;
    withdrawals: number;
  };
  details?: MarketerDetails;
}

export function MarketerDashboard({
  locale,
  fullName,
  status,
  referralLink,
  isLinkActive,
  stats,
  details,
}: MarketerDashboardProps) {
  const isAr = locale === "ar";
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<MarketerTab>("overview");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const tabParam = searchParams.get("tab") as MarketerTab | null;
    if (tabParam && ["overview", "visits", "attributions", "conversions", "commissions", "withdrawals"].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);
  const [tiersConfig, setTiersConfig] = useState<MarketerTiersConfig | null>(null);
  const [selectedTierId, setSelectedTierId] = useState<string>("bronze");
  const [balance, setBalance] = useState<number>(0);
  const [withdrawalsList, setWithdrawalsList] = useState<Array<{ id: string; amount: string; currency: string; paymentMethod: string; status: string; createdAt: string }>>([]);
  const [wForm, setWForm] = useState({ amount: "", paymentMethod: "تحويل بنكي", paymentDetail: "" });
  const [wStatus, setWStatus] = useState<"idle" | "loading" | "success" | "error">("idle");

  function loadWithdrawals() {
    fetch("/api/marketer/withdrawals")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setBalance(d.availableBalance ?? 0);
          setWithdrawalsList(d.withdrawals ?? []);
        }
      })
      .catch(() => {});
  }

  useEffect(() => {
    loadWithdrawals();
  }, []);

  async function submitWithdrawal(e: React.FormEvent) {
    e.preventDefault();
    setWStatus("loading");
    const res = await fetch("/api/marketer/withdrawals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: Number(wForm.amount),
        paymentMethod: wForm.paymentMethod,
        paymentDetail: wForm.paymentDetail,
      }),
    });
    if (!res.ok) {
      setWStatus("error");
      return;
    }
    setWStatus("success");
    setWForm({ amount: "", paymentMethod: "تحويل بنكي", paymentDetail: "" });
    loadWithdrawals();
  }

  useEffect(() => {
    fetch("/api/admin/commissions")
      .then((r) => r.json())
      .then((d) => {
        if (d?.config) {
          setTiersConfig(d.config);
          const active = d.config.tiers?.find((t: { isActive: boolean }) => t.isActive);
          if (active) setSelectedTierId(active.id);
        }
      })
      .catch(() => {});
  }, []);

  function copyLink() {
    if (!referralLink) return;
    navigator.clipboard.writeText(referralLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const statusLabel: Record<string, { ar: string; en: string; color: string }> = {
    ACTIVE: { ar: "نشط ومفعّل", en: "Active", color: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300" },
    PENDING_REVIEW: { ar: "بانتظار مراجعة الإدارة", en: "Pending Review", color: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300" },
    REJECTED: { ar: "مرفوض", en: "Rejected", color: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300" },
    SUSPENDED: { ar: "موقوف", en: "Suspended", color: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300" },
  };

  const badge = statusLabel[status] || statusLabel.PENDING_REVIEW;

  const menuItems: {
    id: MarketerTab;
    icon: React.ComponentType<{ className?: string }>;
    ar: string;
    en: string;
    count?: number;
  }[] = [
    { id: "overview", icon: LayoutDashboard, ar: "الرئيسية والشرائح", en: "Overview & Tiers" },
    { id: "visits", icon: BarChart3, ar: "عدد الزيارات", en: "Total Visits", count: stats.visits },
    { id: "attributions", icon: Users, ar: "الإحالات المسجلة", en: "Attributions", count: stats.attributions },
    { id: "conversions", icon: Check, ar: "التحويلات المؤكدة", en: "Verified Conversions", count: stats.conversions },
    { id: "commissions", icon: BadgeDollarSign, ar: "العمولات المسجلة", en: "Commissions", count: stats.commissions },
    { id: "withdrawals", icon: Wallet, ar: "سحب الأرباح", en: "Withdrawals", count: stats.withdrawals },
  ];

  const visits = details?.visits ?? [];
  const attributions = details?.attributions ?? [];
  const conversions = details?.conversions ?? [];
  const commissions = details?.commissions ?? [];

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white">
              {isAr ? `لوحة المسوق — ${fullName}` : `Marketer Dashboard — ${fullName}`}
            </h1>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${badge.color}`}>
              {isAr ? badge.ar : badge.en}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            {isAr
              ? "تابع زيارات رابط الإحالة، الإحالات، التحويلات المؤكدة، والعمولات من القائمة."
              : "Track your referral visits, attributions, verified conversions, and commissions."}
          </p>
        </div>

        <form action="/api/auth/logout" method="POST">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <LogOut className="h-3.5 w-3.5" />
            {isAr ? "تسجيل الخروج" : "Sign Out"}
          </button>
        </form>
      </div>

      {/* Main Grid: Sidebar First (RIGHT in Arabic RTL, LEFT in English LTR) + Content */}
      <div className="grid gap-6 lg:grid-cols-12">
        <aside className="hidden lg:block lg:col-span-3">
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-3 space-y-1.5 sticky top-20">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-sm font-bold transition-all ${
                    isActive
                      ? "btn-brand-gradient text-white shadow-md shadow-purple-500/20"
                      : "text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{isAr ? item.ar : item.en}</span>
                  </span>
                  {typeof item.count === "number" && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                        isActive
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-cyan-300"
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Page Content */}
        <div className="lg:col-span-9 space-y-6">
          {activeTab === "overview" && (
            <>
              {/* Analytics KPI Summary Cards */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { id: "visits" as MarketerTab, icon: BarChart3, ar: "عدد الزيارات", en: "Total Visits", value: stats.visits },
                  { id: "visits" as MarketerTab, icon: Users, ar: "زوار فريدون", en: "Unique Visitors", value: stats.uniqueVisitors ?? 0 },
                  { id: "visits" as MarketerTab, icon: Link2, ar: "تحميلات البرنامج عبر رابطك", en: "Software Downloads", value: stats.downloads ?? 0 },
                  { id: "attributions" as MarketerTab, icon: Users, ar: "الإحالات المسجلة", en: "Attributions", value: stats.attributions },
                  { id: "conversions" as MarketerTab, icon: Check, ar: "التحويلات المؤكدة", en: "Verified Conversions", value: stats.conversions },
                  { id: "commissions" as MarketerTab, icon: BadgeDollarSign, ar: "العمولات المسجلة", en: "Commissions", value: stats.commissions },
                ].map((card) => (
                  <button
                    key={card.en}
                    type="button"
                    onClick={() => setActiveTab(card.id)}
                    className="text-start rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 hover:border-purple-400 dark:hover:border-cyan-400/50 transition-all"
                  >
                    <card.icon className="h-5 w-5 text-purple-700 dark:text-cyan-400 mb-2" />
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{isAr ? card.ar : card.en}</p>
                    <p className="text-3xl font-extrabold text-slate-950 dark:text-white mt-1">{card.value}</p>
                  </button>
                ))}
              </div>

              {/* Referral Link Box */}
              <div className="rounded-2xl border border-purple-300 dark:border-cyan-400/30 bg-purple-50/60 dark:bg-[#0B1026] p-6 space-y-3">
                <div className="flex items-center gap-2 font-bold text-slate-950 dark:text-white">
                  <Link2 className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
                  <h2>{isAr ? "رابط الإحالة الخاص بك" : "Your Unique Referral Link"}</h2>
                </div>

                {status === "ACTIVE" && referralLink && isLinkActive ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      readOnly
                      value={referralLink}
                      dir="ltr"
                      className="flex-1 min-w-[260px] rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-mono text-slate-900 dark:text-cyan-300"
                    />
                    <button
                      type="button"
                      onClick={copyLink}
                      className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-semibold px-5 py-2.5 text-sm"
                    >
                      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      {copied ? (isAr ? "تم النسخ!" : "Copied!") : isAr ? "نسخ الرابط" : "Copy Link"}
                    </button>
                  </div>
                ) : (
                  <p className="text-sm text-amber-800 dark:text-amber-300 font-medium">
                    {isAr
                      ? "رابط الإحالة الخاص بك سيُفعّل تلقائياً فور اعتماد حسابك من لوحة الإدارة."
                      : "Your referral link will activate automatically once your account is approved by admin."}
                  </p>
                )}
              </div>

              {/* Interactive Marketer Tiers Tabs */}
              {tiersConfig && (
                <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5">
                  <div className="flex items-center gap-2">
                    <Award className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                      {isAr ? "شرائح المسوقين ونسب العمولة" : "Marketer Tiers & Commission Rates"}
                    </h2>
                  </div>

                  <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-white/10 pb-3">
                    {tiersConfig.tiers
                      .filter((t) => t.isActive)
                      .map((tier) => {
                        const active = tier.id === selectedTierId;
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            onClick={() => setSelectedTierId(tier.id)}
                            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all ${
                              active
                                ? "btn-brand-gradient text-white shadow-md"
                                : "border border-slate-200 dark:border-white/15 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                            }`}
                          >
                            <span>{isAr ? tier.nameAr : tier.nameEn}</span>
                            <span className="rounded-full bg-black/15 px-2 py-0.5 text-xs">
                              {tier.value}
                              {tier.type === "PERCENTAGE" ? "%" : isAr ? " ر.س" : " SAR"}
                            </span>
                          </button>
                        );
                      })}
                  </div>

                  {(() => {
                    const current =
                      tiersConfig.tiers.find((t) => t.id === selectedTierId && t.isActive) ||
                      tiersConfig.tiers.find((t) => t.isActive);
                    if (!current) return null;
                    return (
                      <div className="rounded-xl bg-slate-50 dark:bg-white/5 p-5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-extrabold text-base text-slate-950 dark:text-white">
                            {isAr ? current.nameAr : current.nameEn}
                          </h3>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-lg font-extrabold text-purple-700 dark:text-cyan-400">
                              {isAr ? "تفعيل: " : "Activation: "}
                              {current.value}
                              {current.type === "PERCENTAGE" ? "%" : isAr ? " ر.س" : " SAR"}
                            </span>
                            <span className="rounded-lg bg-emerald-100 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 px-2.5 py-1 text-xs font-bold">
                              {isAr ? "كل تجديد: " : "Every Renewal: "}
                              {getTierRenewalValue(current)}
                              {current.type === "PERCENTAGE" ? "%" : isAr ? " ر.س" : " SAR"}
                            </span>
                          </div>
                        </div>
                        <p className="text-sm text-slate-700 dark:text-slate-300">
                          {isAr ? current.perksAr : current.perksEn}
                        </p>
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                          {isAr
                            ? `الحد الأدنى للتأهل: ${current.minConversions} تحويل مؤكد`
                            : `Minimum required: ${current.minConversions} verified conversions`}
                        </p>
                      </div>
                    );
                  })()}
                </div>
              )}
            </>
          )}

          {activeTab === "visits" && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                {isAr ? `سجل الزيارات (${stats.visits})` : `Referral Visits (${stats.visits})`}
              </h2>
              {!visits.length ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {isAr ? "لم يتم تسجيل أي زيارات عبر رابط الإحالة حتى الآن." : "No referral visits recorded yet."}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300">
                        <th className="py-2 text-start">{isAr ? "رمز الإحالة" : "Code"}</th>
                        <th className="py-2 text-start">{isAr ? "الصفحة" : "Landing"}</th>
                        <th className="py-2 text-start">{isAr ? "التاريخ" : "Date"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visits.map((v) => (
                        <tr key={v.id} className="border-b border-slate-100 dark:border-white/5">
                          <td className="py-2.5 font-mono text-xs text-slate-900 dark:text-cyan-300">{v.code}</td>
                          <td className="py-2.5 text-slate-700 dark:text-slate-300">{v.landingPath}</td>
                          <td className="py-2.5 text-xs text-slate-600 dark:text-slate-400">
                            {new Date(v.createdAt).toLocaleString(isAr ? "ar-SA" : "en-US")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === "attributions" && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                {isAr ? `الإحالات المسجلة (${stats.attributions})` : `Recorded Attributions (${stats.attributions})`}
              </h2>
              {!attributions.length ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {isAr ? "لا توجد إحالات مسجلة حالياً." : "No attributions recorded yet."}
                </p>
              ) : (
                <div className="space-y-2">
                  {attributions.map((a) => (
                    <div key={a.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap justify-between gap-2 text-sm">
                      <span className="font-semibold text-slate-900 dark:text-white">{a.policy}</span>
                      <span className="text-xs text-slate-600 dark:text-slate-400">
                        {isAr ? "تنتهي في:" : "Expires:"} {new Date(a.expiresAt).toLocaleDateString(isAr ? "ar-SA" : "en-US")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "conversions" && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                {isAr ? `التحويلات المؤكدة (${stats.conversions})` : `Verified Conversions (${stats.conversions})`}
              </h2>
              {!conversions.length ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {isAr ? "لا توجد تحويلات مؤكدة حتى الآن." : "No verified conversions yet."}
                </p>
              ) : (
                <div className="space-y-2">
                  {conversions.map((c) => (
                    <div key={c.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap justify-between gap-2 text-sm">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{c.externalRef}</p>
                        {c.note && <p className="text-xs text-slate-600 dark:text-slate-400">{c.note}</p>}
                      </div>
                      <div className="text-end">
                        <p className="font-extrabold text-purple-700 dark:text-cyan-400">{c.amount} {c.currency}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-400">{c.status}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "commissions" && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                {isAr ? `العمولات المسجلة (${stats.commissions})` : `Recorded Commissions (${stats.commissions})`}
              </h2>
              {!commissions.length ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {isAr ? "لا توجد عمولات مسجلة حتى الآن." : "No commissions recorded yet."}
                </p>
              ) : (
                <div className="space-y-2">
                  {commissions.map((cm) => (
                    <div key={cm.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap justify-between gap-2 text-sm">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold text-slate-900 dark:text-white">{cm.amount} {cm.currency}</p>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            cm.isRenewal
                              ? "bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300"
                              : "bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-300"
                          }`}>
                            {cm.isRenewal ? (isAr ? "عمولة تجديد" : "Renewal") : (isAr ? "تفعيل جديد" : "Activation")}
                          </span>
                          {cm.restaurantName && (
                            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                              {cm.restaurantName}
                            </span>
                          )}
                        </div>
                        {cm.reason && <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{cm.reason}</p>}
                      </div>
                      <span className="rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 px-3 py-1 text-xs font-bold h-fit">
                        {cm.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "withdrawals" && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                    {isAr ? "طلب سحب أرباح" : "Request Withdrawal"}
                  </h2>
                  <span className="rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 px-3.5 py-1.5 text-sm font-extrabold">
                    {isAr ? `الرصيد المتاح: ${balance} ر.س` : `Available: ${balance} SAR`}
                  </span>
                </div>

                <form onSubmit={submitWithdrawal} className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      {isAr ? "المبلغ (ر.س)" : "Amount (SAR)"}
                    </label>
                    <input
                      type="number"
                      min={1}
                      step="1"
                      required
                      value={wForm.amount}
                      onChange={(e) => setWForm({ ...wForm, amount: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      {isAr ? "وسيلة الدفع" : "Payment Method"}
                    </label>
                    <input
                      type="text"
                      required
                      value={wForm.paymentMethod}
                      onChange={(e) => setWForm({ ...wForm, paymentMethod: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      {isAr ? "بيانات الحساب / الآيبان" : "Account / IBAN Details"}
                    </label>
                    <input
                      type="text"
                      required
                      value={wForm.paymentDetail}
                      onChange={(e) => setWForm({ ...wForm, paymentDetail: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-3 flex items-center gap-4">
                    <button
                      type="submit"
                      disabled={wStatus === "loading"}
                      className="rounded-xl btn-brand-gradient text-white font-semibold px-6 py-2.5 text-sm"
                    >
                      {wStatus === "loading" ? "..." : isAr ? "إرسال طلب السحب" : "Submit Request"}
                    </button>
                    {wStatus === "success" && (
                      <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                        {isAr ? "تم إرسال طلب السحب للمراجعة." : "Withdrawal request submitted."}
                      </span>
                    )}
                    {wStatus === "error" && (
                      <span className="text-sm font-semibold text-red-600">
                        {isAr ? "تأكد أن الرصيد المتاح يكفي والمبلغ صحيح." : "Check available balance and amount."}
                      </span>
                    )}
                  </div>
                </form>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-3">
                <h3 className="font-bold text-base text-slate-950 dark:text-white">
                  {isAr ? "سجل طلبات السحب" : "Withdrawal History"}
                </h3>
                {!withdrawalsList.length ? (
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {isAr ? "لا توجد طلبات سحب سابقة." : "No withdrawal requests yet."}
                  </p>
                ) : (
                  withdrawalsList.map((w) => (
                    <div key={w.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex justify-between text-sm">
                      <div>
                        <p className="font-bold text-slate-950 dark:text-white">{w.amount} {w.currency}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-400">{w.paymentMethod}</p>
                      </div>
                      <span className="rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-800 dark:text-purple-200 px-3 py-1 text-xs font-bold h-fit">
                        {w.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
