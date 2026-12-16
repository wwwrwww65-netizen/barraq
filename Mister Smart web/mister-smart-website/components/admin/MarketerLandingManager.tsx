"use client";

import { useEffect, useState } from "react";
import { Save, CheckCircle2, Sparkles, RotateCcw } from "lucide-react";
import {
  DEFAULT_MARKETER_LANDING_CONFIG,
  type MarketerLandingConfig,
} from "@/lib/marketer-landing-config";

export function MarketerLandingManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [form, setForm] = useState<MarketerLandingConfig>(DEFAULT_MARKETER_LANDING_CONFIG);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    fetch("/api/admin/marketer-landing")
      .then((r) => r.json())
      .then((d) => {
        if (d?.config) setForm(d.config);
      })
      .catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    try {
      const res = await fetch("/api/admin/marketer-landing", {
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

  function handleResetDefaults() {
    setForm(DEFAULT_MARKETER_LANDING_CONFIG);
    setStatus("idle");
  }

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
          <div>
            <h2 className="text-lg font-bold text-slate-950 dark:text-white">
              {isAr ? "محتوى صفحة برنامج المسوقين (الانضمام كمسوق)" : "Marketer Program Landing Page"}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              {isAr
                ? "يدعم العناوين (# و ## و ###) والفقرات والقوائم المرقمة وأزرار الدعوة مثل [انضم كمسوق الآن]."
                : "Supports headings (#, ##, ###), paragraphs, numbered lists, and CTA buttons like [Join Now]."}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleResetDefaults}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {isAr ? "استعادة النص الافتراضي" : "Reset to Default"}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {isAr ? "نص زر الانضمام السفلي (عربي)" : "Bottom CTA Button Label (Arabic)"}
          </label>
          <input
            type="text"
            dir="rtl"
            value={form.arCtaLabel}
            onChange={(e) => setForm({ ...form, arCtaLabel: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {isAr ? "نص زر الانضمام السفلي (إنجليزي)" : "Bottom CTA Button Label (English)"}
          </label>
          <input
            type="text"
            dir="ltr"
            value={form.enCtaLabel}
            onChange={(e) => setForm({ ...form, enCtaLabel: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
          {isAr ? "المحتوى الكامل للصفحة (عربي)" : "Full Page Content (Arabic)"}
        </label>
        <textarea
          dir="rtl"
          rows={18}
          value={form.arContent}
          onChange={(e) => setForm({ ...form, arContent: e.target.value })}
          className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50/50 dark:bg-white/[0.02] px-4 py-3 text-sm leading-relaxed text-slate-950 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500/40"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
          {isAr ? "المحتوى الكامل للصفحة (إنجليزي)" : "Full Page Content (English)"}
        </label>
        <textarea
          dir="ltr"
          rows={10}
          value={form.enContent}
          onChange={(e) => setForm({ ...form, enContent: e.target.value })}
          className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50/50 dark:bg-white/[0.02] px-4 py-3 text-sm leading-relaxed text-slate-950 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500/40"
        />
      </div>

      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={status === "saving"}
          className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-semibold px-6 py-2.5 text-sm disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {status === "saving" ? "..." : isAr ? "حفظ محتوى صفحة المسوقين" : "Save Marketer Page"}
        </button>
        {status === "saved" && (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            {isAr ? "تم حفظ المحتوى بنجاح." : "Content saved."}
          </span>
        )}
        {status === "error" && (
          <span className="text-sm font-semibold text-red-600">{isAr ? "تعذر الحفظ." : "Failed to save."}</span>
        )}
      </div>
    </form>
  );
}
