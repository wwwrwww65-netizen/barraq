"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import CheckoutLoading from "./loading";
import {
  ShieldCheck,
  CheckCircle2,
  Building2,
  MessageCircle,
  CreditCard,
  Lock,
  Sparkles,
  ArrowLeft,
  ArrowRight,
  Coins,
} from "lucide-react";
import { useCurrency } from "@/components/ui/CurrencyProvider";
import {
  CURRENCIES,
  CURRENCY_LIST,
  DEFAULT_PRICING_SAR,
  convertFromSar,
  type CurrencyCode,
  type EditablePricing,
} from "@/lib/currency";
import { PRICING_PLANS } from "@/lib/data/mister-smart-catalog";
import { DEFAULT_CONTACT_INFO, buildWhatsappUrl, type SiteContactInfo } from "@/lib/contact-config";
import { trackConversionEvent } from "@/components/analytics/AnalyticsTracker";

function CheckoutPageContent() {
  const params = useParams<{ locale: string }>();
  const searchParams = useSearchParams();
  const locale = params?.locale === "en" ? "en" : "ar";
  const isAr = locale === "ar";
  const BackArrow = isAr ? ArrowRight : ArrowLeft;

  const { currency, setCurrency } = useCurrency();
  const [pricing, setPricing] = useState<EditablePricing>(DEFAULT_PRICING_SAR);
  const [contactInfo, setContactInfo] = useState<SiteContactInfo>(DEFAULT_CONTACT_INFO);
  const [selectedPlanId, setSelectedPlanId] = useState<string>(searchParams.get("plan") || "lifetime-cloud");
  const [paymentMethod, setPaymentMethod] = useState<"ONLINE_CARD" | "BANK_TRANSFER" | "WHATSAPP_DIRECT">("ONLINE_CARD");

  const [form, setForm] = useState({
    fullName: "",
    businessName: "",
    phone: "",
    email: "",
    country: "",
    notes: "",
  });

  const [card, setCard] = useState({
    holderName: "",
    number: "",
    expiry: "",
    cvc: "",
  });

  function formatCardNumber(val: string) {
    return val
      .replace(/[^\d]/g, "")
      .slice(0, 16)
      .replace(/(.{4})/g, "$1 ")
      .trim();
  }

  function formatExpiry(val: string) {
    const digits = val.replace(/[^\d]/g, "").slice(0, 4);
    if (digits.length >= 3) return `${digits.slice(0, 2)} / ${digits.slice(2)}`;
    return digits;
  }

  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [orderRef, setOrderRef] = useState<string>("");

  useEffect(() => {
    const qp = searchParams.get("plan");
    if (qp && PRICING_PLANS.some((p) => p.id === qp)) {
      setSelectedPlanId(qp);
    }
  }, [searchParams]);

  useEffect(() => {
    fetch("/api/public/pricing")
      .then((r) => r.json())
      .then((d) => {
        if (d?.pricing) setPricing(d.pricing);
      })
      .catch(() => {});
    fetch("/api/public/contact-info")
      .then((r) => r.json())
      .then((d) => {
        if (d?.contact) setContactInfo(d.contact);
      })
      .catch(() => {});
  }, []);

  const plan = PRICING_PLANS.find((p) => p.id === selectedPlanId) || PRICING_PLANS[3];
  const currInfo = CURRENCIES[currency] || CURRENCIES.SAR;
  const symbol = isAr ? currInfo.symbolAr : currInfo.symbolEn;

  const priceMap: Record<string, number> = {
    monthly: pricing.monthly,
    yearly: pricing.yearly,
    "lifetime-local": pricing.lifetimeLocal,
    "lifetime-cloud": pricing.lifetimeCloud,
  };

  const sarPrice = priceMap[plan.id] ?? 0;
  const displayPrice = convertFromSar(sarPrice, currency);
  const maintDisplay = convertFromSar(pricing.annualMaintenance, currency);
  const planName = isAr ? plan.nameAr : plan.nameEn;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("loading");
    try {
      const endpoint = paymentMethod === "ONLINE_CARD" ? "/api/payments/create-session" : "/api/public/checkout";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: plan.id,
          planName,
          amountDisplay: `${displayPrice} ${symbol}`,
          paymentMethod,
          ...form,
        }),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      trackConversionEvent("CHECKOUT_SUBMIT", `${planName} (${displayPrice} ${symbol})`, paymentMethod);
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }
      setOrderRef(data.referenceCode || "MS-ORDER");
      setStatus("success");
    } catch {
      setStatus("error");
    }
  }

  const whatsappConfirmText = encodeURIComponent(
    isAr
      ? `مرحباً MISTER SMART، أرغب بتأكيد وتفعيل طلبي رقم ${orderRef}\nالباقة: ${planName}\nالقيمة: ${displayPrice} ${symbol}\nالاسم: ${form.fullName}`
      : `Hello MISTER SMART, I'd like to confirm my order ${orderRef}\nPlan: ${planName}\nAmount: ${displayPrice} ${symbol}\nName: ${form.fullName}`
  );

  if (status === "success") {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20">
        <div className="rounded-3xl border border-emerald-300/70 dark:border-emerald-500/30 bg-white dark:bg-[#0B1026] p-8 sm:p-10 text-center space-y-6 shadow-xl">
          <div className="mx-auto h-16 w-16 rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white">
              {isAr ? "تم تسجيل طلب الاشتراك بنجاح!" : "Order Request Submitted!"}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {isAr
                ? "احتفظ بالرقم المرجعي لطلبك وأكمل التفعيل السريع مع فريقنا عبر واتساب."
                : "Save your reference code and complete instant activation with our team on WhatsApp."}
            </p>
          </div>

          <div className="rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 p-5 space-y-2">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? "الرقم المرجعي للطلب" : "Order Reference Code"}
            </p>
            <p className="text-2xl font-mono font-extrabold text-purple-700 dark:text-cyan-400" dir="ltr">
              {orderRef}
            </p>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {planName} — {displayPrice} {symbol}
            </p>
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <a
              href={`${buildWhatsappUrl(contactInfo.whatsappNumber)}?text=${whatsappConfirmText}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-6 py-3 text-sm shadow-lg shadow-emerald-600/25"
            >
              <MessageCircle className="h-5 w-5" />
              {isAr ? "تأكيد وتفعيل الطلب عبر واتساب" : "Confirm & Activate on WhatsApp"}
            </a>
            <Link
              href={`/${locale}`}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-white/15 px-6 py-3 text-sm font-bold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10"
            >
              {isAr ? "العودة للرئيسية" : "Back to Home"}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href={`/${locale}#pricing`}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-700 dark:text-cyan-400 hover:underline mb-2"
          >
            <BackArrow className="h-3.5 w-3.5" />
            {isAr ? "العودة إلى الباقات" : "Back to Plans"}
          </Link>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "إتمام الاشتراك والدفع — MISTER SMART" : "Checkout & Subscription — MISTER SMART"}
          </h1>
        </div>

        <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0B1026] px-3.5 py-2">
          <Coins className="h-4 w-4 text-purple-700 dark:text-cyan-400" />
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
            aria-label="Checkout currency"
            className="bg-transparent text-xs font-bold text-slate-900 dark:text-white focus:outline-none cursor-pointer"
          >
            {CURRENCY_LIST.map((c) => (
              <option key={c.code} value={c.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                {c.code} — {isAr ? c.nameAr : c.nameEn}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main 2-Column Checkout Grid */}
      <div className="grid gap-8 lg:grid-cols-12 items-start">
        {/* Left/Start: Customer & Payment Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 space-y-6 rounded-3xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#0B1026]/95 p-6 sm:p-8 shadow-sm"
        >
          {/* Step 1: Plan Switcher Pills */}
          <div className="space-y-2.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              {isAr ? "1. الباقة المختارة" : "1. Selected Plan"}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PRICING_PLANS.map((p) => {
                const active = p.id === plan.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlanId(p.id)}
                    className={`rounded-xl px-3 py-2.5 text-xs font-bold border transition-all ${
                      active
                        ? "btn-brand-gradient text-white border-transparent shadow-md"
                        : "border-slate-200 dark:border-white/15 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
                    }`}
                  >
                    {isAr ? p.nameAr : p.nameEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Customer Details */}
          <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-white/10">
            <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
              {isAr ? "2. بيانات العميل والمنشأة" : "2. Customer & Business Details"}
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {isAr ? "الاسم الكامل *" : "Full Name *"}
                </label>
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {isAr ? "اسم المطعم / المنشأة" : "Restaurant / Business Name"}
                </label>
                <input
                  value={form.businessName}
                  onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {isAr ? "رقم الواتساب / الجوال *" : "WhatsApp / Phone *"}
                </label>
                <input
                  required
                  dir="ltr"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {isAr ? "البريد الإلكتروني (اختياري)" : "Email (optional)"}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Step 3: Payment Method */}
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-white/10">
            <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
              {isAr ? "3. اختر طريقة الدفع والتفعيل" : "3. Choose Payment & Activation Method"}
            </h2>

            <div className="grid gap-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => setPaymentMethod("ONLINE_CARD")}
                className={`rounded-2xl border p-4 text-start transition-all ${
                  paymentMethod === "ONLINE_CARD"
                    ? "border-purple-500 dark:border-cyan-400 bg-purple-50/70 dark:bg-cyan-500/10 ring-2 ring-purple-500/20"
                    : "border-slate-200 dark:border-white/15 hover:bg-slate-50 dark:hover:bg-white/5"
                }`}
              >
                <CreditCard className="h-5 w-5 text-purple-700 dark:text-cyan-400 mb-2" />
                <p className="font-bold text-sm text-slate-950 dark:text-white">
                  {isAr ? "بطاقة / مدى / Apple Pay" : "Card / Mada / Apple Pay"}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {isAr ? "دفع إلكتروني آمن ومشفر عبر بوابة الدفع." : "Secure encrypted online payment."}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod("BANK_TRANSFER")}
                className={`rounded-2xl border p-4 text-start transition-all ${
                  paymentMethod === "BANK_TRANSFER"
                    ? "border-purple-500 dark:border-cyan-400 bg-purple-50/70 dark:bg-cyan-500/10 ring-2 ring-purple-500/20"
                    : "border-slate-200 dark:border-white/15 hover:bg-slate-50 dark:hover:bg-white/5"
                }`}
              >
                <Building2 className="h-5 w-5 text-purple-700 dark:text-cyan-400 mb-2" />
                <p className="font-bold text-sm text-slate-950 dark:text-white">
                  {isAr ? "تحويل بنكي رسمي" : "Official Bank Transfer"}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {isAr ? "استلم رقم الطلب وتفاصيل الحساب البنكي المعتمد." : "Receive order ref & bank details."}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod("WHATSAPP_DIRECT")}
                className={`rounded-2xl border p-4 text-start transition-all ${
                  paymentMethod === "WHATSAPP_DIRECT"
                    ? "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20"
                    : "border-slate-200 dark:border-white/15 hover:bg-slate-50 dark:hover:bg-white/5"
                }`}
              >
                <MessageCircle className="h-5 w-5 text-emerald-600 dark:text-emerald-400 mb-2" />
                <p className="font-bold text-sm text-slate-950 dark:text-white">
                  {isAr ? "تفعيل عبر واتساب" : "WhatsApp Activation"}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {isAr ? "تواصل مباشر لإتمام الدفع والتشغيل فوراً." : "Instant activation with sales team."}
                </p>
              </button>
            </div>

            {paymentMethod === "ONLINE_CARD" && (
              <div className="rounded-2xl border border-purple-300/70 dark:border-cyan-400/30 bg-slate-50/90 dark:bg-white/[0.04] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-white/10">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                    <Lock className="h-3.5 w-3.5 text-emerald-500" />
                    <span>{isAr ? "بيانات البطاقة البنكية (تشفير SSL 256-bit)" : "Card Details (256-bit SSL Encrypted)"}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-bold" dir="ltr">
                    {["mada", "VISA", "Mastercard", "Apple Pay"].map((m) => (
                      <span
                        key={m}
                        className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/15 px-2 py-0.5 text-slate-900 dark:text-cyan-300"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                    {isAr ? "الاسم على البطاقة *" : "Cardholder Name *"}
                  </label>
                  <input
                    required
                    value={card.holderName}
                    onChange={(e) => setCard({ ...card, holderName: e.target.value })}
                    placeholder={isAr ? "الاسم كما يظهر على البطاقة" : "Name as shown on card"}
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900/80 px-4 py-2.5 text-sm text-slate-950 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                    {isAr ? "رقم البطاقة *" : "Card Number *"}
                  </label>
                  <input
                    required
                    dir="ltr"
                    inputMode="numeric"
                    value={card.number}
                    onChange={(e) => setCard({ ...card, number: formatCardNumber(e.target.value) })}
                    placeholder="0000 0000 0000 0000"
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900/80 px-4 py-2.5 text-sm font-mono tracking-wider text-slate-950 dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                      {isAr ? "تاريخ الانتهاء *" : "Expiry Date *"}
                    </label>
                    <input
                      required
                      dir="ltr"
                      inputMode="numeric"
                      value={card.expiry}
                      onChange={(e) => setCard({ ...card, expiry: formatExpiry(e.target.value) })}
                      placeholder="MM / YY"
                      className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900/80 px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                      {isAr ? "رمز الأمان (CVC) *" : "Security Code (CVC) *"}
                    </label>
                    <input
                      required
                      dir="ltr"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={card.cvc}
                      onChange={(e) => setCard({ ...card, cvc: e.target.value.replace(/[^\d]/g, "").slice(0, 4) })}
                      placeholder="•••"
                      className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900/80 px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-white"
                    />
                  </div>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {isAr
                    ? "يتم تفعيل الاشتراك والباقة تلقائياً فور تأكيد عملية الدفع من بوابة الدفع المعتمدة ومزامنتها مع نظام مستر سمارت."
                    : "Your subscription activates automatically upon verified payment confirmation and syncs directly with MISTER SMART."}
                </p>
              </div>
            )}
          </div>

          {status === "error" && (
            <p className="text-sm font-semibold text-red-600">
              {isAr ? "يرجى التأكد من إدخال الاسم ورقم الجوال بشكل صحيح." : "Please check your name and phone number."}
            </p>
          )}

          <button
            type="submit"
            disabled={status === "loading"}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl btn-brand-gradient text-white font-extrabold py-4 text-base shadow-xl shadow-purple-500/25 disabled:opacity-50"
          >
            <Lock className="h-4 w-4" />
            {status === "loading"
              ? isAr
                ? "جاري تسجيل الطلب..."
                : "Processing..."
              : isAr
                ? `تأكيد طلب الاشتراك — ${displayPrice} ${symbol}`
                : `Confirm Subscription Request — ${displayPrice} ${symbol}`}
          </button>
        </form>

        {/* Right/End: Order Summary Card */}
        <aside className="lg:col-span-5 space-y-5 sticky top-28">
          <div className="rounded-3xl border border-purple-400/50 dark:border-cyan-400/30 bg-[#0B1026] text-white p-6 sm:p-8 space-y-6 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-cyan-300">
                <Sparkles className="h-3.5 w-3.5 text-fuchsia-400" />
                {isAr ? "ملخص الطلب" : "Order Summary"}
              </span>
              <span className="text-xs text-slate-400">MISTER SMART POS & ERP</span>
            </div>

            <div>
              <h2 className="text-2xl font-extrabold">{planName}</h2>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-4xl font-extrabold text-cyan-300">{displayPrice}</span>
                <span className="text-sm font-bold text-slate-200">{symbol}</span>
              </div>
              <p className="text-xs text-cyan-100/80 mt-1">
                {plan.id === "lifetime-cloud"
                  ? isAr
                    ? `مدى الحياة + ${maintDisplay} ${symbol}/سنوياً صيانة ودعم`
                    : `Lifetime + ${maintDisplay} ${symbol}/yr maintenance & support`
                  : isAr
                    ? plan.periodAr
                    : plan.periodEn}
              </p>
            </div>

            <div className="border-t border-white/10 pt-5 space-y-3">
              <p className="text-xs font-bold text-slate-300">
                {isAr ? "ما تحصل عليه في هذه الباقة:" : "Included in this plan:"}
              </p>
              <ul className="space-y-2.5 text-sm text-slate-200">
                {(isAr ? plan.featuresAr : plan.featuresEn).map((feat) => (
                  <li key={feat} className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-white/10 pt-4 flex items-center gap-2.5 text-xs text-slate-300">
              <ShieldCheck className="h-5 w-5 text-emerald-400 shrink-0" />
              <span>
                {isAr
                  ? "ترخيص رسمي معتمد مع دعم فني للتثبيت ونقل البيانات من نظامك السابق."
                  : "Official licensed software with full installation & data migration support."}
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<CheckoutLoading />}>
      <CheckoutPageContent />
    </Suspense>
  );
}
