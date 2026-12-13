"use client";

import { useEffect, useState } from "react";
import { PhoneCall, Save, CheckCircle2 } from "lucide-react";
import { DEFAULT_CONTACT_INFO, type SiteContactInfo } from "@/lib/contact-config";

export function ContactInfoManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [form, setForm] = useState<SiteContactInfo>(DEFAULT_CONTACT_INFO);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    fetch("/api/public/contact-info")
      .then((r) => r.json())
      .then((d) => {
        if (d?.contact) setForm(d.contact);
      })
      .catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    try {
      const res = await fetch("/api/public/contact-info", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error();
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5"
    >
      <div className="flex items-center gap-2">
        <PhoneCall className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
        <div>
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">
            {isAr ? "إدارة بيانات التواصل الرسمية (واتساب، اتصال، بريد إلكتروني)" : "Manage Official Contact Channels"}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
            {isAr
              ? "أي تعديل هنا ينعكس فوراً في صفحات تواصل معنا والدعم الفني."
              : "Changes reflect immediately across Contact and Support pages."}
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {isAr ? "رقم الواتساب (أرقام دولية بدون +)" : "WhatsApp Number (digits only)"}
          </label>
          <input
            type="text"
            required
            dir="ltr"
            value={form.whatsappNumber}
            onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {isAr ? "شكل عرض رقم الواتساب" : "WhatsApp Display Text"}
          </label>
          <input
            type="text"
            required
            dir="ltr"
            value={form.whatsappDisplay}
            onChange={(e) => setForm({ ...form, whatsappDisplay: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {isAr ? "رقم الاتصال الهاتفي المباشر" : "Direct Phone Number"}
          </label>
          <input
            type="text"
            required
            dir="ltr"
            value={form.phoneNumber}
            onChange={(e) => setForm({ ...form, phoneNumber: e.target.value, phoneDisplay: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {isAr ? "البريد الإلكتروني الرسمي للتواصل" : "Official Contact Email"}
          </label>
          <input
            type="email"
            required
            dir="ltr"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
          />
        </div>
      </div>

      <div className="flex items-center gap-4 pt-2">
        <button
          type="submit"
          disabled={status === "saving"}
          className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-semibold px-6 py-2.5 text-sm disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {status === "saving" ? (isAr ? "جاري الحفظ..." : "Saving...") : isAr ? "حفظ بيانات التواصل" : "Save Contact Info"}
        </button>

        {status === "saved" && (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            {isAr ? "تم حفظ بيانات التواصل بنجاح." : "Contact info saved."}
          </span>
        )}
        {status === "error" && (
          <span className="text-sm font-semibold text-red-600">
            {isAr ? "تعذر حفظ بيانات التواصل." : "Failed to save."}
          </span>
        )}
      </div>
    </form>
  );
}
