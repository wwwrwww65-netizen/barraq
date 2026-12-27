"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  Download,
  MessageCircle,
  Printer,
  RefreshCw,
  ShieldCheck,
  XCircle,
  UserCheck,
} from "lucide-react";
import { DEFAULT_CONTACT_INFO, buildWhatsappUrl, type SiteContactInfo } from "@/lib/contact-config";

interface PaymentReceipt {
  referenceCode: string;
  provider: string;
  mode: string;
  providerPaymentId: string | null;
  status: string;
  amountUsd: string;
  currency: string;
  sarAmount: number;
  planId: string;
  planName: string;
  actionType: string;
  autoActivated: boolean;
  hasLinkedRestaurant: boolean;
  paidAt: string | null;
  createdAt: string;
}

export default function CheckoutSuccessPage() {
  const params = useParams<{ locale: string }>();
  const locale = params?.locale === "en" ? "en" : "ar";
  const isAr = locale === "ar";

  const [refCode, setRefCode] = useState("");
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [pollCount, setPollCount] = useState(0);
  const [contactInfo, setContactInfo] = useState<SiteContactInfo>(DEFAULT_CONTACT_INFO);

  useEffect(() => {
    const ref = (new URLSearchParams(window.location.search).get("ref") || "").trim();
    setRefCode(ref);
    fetch("/api/public/contact-info")
      .then((r) => r.json())
      .then((d) => {
        if (d?.contact) setContactInfo(d.contact);
      })
      .catch(() => {});
  }, []);

  const checkStatus = useCallback(async (ref: string) => {
    if (!ref) {
      setLoading(false);
      setNotFound(true);
      return null;
    }
    try {
      const res = await fetch(`/api/payments/status?ref=${encodeURIComponent(ref)}`, {
        cache: "no-store",
      });
      if (res.status === 404) {
        setNotFound(true);
        setLoading(false);
        return null;
      }
      if (res.ok) {
        const d = await res.json();
        if (d?.transaction) {
          setReceipt(d.transaction);
          setLoading(false);
          return d.transaction as PaymentReceipt;
        }
      }
    } catch {
      // ignore transient error
    }
    setLoading(false);
    return null;
  }, []);

  useEffect(() => {
    if (!refCode) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function runPoll(attempt: number) {
      const tx = await checkStatus(refCode);
      if (!active) return;
      setPollCount(attempt);
      if (tx && (tx.status === "PENDING" || tx.status === "INITIATED") && attempt < 8) {
        timer = setTimeout(() => runPoll(attempt + 1), 3500);
      }
    }

    runPoll(1);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [refCode, checkStatus]);

  const isPaid = receipt?.status === "PAID";
  const isPending = receipt?.status === "PENDING" || receipt?.status === "INITIATED";

  const whatsappText = encodeURIComponent(
    isAr
      ? `مرحباً MISTER SMART، أتممت الدفع الإلكتروني بنجاح!\nرقم المرجع: ${receipt?.referenceCode || refCode}\nمعرّف الدفعة: ${receipt?.providerPaymentId || "-"}\nالباقة: ${receipt?.planName || "-"}\nالمبلغ: $${receipt?.amountUsd || "-"} USD`
      : `Hello MISTER SMART, I completed my online payment!\nRef: ${receipt?.referenceCode || refCode}\nPayment ID: ${receipt?.providerPaymentId || "-"}\nPlan: ${receipt?.planName || "-"}\nAmount: $${receipt?.amountUsd || "-"} USD`
  );

  return (
    <div className="mx-auto max-w-2xl px-4 py-16">
      <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-8 sm:p-10 shadow-xl space-y-6 text-center">
        {loading ? (
          <div className="py-10 space-y-4">
            <RefreshCw className="h-12 w-12 text-purple-600 dark:text-cyan-400 animate-spin mx-auto" />
            <h1 className="text-xl font-extrabold text-slate-950 dark:text-white">
              {isAr ? "جاري التحقق من تأكيد الدفع..." : "Verifying Your Payment..."}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {isAr
                ? "نتحقق مباشرةً من بوابة الدفع الآمنة (تمكين) لتأكيد العملية وإصدار الإيصال."
                : "Confirming transaction status directly with Tamqin secure gateway."}
            </p>
          </div>
        ) : notFound || !receipt ? (
          <div className="py-6 space-y-4">
            <div className="mx-auto h-16 w-16 rounded-2xl bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 flex items-center justify-center">
              <XCircle className="h-9 w-9" />
            </div>
            <h1 className="text-2xl font-extrabold text-slate-950 dark:text-white">
              {isAr ? "لم يتم العثور على معاملة الدفع" : "Payment Transaction Not Found"}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {isAr
                ? "تأكد من صحة الرابط المرجعي أو تواصل مع فريق الدعم عبر واتساب."
                : "Please check your reference link or contact our support team."}
            </p>
            <Link
              href={`/${locale}/checkout`}
              className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm"
            >
              {isAr ? "العودة لصفحة الاشتراك" : "Return to Checkout"}
            </Link>
          </div>
        ) : isPaid ? (
          <>
            <div className="mx-auto h-16 w-16 rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="h-10 w-10" />
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white">
                {isAr ? "تم تأكيد الدفع بنجاح!" : "Payment Confirmed Successfully!"}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {receipt.autoActivated
                  ? isAr
                    ? "تم تفعيل وتجديد ترخيص مطعمك تلقائياً وتحديث برنامج الكاشير فوراً عبر السحابة."
                    : "Your restaurant license has been activated/renewed automatically and synced live to your POS."
                  : isAr
                    ? "تم التحقق من دفعتك رسمياً من بوابة تمكين. يمكنك الآن تحميل البرنامج أو التواصل معنا لربط جهازك فوراً."
                    : "Your payment is officially verified via Tamqin. You can now download the app or message us for instant linking."}
              </p>
            </div>

            {receipt.mode === "TEST" && (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 px-3.5 py-1 text-xs font-bold">
                {isAr ? "معاملة اختبارية (Test Mode)" : "Sandbox Test Transaction"}
              </div>
            )}

            {/* Official Receipt Box */}
            <div className="rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 p-5 text-start space-y-2.5 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{isAr ? "الرقم المرجعي:" : "Order Ref:"}</span>
                <span className="font-mono font-extrabold text-purple-700 dark:text-cyan-400" dir="ltr">
                  {receipt.referenceCode}
                </span>
              </div>
              {receipt.providerPaymentId && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">{isAr ? "معرّف الدفعة:" : "Payment ID:"}</span>
                  <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-200 truncate max-w-[240px]" dir="ltr">
                    {receipt.providerPaymentId}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{isAr ? "الباقة:" : "Plan:"}</span>
                <span className="font-bold text-slate-950 dark:text-white">{receipt.planName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{isAr ? "المبلغ المدفوع:" : "Paid Amount:"}</span>
                <span className="font-extrabold text-emerald-700 dark:text-emerald-400" dir="ltr">
                  ${receipt.amountUsd} {receipt.currency}{" "}
                  {receipt.sarAmount > 0 ? `(${receipt.sarAmount} SAR)` : ""}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{isAr ? "حالة التفعيل:" : "Activation:"}</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  {receipt.mode === "TEST"
                    ? isAr
                      ? "اختباري مؤكّد (لا يمس التراخيص الفعلية)"
                      : "Verified Sandbox Test (No live license mutated)"
                    : receipt.autoActivated
                      ? isAr
                        ? "مفعّل تلقائياً على الكاشير ✓"
                        : "Auto-Activated on POS ✓"
                      : isAr
                        ? "مدفوع ومؤكّد — جاهز للربط"
                        : "Paid & Verified — Ready to Link"}
                </span>
              </div>
              {receipt.paidAt && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">{isAr ? "وقت التأكيد:" : "Confirmed At:"}</span>
                  <span className="text-xs text-slate-700 dark:text-slate-300">
                    {new Date(receipt.paidAt).toLocaleString(isAr ? "ar-SA" : "en-US")}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-center gap-3 pt-2">
              {receipt.hasLinkedRestaurant ? (
                <Link
                  href={`/${locale}/account`}
                  className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm shadow-lg"
                >
                  <UserCheck className="h-4 w-4" />
                  {isAr ? "العودة لبوابة حسابي والمطعم" : "Go to My Account Portal"}
                </Link>
              ) : (
                <Link
                  href={`/${locale}/install`}
                  className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm shadow-lg"
                >
                  <Download className="h-4 w-4" />
                  {isAr ? "تحميل وتثبيت البرنامج الآن" : "Download & Install App"}
                </Link>
              )}

              <a
                href={`${buildWhatsappUrl(contactInfo.whatsappNumber)}?text=${whatsappText}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-5 py-3 text-sm"
              >
                <MessageCircle className="h-4 w-4" />
                {isAr ? "تواصل عبر واتساب" : "WhatsApp Support"}
              </a>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-white/15 px-4 py-3 text-sm font-bold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <Printer className="h-4 w-4" />
                {isAr ? "طباعة الإيصال" : "Print Receipt"}
              </button>
            </div>
          </>
        ) : isPending ? (
          <div className="py-6 space-y-5">
            <div className="mx-auto h-16 w-16 rounded-2xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Clock className="h-9 w-9" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-extrabold text-slate-950 dark:text-white">
                {isAr ? "بانتظار تأكيد بوابة الدفع..." : "Awaiting Payment Confirmation..."}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {isAr
                  ? `المرجع (${receipt.referenceCode}) ما زال قيد التأكيد من بوابة تمكين (محاولة ${pollCount}/8). لا نعتمد التفعيل إلا بعد وصول التأكيد الرسمي المشفّر.`
                  : `Order ${receipt.referenceCode} is still awaiting official confirmation from Tamqin (check ${pollCount}/8).`}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => checkStatus(refCode)}
                className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm"
              >
                <RefreshCw className="h-4 w-4" />
                {isAr ? "فحص التأكيد الآن" : "Check Confirmation Now"}
              </button>
              <a
                href={`${buildWhatsappUrl(contactInfo.whatsappNumber)}?text=${whatsappText}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-5 py-3 text-sm"
              >
                <MessageCircle className="h-4 w-4" />
                {isAr ? "تواصل مع الدعم" : "Contact Support"}
              </a>
            </div>
          </div>
        ) : (
          <div className="py-6 space-y-4">
            <div className="mx-auto h-16 w-16 rounded-2xl bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 flex items-center justify-center">
              <XCircle className="h-9 w-9" />
            </div>
            <h1 className="text-2xl font-extrabold text-slate-950 dark:text-white">
              {isAr ? "لم تكتمل عملية الدفع" : "Payment Was Not Completed"}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {isAr
                ? `حالة الطلب (${receipt.referenceCode}): ${receipt.status}. لم يتم خصم مبلغ مكتمل، يمكنك المحاولة مجدداً.`
                : `Order (${receipt.referenceCode}) status: ${receipt.status}. You may try again anytime.`}
            </p>
            <Link
              href={`/${locale}/checkout?plan=${encodeURIComponent(receipt.planId)}`}
              className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm"
            >
              {isAr ? "إعادة محاولة الدفع" : "Try Payment Again"}
            </Link>
          </div>
        )}

        <div className="pt-4 border-t border-slate-200 dark:border-white/10 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          <span>
            {isAr
              ? "التحقق مؤمّن بتوقيع X-Tamqin-Signature والتحقق المباشر من الخادم"
              : "Secured by X-Tamqin-Signature & Server-to-Server Verification"}
          </span>
        </div>
      </div>
    </div>
  );
}
