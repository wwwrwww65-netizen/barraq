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
  Crown,
  UserPlus,
  MessageCircle,
  Sparkles,
} from "lucide-react";
import {
  getSubAffiliateRenewalRate,
  getTierRenewalValue,
  type MarketerTiersConfig,
  type SubAffiliateConfig,
} from "@/lib/commissions-config";

type MarketerTab =
  | "overview"
  | "team"
  | "visits"
  | "attributions"
  | "conversions"
  | "commissions"
  | "withdrawals";

export interface MarketerTeamMember {
  id: string;
  fullName: string;
  status: string;
  confirmedConversions: number;
  teamEarningsFromMember: number;
  isQualified: boolean;
  joinedAt: string;
}

export interface MarketerTeamData {
  config: SubAffiliateConfig;
  totalInvited: number;
  activeCount: number;
  qualifiedCount: number;
  remainingToUnlock: number;
  isUnlocked: boolean;
  totalTeamEarningsSar: number;
  teamCommissionsCount: number;
  inviteLink: string | null;
  members: MarketerTeamMember[];
}

export interface MarketerDetails {
  visits: Array<{ id: string; code: string; landingPath: string; visitorHash: string; createdAt: string }>;
  attributions: Array<{ id: string; policy: string; expiresAt: string; createdAt: string }>;
  conversions: Array<{ id: string; externalRef: string; amount: string; currency: string; status: string; note: string; createdAt: string }>;
  commissions: Array<{
    id: string;
    amount: string;
    currency: string;
    status: string;
    commissionType?: string;
    reason: string;
    isRenewal?: boolean;
    restaurantName?: string | null;
    sourceMarketerName?: string | null;
    createdAt: string;
  }>;
}

interface MarketerDashboardProps {
  locale: "ar" | "en";
  fullName: string;
  status: string;
  referralLink: string | null;
  teamInviteLink?: string | null;
  isLinkActive: boolean;
  sponsorName?: string | null;
  stats: {
    visits: number;
    downloads?: number;
    uniqueVisitors?: number;
    attributions: number;
    conversions: number;
    commissions: number;
    withdrawals: number;
    teamMembers?: number;
    qualifiedTeamMembers?: number;
    teamEarnings?: number;
  };
  team?: MarketerTeamData;
  details?: MarketerDetails;
}

export function MarketerDashboard({
  locale,
  fullName,
  status,
  referralLink,
  teamInviteLink,
  isLinkActive,
  sponsorName,
  stats,
  team,
  details,
}: MarketerDashboardProps) {
  const isAr = locale === "ar";
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<MarketerTab>("overview");
  const [copiedLink, setCopiedLink] = useState<null | "customer" | "team">(null);
  const [commissionFilter, setCommissionFilter] = useState<"ALL" | "DIRECT" | "SUB_AFFILIATE">("ALL");

  useEffect(() => {
    const tabParam = searchParams.get("tab") as MarketerTab | null;
    if (
      tabParam &&
      ["overview", "team", "visits", "attributions", "conversions", "commissions", "withdrawals"].includes(
        tabParam
      )
    ) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  const [tiersConfig, setTiersConfig] = useState<MarketerTiersConfig | null>(null);
  const [selectedTierId, setSelectedTierId] = useState<string>("bronze");
  const [balance, setBalance] = useState<number>(0);
  const [withdrawalsList, setWithdrawalsList] = useState<
    Array<{ id: string; amount: string; currency: string; paymentMethod: string; status: string; createdAt: string }>
  >([]);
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

  const rawTeamInviteLink =
    teamInviteLink || team?.inviteLink || (referralLink ? `${referralLink}?to=marketer` : null);
  const effectiveTeamInviteLink =
    rawTeamInviteLink && !isAr && !rawTeamInviteLink.includes("lang=")
      ? `${rawTeamInviteLink}&lang=en`
      : rawTeamInviteLink;

  function copyUrl(url: string | null, kind: "customer" | "team") {
    if (!url) return;
    navigator.clipboard.writeText(url);
    setCopiedLink(kind);
    setTimeout(() => setCopiedLink(null), 2000);
  }

  function buildWhatsAppInviteHref(): string {
    if (!effectiveTeamInviteLink) return "#";
    const text = isAr
      ? `مرحباً! أدعوك للانضمام إلى فريقي في برنامج شركاء النجاح لنظام MISTER SMART POS & ERP (أقوى نظام كاشير ومحاسبة للمطاعم والكافيهات) وتحقيق عمولات مستمرة على كل اشتراك وتجديد. سجّل عبر رابط الدعوة المباشر:\n${effectiveTeamInviteLink}`
      : `Hi! I'd love to invite you to join my MISTER SMART POS & ERP Partner Team and earn recurring commissions on every restaurant subscription & renewal. Join directly via my invite link:\n${effectiveTeamInviteLink}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  const statusLabel: Record<string, { ar: string; en: string; color: string }> = {
    ACTIVE: {
      ar: "نشط ومفعّل",
      en: "Active",
      color: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
    },
    PENDING_REVIEW: {
      ar: "بانتظار مراجعة الإدارة",
      en: "Pending Review",
      color: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    },
    REJECTED: {
      ar: "مرفوض",
      en: "Rejected",
      color: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
    },
    SUSPENDED: {
      ar: "موقوف",
      en: "Suspended",
      color: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300",
    },
  };

  const badge = statusLabel[status] || statusLabel.PENDING_REVIEW;
  const subCfg = team?.config || tiersConfig?.subAffiliate;
  const qualifiedCount = team?.qualifiedCount ?? stats.qualifiedTeamMembers ?? 0;
  const minRequired = subCfg?.minActiveMarketers ?? 5;
  const progressPct = Math.min(100, Math.round((qualifiedCount / Math.max(1, minRequired)) * 100));
  const isTeamUnlocked = Boolean(team?.isUnlocked);

  const menuItems: {
    id: MarketerTab;
    icon: React.ComponentType<{ className?: string }>;
    ar: string;
    en: string;
    count?: number | string;
  }[] = [
    { id: "overview", icon: LayoutDashboard, ar: "الرئيسية والشرائح", en: "Overview & Tiers" },
    {
      id: "team",
      icon: Crown,
      ar: "فريقي من المسوقين",
      en: "My Marketer Team",
      count: `${qualifiedCount}/${minRequired}`,
    },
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
  const filteredCommissions = commissions.filter((cm) => {
    if (commissionFilter === "ALL") return true;
    const type = cm.commissionType || "DIRECT";
    return type === commissionFilter;
  });

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white">
              {isAr ? `لوحة المسوق — ${fullName}` : `Marketer Dashboard — ${fullName}`}
            </h1>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${badge.color}`}>
              {isAr ? badge.ar : badge.en}
            </span>
            {isTeamUnlocked && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 px-3 py-1 text-xs font-extrabold">
                <Crown className="h-3.5 w-3.5" />
                {isAr ? `قائد فريق (${subCfg?.commissionRate ?? 5}%)` : `Team Leader (${subCfg?.commissionRate ?? 5}%)`}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            {isAr
              ? "تابع زيارات رابط الإحالة، فريقك من المسوقين، التحويلات المؤكدة، والعمولات من القائمة."
              : "Track your referral visits, sub-affiliate team, verified conversions, and commissions."}
            {sponsorName && (
              <span className="ms-2 font-semibold text-purple-700 dark:text-cyan-400">
                • {isAr ? `تحت إشراف: ${sponsorName}` : `Sponsor: ${sponsorName}`}
              </span>
            )}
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
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-3 space-y-1.5 sticky top-24">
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
                  {item.count !== undefined && (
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

        {/* Mobile Quick Tabs Bar */}
        <div className="lg:hidden flex gap-2 overflow-x-auto pb-1">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-all ${
                  isActive
                    ? "btn-brand-gradient text-white shadow-sm"
                    : "border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] text-slate-800 dark:text-slate-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{isAr ? item.ar : item.en}</span>
              </button>
            );
          })}
        </div>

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
                  { id: "conversions" as MarketerTab, icon: Check, ar: "التحويلات المؤكدة", en: "Verified Conversions", value: stats.conversions },
                  { id: "commissions" as MarketerTab, icon: BadgeDollarSign, ar: "إجمالي العمولات", en: "Total Commissions", value: stats.commissions },
                  {
                    id: "team" as MarketerTab,
                    icon: Crown,
                    ar: "مسوقو فريقي المؤهلون",
                    en: "Qualified Team",
                    value: `${qualifiedCount} / ${minRequired}`,
                  },
                  {
                    id: "team" as MarketerTab,
                    icon: Sparkles,
                    ar: "أرباح الفريق (ر.س)",
                    en: "Team Earnings (SAR)",
                    value: team?.totalTeamEarningsSar ?? stats.teamEarnings ?? 0,
                  },
                  {
                    id: "withdrawals" as MarketerTab,
                    icon: Wallet,
                    ar: "الرصيد المتاح (ر.س)",
                    en: "Available Balance",
                    value: balance,
                  },
                ].map((card) => (
                  <button
                    key={card.en}
                    type="button"
                    onClick={() => setActiveTab(card.id)}
                    className="text-start rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 hover:border-purple-400 dark:hover:border-cyan-400/50 transition-all"
                  >
                    <card.icon className="h-5 w-5 text-purple-700 dark:text-cyan-400 mb-2" />
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{isAr ? card.ar : card.en}</p>
                    <p className="text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white mt-1">{card.value}</p>
                  </button>
                ))}
              </div>

              {/* Gamified Team Leader Progress Banner */}
              {subCfg?.enabled && (
                <div
                  className={`rounded-2xl border p-6 space-y-4 ${
                    isTeamUnlocked
                      ? "border-emerald-400/60 bg-gradient-to-br from-emerald-50/90 via-white to-amber-50/60 dark:from-emerald-950/30 dark:via-[#0B1026] dark:to-amber-950/20"
                      : "border-amber-300/70 dark:border-amber-400/30 bg-gradient-to-br from-amber-50/70 via-white to-purple-50/50 dark:from-[#16142A] dark:via-[#0B1026] dark:to-[#0C1B2E]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`h-10 w-10 rounded-xl flex items-center justify-center text-white shrink-0 ${
                          isTeamUnlocked ? "bg-emerald-600" : "btn-brand-gradient"
                        }`}
                      >
                        <Crown className="h-5 w-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
                          {isTeamUnlocked
                            ? isAr
                              ? `مبروك! مستوى قائد الفريق مفعّل — عمولة فريق ${subCfg.commissionRate}%`
                              : `Unlocked! Team Leader Active — ${subCfg.commissionRate}% Team Override`
                            : isAr
                              ? `افتح عمولة الفريق (${subCfg.commissionRate}%) بدعوة ${minRequired} مسوقين`
                              : `Unlock ${subCfg.commissionRate}% Team Override by Recruiting ${minRequired} Marketers`}
                        </h2>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                          {isTeamUnlocked
                            ? isAr
                              ? `لديك الآن ${qualifiedCount} مسوقين مؤهلين — تحصل تلقائياً على ${subCfg.commissionRate}% ${subCfg.calculationBase === "SUB_COMMISSION" ? "من عمولاتهم" : "من قيمة كل اشتراك يبيعونه"}${subCfg.applyOnRenewals ? ` + ${getSubAffiliateRenewalRate(subCfg)}% على التجديدات` : ""}.`
                              : `You have ${qualifiedCount} qualified marketers — earning ${subCfg.commissionRate}% automatically on their sales${subCfg.applyOnRenewals ? ` + ${getSubAffiliateRenewalRate(subCfg)}% on renewals` : ""}.`
                            : isAr
                              ? `أضفت ${qualifiedCount} من ${minRequired} مسوقين مؤهلين — تبقّى ${Math.max(0, minRequired - qualifiedCount)} فقط لتفعيل العمولة الإضافية تلقائياً.`
                              : `You recruited ${qualifiedCount} of ${minRequired} qualified marketers — only ${Math.max(0, minRequired - qualifiedCount)} left to unlock automatically.`}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveTab("team")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-bold text-slate-900 dark:text-white hover:border-purple-400 dark:hover:border-cyan-400 transition"
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>{isAr ? "إدارة فريقي" : "Manage Team"}</span>
                    </button>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span>{isAr ? "تقدم فتح عمولة الفريق" : "Team Unlock Progress"}</span>
                      <span>
                        {qualifiedCount} / {minRequired} ({progressPct}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isTeamUnlocked ? "bg-emerald-500" : "btn-brand-gradient"
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Smart Dual Referral Links Box */}
              <div className="rounded-2xl border border-purple-300 dark:border-cyan-400/30 bg-purple-50/60 dark:bg-[#0B1026] p-6 space-y-5">
                <div className="flex items-center gap-2 font-bold text-slate-950 dark:text-white">
                  <Link2 className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
                  <h2>{isAr ? "روابط الإحالة الذكية الخاصة بك" : "Your Smart Referral Links"}</h2>
                </div>

                {status === "ACTIVE" && referralLink && isLinkActive ? (
                  <div className="space-y-4">
                    {/* Link 1: Customers & Restaurants */}
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        {isAr
                          ? "1. رابط تسويق البرنامج للعملاء والمطاعم (للمبيعات المباشرة):"
                          : "1. Customer & Restaurant Referral Link (Direct Sales):"}
                      </label>
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          readOnly
                          value={referralLink}
                          dir="ltr"
                          className="flex-1 min-w-[240px] rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-mono text-slate-900 dark:text-cyan-300"
                        />
                        <button
                          type="button"
                          onClick={() => copyUrl(referralLink, "customer")}
                          className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-semibold px-5 py-2.5 text-sm"
                        >
                          {copiedLink === "customer" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                          {copiedLink === "customer"
                            ? isAr
                              ? "تم النسخ!"
                              : "Copied!"
                            : isAr
                              ? "نسخ الرابط"
                              : "Copy Link"}
                        </button>
                      </div>
                    </div>

                    {/* Link 2: Team Recruitment */}
                    {subCfg?.enabled && effectiveTeamInviteLink && (
                      <div className="space-y-1.5 pt-3 border-t border-purple-200/70 dark:border-white/10">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                          <UserPlus className="h-3.5 w-3.5" />
                          <span>
                            {isAr
                              ? `2. رابط دعوة مسوقين للانضمام إلى فريقك (لفتح عمولة ${subCfg.commissionRate}%):`
                              : `2. Sub-Marketer Team Invite Link (Unlock ${subCfg.commissionRate}% Override):`}
                          </span>
                        </label>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <input
                            readOnly
                            value={effectiveTeamInviteLink}
                            dir="ltr"
                            className="flex-1 min-w-[240px] rounded-xl border border-amber-300/80 dark:border-amber-400/30 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-mono text-slate-900 dark:text-amber-300"
                          />
                          <button
                            type="button"
                            onClick={() => copyUrl(effectiveTeamInviteLink, "team")}
                            className="inline-flex items-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold px-4 py-2.5 text-sm transition"
                          >
                            {copiedLink === "team" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                            {copiedLink === "team"
                              ? isAr
                                ? "تم النسخ!"
                                : "Copied!"
                              : isAr
                                ? "نسخ رابط الدعوة"
                                : "Copy Invite"}
                          </button>
                          <a
                            href={buildWhatsAppInviteHref()}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-4 py-2.5 text-sm transition"
                          >
                            <MessageCircle className="h-4 w-4" />
                            <span>{isAr ? "دعوة عبر واتساب" : "Invite via WhatsApp"}</span>
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-amber-800 dark:text-amber-300 font-medium">
                    {isAr
                      ? "روابط الإحالة الخاصة بك ستُفعّل تلقائياً فور اعتماد حسابك من لوحة الإدارة."
                      : "Your referral links will activate automatically once your account is approved by admin."}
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

          {activeTab === "team" && (
            <div className="space-y-6">
              {/* Team Summary & Rules Card */}
              <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Crown className="h-6 w-6 text-amber-500" />
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-950 dark:text-white">
                        {isAr ? "فريقي من المسوقين (عمولة المستوى الثاني)" : "My Marketer Team (Tier-2 Override)"}
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {isAr
                          ? "ادعُ مسوقين جدداً عبر رابط الدعوة الخاص بك — كل مسوق فرعي يأخذ عمولته كاملة، وعند بلوغ الحد المطلوب تحصل أنت تلقائياً على مكافأة قيادة الفريق."
                          : "Invite new marketers with your team invite link—sub-marketers keep 100% of their commission while you earn a separate team override once unlocked."}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-3.5 py-1.5 text-xs font-extrabold ${
                      isTeamUnlocked
                        ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300"
                        : "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300"
                    }`}
                  >
                    {isTeamUnlocked
                      ? isAr
                        ? `مفعّل ★ (${subCfg?.commissionRate ?? 5}%)`
                        : `Unlocked ★ (${subCfg?.commissionRate ?? 5}%)`
                      : isAr
                        ? `التقدم: ${qualifiedCount} / ${minRequired}`
                        : `Progress: ${qualifiedCount} / ${minRequired}`}
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-slate-50 dark:bg-white/5 p-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">{isAr ? "إجمالي المدعوين" : "Total Invited"}</p>
                    <p className="text-2xl font-extrabold text-slate-950 dark:text-white mt-1">
                      {team?.totalInvited ?? 0}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-white/5 p-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">{isAr ? "المؤهلون لفتح العمولة" : "Qualified Members"}</p>
                    <p className="text-2xl font-extrabold text-purple-700 dark:text-cyan-400 mt-1">
                      {qualifiedCount} / {minRequired}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-white/5 p-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">{isAr ? "نسبة عمولة الفريق" : "Team Rate"}</p>
                    <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1">
                      {subCfg?.commissionRate ?? 5}%
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-white/5 p-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">{isAr ? "إجمالي أرباح الفريق" : "Total Team Earnings"}</p>
                    <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
                      {team?.totalTeamEarningsSar ?? 0} {isAr ? "ر.س" : "SAR"}
                    </p>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isTeamUnlocked ? "bg-emerald-500" : "btn-brand-gradient"
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  {subCfg && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {isAr
                        ? `القاعدة الحالية: ${subCfg.commissionRate}% ${subCfg.calculationBase === "SUB_COMMISSION" ? "من عمولة المسوق الفرعي" : "من قيمة الاشتراك المباع"} • شرط التأهيل: ${subCfg.requireSubConversion ? "مسوق نشط أنجز مبيعة واحدة مؤكدة على الأقل" : "اعتماد وتفعيل المسوق من الإدارة"} • التجديدات: ${subCfg.applyOnRenewals ? `مشمولة (${getSubAffiliateRenewalRate(subCfg)}%)` : "غير مشمولة"}.`
                        : `Current Rule: ${subCfg.commissionRate}% ${subCfg.calculationBase === "SUB_COMMISSION" ? "of sub-marketer commission" : "of subscription sale amount"} • Qualification: ${subCfg.requireSubConversion ? "Active marketer with >= 1 confirmed sale" : "Admin-approved ACTIVE marketer"} • Renewals: ${subCfg.applyOnRenewals ? `Included (${getSubAffiliateRenewalRate(subCfg)}%)` : "Not included"}.`}
                    </p>
                  )}
                </div>

                {/* Quick Share Invite Link */}
                {status === "ACTIVE" && effectiveTeamInviteLink && isLinkActive && (
                  <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
                    <input
                      readOnly
                      value={effectiveTeamInviteLink}
                      dir="ltr"
                      className="flex-1 min-w-[240px] rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-4 py-2.5 text-sm font-mono text-slate-900 dark:text-amber-300"
                    />
                    <button
                      type="button"
                      onClick={() => copyUrl(effectiveTeamInviteLink, "team")}
                      className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-semibold px-4 py-2.5 text-sm"
                    >
                      {copiedLink === "team" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      {copiedLink === "team"
                        ? isAr
                          ? "تم النسخ!"
                          : "Copied!"
                        : isAr
                          ? "نسخ رابط الدعوة"
                          : "Copy Invite Link"}
                    </button>
                    <a
                      href={buildWhatsAppInviteHref()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-4 py-2.5 text-sm"
                    >
                      <MessageCircle className="h-4 w-4" />
                      <span>{isAr ? "مشاركة عبر واتساب" : "Share on WhatsApp"}</span>
                    </a>
                  </div>
                )}
              </div>

              {/* Team Members Table */}
              <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">
                  {isAr
                    ? `أعضاء فريقي المسجلون (${team?.members.length ?? 0})`
                    : `Registered Team Members (${team?.members.length ?? 0})`}
                </h3>

                {!team?.members.length ? (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/15 p-8 text-center space-y-2">
                    <UserPlus className="h-8 w-8 text-purple-600 dark:text-cyan-400 mx-auto" />
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {isAr ? "لم ينضم أي مسوق عبر رابط دعوتك بعد" : "No marketers have joined through your invite link yet"}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                      {isAr
                        ? `شارك رابط دعوة المسوقين أعلاه مع أصدقائك أو المسوقين الميدانيين. فور اعتماد ${minRequired} مسوقين ستبدأ عمولة الـ ${subCfg?.commissionRate ?? 5}% تلقائياً.`
                        : `Share your team invite link above. Once ${minRequired} marketers are approved, your ${subCfg?.commissionRate ?? 5}% team override activates automatically.`}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 text-xs">
                          <th className="py-2.5 text-start">{isAr ? "اسم المسوق" : "Marketer"}</th>
                          <th className="py-2.5 text-start">{isAr ? "الحالة" : "Status"}</th>
                          <th className="py-2.5 text-start">{isAr ? "مبيعات مؤكدة" : "Sales"}</th>
                          <th className="py-2.5 text-start">{isAr ? "أرباحك منه" : "Your Team Bonus"}</th>
                          <th className="py-2.5 text-start">{isAr ? "تاريخ الانضمام" : "Joined"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {team.members.map((member) => {
                          const mb = statusLabel[member.status] || statusLabel.PENDING_REVIEW;
                          return (
                            <tr
                              key={member.id}
                              className="border-b border-slate-100 dark:border-white/5 hover:bg-slate-50/60 dark:hover:bg-white/[0.02]"
                            >
                              <td className="py-3 font-bold text-slate-950 dark:text-white">
                                <div className="flex items-center gap-2">
                                  <span>{member.fullName}</span>
                                  {member.isQualified && (
                                    <span className="rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                                      {isAr ? "مؤهل" : "Qualified"}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3">
                                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${mb.color}`}>
                                  {isAr ? mb.ar : mb.en}
                                </span>
                              </td>
                              <td className="py-3 font-bold text-slate-900 dark:text-cyan-300">
                                {member.confirmedConversions}
                              </td>
                              <td className="py-3 font-extrabold text-emerald-700 dark:text-emerald-400">
                                {member.teamEarningsFromMember} {isAr ? "ر.س" : "SAR"}
                              </td>
                              <td className="py-3 text-xs text-slate-600 dark:text-slate-400">
                                {new Date(member.joinedAt).toLocaleDateString(isAr ? "ar-SA" : "en-US")}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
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
                    <div
                      key={a.id}
                      className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap justify-between gap-2 text-sm"
                    >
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
                    <div
                      key={c.id}
                      className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap justify-between gap-2 text-sm"
                    >
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{c.externalRef}</p>
                        {c.note && <p className="text-xs text-slate-600 dark:text-slate-400">{c.note}</p>}
                      </div>
                      <div className="text-end">
                        <p className="font-extrabold text-purple-700 dark:text-cyan-400">
                          {c.amount} {c.currency}
                        </p>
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
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                  {isAr ? `العمولات المسجلة (${stats.commissions})` : `Recorded Commissions (${stats.commissions})`}
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "ALL", ar: "الكل", en: "All" },
                      { id: "DIRECT", ar: "مباشرة", en: "Direct" },
                      { id: "SUB_AFFILIATE", ar: "عمولات الفريق", en: "Team Bonus" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setCommissionFilter(f.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                        commissionFilter === f.id
                          ? "btn-brand-gradient text-white"
                          : "border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"
                      }`}
                    >
                      {isAr ? f.ar : f.en}
                    </button>
                  ))}
                </div>
              </div>

              {!filteredCommissions.length ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {isAr ? "لا توجد عمولات مطابقة حتى الآن." : "No matching commissions recorded yet."}
                </p>
              ) : (
                <div className="space-y-2">
                  {filteredCommissions.map((cm) => {
                    const isTeamBonus = cm.commissionType === "SUB_AFFILIATE";
                    return (
                      <div
                        key={cm.id}
                        className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap justify-between gap-2 text-sm"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-slate-900 dark:text-white">
                              {cm.amount} {cm.currency}
                            </p>
                            {isTeamBonus ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 px-2.5 py-0.5 text-[11px] font-extrabold">
                                <Crown className="h-3 w-3" />
                                {isAr ? "عمولة فريق" : "Team Override"}
                              </span>
                            ) : (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                  cm.isRenewal
                                    ? "bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300"
                                    : "bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-300"
                                }`}
                              >
                                {cm.isRenewal ? (isAr ? "عمولة تجديد" : "Renewal") : isAr ? "تفعيل جديد" : "Activation"}
                              </span>
                            )}
                            {isTeamBonus && cm.sourceMarketerName && (
                              <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                                {isAr ? `عبر: ${cm.sourceMarketerName}` : `Via: ${cm.sourceMarketerName}`}
                              </span>
                            )}
                            {cm.restaurantName && (
                              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                                • {cm.restaurantName}
                              </span>
                            )}
                          </div>
                          {cm.reason && <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{cm.reason}</p>}
                        </div>
                        <span className="rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 px-3 py-1 text-xs font-bold h-fit">
                          {cm.status}
                        </span>
                      </div>
                    );
                  })}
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
                    <div
                      key={w.id}
                      className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex justify-between text-sm"
                    >
                      <div>
                        <p className="font-bold text-slate-950 dark:text-white">
                          {w.amount} {w.currency}
                        </p>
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
