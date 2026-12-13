"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { MessageCircle, PhoneCall, Mail, Globe2, Send, CheckCircle2, Sparkles } from "lucide-react";
import { DEFAULT_CONTACT_INFO, buildWhatsappUrl, type SiteContactInfo } from "@/lib/contact-config";
import { trackConversionEvent } from "@/components/analytics/AnalyticsTracker";

export default function ContactPage() {
  const params = useParams<{ locale: string }>();
  const isAr = params?.locale !== "en";
  const [contactInfo, setContactInfo] = useState<SiteContactInfo>(DEFAULT_CONTACT_INFO);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");

  useEffect(() => {
    fetch("/api/public/contact-info")
      .then((r) => r.json())
      .then((d) => {
        if (d?.contact) setContactInfo(d.contact);
      })
      .catch(() => {});
  }, []);
  const [form, setForm] = useState({
    fullName: "",
    contact: "",
    subject: "",
    message: "",
    privacyAccepted: false,
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("loading");
    try {
      const res = await fetch("/api/public/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error();
      trackConversionEvent("CONTACT_SUBMIT", form.subject || "Contact Form", form.contact);
      setStatus("success");
      setForm({ fullName: "", contact: "", subject: "", message: "", privacyAccepted: false });
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 space-y-12">
      {/* Header */}
      <div className="text-center max-w-3xl mx-auto space-y-4">
        <span className="inline-flex items-center gap-2 rounded-full bg-purple-100 dark:bg-cyan-500/15 border border-purple-300 dark:border-cyan-400/30 px-4 py-1.5 text-xs font-bold text-purple-900 dark:text-cyan-300">
          <Sparkles className="h-3.5 w-3.5" />
          {isAr ? "تواصل مع فريق MISTER SMART" : "Connect with MISTER SMART"}
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950 dark:text-white">
          {isAr ? "تواصل معنا لطلب عرض توضيحي أو استفسار" : "Contact Us for a Demo or Inquiry"}
        </h1>
        <p className="text-slate-600 dark:text-slate-300 text-base">
          {isAr
            ? "فريقنا جاهز للإجابة عن جميع استفساراتك حول نظام مستر سمارت، الباقات، وبرنامج المسوقين."
            : "Our team is ready to answer all your questions about MISTER SMART POS & ERP, plans, and partnerships."}
        </p>
      </div>

      {/* 2-Column Enterprise Layout */}
      <div className="grid gap-8 lg:grid-cols-12 items-start">
        {/* Direct Channels Column */}
        <div className="lg:col-span-5 space-y-4">
          <a
            href={buildWhatsappUrl(contactInfo.whatsappNumber)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-start gap-4 rounded-2xl border border-emerald-300/70 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/20 p-5 transition-all hover:shadow-md"
          >
            <div className="h-11 w-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <MessageCircle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-bold text-base text-slate-950 dark:text-white">
                {isAr ? "واتساب مباشر" : "Direct WhatsApp"}
              </h2>
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
                {isAr ? "أسرع وسيلة لطلب تجربة 7 أيام أو الاشتراك." : "Fastest way to request a 7-day trial or subscribe."}
              </p>
              <p className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400 mt-2" dir="ltr">
                {contactInfo.whatsappDisplay}
              </p>
            </div>
          </a>

          <a
            href={`tel:${contactInfo.phoneNumber}`}
            className="flex items-start gap-4 rounded-2xl border border-purple-300/70 dark:border-cyan-400/30 bg-purple-50/70 dark:bg-[#0B1026] p-5 transition-all hover:shadow-md"
          >
            <div className="h-11 w-11 rounded-xl btn-brand-gradient text-white flex items-center justify-center shrink-0">
              <PhoneCall className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-bold text-base text-slate-950 dark:text-white">
                {isAr ? "اتصال هاتفي" : "Phone Call"}
              </h2>
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
                {isAr ? "تحدث مباشرة مع فريق المبيعات والدعم." : "Speak directly with sales & onboarding."}
              </p>
              <p className="text-sm font-extrabold text-purple-800 dark:text-cyan-400 mt-2" dir="ltr">
                {contactInfo.phoneDisplay}
              </p>
            </div>
          </a>

          {contactInfo.email && (
            <a
              href={`mailto:${contactInfo.email}`}
              className="flex items-start gap-4 rounded-2xl border border-sky-300/70 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-950/20 p-5 transition-all hover:shadow-md"
            >
              <div className="h-11 w-11 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0">
                <Mail className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-bold text-base text-slate-950 dark:text-white">
                  {isAr ? "البريد الإلكتروني الرسمي" : "Official Email"}
                </h2>
                <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
                  {isAr ? "للمراسلات الرسمية، عروض الشركات، والشراكات." : "For official correspondence, enterprise quotes, and partnerships."}
                </p>
                <p className="text-sm font-extrabold text-sky-700 dark:text-sky-400 mt-2" dir="ltr">
                  {contactInfo.email}
                </p>
              </div>
            </a>
          )}

          <div className="flex items-start gap-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5">
            <div className="h-11 w-11 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <Globe2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-bold text-base text-slate-950 dark:text-white">
                {isAr ? "نطاق الخدمة الدولي" : "International Coverage"}
              </h2>
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">
                {isAr
                  ? "نخدم المطاعم والمقاهي والمنشآت التجارية في المملكة العربية السعودية، دول الخليج، وجميع الدول العربية والعالم."
                  : "Serving restaurants, cafes, and commercial businesses across Saudi Arabia, the GCC, and worldwide."}
              </p>
            </div>
          </div>
        </div>

        {/* Contact Form Column */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 space-y-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 sm:p-8 shadow-sm"
        >
          <div>
            <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
              {isAr ? "أرسل لنا رسالة" : "Send Us a Message"}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              {isAr ? "املأ النموذج وسيتواصل معك فريقنا في أقرب وقت." : "Fill out the form and our team will respond promptly."}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                {isAr ? "الاسم الكامل" : "Full Name"}
              </label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                {isAr ? "رقم الواتساب أو البريد الإلكتروني" : "WhatsApp or Email"}
              </label>
              <input
                required
                value={form.contact}
                onChange={(e) => setForm({ ...form, contact: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
              {isAr ? "الموضوع" : "Subject"}
            </label>
            <input
              required
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
              {isAr ? "الرسالة" : "Message"}
            </label>
            <textarea
              required
              rows={5}
              value={form.message}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
            />
          </div>

          <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              required
              checked={form.privacyAccepted}
              onChange={(e) => setForm({ ...form, privacyAccepted: e.target.checked })}
              className="h-4 w-4 accent-purple-600"
            />
            <span>{isAr ? "أوافق على سياسة الخصوصية ومعالجة بيانات التواصل." : "I agree to the privacy policy."}</span>
          </label>

          <button
            type="submit"
            disabled={status === "loading"}
            className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-7 py-3 text-sm shadow-md shadow-purple-500/25 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {status === "loading" ? (isAr ? "جاري الإرسال..." : "Sending...") : isAr ? "إرسال الرسالة" : "Send Message"}
          </button>

          {status === "success" && (
            <p className="inline-flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400 font-semibold">
              <CheckCircle2 className="h-4 w-4" />
              {isAr ? "تم استلام رسالتك بنجاح وسنتواصل معك قريباً." : "Your message has been received."}
            </p>
          )}
          {status === "error" && (
            <p className="text-sm text-red-600 font-semibold">
              {isAr ? "تعذر إرسال الرسالة، تأكد من صحة المدخلات." : "Could not send message. Please check your inputs."}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
