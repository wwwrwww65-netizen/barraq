"use client";

import { useEffect, useState } from "react";
import { Download, Save, CheckCircle2 } from "lucide-react";
import { DEFAULT_DOWNLOAD_CONFIG, type AppDownloadConfig } from "@/lib/download-config";

export function DownloadManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [form, setForm] = useState<AppDownloadConfig>(DEFAULT_DOWNLOAD_CONFIG);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    fetch("/api/public/download")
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
      const res = await fetch("/api/public/download", {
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Download className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">
            {isAr ? "إدارة تحميل برنامج مستر سمارت والإصدارات" : "Manage MISTER SMART App Download & Releases"}
          </h2>
        </div>
        <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            className="h-4 w-4 accent-purple-600"
          />
          <span>{isAr ? "تفعيل زر التحميل في الموقع" : "Enable Download Button"}</span>
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {isAr ? "رابط التحميل (محلي أو سحابي مثل GitHub Releases)" : "Download URL (Local or Cloud URL)"}
          </label>
          <input
            type="text"
            required
            dir="ltr"
            value={form.downloadUrl}
            onChange={(e) => setForm({ ...form, downloadUrl: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-cyan-300"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {isAr ? "رقم الإصدار" : "Version"}
          </label>
          <input
            type="text"
            required
            dir="ltr"
            value={form.version}
            onChange={(e) => setForm({ ...form, version: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-semibold text-slate-950 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {isAr ? "النظام المدعوم" : "Supported OS"}
          </label>
          <input
            type="text"
            value={form.platform}
            onChange={(e) => setForm({ ...form, platform: e.target.value })}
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
          {status === "saving" ? (isAr ? "جاري الحفظ..." : "Saving...") : isAr ? "حفظ إعدادات التحميل" : "Save Download Settings"}
        </button>

        {status === "saved" && (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            {isAr ? "تم حفظ رابط التحميل بنجاح." : "Download settings saved."}
          </span>
        )}
        {status === "error" && (
          <span className="text-sm font-semibold text-red-600">
            {isAr ? "تعذر الحفظ." : "Failed to save."}
          </span>
        )}
      </div>
    </form>
  );
}
