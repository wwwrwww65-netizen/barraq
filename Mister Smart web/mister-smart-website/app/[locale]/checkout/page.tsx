"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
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
  ExternalLink,
  Copy,
  Check,
  AlertCircle,
} from "lucide-react";
import { useCurrency } from "@/components/ui/CurrencyProvider";
import {
  CURRENCIES,
  CURRENCY_LIST,
  DEFAULT_PRICING_SAR,
  DEFAULT_USD_SAR_RATE,
  convertFromSar,
  sarToUsdMinor,
  type CurrencyCode,
  type EditablePricing,
} from "@/lib/currency";
import { PRICING_PLANS } from "@/lib/data/mister-smart-catalog";
import { DEFAULT_CONTACT_INFO, buildWhatsappUrl, type SiteContactInfo } from "@/lib/contact-config";
import type { PublicPaymentOptions } from "@/lib/payment-config";
import { trackConversionEvent } from "@/components/analytics/AnalyticsTracker";

export default function CheckoutPage() {
  const params = useParams<{ locale: string }>();
  const locale = params?.locale === "en" ? "en" : "ar";
  const isAr = locale === "ar";
  const BackArrow = isAr ? ArrowRight : ArrowLeft;

  const { currency, setCurrency } = useCurrency();
  const [pricing, setPricing] = useState<EditablePricing>(DEFAULT_PRICING_SAR);
  const [contactInfo, setContactInfo] = useState<SiteContactInfo>(DEFAULT_CONTACT_INFO);
  const [paymentOptions, setPaymentOptions] = useState<PublicPaymentOptions | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("lifetime-cloud");
  const [paymentMethod, setPaymentMethod] = useState<"ONLINE_CARD" | "BANK_TRANSFER" | "WHATSAPP_DIRECT">(
    "ONLINE_CARD"
  );
  const [copiedIban, setCopiedIban] = useState(false);

  useEffect(() => {
    const planFromUrl = new URLSearchParams(window.location.search).get("plan");
    if (planFromUrl && PRICING_PLANS.some((p) => p.id === planFromUrl)) {
      setSelectedPlanId(planFromUrl);
    }
  }, []);

  const [form, setForm] = useState({
    fullName: "",
    businessName: "",
    phone: "",
    email: "",
    country: "",
    notes: "",
  });

  const [status, setStatus] = useState<"idle" | "loading" | "redirecting" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [orderRef, setOrderRef] = useState<string>("");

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
    fetch("/api/public/payment-options", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.options) {
          const opts = d.options as PublicPaymentOptions;
          setPaymentOptions(opts);
          if (!opts.onlineCardAvailable) {
            setPaymentMethod(opts.methods.bankTransfer ? "BANK_TRANSFER" : "WHATSAPP_DIRECT");
          }
        }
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

  const usdRate = paymentOptions?.usdSarRate || DEFAULT_USD_SAR_RATE;
  const usdQuote = sarToUsdMinor(sarPrice, usdRate);
  const onlineCardReady = paymentOptions ? paymentOptions.onlineCardAvailable : true;
  const showBankTransfer = paymentOptions ? paymentOptions.methods.bankTransfer : true;
  const showWhatsapp = paymentOptions ? paymentOptions.methods.whatsappDirect : true;

  function copyIban(iban: string) {
    if (!iban) return;
    navigator.clipboard?.writeText(iban);
    setCopiedIban(true);
    setTimeout(() => setCopiedIban(false), 2000);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("loading");
    setErrorMsg("");

    try {
      const endpoint = paymentMethod === "ONLINE_CARD" ? "/api/payments/create-session" : "/api/public/checkout";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: plan.id,
          planName,
          locale,
          amountDisplay: `${displayPrice} ${symbol}`,
          paymentMethod,
          source: "CHECKOUT",
          ...form,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          data?.error ||
            (isAr
              ? "تعذر إتمام الطلب، يرجى التحقق من البيانات والمحاولة مرة أخرى."
              : "Could not process request. Please check your details and try again.")
        );
        setStatus("error");
        return;
      }

      trackConversionEvent("CHECKOUT_SUBMIT", `${planName} (${displayPrice} ${symbol})`, paymentMethod);

      if (data.checkoutUrl) {
        setStatus("redirecting");
        window.location.href = data.checkoutUrl;
        return;
      }

      setOrderRef(data.referenceCode || "MS-ORDER");
      setStatus("success");
    } catch {
      setErrorMsg(isAr ? "تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى." : "Network error. Please try again.");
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
            {isAr ? "إتمام الاشتراك والدفع الآمن — MISTER SMART" : "Secure Checkout & Subscription — MISTER SMART"}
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
        {/* Left/Start: Customer & Hosted Payment Form */}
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
                  placeholder="+966 5X XXX XXXX"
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

          {/* Step 3: Payment Method (2027 PCI-DSS Hosted Checkout) */}
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-white/10">
            <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
              {isAr ? "3. اختر طريقة الدفع والتفعيل" : "3. Choose Payment & Activation Method"}
            </h2>

            <div className="grid gap-3 sm:grid-cols-3">
              {onlineCardReady && (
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
                    {isAr ? "بطاقة فيزا / ماستركارد" : "Visa / Mastercard / Card"}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                    {isAr ? "دفع فوري مشفّر عبر بوابة تمكين (USD)." : "Instant encrypted checkout via Tamqin (USD)."}
                  </p>
                </button>
              )}

              {showBankTransfer && (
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
              )}

              {showWhatsapp && (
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
              )}
            </div>

            {/* Hosted Tamqin PCI-DSS Card Payment Panel (Zero local card inputs!) */}
            {paymentMethod === "ONLINE_CARD" && onlineCardReady && (
              <div className="rounded-2xl border border-purple-300/70 dark:border-cyan-400/30 bg-gradient-to-br from-purple-50/70 via-white to-cyan-50/60 dark:from-[#121836] dark:via-[#0B1026] dark:to-[#0C1D30] p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-white/10">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-slate-950 dark:text-white">
                    <Lock className="h-4 w-4 text-emerald-500" />
                    <span>
                      {isAr ? "صفحة دفع مستضافة ومؤمّنة (PCI-DSS)" : "Secure Hosted Payment Checkout (PCI-DSS)"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-bold" dir="ltr">
                    {["VISA", "Mastercard", "Apple Pay", "Google Pay"].map((m) => (
                      <span
                        key={m}
                        className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/15 px-2 py-0.5 text-slate-900 dark:text-cyan-300"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/90 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 px-4 py-3 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {isAr ? "المبلغ الذي سيُخصم من البطاقة (USD):" : "Card Charge Amount (USD):"}
                  </span>
                  <span className="text-base font-extrabold text-purple-800 dark:text-cyan-300 font-mono" dir="ltr">
                    ${usdQuote.usdFormatted} USD
                  </span>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {isAr
                    ? `بالضغط على زر الدفع أدناه سيتم تحويلك مباشرةً إلى صفحة الدفع المشفّرة عبر بوابة تمكين لإدخال بيانات بطاقتك بأمان تام (لا نقوم بتخزين بيانات بطاقتك على موقعنا). سعر الصرف المعتمد: 1 USD = ${usdRate} ر.س.`
                    : `Clicking the pay button below securely redirects you to Tamqin's encrypted hosted checkout (your card details never touch our servers). Exchange rate: 1 USD = ${usdRate} SAR.`}
                </p>

                {paymentOptions?.mode === "TEST" && (
                  <div className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 px-3 py-1.5 text-[11px] font-bold">
                    <AlertCircle className="h-3.5 w-3.5" />
                    <span>
                      {isAr
                        ? "وضع الاختبار التجريبي (Sandbox Test Mode) — للاختبار فقط بدون خصم فعلي"
                        : "Sandbox Test Mode — No real charges"}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Official Bank Transfer Details Box (if admin configured IBAN) */}
            {paymentMethod === "BANK_TRANSFER" && paymentOptions?.bankInfo?.iban && (
              <div className="rounded-2xl border border-slate-200 dark:border-white/15 bg-slate-50/80 dark:bg-white/[0.04] p-4 space-y-2 text-xs">
                <p className="font-extrabold text-slate-900 dark:text-white">
                  {isAr ? "بيانات الحساب البنكي الرسمي:" : "Official Bank Account Details:"}
                </p>
                {paymentOptions.bankInfo.bankName && (
                  <p className="text-slate-700 dark:text-slate-300">
                    {isAr ? "البنك:" : "Bank:"} <strong>{paymentOptions.bankInfo.bankName}</strong>
                  </p>
                )}
                {paymentOptions.bankInfo.accountHolder && (
                  <p className="text-slate-700 dark:text-slate-300">
                    {isAr ? "المستفيد:" : "Account Holder:"} <strong>{paymentOptions.bankInfo.accountHolder}</strong>
                  </p>
                )}
                <div className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 px-3 py-2">
                  <span className="font-mono font-bold text-slate-900 dark:text-cyan-300" dir="ltr">
                    {paymentOptions.bankInfo.iban}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyIban(paymentOptions.bankInfo.iban)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-white/10 px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:text-white"
                  >
                    {copiedIban ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedIban ? (isAr ? "تم النسخ" : "Copied") : isAr ? "نسخ" : "Copy"}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {status === "error" && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-500/30 px-4 py-3 text-xs font-bold text-red-700 dark:text-red-300">
              {errorMsg ||
                (isAr ? "يرجى التأكد من إدخال الاسم ورقم الجوال بشكل صحيح." : "Please check your name and phone number.")}
            </div>
          )}

          <button
            type="submit"
            disabled={status === "loading" || status === "redirecting"}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl btn-brand-gradient text-white font-extrabold py-4 text-base shadow-xl shadow-purple-500/25 disabled:opacity-50"
          >
            {paymentMethod === "ONLINE_CARD" ? <ExternalLink className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            {status === "redirecting"
              ? isAr
                ? "جاري تحويلك لبوابة الدفع الآمنة..."
                : "Redirecting to Secure Checkout..."
              : status === "loading"
                ? isAr
                  ? "جاري تجهيز الجلسة الآمنة..."
                  : "Preparing Secure Session..."
                : paymentMethod === "ONLINE_CARD"
                  ? isAr
                    ? `الدفع الآمن بالبطاقة الآن — $${usdQuote.usdFormatted} USD`
                    : `Pay Securely by Card — $${usdQuote.usdFormatted} USD`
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
              {paymentMethod === "ONLINE_CARD" && (
                <p className="text-xs font-bold text-emerald-300 mt-1.5" dir="ltr">
                  {isAr
                    ? `الخصم بالبطاقة: $${usdQuote.usdFormatted} USD (${sarPrice} SAR)`
                    : `Card Settlement: $${usdQuote.usdFormatted} USD (${sarPrice} SAR)`}
                </p>
              )}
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
