"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  CreditCard,
  Download,
  HardDrive,
  Headphones,
  Laptop,
  LogOut,
  MessageCircle,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tag,
  Wifi,
} from "lucide-react";
import { DEFAULT_PRICING_SAR, DEFAULT_USD_SAR_RATE, sarToUsdMinor, type EditablePricing } from "@/lib/currency";
import { buildWhatsappUrl } from "@/lib/contact-config";
import type { PublicPaymentOptions } from "@/lib/payment-config";
import type { CloudLicense, CloudSubscriptionEvent } from "@/server/integrations/cloud-admin-client";

type PortalTab = "billing" | "devices" | "orders";

interface OwnerOrder {
  id: string;
  referenceCode: string;
  status: string;
  totalAmount: number;
  currency: string;
  planId: string | null;
  actionType: string | null;
  referralCode: string | null;
  paymentMethod: string | null;
  notes: string | null;
  createdAt: string;
  items: Array<{ title: string; quantity: number; unitPrice: number }>;
}

interface OwnerTicket {
  id: string;
  referenceCode: string;
  subject: string;
  priority: string;
  status: string;
  createdAt: string;
}

interface OwnerPortalPayload {
  ok: boolean;
  cloudConfigured: boolean;
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    role: string;
  };
  restaurant: CloudLicense | null;
  events: CloudSubscriptionEvent[];
  orders: OwnerOrder[];
  tickets: OwnerTicket[];
  pricing: EditablePricing;
  paymentOptions?: PublicPaymentOptions;
  contact: {
    whatsappNumber: string;
    phoneNumber: string;
    supportEmail: string;
  };
  hasReferralCookie: boolean;
}

interface CreatedOrderResult {
  referenceCode: string;
  planId: string;
  planTitle: string;
  totalAmount: number;
  currency: string;
  actionType: string;
  referralCode: string | null;
  hubDeviceId: string | null;
  restaurantName: string;
}

function formatDate(ts: number | string | null | undefined, isAr: boolean): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleDateString(isAr ? "ar-SA" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "—";
  }
}

export function OwnerPortalClient({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const searchParams = useSearchParams();
  const initialTabParam = searchParams.get("tab");
  const fromDesktop = searchParams.get("from") === "desktop";

  const [activeTab, setActiveTab] = useState<PortalTab>(
    initialTabParam === "devices" || initialTabParam === "orders" ? initialTabParam : "billing"
  );
  const [data, setData] = useState<OwnerPortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedDevice, setCopiedDevice] = useState(false);

  // Order / Plan selection state
  const [selectedPlan, setSelectedPlan] = useState<string>("yearly");
  const [manualRefCode, setManualRefCode] = useState("");
  const [orderNotes, setOrderNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<CreatedOrderResult | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Extra devices & Hub transfer forms
  const [extraDevicesCount, setExtraDevicesCount] = useState("1");
  const [newHubId, setNewHubId] = useState("");
  const [transferReason, setTransferReason] = useState("");

  const loadPortal = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/customer/restaurant", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as OwnerPortalPayload;
        setData(json);
        if (json.restaurant?.licenseType === "lifetime-cloud") {
          setSelectedPlan("annual-maintenance");
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  function copyDeviceId(id: string) {
    navigator.clipboard?.writeText(id);
    setCopiedDevice(true);
    setTimeout(() => setCopiedDevice(false), 1800);
  }

  async function payPlanOnline(planId: string, actionType?: "ACTIVATE" | "RENEW" | "UPGRADE") {
    setSubmitting(true);
    setFeedback(null);
    setCreatedOrder(null);
    try {
      const res = await fetch("/api/payments/create-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId,
          locale,
          actionType,
          referralCode: manualRefCode.trim() || undefined,
          notes: orderNotes.trim() || undefined,
          source: "ACCOUNT",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.checkoutUrl) {
        throw new Error(json.error || "payment_init_failed");
      }
      window.location.href = json.checkoutUrl;
    } catch (err) {
      setFeedback({
        kind: "err",
        text:
          err instanceof Error && err.message && err.message !== "payment_init_failed"
            ? err.message
            : isAr
              ? "تعذر بدء جلسة الدفع الإلكتروني حالياً، يمكنك استخدام خيار التحويل البنكي / واتساب."
              : "Could not start online card checkout. You may use bank transfer or WhatsApp.",
      });
      setSubmitting(false);
    }
  }

  async function submitPlanOrder(planId: string, actionType?: string, extraDevices?: number) {
    setSubmitting(true);
    setFeedback(null);
    setCreatedOrder(null);
    try {
      const res = await fetch("/api/customer/restaurant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_subscription_order",
          planId,
          actionType,
          extraDevices,
          referralCode: manualRefCode.trim() || undefined,
          notes: orderNotes.trim() || undefined,
          paymentMethod: "BANK_TRANSFER_WHATSAPP",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "failed");
      setCreatedOrder(json.order);
      setOrderNotes("");
      setManualRefCode("");
      setFeedback({
        kind: "ok",
        text: isAr
          ? `تم تسجيل طلبك رقم ${json.order.referenceCode} بنجاح! اضغط زر واتساب بالأسفل لإرسال الإيصال والتفعيل الفوري.`
          : `Order ${json.order.referenceCode} created! Click WhatsApp below for instant activation.`,
      });
      await loadPortal();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : isAr ? "تعذر إنشاء الطلب." : "Failed to submit order.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevokeDevice(deviceId: string) {
    if (
      !window.confirm(
        isAr
          ? `تأكيد فصل الجهاز (${deviceId}) من مطعمك؟ سيتوقف اتصاله السحابي فوراً.`
          : `Disconnect device ${deviceId} from your restaurant?`
      )
    ) {
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/customer/restaurant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke_device", deviceId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "revoke_failed");
      setFeedback({ kind: "ok", text: isAr ? "تم فصل الجهاز بنجاح." : "Device revoked." });
      await loadPortal();
    } catch (err) {
      setFeedback({ kind: "err", text: err instanceof Error ? err.message : "Failed" });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestHubTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!newHubId.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/customer/restaurant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request_hub_transfer",
          newHubDeviceId: newHubId.trim(),
          reason: transferReason.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "failed");
      setNewHubId("");
      setTransferReason("");
      setFeedback({
        kind: "ok",
        text: isAr
          ? `تم إرسال طلب نقل الجهاز الرئيسي برقم تذكرة ${json.ticket.referenceCode}. سيتواصل معك الدعم فوراً.`
          : `Hub transfer ticket ${json.ticket.referenceCode} submitted.`,
      });
      await loadPortal();
    } catch (err) {
      setFeedback({ kind: "err", text: err instanceof Error ? err.message : "Failed" });
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 text-center text-sm text-slate-600 dark:text-slate-300">
        {isAr ? "جاري تحميل بيانات مطعمك والاشتراك..." : "Loading your restaurant portal..."}
      </div>
    );
  }

  const restaurant = data?.restaurant || null;
  const pricing = data?.pricing || DEFAULT_PRICING_SAR;
  const contact = data?.contact || { whatsappNumber: "", phoneNumber: "", supportEmail: "" };
  const remainingDays =
    restaurant?.effectiveEndsAt ? Math.ceil((restaurant.effectiveEndsAt - Date.now()) / 86_400_000) : null;

  const isPaidActive = restaurant?.status === "active" || restaurant?.status === "grace";
  const showReferralInput = Boolean(restaurant && !restaurant.referralCode && !data?.hasReferralCookie);

  const plans = [
    {
      id: "monthly",
      titleAr: "الباقة الشهرية",
      titleEn: "Monthly Cloud + LAN",
      price: pricing.monthly,
      periodAr: "/ شهرياً (30 يوم)",
      periodEn: "/ month",
      highlight: false,
      featuresAr: [
        "تشغيل كامل أوفلاين + شبكة محلية (LAN)",
        "مزامنة سحابية فورية ونسخ احتياطي تلقائي",
        "تحديثات مستمرة ودعم فني مباشر",
      ],
      featuresEn: ["Offline-first + LAN sync", "Live cloud sync & backup", "Updates & direct support"],
    },
    {
      id: "yearly",
      titleAr: "الباقة السنوية",
      titleEn: "Annual Cloud + LAN",
      price: pricing.yearly,
      periodAr: "/ سنوياً (365 يوم)",
      periodEn: "/ year",
      highlight: true,
      badgeAr: "الأكثر اختياراً",
      badgeEn: "Best Value",
      featuresAr: [
        "جميع مميزات الباقة السحابية والمحلية (LAN + Cloud)",
        "توفير كبير مقارنة بالاشتراك الشهري",
        "إضافة المدة فوق أيامك المتبقية تلقائياً عند التجديد المبكر",
      ],
      featuresEn: ["Full LAN + Cloud sync", "Significant savings vs monthly", "Early renewals stack remaining days"],
    },
    {
      id: "lifetime-local",
      titleAr: "النسخة الدائمة المحلية (LAN)",
      titleEn: "Lifetime Local Edition",
      price: pricing.lifetimeLocal,
      periodAr: "دفعة واحدة مدى الحياة",
      periodEn: "One-time lifetime",
      highlight: false,
      featuresAr: [
        "تفعيل أونلاين لمرة واحدة فقط ثم عمل دائم على الشبكة المحلية",
        "بدون أي رسوم تجديد شهرية أو سنوية",
        "مخصصة للمطاعم التي لا تحتاج مزامنة سحابية",
      ],
      featuresEn: ["One-time online activation, works forever on LAN", "Zero recurring fees", "Local network only (no cloud sync)"],
    },
    {
      id: "lifetime-cloud",
      titleAr: "النسخة الدائمة الشاملة (محلي + سحابي)",
      titleEn: "Lifetime All-In (Local + Cloud)",
      price: pricing.lifetimeCloud,
      periodAr: `دفعة واحدة (+ ${pricing.annualMaintenance} ر.س صيانة سنوية اختيارية بعد السنة الأولى)`,
      periodEn: `One-time (+ ${pricing.annualMaintenance} SAR optional annual maintenance)`,
      highlight: false,
      featuresAr: [
        "امتلاك دائم للبرنامج + مزامنة سحابية كاملة",
        "أول سنة صيانة واستضافة سحابية مشمولة بالكامل",
        "مرونة كاملة في ربط الأجهزة والمتابعة عن بُعد",
      ],
      featuresEn: ["Permanent license + full cloud sync", "First year cloud hosting & maintenance included", "Remote multi-device flexibility"],
    },
  ];

  const buildOrderWhatsappHref = (ord: CreatedOrderResult) => {
    const base = buildWhatsappUrl(contact.whatsappNumber);
    const msg = [
      `مرحباً فريق مستر سمارت، أرغب بتأكيد طلب الاشتراك:`,
      `• رقم الطلب: ${ord.referenceCode}`,
      `• المطعم: ${ord.restaurantName}`,
      ord.hubDeviceId ? `• Device ID: ${ord.hubDeviceId}` : null,
      `• الباقة: ${ord.planTitle}`,
      ord.totalAmount > 0 ? `• المبلغ: ${ord.totalAmount} ${ord.currency}` : null,
      ord.referralCode ? `• كود المسوق: ${ord.referralCode}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}text=${encodeURIComponent(msg)}`;
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      {/* Desktop Auto-Login Welcome Banner */}
      {fromDesktop && (
        <div className="rounded-2xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/80 dark:bg-emerald-500/10 p-4 flex items-center gap-3 text-sm font-bold text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>
            {isAr
              ? "تم ربط هويتك تلقائياً من برنامج مستر سمارت — يمكنك اختيار الباقة أو التجديد الآن دون نسخ Device ID."
              : "Signed in seamlessly from MISTER SMART Desktop — your restaurant and Device ID are automatically linked."}
          </span>
        </div>
      )}

      {/* Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white">
            {isAr
              ? `بوابة المالك — ${restaurant?.restaurantName || data?.user.fullName || ""}`
              : `Owner Portal — ${restaurant?.restaurantName || data?.user.fullName || ""}`}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {data?.user.phone && <span dir="ltr">{data.user.phone}</span>}
            {data?.user.email && !data.user.email.endsWith("@pos.mr-smart.local") && (
              <span dir="ltr">{data.user.email}</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadPortal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {isAr ? "تحديث" : "Refresh"}
          </button>
          <Link
            href={`/${locale}/support`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <Headphones className="h-3.5 w-3.5" />
            {isAr ? "الدعم الفني" : "Support"}
          </Link>
          <form action="/api/auth/logout" method="POST">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white/10 hover:bg-red-600 text-white px-3.5 py-2 text-xs font-bold transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              {isAr ? "خروج" : "Sign Out"}
            </button>
          </form>
        </div>
      </div>

      {/* Live Restaurant Status Banner */}
      {restaurant ? (
        <div className="rounded-2xl border border-purple-200 dark:border-cyan-500/30 bg-gradient-to-br from-white via-purple-50/40 to-cyan-50/30 dark:from-[#0B1026] dark:via-[#111838] dark:to-[#0A1328] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                    restaurant.status === "active"
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                      : restaurant.status === "trial"
                        ? "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300"
                        : restaurant.status === "grace"
                          ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300"
                          : "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300"
                  }`}
                >
                  {restaurant.status === "active"
                    ? isAr
                      ? "اشتراك نشط ✓"
                      : "Active"
                    : restaurant.status === "trial"
                      ? isAr
                        ? "فترة تجريبية مجانية"
                        : "Free Trial"
                      : restaurant.status === "grace"
                        ? isAr
                          ? "فترة سماح (جدد خلال 3 أيام)"
                          : "Grace Period"
                        : isAr
                          ? "الاشتراك منتهي / موقوف"
                          : "Expired / Blocked"}
                </span>

                {restaurant.services?.cloud ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-cyan-100 dark:bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 px-2.5 py-1 text-xs font-bold">
                    <Cloud className="h-3.5 w-3.5" /> {isAr ? "مزامنة سحابية مفعّلة" : "Cloud Enabled"}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 dark:bg-white/10 text-slate-800 dark:text-slate-200 px-2.5 py-1 text-xs font-bold">
                    <CloudOff className="h-3.5 w-3.5" /> {isAr ? "نسخة محلية (LAN فقط)" : "Local LAN Only"}
                  </span>
                )}

                {restaurant.referralCode && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-200 px-2.5 py-1 text-xs font-bold">
                    <Tag className="h-3 w-3" /> {isAr ? `مسوق: ${restaurant.referralCode}` : `Partner: ${restaurant.referralCode}`}
                  </span>
                )}
              </div>

              {restaurant.hubDeviceId && (
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-bold">{isAr ? "معرّف الجهاز الرئيسي:" : "Hub Device ID:"}</span>
                  <button
                    type="button"
                    onClick={() => copyDeviceId(restaurant.hubDeviceId)}
                    className="inline-flex items-center gap-1.5 font-mono rounded-lg bg-white/80 dark:bg-white/10 border border-slate-200 dark:border-white/10 px-2.5 py-1 text-slate-900 dark:text-cyan-300"
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    <span dir="ltr">{restaurant.hubDeviceId}</span>
                    {copiedDevice ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 opacity-60" />}
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-3">
              <div className="rounded-xl bg-white/80 dark:bg-white/5 border border-slate-200 dark:border-white/10 px-4 py-2.5 text-center min-w-[130px]">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isAr ? "صلاحية الترخيص" : "Validity"}
                </p>
                <p className="text-base font-extrabold text-slate-950 dark:text-white mt-0.5">
                  {restaurant.offlineForever || (restaurant.status === "active" && !restaurant.licenseEndsAt)
                    ? isAr
                      ? "مدى الحياة"
                      : "Lifetime"
                    : remainingDays !== null
                      ? remainingDays > 0
                        ? isAr
                          ? `متبقي ${remainingDays} يوم`
                          : `${remainingDays} days left`
                        : isAr
                          ? "منتهي"
                          : "Expired"
                      : "—"}
                </p>
                {restaurant.effectiveEndsAt && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {formatDate(restaurant.effectiveEndsAt, isAr)}
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-white/80 dark:bg-white/5 border border-slate-200 dark:border-white/10 px-4 py-2.5 text-center min-w-[115px]">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isAr ? "الأجهزة المرتبطة" : "Devices"}
                </p>
                <p className="text-base font-extrabold text-slate-950 dark:text-white mt-0.5">
                  {(restaurant.linkedDevices || []).filter((d) => d.active !== false).length} / {restaurant.deviceLimit}
                </p>
              </div>
            </div>
          </div>

          {restaurant.status === "grace" && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-50 dark:bg-amber-500/15 p-3.5 text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {isAr
                  ? "انتهت باقتك وأنت الآن في فترة السماح (3 أيام) حتى لا يتوقف الكاشير. بادر بالتجديد الآن للحفاظ على استمرارية العمل."
                  : "Your plan expired and you are in the 3-day grace period. Renew now to avoid interruption."}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-extrabold text-base text-slate-950 dark:text-white">
              {isAr ? "لم يتم ربط مطعم بهذا الحساب بعد" : "No restaurant linked to this account yet"}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {isAr
                ? "حمّل برنامج مستر سمارت وثبّته على جهاز الكاشير، ثم اضغط «الاشتراك / تجديد الباقة» من داخل البرنامج لربط مطعمك تلقائياً."
                : "Download and install MISTER SMART POS on your main PC, then click Subscribe from inside the app to link automatically."}
            </p>
          </div>
          <Link
            href={`/${locale}/install`}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-5 py-2.5 text-xs font-bold"
          >
            <Download className="h-4 w-4" />
            {isAr ? "تحميل البرنامج (تجربة 7 أيام)" : "Download App (7-Day Trial)"}
          </Link>
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-2xl border p-4 text-sm font-bold ${
            feedback.kind === "ok"
              ? "border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
              : "border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 text-red-900 dark:text-red-200"
          }`}
        >
          <p>{feedback.text}</p>
          {createdOrder && contact.whatsappNumber && (
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href={buildOrderWhatsappHref(createdOrder)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-5 py-2.5 text-xs font-extrabold shadow"
              >
                <MessageCircle className="h-4 w-4" />
                {isAr
                  ? `تأكيد الطلب (${createdOrder.referenceCode}) عبر واتساب للتفعيل الفوري`
                  : `Confirm Order (${createdOrder.referenceCode}) on WhatsApp`}
              </a>
            </div>
          )}
        </div>
      )}

      {/* Portal Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-white/10 pb-3">
        {[
          { id: "billing" as PortalTab, icon: CreditCard, ar: "الباقات والاشتراك والتجديد", en: "Plans & Renewal" },
          { id: "devices" as PortalTab, icon: Laptop, ar: "الأجهزة المرتبطة ونقل Hub", en: "Devices & Hub Transfer" },
          { id: "orders" as PortalTab, icon: Receipt, ar: "الطلبات والفواتير", en: "Orders & Invoices" },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all ${
                active
                  ? "btn-brand-gradient text-white shadow-md shadow-purple-500/20"
                  : "border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] text-slate-800 dark:text-slate-200"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{isAr ? tab.ar : tab.en}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PLANS & RENEWAL */}
      {activeTab === "billing" && (
        <div className="space-y-6">
          {isPaidActive && remainingDays !== null && remainingDays > 0 && (
            <div className="rounded-xl border border-purple-200 dark:border-cyan-500/30 bg-purple-50/70 dark:bg-cyan-500/10 px-4 py-3 text-xs font-semibold text-purple-950 dark:text-cyan-200 flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>
                {isAr
                  ? `تجديد مبكر آمن: لديك حالياً ${remainingDays} يوم متبقي، وعند التجديد تُضاف المدة الجديدة فوق رصيدك المتبقي تلقائياً دون خسارة أي يوم.`
                  : `Early renewal safe: your remaining ${remainingDays} days will be preserved and stacked automatically.`}
              </span>
            </div>
          )}

          {/* Annual Maintenance Option for Lifetime Cloud Owners */}
          {restaurant?.licenseType === "lifetime-cloud" && (
            <div className="rounded-2xl border-2 border-cyan-400/60 bg-cyan-50/50 dark:bg-cyan-500/10 p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-extrabold text-base text-slate-950 dark:text-white">
                  {isAr ? "تجديد الصيانة والاستضافة السحابية السنوية" : "Annual Cloud & Maintenance Renewal"}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {isAr
                    ? "تمديد خدمات المزامنة السحابية والتحديثات والدعم الفني لمدة 365 يوماً إضافية."
                    : "Extend cloud sync, updates, and priority support for 365 days."}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {data?.paymentOptions?.onlineCardAvailable && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => payPlanOnline("annual-maintenance", "RENEW")}
                    className="inline-flex items-center gap-1.5 rounded-xl btn-brand-gradient text-white px-5 py-2.5 text-xs font-extrabold shadow"
                  >
                    <CreditCard className="h-4 w-4" />
                    {isAr
                      ? `ادفع بالبطاقة ($${sarToUsdMinor(pricing.annualMaintenance, data.paymentOptions.usdSarRate).usdFormatted} USD)`
                      : `Pay by Card ($${sarToUsdMinor(pricing.annualMaintenance, data.paymentOptions.usdSarRate).usdFormatted} USD)`}
                  </button>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitPlanOrder("annual-maintenance", "RENEW")}
                  className="rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-5 py-2.5 text-xs font-extrabold"
                >
                  {isAr ? `طلب تحويل / واتساب (${pricing.annualMaintenance} ر.س)` : `Bank / WhatsApp (${pricing.annualMaintenance} SAR)`}
                </button>
              </div>
            </div>
          )}

          {/* Plans Grid */}
          <div className="grid gap-4 md:grid-cols-2">
            {plans.map((p) => {
              const isSelected = selectedPlan === p.id;
              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedPlan(p.id)}
                  className={`cursor-pointer rounded-2xl border p-5 space-y-4 transition-all ${
                    isSelected
                      ? "border-purple-500 dark:border-cyan-400 bg-purple-50/60 dark:bg-cyan-500/10 ring-2 ring-purple-500/20 shadow-md"
                      : "border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] hover:border-purple-300 dark:hover:border-cyan-400/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                        {isAr ? p.titleAr : p.titleEn}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {isAr ? p.periodAr : p.periodEn}
                      </p>
                    </div>
                    {p.badgeAr && (
                      <span className="rounded-full btn-brand-gradient text-white px-2.5 py-0.5 text-[11px] font-bold">
                        {isAr ? p.badgeAr : p.badgeEn}
                      </span>
                    )}
                  </div>

                  <div className="text-3xl font-extrabold text-slate-950 dark:text-white">
                    {p.price}{" "}
                    <span className="text-sm font-bold text-slate-500 dark:text-slate-400">
                      {isAr ? "ر.س" : "SAR"}
                    </span>
                  </div>

                  <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                    {(isAr ? p.featuresAr : p.featuresEn).map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          {/* Checkout / Confirmation Box */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
              {isAr ? "تأكيد طلب التفعيل أو التجديد" : "Confirm Subscription / Renewal Request"}
            </h3>

            <div className="grid gap-4 sm:grid-cols-2">
              {showReferralInput && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "كود المسوق / الشريك (اختياري)" : "Partner Referral Code (Optional)"}
                  </label>
                  <input
                    type="text"
                    value={manualRefCode}
                    onChange={(e) => setManualRefCode(e.target.value)}
                    placeholder={isAr ? "أدخل كود المسوق إن وجد" : "Enter partner code if any"}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>
              )}

              <div className={showReferralInput ? "" : "sm:col-span-2"}>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "ملاحظات إضافية (اختياري)" : "Notes (Optional)"}
                </label>
                <input
                  type="text"
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder={isAr ? "مثال: اسم المحوّل أو عدد الأجهزة المطلوبة" : "Optional notes"}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-white/10">
              <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                <span>
                  {isAr
                    ? "يتم التفعيل فور تأكيد الدفع وينعكس داخل برنامج الكاشير تلقائياً خلال ثانيتين دون إعادة تشغيل."
                    : "Activates immediately upon payment confirmation and syncs live to your POS in seconds."}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {data?.paymentOptions?.onlineCardAvailable && (() => {
                  const chosenPrice =
                    selectedPlan === "monthly"
                      ? pricing.monthly
                      : selectedPlan === "yearly"
                        ? pricing.yearly
                        : selectedPlan === "lifetime-local"
                          ? pricing.lifetimeLocal
                          : selectedPlan === "lifetime-cloud"
                            ? pricing.lifetimeCloud
                            : pricing.annualMaintenance;
                  const usdQ = sarToUsdMinor(chosenPrice, data.paymentOptions?.usdSarRate || DEFAULT_USD_SAR_RATE);
                  return (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => payPlanOnline(selectedPlan, isPaidActive ? "RENEW" : "ACTIVATE")}
                      className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white px-6 py-3 text-sm font-extrabold shadow-lg shadow-purple-500/20 disabled:opacity-50"
                    >
                      <CreditCard className="h-4 w-4" />
                      {submitting
                        ? isAr
                          ? "جاري التحويل..."
                          : "Redirecting..."
                        : isAr
                          ? `ادفع الآن بالبطاقة — تفعيل فوري ($${usdQ.usdFormatted} USD)`
                          : `Pay by Card — Instant Activation ($${usdQ.usdFormatted} USD)`}
                    </button>
                  );
                })()}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitPlanOrder(selectedPlan, isPaidActive ? "RENEW" : "ACTIVATE")}
                  className={
                    data?.paymentOptions?.onlineCardAvailable
                      ? "rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-5 py-3 text-sm font-bold hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-50"
                      : "rounded-xl btn-brand-gradient text-white px-7 py-3 text-sm font-extrabold shadow-lg shadow-purple-500/20 disabled:opacity-50"
                  }
                >
                  {submitting
                    ? isAr
                      ? "جاري إرسال الطلب..."
                      : "Submitting..."
                    : data?.paymentOptions?.onlineCardAvailable
                      ? isAr
                        ? "طلب تحويل بنكي / واتساب"
                        : "Bank Transfer / WhatsApp"
                      : isPaidActive
                        ? isAr
                          ? "تأكيد طلب التجديد / الترقية"
                          : "Submit Renewal / Upgrade"
                        : isAr
                          ? "تأكيد طلب التفعيل الآن"
                          : "Submit Activation Order"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LINKED DEVICES & HUB TRANSFER */}
      {activeTab === "devices" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                  {isAr ? "الأجهزة المرتبطة بمطعمك" : "Devices Linked to Your Restaurant"}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? "تُربط الأجهزة الإضافية بالمطعم عبر رمز ربط سريع (15 دقيقة) من الجهاز الرئيسي، ويمكن لأي موظف تسجيل الدخول من أي جهاز."
                    : "Additional POS terminals pair to the restaurant using a 15-minute pairing code from your Hub PC."}
                </p>
              </div>
              {restaurant && (
                <span className="rounded-xl bg-purple-100 dark:bg-purple-500/20 text-purple-900 dark:text-purple-200 px-3.5 py-1.5 text-xs font-extrabold">
                  {(restaurant.linkedDevices || []).filter((d) => d.active !== false).length} / {restaurant.deviceLimit}{" "}
                  {isAr ? "جهاز" : "devices"}
                </span>
              )}
            </div>

            {!restaurant?.linkedDevices?.length ? (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {isAr ? "لا توجد أجهزة مرتبطة مسجلة حالياً." : "No linked devices recorded yet."}
              </p>
            ) : (
              <div className="space-y-2.5">
                {restaurant.linkedDevices.map((dev) => {
                  const isHubDev = Boolean(
                    dev.isHub || dev.role === "hub" || (restaurant.hubDeviceId && dev.deviceId === restaurant.hubDeviceId)
                  );
                  return (
                    <div
                      key={dev.deviceId}
                      className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-950 dark:text-cyan-300" dir="ltr">
                            {dev.deviceId}
                          </span>
                          {isHubDev && (
                            <span className="rounded-full bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-200 px-2.5 py-0.5 text-[11px] font-bold">
                              {isAr ? "الجهاز الرئيسي (HUB)" : "Primary HUB"}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-300 px-2 py-0.5 text-[10px] font-bold">
                            <Wifi className="h-3 w-3" /> {String(dev.source || "cloud").toUpperCase()}
                          </span>
                        </div>
                        <p className="text-slate-500 dark:text-slate-400">
                          {dev.name || dev.hostname || dev.role || "POS"} • {isAr ? "آخر نشاط:" : "Last seen:"} {formatDate(dev.lastSeen, isAr)}
                        </p>
                      </div>
                      {!isHubDev && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleRevokeDevice(dev.deviceId)}
                          className="rounded-lg bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300 hover:bg-red-200 dark:hover:bg-red-500/25 px-3 py-1.5 text-xs font-bold"
                        >
                          {isAr ? "فصل الجهاز" : "Disconnect"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Request Extra Devices */}
            <div className="border-t border-slate-200 dark:border-white/10 pt-4 flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">
                  {isAr ? "تحتاج أجهزة كاشير إضافية؟" : "Need additional POS devices?"}
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={extraDevicesCount}
                  onChange={(e) => setExtraDevicesCount(e.target.value)}
                  className="w-28 rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3 py-2 text-sm font-bold"
                />
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitPlanOrder("extra_devices", "EXTRA_DEVICES", Number(extraDevicesCount) || 1)}
                className="rounded-xl btn-brand-gradient text-white px-4 py-2.5 text-xs font-bold"
              >
                {isAr ? "طلب زيادة عدد الأجهزة" : "Request Extra Devices"}
              </button>
            </div>
          </div>

          {/* Hub Transfer Request */}
          <form
            onSubmit={handleRequestHubTransfer}
            className="rounded-2xl border border-amber-300/60 dark:border-amber-500/30 bg-white dark:bg-[#0B1026] p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-extrabold text-sm">
              <ArrowRightLeft className="h-4 w-4" />
              <h3>{isAr ? "طلب نقل الترخيص لجهاز رئيسي جديد (Hub Transfer)" : "Request Hub PC Transfer"}</h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {isAr
                ? "إذا استبدلت جهاز الكاشير الرئيسي أو حدث له عطل، ثبّت البرنامج على الجهاز الجديد وأدخل معرّف الجهاز الجديد (Device ID) هنا لنقل ترخيصك بأمان."
                : "If you replaced your primary POS computer, enter the new Device ID below to transfer your license."}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                dir="ltr"
                value={newHubId}
                onChange={(e) => setNewHubId(e.target.value)}
                placeholder={isAr ? "Device ID الجديد" : "New Hub Device ID"}
                className="rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm font-mono"
              />
              <input
                type="text"
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder={isAr ? "سبب النقل (مثال: جهاز جديد)" : "Reason (e.g., hardware replacement)"}
                className="rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting || !newHubId.trim()}
              className="rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white px-5 py-2.5 text-xs font-bold"
            >
              {isAr ? "إرسال طلب النقل" : "Submit Transfer Request"}
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: ORDERS & BILLING HISTORY */}
      {activeTab === "orders" && (
        <div className="space-y-6">
          {/* Confirmed Cloud Billing Events */}
          {data?.events && data.events.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
              <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                {isAr ? "سجل التفعيلات والتجديدات المؤكدة" : "Confirmed Activations & Renewals"}
              </h3>
              <div className="space-y-2">
                {data.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-xl border border-slate-200 dark:border-white/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-950 dark:text-white">
                        {ev.eventType === "subscription.renewed"
                          ? isAr
                            ? "تجديد اشتراك"
                            : "Renewal"
                          : isAr
                            ? "تفعيل اشتراك"
                            : "Activation"}{" "}
                        — {ev.licenseType || ev.plan}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {ev.invoiceId} • {formatDate(ev.createdAt, isAr)}
                      </p>
                    </div>
                    <span className="font-extrabold text-emerald-700 dark:text-emerald-400">
                      {ev.amount} {ev.currency}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Website Orders */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
              {isAr ? "طلباتك المسجلة" : "Your Submitted Orders"}
            </h3>
            {!data?.orders?.length ? (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {isAr ? "لا توجد طلبات مسجلة حتى الآن." : "No orders submitted yet."}
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.orders.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-xl border border-slate-200 dark:border-white/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-extrabold text-slate-950 dark:text-white">
                        {ord.items?.[0]?.title || ord.notes || ord.planId || ord.referenceCode}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                        <span className="font-mono">{ord.referenceCode}</span> • {formatDate(ord.createdAt, isAr)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      {ord.totalAmount > 0 && (
                        <span className="font-extrabold text-purple-700 dark:text-cyan-400">
                          {ord.totalAmount} {ord.currency}
                        </span>
                      )}
                      <span className="rounded-full bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-300 px-2.5 py-0.5 font-bold">
                        {ord.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
