"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Filter,
  Globe,
  Laptop,
  MousePointerClick,
  RefreshCw,
  Route,
  Save,
  Search,
  Settings,
  Share2,
  Smartphone,
  Tablet,
  Trash2,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import {
  DEFAULT_ANALYTICS_SETTINGS,
  resolveFriendlyPageLabel,
  type AnalyticsSettings,
} from "@/lib/analytics";

interface BreakdownItem {
  name: string;
  count: number;
  pct: number;
}

interface TopPageItem {
  path: string;
  views: number;
  uniqueVisitors: number;
  referredVisitors: number;
  downloads: number;
  whatsappClicks: number;
  sharePct: number;
  avgDurationSec: number;
  avgScrollPct: number;
  clicks: number;
  entries: number;
  exits: number;
}

interface MarketerReferralAnalytics {
  code: string;
  marketerId: string;
  marketerName: string;
  marketerEmail: string;
  marketerPhone: string;
  status: string;
  linkClicksDb: number;
  uniqueVisitors: number;
  pageviews: number;
  downloads: number;
  whatsappClicks: number;
  planSelects: number;
  ordersSubmitted: number;
  confirmedConversionsDb: number;
  topVisitedPages: Array<{ path: string; views: number }>;
}

interface ConversionEventItem {
  id: string;
  eventType: string;
  visitorId: string;
  path: string;
  referralCode: string;
  marketerName: string;
  deviceType: string;
  browser: string;
  os: string;
  country: string;
  city: string;
  targetLabel: string;
  targetMeta: string;
  createdAt: string;
}

interface ActiveVisitor {
  visitorId: string;
  path: string;
  fullPath: string;
  pageTitle: string;
  referralCode: string;
  marketerName: string;
  deviceType: string;
  browser: string;
  os: string;
  country: string;
  city: string;
  referrerHost: string;
  durationSec: number;
  maxScrollPct: number;
  clickCount: number;
  lastAction: string;
  lastSeenAt: string;
}

interface RecentVisitItem {
  id: string;
  visitorId: string;
  sessionId: string;
  path: string;
  fullPath: string;
  pageTitle: string;
  locale: string;
  referrerHost: string;
  referrer: string;
  utmSource: string;
  utmCampaign: string;
  referralCode: string;
  marketerName: string;
  deviceType: string;
  browser: string;
  os: string;
  country: string;
  city: string;
  screenRes: string;
  isNewVisitor: boolean;
  durationSec: number;
  maxScrollPct: number;
  clickCount: number;
  lastAction: string;
  conversionBadges: string[];
  createdAt: string;
  lastSeenAt: string;
  journey: string[];
}

interface AnalyticsPayload {
  settings: AnalyticsSettings;
  kpis: {
    liveNow: number;
    totalViews: number;
    uniqueVisitors: number;
    newVisitors: number;
    returningVisitors: number;
    referredVisitors: number;
    appDownloads: number;
    uniqueDownloaders: number;
    whatsappClicks: number;
    ordersSubmitted: number;
    totalSessions: number;
    pagesPerSession: number;
    avgDurationSec: number;
    avgScrollPct: number;
    bounceRate: number;
    totalClicks: number;
  };
  funnel: {
    totalVisitors: number;
    referredVisitors: number;
    appDownloads: number;
    uniqueDownloaders: number;
    whatsappClicks: number;
    phoneClicks: number;
    emailClicks: number;
    planSelects: number;
    checkoutVisitors: number;
    ordersSubmitted: number;
    contactMessages: number;
  };
  popularPlans: Array<{ plan: string; clicks: number }>;
  marketerReferrals: MarketerReferralAnalytics[];
  recentConversions: ConversionEventItem[];
  activeVisitorsNow: ActiveVisitor[];
  timeline: Array<{ label: string; views: number; visitors: number; downloads: number }>;
  topPages: TopPageItem[];
  sources: BreakdownItem[];
  devices: BreakdownItem[];
  browsers: BreakdownItem[];
  operatingSystems: BreakdownItem[];
  countries: BreakdownItem[];
  cities: BreakdownItem[];
  languages: BreakdownItem[];
  campaigns: BreakdownItem[];
  recentVisits: RecentVisitItem[];
  filterOptions: {
    pages: string[];
    sources: string[];
    marketers: Array<{ code: string; name: string }>;
  };
}

type RangeKey = "today" | "24h" | "7d" | "30d" | "90d" | "all";
type SubView = "dashboard" | "marketers" | "downloads" | "pages" | "live" | "visitors" | "settings";

function formatDuration(sec: number, isAr: boolean): string {
  if (!sec || sec <= 0) return isAr ? "أقل من ثانية" : "< 1s";
  if (sec < 60) return isAr ? `${sec} ث` : `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return isAr ? `${m} د ${s} ث` : `${m}m ${s}s`;
}

function formatTimeAgo(iso: string, isAr: boolean): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 15) return isAr ? "الآن" : "Just now";
  if (diffSec < 60) return isAr ? `منذ ${diffSec} ث` : `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return isAr ? `منذ ${diffMin} د` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return isAr ? `منذ ${diffHr} س` : `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return isAr ? `منذ ${diffDay} يوم` : `${diffDay}d ago`;
}

function translateSource(name: string, isAr: boolean): string {
  if (name === "direct") return isAr ? "دخول مباشر (رابط الموقع)" : "Direct Traffic";
  if (name === "internal") return isAr ? "تنقل داخلي" : "Internal";
  return name;
}

function translateDevice(dev: string, isAr: boolean): string {
  if (dev === "mobile") return isAr ? "هاتف جوال" : "Mobile";
  if (dev === "tablet") return isAr ? "جهاز لوحي (تابلت)" : "Tablet";
  return isAr ? "كمبيوتر / لابتوب" : "Desktop";
}

function translateCountry(code: string, isAr: boolean): string {
  const mapAr: Record<string, string> = {
    SA: "السعودية 🇸🇦",
    YE: "اليمن 🇾🇪",
    AE: "الإمارات 🇦🇪",
    KW: "الكويت 🇰🇼",
    QA: "قطر 🇶🇦",
    BH: "البحرين 🇧🇭",
    OM: "سلطنة عُمان 🇴🇲",
    EG: "مصر 🇪🇬",
    JO: "الأردن 🇯🇴",
    IQ: "العراق 🇮🇶",
    MA: "المغرب 🇲🇦",
    DZ: "الجزائر 🇩🇿",
    TN: "تونس 🇹🇳",
    SD: "السودان 🇸🇩",
    LB: "لبنان 🇱🇧",
    SY: "سوريا 🇸🇾",
    TR: "تركيا 🇹🇷",
    GB: "بريطانيا 🇬🇧",
    US: "أمريكا 🇺🇸",
    EU: "أوروبا 🇪🇺",
    LOCAL: "شبكة محلية (Local)",
  };
  const mapEn: Record<string, string> = {
    SA: "Saudi Arabia 🇸🇦",
    YE: "Yemen 🇾🇪",
    AE: "UAE 🇦🇪",
    KW: "Kuwait 🇰🇼",
    QA: "Qatar 🇶🇦",
    BH: "Bahrain 🇧🇭",
    OM: "Oman 🇴🇲",
    EG: "Egypt 🇪🇬",
    JO: "Jordan 🇯🇴",
    IQ: "Iraq 🇮🇶",
    TR: "Turkey 🇹🇷",
    GB: "United Kingdom 🇬🇧",
    US: "United States 🇺🇸",
    EU: "Europe 🇪🇺",
    LOCAL: "Local Network",
  };
  return (isAr ? mapAr[code] : mapEn[code]) || code || (isAr ? "غير محدد" : "Unknown");
}

function translateCity(cityRaw: string, isAr: boolean): string {
  if (!cityRaw) return "";
  if (!isAr) return cityRaw;
  const map: Record<string, string> = {
    Riyadh: "الرياض",
    Jeddah: "جدة",
    Dammam: "الدمام",
    Makkah: "مكة المكرمة",
    Medina: "المدينة المنورة",
    "Aden / Sana'a": "صنعاء / عدن",
    "Sana'a": "صنعاء",
    Aden: "عدن",
    Taiz: "تعز",
    Mukalla: "المكلا",
    Dubai: "دبي",
    "Abu Dhabi": "أبوظبي",
    Sharjah: "الشارقة",
    "Kuwait City": "الكويت",
    Doha: "الدوحة",
    Manama: "المنامة",
    Muscat: "مسقط",
    Cairo: "القاهرة",
    Alexandria: "الإسكندرية",
    Amman: "عمّان",
    Baghdad: "بغداد",
    Casablanca: "الدار البيضاء",
    Algiers: "الجزائر",
    Tunis: "تونس",
    Khartoum: "الخرطوم",
    Beirut: "بيروت",
    Damascus: "دمشق",
    London: "لندن",
    Istanbul: "إسطنبول",
  };
  return map[cityRaw] || cityRaw;
}

function formatCountryAndCity(country: string, city: string, isAr: boolean): string {
  const cLabel = translateCountry(country, isAr);
  const cityLabel = translateCity(city, isAr);
  return cityLabel ? `${cLabel} • ${cityLabel}` : cLabel;
}

function translateEventType(type: string, isAr: boolean): { label: string; badgeClass: string } {
  switch (type) {
    case "APP_DOWNLOAD":
      return {
        label: isAr ? "📥 تحميل البرنامج" : "📥 App Download",
        badgeClass: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300",
      };
    case "WHATSAPP_CLICK":
      return {
        label: isAr ? "💬 ضغطة واتساب" : "💬 WhatsApp Click",
        badgeClass: "bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-300",
      };
    case "PLAN_SELECT":
      return {
        label: isAr ? "🏷️ اختيار باقة" : "🏷️ Plan Selected",
        badgeClass: "bg-purple-100 dark:bg-purple-900/40 text-purple-800 dark:text-purple-300",
      };
    case "CHECKOUT_SUBMIT":
      return {
        label: isAr ? "🛒 إرسال طلب اشتراك" : "🛒 Order Submitted",
        badgeClass: "bg-fuchsia-100 dark:bg-fuchsia-900/40 text-fuchsia-800 dark:text-fuchsia-300",
      };
    case "PHONE_CLICK":
      return {
        label: isAr ? "📞 اتصال هاتفي" : "📞 Phone Call",
        badgeClass: "bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300",
      };
    case "EMAIL_CLICK":
      return {
        label: isAr ? "✉️ ضغطة بريد" : "✉️ Email Click",
        badgeClass: "bg-indigo-100 dark:bg-indigo-900/40 text-indigo-800 dark:text-indigo-300",
      };
    case "CONTACT_SUBMIT":
      return {
        label: isAr ? "📨 إرسال رسالة تواصل" : "📨 Contact Message",
        badgeClass: "bg-cyan-100 dark:bg-cyan-900/40 text-cyan-800 dark:text-cyan-300",
      };
    default:
      return {
        label: type,
        badgeClass: "bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-200",
      };
  }
}

export function AnalyticsManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";

  const [subView, setSubView] = useState<SubView>("dashboard");
  const [range, setRange] = useState<RangeKey>("7d");
  const [deviceFilter, setDeviceFilter] = useState<string>("all");
  const [pageFilter, setPageFilter] = useState<string>("");
  const [sourceFilter, setSourceFilter] = useState<string>("");
  const [marketerFilter, setMarketerFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);

  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedJourneyVisit, setSelectedJourneyVisit] = useState<RecentVisitItem | null>(null);

  const [settingsForm, setSettingsForm] = useState<AnalyticsSettings>(DEFAULT_ANALYTICS_SETTINGS);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [clearingScope, setClearingScope] = useState<string | null>(null);

  const fetchAnalytics = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const params = new URLSearchParams({
          range,
          device: deviceFilter,
          ...(pageFilter ? { page: pageFilter } : {}),
          ...(sourceFilter ? { source: sourceFilter } : {}),
          ...(marketerFilter ? { marketer: marketerFilter } : {}),
          ...(searchQuery.trim() ? { q: searchQuery.trim() } : {}),
        });
        const res = await fetch(`/api/admin/analytics?${params.toString()}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const json = (await res.json()) as AnalyticsPayload;
          setData(json);
          if (silent === false && json.settings) {
            setSettingsForm(json.settings);
          }
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [range, deviceFilter, pageFilter, sourceFilter, marketerFilter, searchQuery]
  );

  useEffect(() => {
    fetchAnalytics(false);
  }, [fetchAnalytics]);

  useEffect(() => {
    if (!autoRefresh || subView === "settings") return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchAnalytics(true);
      }
    }, 12000);
    return () => window.clearInterval(id);
  }, [autoRefresh, subView, fetchAnalytics]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaveState("saving");
    try {
      const res = await fetch("/api/admin/analytics", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settingsForm),
      });
      if (res.ok) {
        setSaveState("saved");
        setTimeout(() => setSaveState("idle"), 2500);
        fetchAnalytics(true);
      } else {
        setSaveState("idle");
      }
    } catch {
      setSaveState("idle");
    }
  }

  async function handleClearData(scope: "all" | "older_than_30d" | "bots") {
    const confirmMsg =
      scope === "all"
        ? isAr
          ? "هل أنت متأكد من تصفير ومسح جميع سجلات الزوار والتحميلات بالكامل؟"
          : "Clear all visitor & download analytics records?"
        : scope === "older_than_30d"
          ? isAr
            ? "هل تريد حذف الزيارات الأقدم من 30 يوماً؟"
            : "Delete records older than 30 days?"
          : isAr
            ? "هل تريد حذف زيارات عناكب البحث والروبوتات فقط؟"
            : "Delete bot visits only?";

    if (!window.confirm(confirmMsg)) return;

    setClearingScope(scope);
    try {
      await fetch(`/api/admin/analytics?scope=${scope}`, { method: "DELETE" });
      await fetchAnalytics(false);
    } finally {
      setClearingScope(null);
    }
  }

  function exportCsv() {
    if (!data) return;
    const headers = [
      "Time",
      "VisitorID",
      "MarketerName",
      "ReferralCode",
      "PageName",
      "Path",
      "FullURL",
      "Source",
      "Device",
      "Browser",
      "OS",
      "Country",
      "City",
      "DurationSec",
      "ScrollPct",
      "Clicks",
      "ActionsTaken",
      "LastClickedElement",
      "Journey",
    ];
    const lines = data.recentVisits.map((v) =>
      [
        v.createdAt,
        v.visitorId,
        v.marketerName || "-",
        v.referralCode || "-",
        resolveFriendlyPageLabel(v.path, locale),
        v.path,
        v.fullPath,
        v.referrerHost,
        v.deviceType,
        v.browser,
        v.os,
        v.country,
        v.city || "-",
        v.durationSec,
        `${v.maxScrollPct}%`,
        v.clickCount,
        v.conversionBadges.join(" | "),
        v.lastAction,
        v.journey.join(" -> "),
      ]
        .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
        .join(",")
    );
    const csv = "\uFEFF" + [headers.join(","), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mister-smart-analytics-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const kpis = data?.kpis ?? {
    liveNow: 0,
    totalViews: 0,
    uniqueVisitors: 0,
    newVisitors: 0,
    returningVisitors: 0,
    referredVisitors: 0,
    appDownloads: 0,
    uniqueDownloaders: 0,
    whatsappClicks: 0,
    ordersSubmitted: 0,
    totalSessions: 0,
    pagesPerSession: 0,
    avgDurationSec: 0,
    avgScrollPct: 0,
    bounceRate: 0,
    totalClicks: 0,
  };

  const funnel = data?.funnel ?? {
    totalVisitors: 0,
    referredVisitors: 0,
    appDownloads: 0,
    uniqueDownloaders: 0,
    whatsappClicks: 0,
    phoneClicks: 0,
    emailClicks: 0,
    planSelects: 0,
    checkoutVisitors: 0,
    ordersSubmitted: 0,
    contactMessages: 0,
  };

  const hasActiveFilters =
    deviceFilter !== "all" ||
    Boolean(pageFilter) ||
    Boolean(sourceFilter) ||
    Boolean(marketerFilter) ||
    Boolean(searchQuery);

  const rangeOptions: { id: RangeKey; ar: string; en: string }[] = [
    { id: "today", ar: "اليوم", en: "Today" },
    { id: "24h", ar: "آخر 24 ساعة", en: "Last 24h" },
    { id: "7d", ar: "آخر 7 أيام", en: "7 Days" },
    { id: "30d", ar: "آخر 30 يوماً", en: "30 Days" },
    { id: "90d", ar: "آخر 90 يوماً", en: "90 Days" },
    { id: "all", ar: "كل الأوقات", en: "All Time" },
  ];

  const subTabs: { id: SubView; icon: React.ComponentType<{ className?: string }>; ar: string; en: string; badge?: number }[] = [
    { id: "dashboard", icon: BarChart3, ar: "النظرة الشاملة", en: "Overview" },
    {
      id: "marketers",
      icon: Share2,
      ar: "زوار المسوقين والإحالات",
      en: "Marketer Referrals",
      badge: kpis.referredVisitors,
    },
    {
      id: "downloads",
      icon: Download,
      ar: "تنزيلات البرنامج",
      en: "Software Downloads",
      badge: kpis.appDownloads,
    },
    { id: "pages", icon: Eye, ar: "تحليل الصفحات", en: "Pages", badge: data?.topPages.length },
    { id: "live", icon: Activity, ar: "المتواجدون الآن", en: "Live Now", badge: kpis.liveNow },
    { id: "visitors", icon: Route, ar: "سجل الزوار والمسار", en: "Visitor Journeys" },
    { id: "settings", icon: Settings, ar: "الإعدادات والتحكم", en: "Settings" },
  ];

  const maxTimelineViews = Math.max(1, ...(data?.timeline.map((t) => t.views) || [1]));

  return (
    <div className="space-y-6">
      {/* Top Command Header */}
      <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 sm:p-6 space-y-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="h-12 w-12 rounded-2xl btn-brand-gradient text-white flex items-center justify-center shadow-lg shadow-purple-500/25 shrink-0">
              <BarChart3 className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
                  {isAr ? "منظومة التحليلات الشاملة 360° — الزوار والمسوقون والتحميلات" : "360° Analytics — Visitors, Marketers & Downloads"}
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-500/40 px-3 py-0.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-ping" />
                  {isAr ? `${kpis.liveNow} متصل الآن` : `${kpis.liveNow} Live Now`}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                {isAr
                  ? "اعرف بدقة زوار كل صفحة، الزوار القادمين عبر كل مسوق بالاسم، وعدد الذين قاموا بتنزيل البرنامج."
                  : "Track every visitor, exact pages, marketer referral names, and software downloads."}
              </p>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                autoRefresh
                  ? "border-emerald-400/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300"
                  : "border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-300"
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${autoRefresh ? "bg-emerald-500" : "bg-slate-400"}`} />
              {isAr ? (autoRefresh ? "مباشر: مفعل" : "مباشر: متوقف") : autoRefresh ? "Live: ON" : "Live: OFF"}
            </button>

            <button
              type="button"
              onClick={() => fetchAnalytics(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              {isAr ? "تحديث" : "Refresh"}
            </button>

            <button
              type="button"
              onClick={exportCsv}
              disabled={!data?.recentVisits.length}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-cyan-500 text-white dark:text-slate-950 px-3.5 py-2 text-xs font-bold hover:opacity-90 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              {isAr ? "تصدير Excel (CSV)" : "Export CSV"}
            </button>
          </div>
        </div>

        {/* Sub-Navigation Pills */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
          {subTabs.map((tab) => {
            const Icon = tab.icon;
            const active = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubView(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold border transition-all ${
                  active
                    ? "btn-brand-gradient text-white border-transparent shadow-md shadow-purple-500/20"
                    : "border-slate-200 dark:border-white/15 bg-slate-50/70 dark:bg-white/[0.03] text-slate-800 dark:text-slate-200 hover:bg-purple-50 dark:hover:bg-white/10"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{isAr ? tab.ar : tab.en}</span>
                {typeof tab.badge === "number" && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                      active
                        ? "bg-white/25 text-white"
                        : "bg-purple-100 dark:bg-cyan-500/20 text-purple-900 dark:text-cyan-300"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Time Range & Smart Interactive Filters Bar */}
        {subView !== "settings" && (
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {rangeOptions.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRange(r.id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                      range === r.id
                        ? "bg-purple-700 dark:bg-cyan-400 text-white dark:text-slate-950 shadow-sm"
                        : "bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10"
                    }`}
                  >
                    {isAr ? r.ar : r.en}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "all", ar: "كل الأجهزة", en: "All Devices", icon: Filter },
                  { id: "desktop", ar: "كمبيوتر", en: "Desktop", icon: Laptop },
                  { id: "mobile", ar: "جوال", en: "Mobile", icon: Smartphone },
                  { id: "tablet", ar: "تابلت", en: "Tablet", icon: Tablet },
                ].map((d) => {
                  const DIcon = d.icon;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDeviceFilter(d.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold border transition-all ${
                        deviceFilter === d.id
                          ? "border-purple-500 dark:border-cyan-400 bg-purple-50 dark:bg-cyan-500/15 text-purple-900 dark:text-cyan-300"
                          : "border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5"
                      }`}
                    >
                      <DIcon className="h-3.5 w-3.5" />
                      {isAr ? d.ar : d.en}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4 Smart Filter Selectors: Page, Marketer, Source, Search */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <select
                value={pageFilter}
                onChange={(e) => setPageFilter(e.target.value)}
                aria-label="Filter by page"
                className="rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
              >
                <option value="">{isAr ? "📄 الصفحة: كل الصفحات" : "📄 Page: All Pages"}</option>
                {(data?.filterOptions.pages || []).map((p) => (
                  <option key={p} value={p}>
                    {resolveFriendlyPageLabel(p, locale)} ({p})
                  </option>
                ))}
              </select>

              <select
                value={marketerFilter}
                onChange={(e) => setMarketerFilter(e.target.value)}
                aria-label="Filter by marketer"
                className="rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
              >
                <option value="">{isAr ? "🤝 المسوق: كل الزوار (مباشر ومسوقين)" : "🤝 Marketer: All Visitors"}</option>
                <option value="__REFERRED_ONLY__">
                  {isAr ? "⭐ زوار روابط المسوقين فقط" : "⭐ Referred by Marketers Only"}
                </option>
                {(data?.filterOptions.marketers || []).map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.name} ({m.code})
                  </option>
                ))}
              </select>

              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                aria-label="Filter by source"
                className="rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
              >
                <option value="">{isAr ? "🌐 المصدر: كل المصادر" : "🌐 Source: All Sources"}</option>
                {(data?.filterOptions.sources || []).map((s) => (
                  <option key={s} value={s}>
                    {translateSource(s, isAr)}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute top-2.5 start-3" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isAr ? "ابحث باسم مسوق، صفحة، دولة، زر..." : "Search marketer, page, country..."}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent ps-9 pe-8 py-2 text-xs font-medium text-slate-900 dark:text-white"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute top-2 end-2.5 text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {hasActiveFilters && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-purple-50/80 dark:bg-cyan-500/10 border border-purple-200 dark:border-cyan-400/30 px-3.5 py-2 text-xs">
                <span className="font-bold text-purple-900 dark:text-cyan-200">
                  {isAr ? "عوامل التصفية نشطة حالياً على جميع الأرقام والجداول" : "Active filters applied"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setDeviceFilter("all");
                    setPageFilter("");
                    setSourceFilter("");
                    setMarketerFilter("");
                    setSearchQuery("");
                  }}
                  className="inline-flex items-center gap-1 font-extrabold text-purple-700 dark:text-cyan-300 hover:underline"
                >
                  <X className="h-3.5 w-3.5" />
                  {isAr ? "إلغاء جميع الفلاتر" : "Reset All Filters"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Warning banner if tracking is paused */}
      {data && !data.settings.enabled && subView !== "settings" && (
        <div className="rounded-2xl border border-amber-400/60 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="font-bold text-amber-900 dark:text-amber-300">
            {isAr
              ? "⚠️ تتبع الزوار متوقف مؤقتاً من الإعدادات. فعّله لتسجيل الزيارات الجديدة."
              : "⚠️ Visitor tracking is currently paused in settings."}
          </span>
          <button
            type="button"
            onClick={() => setSubView("settings")}
            className="rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold px-4 py-1.5 text-xs"
          >
            {isAr ? "تفعيل الآن" : "Enable Now"}
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 1: 360° EXECUTIVE DASHBOARD OVERVIEW                             */}
      {/* ===================================================================== */}
      {subView === "dashboard" && (
        <div className="space-y-6">
          {/* 8 Executive KPI Cards (Including Downloads, Marketer Visitors, WhatsApp & Orders!) */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Activity,
                labelAr: "المتواجدون في الموقع الآن",
                labelEn: "Live Visitors Now",
                value: kpis.liveNow,
                subAr: "نشط خلال آخر 3 دقائق",
                subEn: "Active in last 3m",
                accent: "text-emerald-600 dark:text-emerald-400",
                onClick: () => setSubView("live"),
              },
              {
                icon: Users,
                labelAr: "إجمالي الزوار الفريدين",
                labelEn: "Unique Visitors",
                value: kpis.uniqueVisitors,
                subAr: `${kpis.newVisitors} جديد • ${kpis.returningVisitors} عائد`,
                subEn: `${kpis.newVisitors} new • ${kpis.returningVisitors} returning`,
                accent: "text-purple-700 dark:text-cyan-400",
                onClick: () => setSubView("visitors"),
              },
              {
                icon: Share2,
                labelAr: "زوار عبر روابط المسوقين",
                labelEn: "Referred by Marketers",
                value: kpis.referredVisitors,
                subAr: isAr ? "اضغط لعرض اسم كل مسوق وأدائه" : "Click to see marketer names",
                subEn: "Click to view marketer names",
                accent: "text-fuchsia-600 dark:text-fuchsia-400",
                onClick: () => setSubView("marketers"),
              },
              {
                icon: Download,
                labelAr: "مرات تحميل وتنزيل البرنامج",
                labelEn: "Software Downloads",
                value: kpis.appDownloads,
                subAr: isAr ? `${kpis.uniqueDownloaders} شخص قام بالتحميل` : `${kpis.uniqueDownloaders} unique downloaders`,
                subEn: `${kpis.uniqueDownloaders} unique downloaders`,
                accent: "text-emerald-600 dark:text-emerald-400",
                onClick: () => setSubView("downloads"),
              },
              {
                icon: Eye,
                labelAr: "إجمالي مشاهدات الصفحات",
                labelEn: "Total Pageviews",
                value: kpis.totalViews,
                subAr: `${kpis.pagesPerSession} صفحة لكل جلسة`,
                subEn: `${kpis.pagesPerSession} pages / session`,
                accent: "text-sky-600 dark:text-sky-400",
                onClick: () => setSubView("pages"),
              },
              {
                icon: TrendingUp,
                labelAr: "متوسط قراءة الصفحة",
                labelEn: "Avg. Scroll Depth",
                value: `${kpis.avgScrollPct}%`,
                subAr: isAr ? `ارتداد الصفحة الواحدة: ${kpis.bounceRate}%` : `Single-page bounce: ${kpis.bounceRate}%`,
                subEn: `Single-page bounce: ${kpis.bounceRate}%`,
                accent: "text-indigo-600 dark:text-indigo-400",
              },
              {
                icon: MousePointerClick,
                labelAr: "تفاعل ونقرات الأزرار",
                labelEn: "Button & Link Clicks",
                value: kpis.totalClicks,
                subAr: isAr ? `${kpis.totalSessions} جلسة تصفح` : `${kpis.totalSessions} sessions`,
                subEn: `${kpis.totalSessions} sessions`,
                accent: "text-amber-600 dark:text-amber-400",
              },
              {
                icon: Clock,
                labelAr: "متوسط البقاء بالصفحة",
                labelEn: "Avg. Time on Page",
                value: formatDuration(kpis.avgDurationSec, isAr),
                subAr: isAr ? `قراءة ${kpis.avgScrollPct}% من المحتوى` : `Avg scroll ${kpis.avgScrollPct}%`,
                subEn: `Avg scroll ${kpis.avgScrollPct}%`,
                accent: "text-sky-600 dark:text-sky-400",
              },
            ].map((card) => {
              const CIcon = card.icon;
              return (
                <div
                  key={card.labelEn}
                  onClick={card.onClick}
                  className={`rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-4 space-y-2 shadow-sm ${
                    card.onClick ? "cursor-pointer hover:border-purple-400 dark:hover:border-cyan-400/60 transition-all" : ""
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                      {isAr ? card.labelAr : card.labelEn}
                    </span>
                    <CIcon className={`h-4 w-4 ${card.accent}`} />
                  </div>
                  <p className="text-2xl font-extrabold text-slate-950 dark:text-white">{card.value}</p>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {isAr ? card.subAr : card.subEn}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Interactive Traffic Chart Over Time */}
          <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                  {isAr ? "مخطط حركة الزوار والتنزيلات زمنياً" : "Visitors & Downloads Timeline"}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {isAr
                    ? "مرر المؤشر فوق أي عمود لمعرفة المشاهدات والزوار والتنزيلات في تلك الفترة."
                    : "Hover any bar to inspect views, unique visitors, and software downloads."}
                </p>
              </div>
            </div>

            {!data?.timeline.length ? (
              <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                {isAr
                  ? "لا توجد زيارات مسجلة في هذه الفترة بعد — افتح الموقع من نافذة خفية (Incognito) لتجربة التتبع الحي فوراً!"
                  : "No visits recorded in this period yet. Open your homepage in an Incognito tab to test live tracking!"}
              </div>
            ) : (
              <div className="pt-4 overflow-x-auto">
                <div className="min-w-[460px] h-52 flex items-end gap-2 border-b border-slate-200 dark:border-white/10 pb-2 px-1">
                  {data.timeline.map((slot) => {
                    const heightPct = Math.max(8, Math.round((slot.views / maxTimelineViews) * 100));
                    return (
                      <div key={slot.label} className="flex-1 flex flex-col items-center gap-1.5 group min-w-[28px]">
                        <span className="text-[10px] font-extrabold text-purple-700 dark:text-cyan-300">
                          {slot.views}
                        </span>
                        <div className="w-full h-36 flex items-end justify-center">
                          <div
                            title={`${slot.label}: ${slot.views} ${isAr ? "مشاهدة" : "views"} | ${slot.visitors} ${isAr ? "زائر" : "visitors"} | ${slot.downloads} ${isAr ? "تحميل" : "downloads"}`}
                            style={{ height: `${heightPct}%` }}
                            className="w-full max-w-[34px] rounded-t-xl bg-gradient-to-t from-purple-700 via-fuchsia-600 to-cyan-400 transition-all duration-200 group-hover:brightness-110 shadow-sm"
                          />
                        </div>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-full" dir="ltr">
                          {slot.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Top Visited Pages + Traffic Sources Side-by-Side */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7 rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                  {isAr ? "أكثر الصفحات زيارة وتفاعلاً" : "Most Visited Pages"}
                </h3>
                <button
                  type="button"
                  onClick={() => setSubView("pages")}
                  className="text-xs font-extrabold text-purple-700 dark:text-cyan-400 hover:underline"
                >
                  {isAr ? "عرض كل الصفحات ←" : "View All Pages →"}
                </button>
              </div>

              {!data?.topPages.length ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  {isAr ? "لا توجد بيانات صفحات بعد." : "No page data yet."}
                </p>
              ) : (
                <div className="space-y-3">
                  {data.topPages.slice(0, 7).map((p) => (
                    <div
                      key={p.path}
                      onClick={() => setPageFilter(pageFilter === p.path ? "" : p.path)}
                      className="group cursor-pointer rounded-2xl border border-slate-200/80 dark:border-white/10 p-3.5 hover:border-purple-400 dark:hover:border-cyan-400/50 transition-all space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-extrabold text-sm text-slate-950 dark:text-white truncate">
                            {resolveFriendlyPageLabel(p.path, locale)}
                          </p>
                          <p className="text-xs font-mono text-purple-700 dark:text-cyan-300 truncate" dir="ltr">
                            {p.path}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-purple-100 dark:bg-cyan-500/15 text-purple-900 dark:text-cyan-300 px-2.5 py-1 text-xs font-extrabold">
                            {p.views} {isAr ? "دخول" : "views"} ({p.sharePct}%)
                          </span>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {p.uniqueVisitors} {isAr ? "زائر" : "visitors"}
                            {p.referredVisitors > 0 ? ` • ${p.referredVisitors} ${isAr ? "عبر مسوق" : "referred"}` : ""}
                            {p.downloads > 0 ? ` • ${p.downloads} ${isAr ? "تحميل" : "DL"}` : ""}
                          </p>
                        </div>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-purple-600 to-cyan-400"
                          style={{ width: `${Math.max(4, p.sharePct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Traffic Sources & Countries */}
            <div className="lg:col-span-5 space-y-6">
              <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4 shadow-sm">
                <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                  {isAr ? "مصادر الزيارات (بما فيها أسماء المسوقين)" : "Traffic Sources & Marketers"}
                </h3>
                {!data?.sources.length ? (
                  <p className="text-sm text-slate-500 py-4 text-center">
                    {isAr ? "لا توجد مصادر مسجلة بعد." : "No traffic sources yet."}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.sources.slice(0, 7).map((s) => (
                      <div key={s.name} className="space-y-1.5">
                        <div className="flex justify-between text-xs font-bold">
                          <span className="text-slate-900 dark:text-white">{translateSource(s.name, isAr)}</span>
                          <span className="text-purple-700 dark:text-cyan-300">
                            {s.count} ({s.pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-sky-400"
                            style={{ width: `${Math.max(4, s.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4 shadow-sm">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-purple-700 dark:text-cyan-400" />
                  <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                    {isAr ? "الدول والمدن الجغرافية للزوار" : "Visitor Countries & Cities"}
                  </h3>
                </div>
                {!data?.countries.length ? (
                  <p className="text-xs text-slate-500">{isAr ? "لا توجد بيانات دول بعد." : "No country data yet."}</p>
                ) : (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      {data.countries.slice(0, 6).map((c) => (
                        <div key={c.name} className="flex items-center justify-between text-xs font-bold">
                          <span className="text-slate-800 dark:text-slate-200">{translateCountry(c.name, isAr)}</span>
                          <span className="rounded-lg bg-slate-100 dark:bg-white/10 px-2.5 py-1 text-slate-900 dark:text-cyan-300">
                            {c.count} ({c.pct}%)
                          </span>
                        </div>
                      ))}
                    </div>
                    {Boolean(data.cities?.length) && (
                      <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-2">
                        <p className="text-[11px] font-extrabold text-purple-700 dark:text-cyan-400">
                          {isAr ? "أبرز المدن:" : "Top Cities:"}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {data.cities.slice(0, 8).map((ct) => {
                            const rawCityOnly = ct.name.split(" (")[0];
                            return (
                              <span
                                key={ct.name}
                                className="rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-200"
                              >
                                📍 {translateCity(rawCityOnly, isAr)}: {ct.count}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Devices, Browsers, OS */}
          <div className="grid gap-6 md:grid-cols-3">
            {[
              {
                titleAr: "نوع الجهاز المستخدم",
                titleEn: "Devices",
                items: (data?.devices || []).map((d) => ({ ...d, label: translateDevice(d.name, isAr) })),
              },
              {
                titleAr: "المتصفحات",
                titleEn: "Browsers",
                items: (data?.browsers || []).map((b) => ({ ...b, label: b.name })),
              },
              {
                titleAr: "أنظمة التشغيل",
                titleEn: "Operating Systems",
                items: (data?.operatingSystems || []).map((o) => ({ ...o, label: o.name })),
              },
            ].map((box) => (
              <div
                key={box.titleEn}
                className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 space-y-3 shadow-sm"
              >
                <h4 className="text-sm font-extrabold text-slate-950 dark:text-white">
                  {isAr ? box.titleAr : box.titleEn}
                </h4>
                {!box.items.length ? (
                  <p className="text-xs text-slate-500">{isAr ? "لا توجد بيانات." : "No data."}</p>
                ) : (
                  <div className="space-y-2.5">
                    {box.items.map((it) => (
                      <div key={it.name} className="space-y-1">
                        <div className="flex justify-between text-xs font-semibold">
                          <span className="text-slate-800 dark:text-slate-200">{it.label}</span>
                          <span className="text-slate-600 dark:text-slate-400">
                            {it.count} ({it.pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-purple-600 dark:bg-cyan-400"
                            style={{ width: `${Math.max(4, it.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: MARKETER REFERRAL VISITORS & PERFORMANCE BY MARKETER NAME     */}
      {/* ===================================================================== */}
      {subView === "marketers" && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
                  {isAr
                    ? "تحليلات زوار روابط المسوقين — بالاسم الكامل لكل مسوق"
                    : "Marketer Referral Analytics — Full Performance by Marketer Name"}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {isAr
                    ? "يعرض كل مسوق باسمه وكود الإحالة الخاص به، كم زائراً دخل عبر رابطه، الصفحات التي تصفحوها، وكم شخصاً نزّل البرنامج عبره!"
                    : "See every marketer by full name, their referral code, unique visitors brought, pages browsed, and software downloads."}
                </p>
              </div>
            </div>

            {!data?.marketerReferrals.length ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-10 text-center space-y-2">
                <Award className="h-8 w-8 mx-auto text-purple-600 dark:text-cyan-400" />
                <p className="font-bold text-slate-900 dark:text-white">
                  {isAr ? "لا يوجد مسوقون أو زيارات إحالة مسجلة حتى الآن." : "No marketers or referral visits recorded yet."}
                </p>
                <p className="text-xs text-slate-500">
                  {isAr
                    ? "بمجرد دخول أي زائر عبر رابط مسوق (/ref/CODE)، سيظهر اسم المسوق وكل تفاصيل زواره وتحميلاتهم هنا تلقائياً."
                    : "Once any visitor clicks a marketer referral link (/ref/CODE), their full journey and downloads appear here."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300">
                      <th className="py-3 text-start">{isAr ? "اسم المسوق وكود الإحالة" : "Marketer Name & Code"}</th>
                      <th className="py-3 text-center">{isAr ? "نقرات الرابط" : "Link Hits"}</th>
                      <th className="py-3 text-center">{isAr ? "الزوار الفريدون" : "Visitors"}</th>
                      <th className="py-3 text-center">{isAr ? "تصفح الصفحات" : "Pageviews"}</th>
                      <th className="py-3 text-center">{isAr ? "تنزيلات البرنامج" : "Downloads"}</th>
                      <th className="py-3 text-start">{isAr ? "أكثر الصفحات التي دخلوها" : "Top Pages Visited"}</th>
                      <th className="py-3 text-end">{isAr ? "عرض الزوار" : "Inspect"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.marketerReferrals.map((m) => (
                      <tr
                        key={m.code}
                        className="border-b border-slate-100 dark:border-white/5 hover:bg-slate-50/80 dark:hover:bg-white/[0.03]"
                      >
                        <td className="py-3.5 pe-3">
                          <p className="font-extrabold text-slate-950 dark:text-white">{m.marketerName}</p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            {!m.code.startsWith("NO-CODE-") && (
                              <span className="rounded-md bg-purple-100 dark:bg-cyan-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-purple-900 dark:text-cyan-300" dir="ltr">
                                /ref/{m.code}
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                m.status === "ACTIVE"
                                  ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300"
                                  : "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300"
                              }`}
                            >
                              {m.status}
                            </span>
                          </div>
                          {m.marketerPhone && (
                            <p className="text-[11px] text-slate-500 mt-0.5" dir="ltr">
                              {m.marketerPhone}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 text-center font-bold text-slate-700 dark:text-slate-300">
                          {m.linkClicksDb}
                        </td>
                        <td className="py-3.5 text-center font-extrabold text-purple-700 dark:text-cyan-300">
                          {m.uniqueVisitors}
                        </td>
                        <td className="py-3.5 text-center font-semibold text-slate-800 dark:text-slate-200">
                          {m.pageviews}
                        </td>
                        <td className="py-3.5 text-center font-extrabold text-emerald-600 dark:text-emerald-400">
                          {m.downloads}
                        </td>
                        <td className="py-3.5 pe-2">
                          {!m.topVisitedPages.length ? (
                            <span className="text-xs text-slate-400">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {m.topVisitedPages.map((tp) => (
                                <span
                                  key={tp.path}
                                  className="rounded-lg bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                                >
                                  {resolveFriendlyPageLabel(tp.path, locale)} ({tp.views})
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 text-end whitespace-nowrap">
                          {!m.code.startsWith("NO-CODE-") && (
                            <button
                              type="button"
                              onClick={() => {
                                setMarketerFilter(m.code);
                                setSubView("visitors");
                              }}
                              className="rounded-lg border border-purple-300 dark:border-cyan-400/40 px-2.5 py-1 text-xs font-bold text-purple-800 dark:text-cyan-300 hover:bg-purple-50 dark:hover:bg-cyan-500/15"
                            >
                              {isAr ? "سجل زواره" : "Visitors"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: SOFTWARE DOWNLOADS ONLY                                       */}
      {/* ===================================================================== */}
      {subView === "downloads" && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5 shadow-sm">
            <div>
              <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
                {isAr
                  ? "إحصائيات تنزيلات برنامج مستر سمارت"
                  : "MISTER SMART Software Download Statistics"}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                {isAr
                  ? "يعرض عدد مرات تنزيل البرنامج، عدد الأشخاص الفريدين الذين قاموا بالتحميل، ونسبة التنزيل من إجمالي الزوار."
                  : "Exact count of 7-day free trial downloads, unique downloaders, and visitor-to-download rate."}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              {[
                {
                  titleAr: "إجمالي مرات تنزيل البرنامج",
                  titleEn: "Total Software Downloads",
                  count: funnel.appDownloads,
                  subAr: "إجمالي النقرات على زر تنزيل البرنامج",
                  subEn: "Total download clicks",
                  color: "border-emerald-400 dark:border-emerald-500/40",
                },
                {
                  titleAr: "الأشخاص الفريدون الذين نزّلوا البرنامج",
                  titleEn: "Unique Visitors Who Downloaded",
                  count: funnel.uniqueDownloaders,
                  subAr: isAr ? `من أصل ${funnel.totalVisitors} زائر للموقع` : `Out of ${funnel.totalVisitors} website visitors`,
                  subEn: `Out of ${funnel.totalVisitors} unique visitors`,
                  color: "border-purple-300 dark:border-cyan-400/40",
                },
                {
                  titleAr: "نسبة التنزيل من إجمالي الزوار",
                  titleEn: "Visitor-to-Download Rate",
                  count: `${funnel.totalVisitors > 0 ? Math.round((funnel.uniqueDownloaders / funnel.totalVisitors) * 100) : 0}%`,
                  subAr: isAr ? `${funnel.referredVisitors} زائر جاءوا عبر المسوقين` : `${funnel.referredVisitors} visitors came via marketers`,
                  subEn: `${funnel.referredVisitors} referred visitors`,
                  color: "border-sky-400 dark:border-sky-500/40",
                },
              ].map((step) => (
                <div
                  key={step.titleEn}
                  className={`rounded-2xl border-2 ${step.color} bg-slate-50/60 dark:bg-white/[0.02] p-5 space-y-1.5`}
                >
                  <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    {isAr ? step.titleAr : step.titleEn}
                  </p>
                  <p className="text-3xl font-extrabold text-slate-950 dark:text-white">{step.count}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{isAr ? step.subAr : step.subEn}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4 shadow-sm">
            <div>
              <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                {isAr
                  ? "السجل التفصيلي لكل عملية تنزيل للبرنامج"
                  : "Detailed Log of Every Software Download"}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                {isAr
                  ? "يوضح وقت التنزيل، الإصدار، الصفحة التي تم التنزيل منها، الدولة والجهاز، واسم المسوق إن جاء الزائر عبر رابط إحالة."
                  : "Shows download time, version, originating page, country, device, and referring marketer name."}
              </p>
            </div>

            {!(data?.recentConversions || []).some((c) => c.eventType === "APP_DOWNLOAD") ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                {isAr ? "لم يتم تسجيل عمليات تنزيل للبرنامج في هذه الفترة بعد." : "No software downloads recorded in this period yet."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300">
                      <th className="py-3 text-start">{isAr ? "الوقت" : "Time"}</th>
                      <th className="py-3 text-start">{isAr ? "الزائر" : "Visitor"}</th>
                      <th className="py-3 text-start">{isAr ? "الإصدار المُحمّل" : "Downloaded Release"}</th>
                      <th className="py-3 text-start">{isAr ? "من داخل صفحة" : "From Page"}</th>
                      <th className="py-3 text-start">{isAr ? "المسوق المُحيل" : "Referring Marketer"}</th>
                      <th className="py-3 text-start">{isAr ? "الدولة والمدينة والجهاز" : "Country, City & Device"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.recentConversions || [])
                      .filter((c) => c.eventType === "APP_DOWNLOAD")
                      .map((c) => (
                        <tr
                          key={c.id}
                          className="border-b border-slate-100 dark:border-white/5 hover:bg-slate-50/80 dark:hover:bg-white/[0.03]"
                        >
                          <td className="py-3 pe-2 whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {formatTimeAgo(c.createdAt, isAr)}
                          </td>
                          <td className="py-3 pe-2 whitespace-nowrap font-mono font-bold text-slate-900 dark:text-white">
                            #{c.visitorId}
                          </td>
                          <td className="py-3 pe-3 font-bold text-emerald-700 dark:text-emerald-300 max-w-[240px] truncate">
                            📥 {c.targetLabel || c.targetMeta || "MISTER SMART"}
                          </td>
                          <td className="py-3 pe-2">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {resolveFriendlyPageLabel(c.path, locale)}
                            </span>
                          </td>
                          <td className="py-3 pe-2">
                            {c.referralCode ? (
                              <div>
                                <p className="font-extrabold text-fuchsia-700 dark:text-fuchsia-300">
                                  {c.marketerName || c.referralCode}
                                </p>
                                <p className="font-mono text-[10px] text-slate-500" dir="ltr">
                                  /ref/{c.referralCode}
                                </p>
                              </div>
                            ) : (
                              <span className="text-slate-400">{isAr ? "زائر مباشر (بدون مسوق)" : "Direct"}</span>
                            )}
                          </td>
                          <td className="py-3 whitespace-nowrap">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {formatCountryAndCity(c.country, c.city, isAr)}
                            </span>
                            <span className="text-slate-400 mx-1">•</span>
                            <span className="text-slate-500">{translateDevice(c.deviceType, isAr)}</span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 4: FULL PAGES BREAKDOWN TABLE                                    */}
      {/* ===================================================================== */}
      {subView === "pages" && (
        <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4 shadow-sm">
          <div>
            <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
              {isAr ? "تحليل جميع صفحات الموقع بالتفصيل الدقيق" : "Complete Per-Page Performance Breakdown"}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              {isAr
                ? "يعرض لكل صفحة: إجمالي الدخول، الزوار الفريدين، كم منهم أتى عبر مسوق، كم شخصاً نزّل البرنامج من داخلها، مدة البقاء، ونسبة القراءة."
                : "Shows views, unique visitors, referred visitors, downloads triggered on that page, stay time, and scroll depth."}
            </p>
          </div>

          {!data?.topPages.length ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              {isAr ? "لا توجد صفحات مسجلة في هذه الفترة." : "No page visits recorded in this period."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300">
                    <th className="py-3 text-start">{isAr ? "اسم الصفحة والرابط" : "Page & URL"}</th>
                    <th className="py-3 text-center">{isAr ? "المشاهدات" : "Views"}</th>
                    <th className="py-3 text-center">{isAr ? "الزوار" : "Visitors"}</th>
                    <th className="py-3 text-center">{isAr ? "عبر مسوقين" : "Referred"}</th>
                    <th className="py-3 text-center">{isAr ? "التنزيلات" : "Downloads"}</th>
                    <th className="py-3 text-center">{isAr ? "متوسط البقاء" : "Avg. Time"}</th>
                    <th className="py-3 text-center">{isAr ? "القراءة" : "Scroll"}</th>
                    <th className="py-3 text-end">{isAr ? "إجراء" : "Action"}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topPages.map((p) => (
                    <tr
                      key={p.path}
                      className="border-b border-slate-100 dark:border-white/5 hover:bg-slate-50/80 dark:hover:bg-white/[0.03]"
                    >
                      <td className="py-3.5 pe-3">
                        <p className="font-extrabold text-slate-950 dark:text-white">
                          {resolveFriendlyPageLabel(p.path, locale)}
                        </p>
                        <a
                          href={p.path}
                          target="_blank"
                          rel="noopener noreferrer"
                          dir="ltr"
                          className="inline-flex items-center gap-1 text-xs font-mono text-purple-700 dark:text-cyan-400 hover:underline"
                        >
                          {p.path}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                      <td className="py-3.5 text-center font-extrabold text-slate-950 dark:text-white">
                        {p.views}{" "}
                        <span className="text-[11px] font-normal text-slate-500">({p.sharePct}%)</span>
                      </td>
                      <td className="py-3.5 text-center font-bold text-purple-700 dark:text-cyan-300">
                        {p.uniqueVisitors}
                      </td>
                      <td className="py-3.5 text-center font-bold text-fuchsia-600 dark:text-fuchsia-400">
                        {p.referredVisitors}
                      </td>
                      <td className="py-3.5 text-center font-extrabold text-emerald-600 dark:text-emerald-400">
                        {p.downloads}
                      </td>
                      <td className="py-3.5 text-center font-semibold text-slate-800 dark:text-slate-200">
                        {formatDuration(p.avgDurationSec, isAr)}
                      </td>
                      <td className="py-3.5 text-center font-semibold text-slate-800 dark:text-slate-200">
                        {p.avgScrollPct}%
                      </td>
                      <td className="py-3.5 text-end">
                        <button
                          type="button"
                          onClick={() => {
                            setPageFilter(p.path);
                            setSubView("visitors");
                          }}
                          className="rounded-lg border border-purple-300 dark:border-cyan-400/40 px-2.5 py-1 text-xs font-bold text-purple-800 dark:text-cyan-300 hover:bg-purple-50 dark:hover:bg-cyan-500/15"
                        >
                          {isAr ? "من دخلها؟" : "Visitors"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 5: REAL-TIME LIVE VISITORS RIGHT NOW                             */}
      {/* ===================================================================== */}
      {subView === "live" && (
        <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5 shadow-sm">
          <div>
            <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
              {isAr
                ? `الزوار المتواجدون داخل موقعك الآن (${data?.activeVisitorsNow.length || 0})`
                : `Visitors Active on Your Website Right Now (${data?.activeVisitorsNow.length || 0})`}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              {isAr
                ? "يتحدث تلقائياً كل 12 ثانية ويعرض الصفحة المفتوحة أمام كل زائر، واسم المسوق الذي جاء عن طريقه إن وُجد."
                : "Auto-updates every 12 seconds showing the exact page each live visitor is viewing and referring marketer."}
            </p>
          </div>

          {!data?.activeVisitorsNow.length ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-10 text-center space-y-2">
              <p className="font-bold text-slate-800 dark:text-slate-200">
                {isAr ? "لا يوجد زوار نشطون خلال آخر 3 دقائق." : "No visitors active in the last 3 minutes."}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? "افتح الموقع في نافذة متصفح خفي (Incognito) أو أوقف خيار «استبعاد زيارات المدير» من تبويب الإعدادات لتجربته بنفسك."
                  : "Open your site in an Incognito window to see yourself live here!"}
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {data.activeVisitorsNow.map((av) => (
                <div
                  key={av.visitorId}
                  className="rounded-2xl border border-emerald-300/70 dark:border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/15 p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                        <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                        {isAr ? `زائر #${av.visitorId}` : `Visitor #${av.visitorId}`}
                      </span>
                      {av.referralCode && (
                        <span className="rounded-full bg-fuchsia-100 dark:bg-fuchsia-900/50 px-2.5 py-0.5 text-[11px] font-extrabold text-fuchsia-800 dark:text-fuchsia-200">
                          🤝 {isAr ? "مسوق:" : "Ref:"} {av.marketerName || av.referralCode}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {formatTimeAgo(av.lastSeenAt, isAr)}
                    </span>
                  </div>

                  <div>
                    <p className="text-sm font-extrabold text-slate-950 dark:text-white">
                      {resolveFriendlyPageLabel(av.path, locale)}
                    </p>
                    <p className="text-xs font-mono text-purple-700 dark:text-cyan-300 truncate" dir="ltr">
                      {av.fullPath}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    <span className="rounded-lg bg-white dark:bg-white/10 px-2 py-0.5">
                      {formatCountryAndCity(av.country, av.city, isAr)}
                    </span>
                    <span className="rounded-lg bg-white dark:bg-white/10 px-2 py-0.5">
                      {translateDevice(av.deviceType, isAr)} • {av.browser} ({av.os})
                    </span>
                    <span className="rounded-lg bg-white dark:bg-white/10 px-2 py-0.5">
                      {formatDuration(av.durationSec, isAr)} • {av.maxScrollPct}%
                    </span>
                  </div>

                  {av.lastAction && (
                    <p className="text-xs text-purple-800 dark:text-cyan-200 font-semibold">
                      {isAr ? "آخر زر تفاعل معه: " : "Last clicked: "}«{av.lastAction}»
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 6: DETAILED VISITOR LOG & FULL CLICK-BY-CLICK JOURNEY            */}
      {/* ===================================================================== */}
      {subView === "visitors" && (
        <div className="space-y-6">
          {selectedJourneyVisit && (
            <div className="rounded-3xl border-2 border-purple-500 dark:border-cyan-400 bg-purple-50/70 dark:bg-[#0B1026] p-6 space-y-4 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-base font-extrabold text-slate-950 dark:text-white">
                    {isAr
                      ? `رحلة ومسار تنقل الزائر #${selectedJourneyVisit.visitorId} داخل الموقع`
                      : `Full Page-by-Page Journey for Visitor #${selectedJourneyVisit.visitorId}`}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {formatCountryAndCity(selectedJourneyVisit.country, selectedJourneyVisit.city, isAr)} •{" "}
                    {translateDevice(selectedJourneyVisit.deviceType, isAr)} • {selectedJourneyVisit.browser} /{" "}
                    {selectedJourneyVisit.os}
                    {selectedJourneyVisit.referralCode
                      ? ` • 🤝 ${isAr ? "جاء عبر المسوق:" : "Marketer:"} ${selectedJourneyVisit.marketerName || selectedJourneyVisit.referralCode}`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedJourneyVisit(null)}
                  className="rounded-xl border border-slate-300 dark:border-white/15 p-1.5 text-slate-700 dark:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedJourneyVisit.journey.map((stepPath, idx) => (
                  <div key={`${stepPath}-${idx}`} className="inline-flex items-center gap-2">
                    <span className="rounded-xl bg-white dark:bg-slate-900 border border-purple-300 dark:border-cyan-400/40 px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white shadow-sm">
                      <span className="text-purple-700 dark:text-cyan-400 me-1">{idx + 1}.</span>
                      {resolveFriendlyPageLabel(stepPath, locale)}
                      <span className="ms-1.5 font-mono text-[11px] text-slate-500" dir="ltr">
                        ({stepPath})
                      </span>
                    </span>
                    {idx < selectedJourneyVisit.journey.length - 1 && (
                      <span className="font-extrabold text-purple-700 dark:text-cyan-400">
                        {isAr ? "←" : "→"}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4 shadow-sm">
            <div>
              <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
                {isAr ? "سجل الزيارات التفصيلي (مع اسم المسوق، التحميل، والمسار)" : "Detailed Visitor Log (Marketer, Downloads & Journey)"}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                {isAr
                  ? "يعرض كل زيارة، اسم المسوق إن أتى عبر رابط إحالة، شارات الإجراءات (مثل تحميل البرنامج أو واتساب)، ومسار التنقل الكامل."
                  : "Shows every visit, referring marketer name, conversion badges (Download / WhatsApp / Order), and full page journey."}
              </p>
            </div>

            {!data?.recentVisits.length ? (
              <p className="text-sm text-slate-500 py-10 text-center">
                {isAr ? "لا توجد زيارات مطابقة حالياً." : "No matching visits found."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300">
                      <th className="py-3 text-start">{isAr ? "الوقت" : "Time"}</th>
                      <th className="py-3 text-start">{isAr ? "الزائر" : "Visitor"}</th>
                      <th className="py-3 text-start">{isAr ? "الصفحة التي دخلها" : "Visited Page"}</th>
                      <th className="py-3 text-start">{isAr ? "المصدر / اسم المسوق" : "Source / Marketer"}</th>
                      <th className="py-3 text-start">{isAr ? "الدولة والمدينة والجهاز" : "Country, City & Device"}</th>
                      <th className="py-3 text-center">{isAr ? "البقاء / القراءة" : "Time / Scroll"}</th>
                      <th className="py-3 text-start">{isAr ? "التحميل والتفاعل" : "Actions Taken"}</th>
                      <th className="py-3 text-end">{isAr ? "رحلة الزائر" : "Journey"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentVisits.map((v) => (
                      <tr
                        key={v.id}
                        className="border-b border-slate-100 dark:border-white/5 hover:bg-slate-50/80 dark:hover:bg-white/[0.03]"
                      >
                        <td className="py-3 pe-2 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {formatTimeAgo(v.createdAt, isAr)}
                        </td>
                        <td className="py-3 pe-2 whitespace-nowrap">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">#{v.visitorId}</span>
                          <span
                            className={`ms-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              v.isNewVisitor
                                ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300"
                                : "bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300"
                            }`}
                          >
                            {v.isNewVisitor ? (isAr ? "جديد" : "New") : isAr ? "عائد" : "Returning"}
                          </span>
                        </td>
                        <td className="py-3 pe-3">
                          <p className="font-bold text-slate-950 dark:text-white">
                            {resolveFriendlyPageLabel(v.path, locale)}
                          </p>
                          <p className="font-mono text-[11px] text-purple-700 dark:text-cyan-400 truncate max-w-[190px]" dir="ltr">
                            {v.fullPath}
                          </p>
                        </td>
                        <td className="py-3 pe-2">
                          {v.referralCode ? (
                            <div>
                              <span className="inline-flex items-center gap-1 rounded-md bg-fuchsia-100 dark:bg-fuchsia-900/40 px-2 py-0.5 text-[11px] font-extrabold text-fuchsia-800 dark:text-fuchsia-200">
                                🤝 {v.marketerName || v.referralCode}
                              </span>
                              <p className="font-mono text-[10px] text-slate-500 mt-0.5" dir="ltr">
                                /ref/{v.referralCode}
                              </p>
                            </div>
                          ) : (
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {translateSource(v.referrerHost, isAr)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 pe-2 whitespace-nowrap">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {formatCountryAndCity(v.country, v.city, isAr)}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {translateDevice(v.deviceType, isAr)} • {v.browser}
                          </p>
                        </td>
                        <td className="py-3 text-center whitespace-nowrap">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {formatDuration(v.durationSec, isAr)}
                          </span>
                          <span className="text-slate-400 mx-1">•</span>
                          <span className="text-purple-700 dark:text-cyan-300 font-bold">{v.maxScrollPct}%</span>
                        </td>
                        <td className="py-3 pe-2 max-w-[180px]">
                          <div className="flex flex-wrap gap-1 mb-0.5">
                            {v.conversionBadges.includes("APP_DOWNLOAD") && (
                              <span className="rounded bg-emerald-100 dark:bg-emerald-900/40 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800 dark:text-emerald-300">
                                📥 {isAr ? "حمّل البرنامج" : "Downloaded"}
                              </span>
                            )}
                          </div>
                          {v.lastAction ? (
                            <p className="truncate text-[11px] text-slate-600 dark:text-slate-300" title={v.lastAction}>
                              «{v.lastAction}»
                            </p>
                          ) : !v.conversionBadges.length ? (
                            <span className="text-slate-400">—</span>
                          ) : null}
                        </td>
                        <td className="py-3 text-end whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedJourneyVisit(v)}
                            className="inline-flex items-center gap-1 rounded-lg border border-purple-300 dark:border-cyan-400/40 px-2.5 py-1 font-bold text-purple-800 dark:text-cyan-300 hover:bg-purple-50 dark:hover:bg-cyan-500/15"
                          >
                            <Route className="h-3.5 w-3.5" />
                            <span>
                              {isAr ? `المسار (${v.journey.length})` : `Journey (${v.journey.length})`}
                            </span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 7: FULL CONTROLS, PRIVACY & RETENTION SETTINGS                   */}
      {/* ===================================================================== */}
      {subView === "settings" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-7 rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5 shadow-sm"
          >
            <div>
              <h3 className="text-lg font-extrabold text-slate-950 dark:text-white">
                {isAr ? "إعدادات وخيارات التحكم في التحليلات" : "Analytics Tracking Controls & Preferences"}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                {isAr
                  ? "تحكم كامل في طريقة تسجيل الزيارات، استثناء دخول المدير والروبوتات، ومدة الاحتفاظ بالسجلات."
                  : "Customize visitor tracking behavior, admin/bot filtering, and automatic data retention."}
              </p>
            </div>

            <div className="space-y-3">
              {[
                {
                  checked: settingsForm.enabled,
                  onChange: (v: boolean) => setSettingsForm({ ...settingsForm, enabled: v }),
                  titleAr: "تفعيل نظام تتبع الزوار والتحميلات وإحالات المسوقين",
                  titleEn: "Enable Website Visitor, Download & Referral Tracking",
                  descAr: "يسجل الزوار والصفحات والتنزيلات وأسماء المسوقين في الخلفية بدون أي تأثير على سرعة الموقع.",
                  descEn: "Records pageviews, downloads, and marketer referrals with zero impact on site speed.",
                },
                {
                  checked: settingsForm.excludeAdmins,
                  onChange: (v: boolean) => setSettingsForm({ ...settingsForm, excludeAdmins: v }),
                  titleAr: "استبعاد زيارات مدير الموقع (موصى به)",
                  titleEn: "Exclude Logged-In Admin Visits (Recommended)",
                  descAr: "يمنع احتساب تنقلاتك أنت أثناء تسجيل دخولك كمدير حتى تبقى إحصائيات العملاء دقيقة 100%. (أوقفه مؤقتاً إذا أردت التجربة بنفسك من نفس المتصفح).",
                  descEn: "Prevents your own visits while signed in as admin from inflating customer numbers.",
                },
                {
                  checked: settingsForm.excludeBots,
                  onChange: (v: boolean) => setSettingsForm({ ...settingsForm, excludeBots: v }),
                  titleAr: "تصفية واستبعاد عناكب البحث والروبوتات (Bots)",
                  titleEn: "Filter Out Search Crawlers & Automated Bots",
                  descAr: "يستبعد زيارات عناكب الفهرسة الآلية ليعرض لك البشر الحقيقيين فقط.",
                  descEn: "Excludes automated crawlers and bots so you only see real human visitors.",
                },
                {
                  checked: settingsForm.trackScrollAndClicks,
                  onChange: (v: boolean) => setSettingsForm({ ...settingsForm, trackScrollAndClicks: v }),
                  titleAr: "تتبع عمق قراءة الصفحة ونقرات الأزرار",
                  titleEn: "Track Scroll Depth & Button Clicks",
                  descAr: "يقيس نسبة تمرير الزائر داخل كل صفحة وآخر زر تفاعل معه.",
                  descEn: "Measures how far visitors scroll and which CTA buttons they click.",
                },
              ].map((opt) => (
                <label
                  key={opt.titleEn}
                  className="flex items-start gap-3 rounded-2xl border border-slate-200 dark:border-white/10 p-4 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-white/[0.03]"
                >
                  <input
                    type="checkbox"
                    checked={opt.checked}
                    onChange={(e) => opt.onChange(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-purple-600 shrink-0"
                  />
                  <div>
                    <p className="text-sm font-extrabold text-slate-950 dark:text-white">
                      {isAr ? opt.titleAr : opt.titleEn}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                      {isAr ? opt.descAr : opt.descEn}
                    </p>
                  </div>
                </label>
              ))}
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-800 dark:text-slate-200 mb-1.5">
                {isAr ? "مدة الاحتفاظ التلقائي بسجلات الزيارات" : "Automatic Data Retention Period"}
              </label>
              <select
                value={settingsForm.retentionDays}
                onChange={(e) => setSettingsForm({ ...settingsForm, retentionDays: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-bold text-slate-900 dark:text-white"
              >
                <option value={30}>{isAr ? "30 يوماً (تنظيف تلقائي بعد شهر)" : "30 Days"}</option>
                <option value={90}>{isAr ? "90 يوماً (3 أشهر)" : "90 Days"}</option>
                <option value={180}>{isAr ? "180 يوماً (6 أشهر — موصى به)" : "180 Days (Recommended)"}</option>
                <option value={365}>{isAr ? "365 يوماً (سنة كاملة)" : "365 Days (1 Year)"}</option>
                <option value={0}>{isAr ? "الاحتفاظ للأبد بدون حذف تلقائي" : "Keep Forever"}</option>
              </select>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={saveState === "saving"}
                className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm shadow-md shadow-purple-500/25"
              >
                <Save className="h-4 w-4" />
                {saveState === "saving"
                  ? isAr
                    ? "جاري الحفظ..."
                    : "Saving..."
                  : isAr
                    ? "حفظ إعدادات التحليلات"
                    : "Save Analytics Settings"}
              </button>
              {saveState === "saved" && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  {isAr ? "تم الحفظ بنجاح!" : "Saved!"}
                </span>
              )}
            </div>
          </form>

          <div className="lg:col-span-5 rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4 shadow-sm h-fit">
            <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
              {isAr ? "إدارة وتنظيف بيانات الزيارات والتحميلات" : "Data Maintenance & Reset"}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {isAr
                ? "يمكنك في أي وقت تنظيف الزيارات القديمة أو تصفير العدادات لبدء قياس حملة تسويقية جديدة من الصفر."
                : "Clean up old records or reset counters anytime before launching a new marketing campaign."}
            </p>

            <div className="space-y-3 pt-2">
              <button
                type="button"
                disabled={clearingScope !== null}
                onClick={() => handleClearData("older_than_30d")}
                className="w-full flex items-center justify-between rounded-2xl border border-slate-200 dark:border-white/15 p-4 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <span>{isAr ? "حذف الزيارات الأقدم من 30 يوماً" : "Delete visits older than 30 days"}</span>
                <Trash2 className="h-4 w-4 text-amber-500" />
              </button>

              <button
                type="button"
                disabled={clearingScope !== null}
                onClick={() => handleClearData("bots")}
                className="w-full flex items-center justify-between rounded-2xl border border-slate-200 dark:border-white/15 p-4 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <span>{isAr ? "حذف زيارات الروبوتات وعناكب البحث فقط" : "Purge recorded bot visits only"}</span>
                <Trash2 className="h-4 w-4 text-sky-500" />
              </button>

              <button
                type="button"
                disabled={clearingScope !== null}
                onClick={() => handleClearData("all")}
                className="w-full flex items-center justify-between rounded-2xl border border-red-300 dark:border-red-500/40 bg-red-50/60 dark:bg-red-950/20 p-4 text-xs font-extrabold text-red-700 dark:text-red-300 hover:bg-red-100/70 dark:hover:bg-red-950/40"
              >
                <span>{isAr ? "تصفير ومسح جميع سجلات التحليلات بالكامل" : "Reset & Clear All Analytics Data"}</span>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
