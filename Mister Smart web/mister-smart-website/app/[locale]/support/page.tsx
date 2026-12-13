"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Headphones,
  MessageCircle,
  PhoneCall,
  Mail,
  ShieldCheck,
  Clock,
  CheckCircle2,
  Send,
} from "lucide-react";
import { DEFAULT_CONTACT_INFO, buildWhatsappUrl, type SiteContactInfo } from "@/lib/contact-config";

export default function SupportPage() {
  const params = useParams<{ locale: string }>();
  const isAr = params?.locale !== "en";
  const [contactInfo, setContactInfo] = useState<SiteContactInfo>(DEFAULT_CONTACT_INFO);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "auth" | "error">("idle");

  useEffect(() => {
    fetch("/api/public/contact-info")
      .then((r) => r.json())
      .then((d) => {
        if (d?.contact) setContactInfo(d.contact);
      })
      .catch(() => {});
  }, []);
  const [form, setForm] = useState({
    productOrService: "MISTER SMART POS & ERP",
    issueType: "TECHNICAL",
    priority: "NORMAL",
    subject: "",
    body: "",
  });

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("loading");
    const res = await fetch("/api/customer/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    if (res.status === 401) {
      setStatus("auth");
      return;
    }
    if (!res.ok) {
      setStatus("error");
      return;
    }
    setStatus("success");
    setForm({
      productOrService: "MISTER SMART POS & ERP",
      issueType: "TECHNICAL",
      priority: "NORMAL",
      subject: "",
      body: "",
    });
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 space-y-12">
      {/* Top Hero Header */}
      <div className="text-center max-w-3xl mx-auto space-y-4">
        <span className="inline-flex items-center gap-2 rounded-full bg-purple-100 dark:bg-cyan-500/15 border border-purple-300 dark:border-cyan-400/30 px-4 py-1.5 text-xs font-bold text-purple-900 dark:text-cyan-300">
          <Headphones className="h-4 w-4" />
          {isAr ? "مركز الدعم الفني المباشر — MISTER SMART" : "MISTER SMART Direct Support Center"}
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950 dark:text-white">
          {isAr ? "نحن هنا لمساعدتك في كل خطوة" : "We're Here to Help Every Step of the Way"}
        </h1>
        <p className="text-slate-600 dark:text-slate-300 text-base leading-relaxed">
          {isAr
            ? "تواصل معنا مباشرة عبر الاتصال الهاتفي أو واتساب للحصول على دعم فوري، أو افتح تذكرة دعم فني لمتابعة طلبك بدقة."
            : "Reach us directly by phone or WhatsApp for immediate assistance, or submit a support ticket for tracked resolution."}
        </p>
      </div>

      {/* Instant Contact Channels */}
      <div className="grid gap-6 md:grid-cols-3">
        <a
          href={buildWhatsappUrl(contactInfo.whatsappNumber)}
          target="_blank"
          rel="noopener noreferrer"
          className="group rounded-2xl border border-emerald-300/70 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/20 p-6 transition-all hover:shadow-lg hover:shadow-emerald-500/15 hover:-translate-y-0.5"
        >
          <div className="h-12 w-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center mb-4 shadow-md shadow-emerald-600/25">
            <MessageCircle className="h-6 w-6" />
          </div>
          <h2 className="font-extrabold text-lg text-slate-950 dark:text-white mb-1">
            {isAr ? "الدعم الفوري عبر واتساب" : "Instant WhatsApp Support"}
          </h2>
          <p className="text-sm text-slate-700 dark:text-slate-300 mb-3">
            {isAr ? "محادثة مباشرة مع فريق الدعم لحل المشكلات التقنية أو التثبيت." : "Chat directly with our support engineers for fast help."}
          </p>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 dark:text-emerald-400" dir="ltr">
            {contactInfo.whatsappDisplay} →
          </span>
        </a>

        <a
          href={`tel:${contactInfo.phoneNumber}`}
          className="group rounded-2xl border border-purple-300/70 dark:border-cyan-400/30 bg-purple-50/70 dark:bg-[#0B1026] p-6 transition-all hover:shadow-lg hover:shadow-purple-500/15 hover:-translate-y-0.5"
        >
          <div className="h-12 w-12 rounded-2xl btn-brand-gradient text-white flex items-center justify-center mb-4 shadow-md shadow-purple-500/25">
            <PhoneCall className="h-6 w-6" />
          </div>
          <h2 className="font-extrabold text-lg text-slate-950 dark:text-white mb-1">
            {isAr ? "اتصال هاتفي مباشر" : "Direct Phone Call"}
          </h2>
          <p className="text-sm text-slate-700 dark:text-slate-300 mb-3">
            {isAr ? "اتصل بنا مباشرة للتنسيق السريع والدعم الفني العاجل." : "Call us directly for urgent technical assistance."}
          </p>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-purple-800 dark:text-cyan-400" dir="ltr">
            {contactInfo.phoneDisplay} →
          </span>
        </a>

        {contactInfo.email && (
          <a
            href={`mailto:${contactInfo.email}`}
            className="group rounded-2xl border border-sky-300/70 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-950/20 p-6 transition-all hover:shadow-lg hover:shadow-sky-500/15 hover:-translate-y-0.5"
          >
            <div className="h-12 w-12 rounded-2xl bg-sky-600 text-white flex items-center justify-center mb-4 shadow-md shadow-sky-600/25">
              <Mail className="h-6 w-6" />
            </div>
            <h2 className="font-extrabold text-lg text-slate-950 dark:text-white mb-1">
              {isAr ? "البريد الإلكتروني للدعم" : "Support Email"}
            </h2>
            <p className="text-sm text-slate-700 dark:text-slate-300 mb-3">
              {isAr ? "أرسل تفاصيل طلبك أو استفسارك التقني عبر البريد الرسمي." : "Send your technical request via our official email."}
            </p>
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-sky-700 dark:text-sky-400" dir="ltr">
              {contactInfo.email} →
            </span>
          </a>
        )}
      </div>

      {/* Ticket Form + Support Guarantees */}
      <div className="grid gap-8 lg:grid-cols-12 items-start">
        <form
          onSubmit={onSubmit}
          className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 sm:p-8 space-y-5 shadow-sm"
        >
          <div>
            <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
              {isAr ? "فتح تذكرة دعم فني" : "Submit a Support Ticket"}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              {isAr ? "سجل تفاصيل مشكلتك لمتابعتها برقم مرجعي من حسابك." : "Log your issue with a unique reference number."}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                {isAr ? "نوع المشكلة" : "Issue Type"}
              </label>
              <select
                value={form.issueType}
                onChange={(e) => setForm({ ...form, issueType: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-2.5 text-sm font-medium"
              >
                <option value="TECHNICAL">{isAr ? "مشكلة تقنية / تشغيل" : "Technical Issue"}</option>
                <option value="ZATCA">{isAr ? "الفوترة الإلكترونية ZATCA" : "ZATCA E-Invoicing"}</option>
                <option value="PRINTERS">{isAr ? "الطابعات وشاشات المطبخ" : "Printers & KDS"}</option>
                <option value="BILLING">{isAr ? "الباقات والتراخيص" : "Plans & Licensing"}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                {isAr ? "الأولوية" : "Priority"}
              </label>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-2.5 text-sm font-medium"
              >
                <option value="LOW">{isAr ? "منخفضة" : "Low"}</option>
                <option value="NORMAL">{isAr ? "عادية" : "Normal"}</option>
                <option value="HIGH">{isAr ? "عالية" : "High"}</option>
                <option value="URGENT">{isAr ? "عاجلة" : "Urgent"}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
              {isAr ? "عنوان التذكرة" : "Subject"}
            </label>
            <input
              required
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              placeholder={isAr ? "مثال: مساعدة في ربط طابعة المطبخ" : "e.g. Help configuring kitchen printer"}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
              {isAr ? "وصف المشكلة بالتفصيل" : "Detailed Description"}
            </label>
            <textarea
              required
              rows={5}
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
            />
          </div>

          <button
            type="submit"
            disabled={status === "loading"}
            className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-7 py-3 text-sm shadow-md shadow-purple-500/25 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {status === "loading" ? "..." : isAr ? "إرسال التذكرة" : "Submit Ticket"}
          </button>

          {status === "auth" && (
            <p className="text-sm font-semibold text-amber-600 dark:text-amber-400">
              {isAr ? "يرجى تسجيل الدخول أولاً لفتح تذكرة، أو تواصل معنا مباشرة عبر واتساب." : "Please sign in to open a ticket, or contact us directly on WhatsApp."}
            </p>
          )}
          {status === "success" && (
            <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              {isAr ? "تم فتح التذكرة بنجاح وسيتم الرد عليك قريباً." : "Ticket created successfully."}
            </p>
          )}
          {status === "error" && (
            <p className="text-sm font-semibold text-red-600">{isAr ? "حدث خطأ أثناء فتح التذكرة." : "Could not create ticket."}</p>
          )}
        </form>

        {/* Side Info Card */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B1026] p-6 space-y-4">
            <h3 className="font-extrabold text-base text-slate-950 dark:text-white">
              {isAr ? "معايير الدعم الفني لدينا" : "Our Support Standards"}
            </h3>
            <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
              <li className="flex items-start gap-2.5">
                <Clock className="h-4 w-4 text-purple-700 dark:text-cyan-400 shrink-0 mt-1" />
                <span>{isAr ? "استجابة سريعة عبر واتساب والهاتف لحل أي طارئ تشغيلي." : "Fast response via WhatsApp and phone for operational urgencies."}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-purple-700 dark:text-cyan-400 shrink-0 mt-1" />
                <span>{isAr ? "خصوصية تامة لبيانات منشأتك وقواعد بياناتك المحلية والسحابية." : "Complete privacy for your local and cloud business data."}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
