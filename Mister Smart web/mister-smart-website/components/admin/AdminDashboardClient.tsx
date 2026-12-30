"use client";

import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  BadgeDollarSign,
  Users,
  Headphones,
  Share2,
  ShieldCheck,
  LogOut,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Award,
  Plug,
  Download,
  Wallet,
  PhoneCall,
  CreditCard,
  MailCheck,
  Settings,
  FileText,
  Megaphone,
  BarChart3,
  KeyRound,
  Crown,
} from "lucide-react";
import dynamic from "next/dynamic";
import { PricingManager } from "@/components/admin/PricingManager";
import { CommissionTiersManager } from "@/components/admin/CommissionTiersManager";
import { WithdrawalsManager } from "@/components/admin/WithdrawalsManager";
import type { SubAffiliateConfig } from "@/lib/commissions-config";

const LicensesManager = dynamic(() => import("@/components/admin/LicensesManager").then((m) => m.LicensesManager));
const DownloadManager = dynamic(() => import("@/components/admin/DownloadManager").then((m) => m.DownloadManager));
const ContactInfoManager = dynamic(() => import("@/components/admin/ContactInfoManager").then((m) => m.ContactInfoManager));
const PaymentGatewayManager = dynamic(() => import("@/components/admin/PaymentGatewayManager").then((m) => m.PaymentGatewayManager));
const GoogleAuthManager = dynamic(() => import("@/components/admin/GoogleAuthManager").then((m) => m.GoogleAuthManager));
const MarketerLandingManager = dynamic(() => import("@/components/admin/MarketerLandingManager").then((m) => m.MarketerLandingManager));
const PagesManager = dynamic(() => import("@/components/admin/PagesManager").then((m) => m.PagesManager));
const SeoManager = dynamic(() => import("@/components/admin/SeoManager").then((m) => m.SeoManager));
const ArticlesManager = dynamic(() => import("@/components/admin/ArticlesManager").then((m) => m.ArticlesManager));
const GoogleAdsManager = dynamic(() => import("@/components/admin/GoogleAdsManager").then((m) => m.GoogleAdsManager));
const AnalyticsManager = dynamic(() => import("@/components/admin/AnalyticsManager").then((m) => m.AnalyticsManager));
const AdminCreateMarketerForm = dynamic(() =>
  import("@/components/admin/AdminCreateMarketerForm").then((m) => m.AdminCreateMarketerForm)
);

type TabId = "overview" | "licenses" | "analytics" | "pricing" | "tiers" | "download" | "contactInfo" | "paymentGateway" | "googleAuth" | "marketerLanding" | "pages" | "seo" | "articles" | "googleAds" | "withdrawals" | "orders" | "marketers" | "support" | "integration" | "audit";

interface AdminData {
  kpis: {
    customers: number;
    orders: number;
    tickets: number;
    marketers: number;
    commissions: number;
    withdrawals: number;
  };
  subAffiliateConfig?: SubAffiliateConfig;
  leads: Array<{ id: string; fullName: string; contact: string; subject: string; status: string; createdAt: string }>;
  orders: Array<{ id: string; referenceCode: string; status: string; totalAmount: string; currency: string; user: { fullName: string; email: string } }>;
  tickets: Array<{ id: string; referenceCode: string; subject: string; priority: string; status: string; user: { fullName: string } }>;
  marketers: Array<{
    id: string;
    status: string;
    city?: string | null;
    user: { fullName: string; email: string; phone?: string | null };
    referralCodes: Array<{ code: string; isActive: boolean }>;
    referredByMarketerId?: string | null;
    sponsorName?: string | null;
    totalTeamCount?: number;
    activeTeamCount?: number;
    qualifiedTeamCount?: number;
    isTeamLeaderUnlocked?: boolean;
    teamEarningsSar?: number;
  }>;
  auditLogs: Array<{ id: string; action: string; entityType: string; entityId: string; details?: string | null; createdAt: string }>;
}

export function AdminDashboardClient({
  locale,
  adminName,
  adminRole,
}: {
  locale: "ar" | "en";
  adminName: string;
  adminRole: string;
}) {
  const isAr = locale === "ar";
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [selectedKpi, setSelectedKpi] = useState<"customers" | "orders" | "tickets" | "marketers" | "commissions" | "withdrawals">("marketers");
  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadData() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/overview");
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const [sponsorError, setSponsorError] = useState("");

  async function updateMarketerStatus(id: string, status: "ACTIVE" | "REJECTED" | "SUSPENDED") {
    await fetch("/api/admin/overview", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entity: "marketer", id, status }),
    });
    loadData();
  }

  async function updateMarketerSponsor(id: string, referredByMarketerId: string) {
    setSponsorError("");
    const res = await fetch("/api/admin/overview", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entity: "marketer_sponsor",
        id,
        referredByMarketerId: referredByMarketerId || null,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      setSponsorError(err?.error || (isAr ? "تعذر تحديث المسوق الداعي." : "Failed to update sponsor."));
      return;
    }
    loadData();
  }

  const tabs: { id: TabId; icon: React.ComponentType<{ className?: string }>; ar: string; en: string }[] = [
    { id: "overview", icon: LayoutDashboard, ar: "نظرة عامة والمؤشرات", en: "Overview & KPIs" },
    { id: "licenses", icon: KeyRound, ar: "إدارة المطاعم والتراخيص", en: "Restaurants & Licenses" },
    { id: "analytics", icon: BarChart3, ar: "تحليلات الزوار والصفحات", en: "Visitor & Page Analytics" },
    { id: "pricing", icon: BadgeDollarSign, ar: "إدارة الباقات والأسعار", en: "Pricing & Packages" },
    { id: "tiers", icon: Award, ar: "نسب العمولات والشرائح", en: "Commission Tiers" },
    { id: "download", icon: Download, ar: "تحميل البرنامج والإصدارات", en: "App Download & Releases" },
    { id: "contactInfo", icon: PhoneCall, ar: "بيانات التواصل الرسمية", en: "Contact Channels" },
    { id: "paymentGateway", icon: CreditCard, ar: "بوابة الدفع الإلكتروني", en: "Payment Gateway" },
    { id: "googleAuth", icon: MailCheck, ar: "تفعيل الدخول عبر Google", en: "Google Sign-In" },
    { id: "marketerLanding", icon: Share2, ar: "صفحة برنامج المسوقين", en: "Marketer Landing Page" },
    { id: "pages", icon: FileText, ar: "إدارة الصفحات والروابط", en: "Pages & Slugs" },
    { id: "seo", icon: Settings, ar: "الإعدادات والسيو المتكامل", en: "Settings & SEO" },
    { id: "articles", icon: FileText, ar: "إدارة المقالات", en: "Articles" },
    { id: "googleAds", icon: Megaphone, ar: "إعلانات Google Ads", en: "Google Ads" },
    { id: "orders", icon: Users, ar: "العملاء والطلبات والرسائل", en: "Customers, Orders & Leads" },
    { id: "marketers", icon: Share2, ar: "المسوقون والعمولات", en: "Marketers & Affiliates" },
    { id: "withdrawals", icon: Wallet, ar: "طلبات السحب", en: "Withdrawals" },
    { id: "support", icon: Headphones, ar: "تذاكر الدعم الفني", en: "Support Tickets" },
    { id: "integration", icon: Plug, ar: "الربط مع البرنامج (Webhook)", en: "Platform Integration" },
    { id: "audit", icon: ShieldCheck, ar: "سجل التدقيق والأمان", en: "Audit Logs & Security" },
  ];

  const kpis = data?.kpis ?? { customers: 0, orders: 0, tickets: 0, marketers: 0, commissions: 0, withdrawals: 0 };

  return (
    <div className="min-h-[calc(100vh-5rem)] flex flex-col lg:flex-row">
      {/* Truly Fixed Full-Height Sidebar with Sleek Inner Scrollbar */}
      <aside
        className={`w-full lg:w-72 shrink-0 lg:fixed lg:top-20 lg:bottom-0 ${
          isAr ? "lg:right-0" : "lg:left-0"
        } z-30 border-b lg:border-b-0 lg:border-e border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#0B1026]/95 p-4 flex flex-col`}
      >
        <div className="flex items-center gap-3 pb-4 border-b border-slate-200 dark:border-white/10 shrink-0">
          <img
            src="/brand/logo.png?v=2"
            alt="MISTER SMART"
            width={56}
            height={56}
            loading="eager"
            className="h-14 w-14 object-contain shrink-0"
          />
          <div>
            <h1 className="text-base font-extrabold text-slate-950 dark:text-white leading-tight">
              {isAr ? "لوحة إدارة MISTER SMART" : "MISTER SMART Admin"}
            </h1>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-0.5">
              {isAr ? `المدير: ${adminName}` : `Admin: ${adminName}`}
            </p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto admin-scrollbar py-4 pe-1.5 space-y-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-bold border transition-all duration-200 text-start ${
                  isActive
                    ? "btn-brand-gradient text-white border-transparent shadow-md shadow-purple-500/25"
                    : "border-slate-200/90 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] text-slate-900 dark:text-slate-100 hover:bg-purple-100/90 dark:hover:bg-cyan-500/15 hover:border-purple-400 dark:hover:border-cyan-400/60 hover:text-purple-900 dark:hover:text-cyan-300 hover:shadow-md hover:shadow-purple-500/20 dark:hover:shadow-cyan-400/25"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{isAr ? tab.ar : tab.en}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-slate-200 dark:border-white/10 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadData}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-3 py-2 text-xs font-bold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {isAr ? "تحديث" : "Refresh"}
          </button>
          <form action="/api/auth/logout" method="POST" className="flex-1">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white px-3 py-2 text-xs font-bold"
            >
              <LogOut className="h-3.5 w-3.5" />
              {isAr ? "خروج" : "Sign Out"}
            </button>
          </form>
        </div>
      </aside>

      {/* Main Content Area offset by fixed sidebar width */}
      <div className={`flex-1 p-5 sm:p-8 space-y-6 overflow-x-hidden ${isAr ? "lg:mr-72" : "lg:ml-72"}`}>
          {activeTab === "overview" && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { key: "customers" as const, ar: "العملاء المسجلون", en: "Customers", value: kpis.customers },
                  { key: "orders" as const, ar: "الطلبات", en: "Orders", value: kpis.orders },
                  { key: "tickets" as const, ar: "تذاكر الدعم", en: "Support Tickets", value: kpis.tickets },
                  { key: "marketers" as const, ar: "المسوقون", en: "Marketers", value: kpis.marketers },
                  { key: "commissions" as const, ar: "العمولات", en: "Commissions", value: kpis.commissions },
                  { key: "withdrawals" as const, ar: "طلبات السحب", en: "Withdrawals", value: kpis.withdrawals },
                ].map((stat) => {
                  const isSelected = selectedKpi === stat.key;
                  return (
                    <button
                      key={stat.key}
                      type="button"
                      onClick={() => setSelectedKpi(stat.key)}
                      className={`text-start rounded-2xl border p-5 transition-all duration-200 ${
                        isSelected
                          ? "border-purple-500 dark:border-cyan-400 bg-purple-50/80 dark:bg-cyan-500/15 shadow-md shadow-purple-500/15 ring-2 ring-purple-500/20"
                          : "border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] hover:border-purple-400 dark:hover:border-cyan-400/50"
                      }`}
                    >
                      <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        {isAr ? stat.ar : stat.en}
                      </p>
                      <p className="text-3xl font-extrabold text-slate-950 dark:text-white mt-2">{stat.value}</p>
                    </button>
                  );
                })}
              </div>

              {/* Dynamic Detail Panel Below KPI Cards */}
              <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
                {selectedKpi === "customers" && (
                  <>
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                      {isAr ? `تفاصيل العملاء المسجلين (${kpis.customers})` : `Registered Customers (${kpis.customers})`}
                    </h2>
                    {!data?.leads.length ? (
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        {isAr ? "لا توجد بيانات عملاء مسجلين حتى الآن." : "No registered customers yet."}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {data.leads.map((l) => (
                          <div key={l.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-3.5 flex flex-wrap justify-between gap-2 text-sm">
                            <span className="font-bold text-slate-900 dark:text-white">{l.fullName}</span>
                            <span className="text-slate-600 dark:text-slate-300">{l.contact}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {selectedKpi === "orders" && (
                  <>
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                      {isAr ? `الطلبات وطلبات الاشتراك (${kpis.orders + (data?.leads.length || 0)})` : `Orders & Subscription Requests`}
                    </h2>
                    {!data?.leads.length && !data?.orders.length ? (
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        {isAr ? "لا توجد طلبات مسجلة حتى الآن." : "No orders recorded yet."}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {data?.leads.map((l) => (
                          <div key={l.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-3.5 flex flex-wrap justify-between gap-2 text-sm">
                            <div>
                              <p className="font-bold text-slate-900 dark:text-white">{l.subject}</p>
                              <p className="text-xs text-slate-600 dark:text-slate-300">{l.fullName} • {l.contact}</p>
                            </div>
                            <span className="rounded-full bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300 px-3 py-1 text-xs font-bold h-fit">{l.status}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {selectedKpi === "tickets" && (
                  <>
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                      {isAr ? `تذاكر الدعم الفني (${kpis.tickets})` : `Support Tickets (${kpis.tickets})`}
                    </h2>
                    {!data?.tickets.length ? (
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        {isAr ? "لا توجد تذاكر دعم مفتوحة حالياً." : "No support tickets yet."}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {data.tickets.map((t) => (
                          <div key={t.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-3.5 flex justify-between items-center text-sm">
                            <div>
                              <p className="font-bold text-slate-900 dark:text-white">{t.subject}</p>
                              <p className="text-xs text-slate-600 dark:text-slate-300">{t.referenceCode} • {t.user.fullName}</p>
                            </div>
                            <span className="rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-800 dark:text-purple-200 px-3 py-1 text-xs font-bold">{t.status}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {selectedKpi === "marketers" && (
                  <>
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                      {isAr ? `المسوقون وطلبات الانضمام (${kpis.marketers})` : `Marketers (${kpis.marketers})`}
                    </h2>
                    {!data?.marketers.length ? (
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        {isAr ? "لا يوجد مسوقون مسجلون حالياً." : "No marketers registered yet."}
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {data.marketers.map((m) => (
                          <div key={m.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap items-center justify-between gap-4">
                            <div>
                              <p className="font-bold text-slate-900 dark:text-white">{m.user.fullName}</p>
                              <p className="text-xs text-slate-600 dark:text-slate-300">
                                {m.user.email} {m.user.phone ? `• ${m.user.phone}` : ""} • {m.status}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => updateMarketerStatus(m.id, "ACTIVE")}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {isAr ? "تفعيل" : "Approve"}
                              </button>
                              <button
                                type="button"
                                onClick={() => updateMarketerStatus(m.id, "REJECTED")}
                                className="inline-flex items-center gap-1 rounded-lg bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 text-xs font-semibold"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                {isAr ? "رفض" : "Reject"}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {selectedKpi === "commissions" && (
                  <CommissionTiersManager locale={locale} />
                )}

                {selectedKpi === "withdrawals" && (
                  <WithdrawalsManager locale={locale} />
                )}
              </div>
            </>
          )}

          {activeTab === "licenses" && <LicensesManager locale={locale} />}

          {activeTab === "analytics" && <AnalyticsManager locale={locale} />}

          {activeTab === "pricing" && <PricingManager locale={locale} />}

          {activeTab === "tiers" && <CommissionTiersManager locale={locale} />}

          {activeTab === "download" && <DownloadManager locale={locale} />}

          {activeTab === "contactInfo" && <ContactInfoManager locale={locale} />}

          {activeTab === "paymentGateway" && <PaymentGatewayManager locale={locale} />}

          {activeTab === "googleAuth" && <GoogleAuthManager locale={locale} />}

          {activeTab === "marketerLanding" && <MarketerLandingManager locale={locale} />}

          {activeTab === "pages" && <PagesManager locale={locale} />}

          {activeTab === "seo" && <SeoManager locale={locale} />}

          {activeTab === "articles" && <ArticlesManager locale={locale} />}
          {activeTab === "googleAds" && <GoogleAdsManager locale={locale} />}

          {activeTab === "withdrawals" && <WithdrawalsManager locale={locale} />}

          {activeTab === "orders" && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-6">
              <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                {isAr ? "رسائل التواصل والعملاء المحتملين" : "Contact Messages & Leads"}
              </h2>
              {!data?.leads.length ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {isAr ? "لا توجد رسائل تواصل حتى الآن." : "No contact leads yet."}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300">
                        <th className="py-2 text-start">{isAr ? "الاسم" : "Name"}</th>
                        <th className="py-2 text-start">{isAr ? "التواصل" : "Contact"}</th>
                        <th className="py-2 text-start">{isAr ? "الموضوع" : "Subject"}</th>
                        <th className="py-2 text-start">{isAr ? "الحالة" : "Status"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.leads.map((l) => (
                        <tr key={l.id} className="border-b border-slate-100 dark:border-white/5">
                          <td className="py-2.5 font-semibold text-slate-900 dark:text-white">{l.fullName}</td>
                          <td className="py-2.5 text-slate-700 dark:text-slate-300">{l.contact}</td>
                          <td className="py-2.5 text-slate-700 dark:text-slate-300">{l.subject}</td>
                          <td className="py-2.5"><span className="rounded-full bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300 px-2.5 py-0.5 text-xs font-bold">{l.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === "marketers" && (
            <div className="space-y-6">
              <AdminCreateMarketerForm
                locale={locale}
                existingMarketers={(data?.marketers || []).map((m) => ({
                  id: m.id,
                  fullName: m.user.fullName,
                  code: m.referralCodes?.[0]?.code,
                }))}
                onCreated={loadData}
              />

              <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                    {isAr ? "إدارة المسوقين وفرقهم وطلبات الانضمام" : "Marketers, Teams & Applications"}
                  </h2>
                  {data?.subAffiliateConfig && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-900 dark:text-amber-300 px-3 py-1 text-xs font-bold">
                      <Crown className="h-3.5 w-3.5" />
                      {isAr
                        ? `عمولة الفريق: ${data.subAffiliateConfig.enabled ? `${data.subAffiliateConfig.commissionRate}% عند ${data.subAffiliateConfig.minActiveMarketers}+ مسوقين` : "موقفة"}`
                        : `Team Override: ${data.subAffiliateConfig.enabled ? `${data.subAffiliateConfig.commissionRate}% at ${data.subAffiliateConfig.minActiveMarketers}+ marketers` : "Disabled"}`}
                    </span>
                  )}
                </div>

                {sponsorError && (
                  <p className="rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-500/30 px-4 py-2.5 text-xs font-bold text-red-700 dark:text-red-300">
                    {sponsorError}
                  </p>
                )}

                {!data?.marketers.length ? (
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {isAr ? "لا توجد طلبات مسوقين حالياً." : "No marketer applications yet."}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.marketers.map((m) => {
                      const minReq = data.subAffiliateConfig?.minActiveMarketers ?? 5;
                      const qualTeam = m.qualifiedTeamCount ?? 0;
                      const primaryCode = m.referralCodes?.[0]?.code;
                      return (
                        <div
                          key={m.id}
                          className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap items-center justify-between gap-4"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-bold text-slate-900 dark:text-white">{m.user.fullName}</p>
                              {primaryCode && (
                                <span className="rounded-md bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[11px] font-mono font-bold text-purple-700 dark:text-cyan-300">
                                  {primaryCode}
                                </span>
                              )}
                              {m.isTeamLeaderUnlocked ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 px-2.5 py-0.5 text-[11px] font-extrabold">
                                  <Crown className="h-3 w-3" />
                                  {isAr ? `قائد فريق (${qualTeam}/${minReq})` : `Team Leader (${qualTeam}/${minReq})`}
                                </span>
                              ) : (m.totalTeamCount ?? 0) > 0 ? (
                                <span className="rounded-full bg-purple-100 dark:bg-purple-500/15 text-purple-800 dark:text-purple-200 px-2.5 py-0.5 text-[11px] font-bold">
                                  {isAr ? `فريقه: ${qualTeam}/${minReq}` : `Team: ${qualTeam}/${minReq}`}
                                </span>
                              ) : null}
                              {(m.teamEarningsSar ?? 0) > 0 && (
                                <span className="rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 px-2.5 py-0.5 text-[11px] font-bold">
                                  {isAr ? `أرباح الفريق: $${m.teamEarningsSar} USD` : `Team Bonus: $${m.teamEarningsSar} USD`}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300">
                              {m.user.email} {m.user.phone ? `• ${m.user.phone}` : ""} • {m.status}
                              {m.sponsorName && (
                                <span className="ms-2 font-semibold text-purple-700 dark:text-cyan-400">
                                  • {isAr ? `دعاه: ${m.sponsorName}` : `Sponsor: ${m.sponsorName}`}
                                </span>
                              )}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label={isAr ? "المسوق الداعي" : "Sponsor marketer"}
                              value={m.referredByMarketerId || ""}
                              onChange={(e) => updateMarketerSponsor(m.id, e.target.value)}
                              className="rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2.5 py-1.5 text-xs font-semibold"
                            >
                              <option value="">{isAr ? "الداعي: مستقل (بدون)" : "Sponsor: None"}</option>
                              {data.marketers
                                .filter((other) => other.id !== m.id)
                                .map((other) => (
                                  <option key={other.id} value={other.id}>
                                    {isAr ? `دعاه: ${other.user.fullName}` : `Sponsor: ${other.user.fullName}`}
                                  </option>
                                ))}
                            </select>

                            <button
                              type="button"
                              onClick={() => updateMarketerStatus(m.id, "ACTIVE")}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {isAr ? "تفعيل" : "Approve"}
                            </button>
                            <button
                              type="button"
                              onClick={() => updateMarketerStatus(m.id, "REJECTED")}
                              className="inline-flex items-center gap-1 rounded-lg bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 text-xs font-semibold"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              {isAr ? "رفض" : "Reject"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "support" && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                {isAr ? "تذاكر الدعم الفني" : "Support Tickets"}
              </h2>
              {!data?.tickets.length ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {isAr ? "لا توجد تذاكر دعم مفتوحة حالياً." : "No support tickets yet."}
                </p>
              ) : (
                <div className="space-y-2">
                  {data.tickets.map((t) => (
                    <div key={t.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex items-center justify-between">
                      <div>
                        <p className="font-bold text-sm text-slate-900 dark:text-white">{t.subject}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">{t.referenceCode} • {t.user.fullName}</p>
                      </div>
                      <span className="rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-800 dark:text-purple-200 px-3 py-1 text-xs font-bold">
                        {t.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "integration" && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                {isAr ? "جاهزية الربط التلقائي مع لوحة تحكم البرنامج (Webhook)" : "Platform Webhook Integration Readiness"}
              </h2>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {isAr
                  ? "مسار الاستقبال الموقّع جاهز لاستقبال إشعارات الاشتراك والإلغاء من لوحة تحكم برنامجكم واحتساب عمولة المسوق تلقائياً حسب شريحته."
                  : "The signed Webhook endpoint is ready to receive subscription and refund events from your software control panel and auto-calculate marketer commissions."}
              </p>
              <div className="rounded-xl bg-slate-50 dark:bg-white/5 p-4 space-y-2 text-xs font-mono">
                <div>
                  <span className="font-bold text-purple-700 dark:text-cyan-400">POST </span>
                  <span className="text-slate-900 dark:text-white">/api/integrations/platform/webhook</span>
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  Header: x-mister-smart-signature: sha256=&lt;HMAC_SHA256&gt;
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  Env Secret: PLATFORM_WEBHOOK_SECRET
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {isAr
                  ? "راجع ملف التوثيق الكامل docs/PLATFORM_INTEGRATION.md لتسليمه لمطور لوحة برنامجكم عند التفعيل."
                  : "See docs/PLATFORM_INTEGRATION.md for the full JSON contract."}
              </p>
            </div>
          )}

          {activeTab === "audit" && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                {isAr ? "سجل التدقيق والأمان (Audit Trail)" : "Security Audit Trail"}
              </h2>
              {!data?.auditLogs.length ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {isAr ? "لا توجد عمليات مسجلة بعد." : "No audit logs recorded yet."}
                </p>
              ) : (
                <div className="space-y-2">
                  {data.auditLogs.map((log) => (
                    <div key={log.id} className="rounded-xl border border-slate-200 dark:border-white/10 p-3 text-xs flex flex-wrap justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">{log.action}</span>
                      <span className="text-slate-600 dark:text-slate-300">{log.entityType} • {log.details || log.entityId}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
    </div>
  );
}
