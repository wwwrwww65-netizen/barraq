"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, CreditCard, MessageCircle } from "lucide-react";
import { DEFAULT_CONTACT_INFO, buildWhatsappUrl, type SiteContactInfo } from "@/lib/contact-config";

export default function CheckoutCancelPage() {
  const params = useParams<{ locale: string }>();
  const router = useRouter();
  const locale = params?.locale === "en" ? "en" : "ar";
  const isAr = locale === "ar";
  const BackIcon = isAr ? ArrowRight : ArrowLeft;

  const [refCode, setRefCode] = useState("");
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

    if (ref) {
      fetch("/api/payments/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ referenceCode: ref }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          // If the payment actually succeeded right before cancel redirect, send customer to receipt!
          if (d?.status === "PAID") {
            router.replace(`/${locale}/checkout/success?ref=${encodeURIComponent(ref)}`);
          }
        })
        .catch(() => {});
    }
  }, [locale, router]);

  return (
    <div className="mx-auto max-w-2xl px-4 py-20">
      <div className="rounded-3xl border border-amber-300/60 dark:border-amber-500/30 bg-white dark:bg-[#0B1026] p-8 sm:p-10 text-center space-y-6 shadow-xl">
        <div className="mx-auto h-16 w-16 rounded-2xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center">
          <AlertCircle className="h-9 w-9" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white">
            {isAr ? "تم إلغاء عملية الدفع" : "Payment Cancelled"}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
            {isAr
              ? "اطمئن — لم يتم خصم أي مبلغ من بطاقتك. يمكنك إعادة المحاولة بالبطاقة أو اختيار التحويل البنكي أو التفعيل المباشر عبر واتساب في أي وقت."
              : "No worries — your card was not charged. You can retry online checkout or switch to bank transfer / WhatsApp anytime."}
          </p>
        </div>

        {refCode && (
          <div className="inline-block rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 px-4 py-2 text-xs font-mono text-slate-700 dark:text-slate-300" dir="ltr">
            Ref: {refCode}
          </div>
        )}

        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href={`/${locale}/checkout`}
            className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm shadow-lg"
          >
            <CreditCard className="h-4 w-4" />
            {isAr ? "إعادة محاولة الدفع" : "Retry Payment"}
          </Link>

          <a
            href={buildWhatsappUrl(contactInfo.whatsappNumber)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-5 py-3 text-sm"
          >
            <MessageCircle className="h-4 w-4" />
            {isAr ? "الدعم والتفعيل عبر واتساب" : "WhatsApp Assistance"}
          </a>

          <Link
            href={`/${locale}`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-5 py-3 text-sm font-bold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <BackIcon className="h-4 w-4" />
            {isAr ? "الرئيسية" : "Home"}
          </Link>
        </div>
      </div>
    </div>
  );
}
