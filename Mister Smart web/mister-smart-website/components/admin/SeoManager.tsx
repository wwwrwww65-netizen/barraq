"use client";

import { useEffect, useState } from "react";
import {
  Search,
  Save,
  CheckCircle2,
  Upload,
  ExternalLink,
  Copy,
  Check,
  Globe,
  FileCode2,
  Map as MapIcon,
  Image as ImageIcon,
  Building2,
  Sparkles,
  Settings,
} from "lucide-react";
import {
  DEFAULT_SEO_CONFIG,
  extractGoogleVerificationToken,
  isValidGoogleVerificationFileName,
  type SeoConfig,
} from "@/lib/seo-config";

type SettingsSubTab = "identity" | "seo" | "schema" | "google";

export function SeoManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [subTab, setSubTab] = useState<SettingsSubTab>("identity");
  const [form, setForm] = useState<SeoConfig>(DEFAULT_SEO_CONFIG);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [uploadingTarget, setUploadingTarget] = useState<"logo" | "favicon" | "ogImage" | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/seo")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.config) setForm(d.config);
      })
      .catch(() => {});
  }, []);

  async function handleImageUpload(target: "logo" | "favicon" | "ogImage", file?: File) {
    if (!file) return;
    setUploadingTarget(target);
    setErrorMsg("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("target", target);
      const res = await fetch("/api/admin/upload-brand", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok || !data?.url) {
        setErrorMsg(data?.error || (isAr ? "تعذر رفع الصورة." : "Failed to upload image."));
        return;
      }
      setForm((prev) => ({
        ...prev,
        ...(target === "logo" ? { logoUrl: data.url } : {}),
        ...(target === "favicon" ? { faviconUrl: data.url } : {}),
        ...(target === "ogImage" ? { ogImageUrl: data.url } : {}),
      }));
      setStatus("idle");
    } catch {
      setErrorMsg(isAr ? "تعذر رفع الصورة." : "Upload failed.");
    } finally {
      setUploadingTarget(null);
    }
  }

  function handleVerificationFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!isValidGoogleVerificationFileName(file.name)) {
      setErrorMsg(
        isAr
          ? "اسم الملف غير مطابق لملفات Google Search Console (يجب أن يبدأ بـ google وينتهي بـ .html)."
          : "Filename must match Google Search Console format (e.g. google123456.html)."
      );
      return;
    }

    setErrorMsg("");
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result.trim() : "";
      setForm((prev) => ({
        ...prev,
        verificationFileName: file.name,
        verificationFileContent: text || `google-site-verification: ${file.name}`,
      }));
      setStatus("idle");
    };
    reader.readAsText(file);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    setErrorMsg("");
    try {
      const payload: SeoConfig = {
        ...form,
        verificationMetaToken: extractGoogleVerificationToken(form.verificationMetaToken),
      };
      const res = await fetch("/api/admin/seo", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || (isAr ? "تعذر حفظ الإعدادات." : "Failed to save."));
        setStatus("error");
        return;
      }
      if (data?.config) setForm(data.config);
      setStatus("saved");
    } catch {
      setErrorMsg(isAr ? "تعذر الاتصال بالخادم." : "Network error.");
      setStatus("error");
    }
  }

  function copyValue(key: string, value: string) {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  const cleanBase = (form.siteUrl || "http://localhost:3000").replace(/\/$/, "");
  const sitemapUrl = `${cleanBase}/sitemap.xml`;
  const robotsUrl = `${cleanBase}/robots.txt`;
  const manifestUrl = `${cleanBase}/manifest.webmanifest`;
  const verifyFileUrl = form.verificationFileName ? `${cleanBase}/${form.verificationFileName}` : "";

  const subTabs: { id: SettingsSubTab; icon: React.ComponentType<{ className?: string }>; ar: string; en: string }[] = [
    { id: "identity", icon: ImageIcon, ar: "هوية الموقع والشعار والصور", en: "Site Identity & Brand Images" },
    { id: "seo", icon: Sparkles, ar: "السيو والعناوين والكلمات المفتاحية", en: "SEO, Titles & Keywords" },
    { id: "schema", icon: Building2, ar: "العنوان والبيانات المنظمة (Schema)", en: "Address & Schema.org" },
    { id: "google", icon: Search, ar: "Google Search وخريطة الموقع", en: "Google Search & Sitemap" },
  ];

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Top Header + Global Master Switches */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <Settings className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
            <div>
              <h2 className="text-lg font-extrabold text-slate-950 dark:text-white">
                {isAr ? "إعدادات الموقع والسيو المتكاملة (Settings & SEO)" : "Complete Site Settings & Technical SEO"}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                {isAr
                  ? "تحكم كامل باسم الموقع، الشعار والصور، العناوين، الكلمات المفتاحية، Schema.org، وخريطة Google Search."
                  : "Manage site name, logo & brand images, meta titles, keywords, Schema.org, and Google Search Console."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                className="h-4 w-4 accent-purple-600"
              />
              <span>{isAr ? "تفعيل السيو والربط مع Google" : "Enable SEO & Google"}</span>
            </label>

            <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allowIndexing}
                onChange={(e) => setForm({ ...form, allowIndexing: e.target.checked })}
                className="h-4 w-4 accent-purple-600"
              />
              <span>{isAr ? "السماح بالفهرسة (Index)" : "Allow Indexing"}</span>
            </label>
          </div>
        </div>

        {/* Interactive Sub-Tabs */}
        <div className="flex flex-wrap gap-2">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold border transition-all ${
                  active
                    ? "btn-brand-gradient text-white border-transparent shadow-md shadow-purple-500/20"
                    : "border-slate-200 dark:border-white/15 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{isAr ? t.ar : t.en}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: Site Identity & Brand Images */}
      {subTab === "identity" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5">
            <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
              {isAr ? "اسم الموقع والهوية النصية" : "Site Name & Tagline"}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "اسم الموقع (عربي)" : "Site Name (Arabic)"}
                </label>
                <input
                  type="text"
                  required
                  value={form.siteNameAr}
                  onChange={(e) => setForm({ ...form, siteNameAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-bold text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "اسم الموقع (إنجليزي)" : "Site Name (English)"}
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={form.siteNameEn}
                  onChange={(e) => setForm({ ...form, siteNameEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-bold text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "الشعار اللفظي (عربي)" : "Tagline (Arabic)"}
                </label>
                <input
                  type="text"
                  value={form.taglineAr}
                  onChange={(e) => setForm({ ...form, taglineAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "الشعار اللفظي (إنجليزي)" : "Tagline (English)"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.taglineEn}
                  onChange={(e) => setForm({ ...form, taglineEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Images Upload Cards */}
          <div className="grid gap-6 md:grid-cols-3">
            {[
              {
                key: "logo" as const,
                url: form.logoUrl,
                titleAr: "شعار الموقع الرسمي (Logo)",
                titleEn: "Official Site Logo",
                hintAr: "يظهر في شريط التنقل، التذييل، والصفحة الرئيسية.",
                hintEn: "Displayed in header, footer, and hero.",
                onUrlChange: (v: string) => setForm({ ...form, logoUrl: v }),
              },
              {
                key: "favicon" as const,
                url: form.faviconUrl,
                titleAr: "أيقونة المتصفح (Favicon)",
                titleEn: "Browser Favicon",
                hintAr: "تظهر في تبويب المتصفح ونتائج بحث Google.",
                hintEn: "Shown in browser tabs & Google search snippets.",
                onUrlChange: (v: string) => setForm({ ...form, faviconUrl: v }),
              },
              {
                key: "ogImage" as const,
                url: form.ogImageUrl,
                titleAr: "صورة المشاركة (Open Graph)",
                titleEn: "Social Share Image (OG)",
                hintAr: "تظهر عند مشاركة رابط موقعك في واتساب وX وفيسبوك.",
                hintEn: "Shown when sharing links on WhatsApp, X, Facebook.",
                onUrlChange: (v: string) => setForm({ ...form, ogImageUrl: v }),
              },
            ].map((imgCard) => (
              <div
                key={imgCard.key}
                className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5 space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <h4 className="font-bold text-sm text-slate-950 dark:text-white">
                    {isAr ? imgCard.titleAr : imgCard.titleEn}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {isAr ? imgCard.hintAr : imgCard.hintEn}
                  </p>
                  <div className="h-28 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#070B1E] flex items-center justify-center p-2 overflow-hidden">
                    {imgCard.url ? (
                      <img src={imgCard.url} alt={imgCard.key} className="max-h-full max-w-full object-contain" />
                    ) : (
                      <span className="text-xs text-slate-400">{isAr ? "لا توجد صورة" : "No image"}</span>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="flex items-center justify-center gap-2 rounded-xl border border-purple-400/60 dark:border-cyan-400/40 bg-purple-50/70 dark:bg-cyan-500/10 px-3 py-2 text-xs font-bold text-purple-900 dark:text-cyan-300 cursor-pointer hover:bg-purple-100 dark:hover:bg-cyan-500/20">
                    <Upload className="h-3.5 w-3.5" />
                    <span>
                      {uploadingTarget === imgCard.key
                        ? isAr
                          ? "جاري الرفع..."
                          : "Uploading..."
                        : isAr
                          ? "رفع صورة جديدة"
                          : "Upload New Image"}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/x-icon"
                      className="hidden"
                      onChange={(e) => handleImageUpload(imgCard.key, e.target.files?.[0])}
                    />
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={imgCard.url}
                    onChange={(e) => imgCard.onUrlChange(e.target.value)}
                    placeholder="/brand/logo.png"
                    className="w-full rounded-lg border border-slate-300 dark:border-white/15 bg-transparent px-3 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: Core SEO, Titles, Descriptions, Keywords & Live SERP Preview */}
      {subTab === "seo" && (
        <div className="space-y-6">
          {/* Google SERP Live Preview */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B1026] p-6 space-y-3">
            <p className="text-xs font-bold text-purple-700 dark:text-cyan-400">
              {isAr ? "معاينة حية لظهور موقعك في نتائج بحث Google:" : "Live Google Search Result Preview:"}
            </p>
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-4 space-y-1">
              <div className="text-xs text-slate-600 dark:text-slate-400 font-mono" dir="ltr">
                {cleanBase}/{locale}
              </div>
              <div className="text-lg font-bold text-blue-700 dark:text-sky-400 leading-snug">
                {isAr ? form.defaultTitleAr : form.defaultTitleEn}
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed max-w-2xl">
                {isAr ? form.defaultDescriptionAr : form.defaultDescriptionEn}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5">
            <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
              {isAr ? "العناوين والأوصاف والكلمات المفتاحية" : "Meta Titles, Descriptions & Keywords"}
            </h3>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "العنوان الرئيسي (عربي)" : "Default Title (Arabic)"}
                </label>
                <input
                  type="text"
                  value={form.defaultTitleAr}
                  onChange={(e) => setForm({ ...form, defaultTitleAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "العنوان الرئيسي (إنجليزي)" : "Default Title (English)"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.defaultTitleEn}
                  onChange={(e) => setForm({ ...form, defaultTitleEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "قالب عناوين الصفحات الفرعية (عربي)" : "Page Title Template (Arabic)"}
                </label>
                <input
                  type="text"
                  value={form.titleTemplateAr}
                  onChange={(e) => setForm({ ...form, titleTemplateAr: e.target.value })}
                  placeholder="%s | MISTER SMART"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "قالب عناوين الصفحات الفرعية (إنجليزي)" : "Page Title Template (English)"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.titleTemplateEn}
                  onChange={(e) => setForm({ ...form, titleTemplateEn: e.target.value })}
                  placeholder="%s | MISTER SMART"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  <label>{isAr ? "الوصف التعريفي (عربي)" : "Meta Description (Arabic)"}</label>
                  <span className="text-slate-400">{form.defaultDescriptionAr.length}</span>
                </div>
                <textarea
                  rows={3}
                  value={form.defaultDescriptionAr}
                  onChange={(e) => setForm({ ...form, defaultDescriptionAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  <label>{isAr ? "الوصف التعريفي (إنجليزي)" : "Meta Description (English)"}</label>
                  <span className="text-slate-400">{form.defaultDescriptionEn.length}</span>
                </div>
                <textarea
                  rows={3}
                  dir="ltr"
                  value={form.defaultDescriptionEn}
                  onChange={(e) => setForm({ ...form, defaultDescriptionEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm text-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "الكلمات المفتاحية المستهدفة (عربي — مفصولة بفاصلة)" : "Target Keywords (Arabic)"}
                </label>
                <textarea
                  rows={3}
                  value={form.keywordsAr}
                  onChange={(e) => setForm({ ...form, keywordsAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "الكلمات المفتاحية المستهدفة (إنجليزي — مفصولة بفاصلة)" : "Target Keywords (English)"}
                </label>
                <textarea
                  rows={3}
                  dir="ltr"
                  value={form.keywordsEn}
                  onChange={(e) => setForm({ ...form, keywordsEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-sm text-slate-950 dark:text-white"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Business Address & Social Links (Schema.org JSON-LD) */}
      {subTab === "schema" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-5">
            <div>
              <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                {isAr ? "بيانات الشركة والعنوان الجغرافي (Schema.org JSON-LD)" : "Business Address & Structured Data"}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                {isAr
                  ? "تساعد هذه البيانات محرك بحث Google في فهم نشاطك التجاري وموقعك وعرض نتائج غنية متقدمة (Rich Results)."
                  : "Helps Google understand your business identity, location, and pricing for Rich Snippets."}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "الاسم التجاري الرسمي" : "Legal Business Name"}
                </label>
                <input
                  type="text"
                  value={form.businessLegalName}
                  onChange={(e) => setForm({ ...form, businessLegalName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "رمز الدولة (مثل SA, AE, YE)" : "Country Code (e.g. SA)"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "المدينة" : "City"}
                </label>
                <input
                  type="text"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "العنوان التفصيلي" : "Street Address"}
                </label>
                <input
                  type="text"
                  value={form.streetAddress}
                  onChange={(e) => setForm({ ...form, streetAddress: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "الرمز البريدي" : "Postal Code"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.postalCode}
                  onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2.5 text-sm text-slate-950 dark:text-white"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                {isAr ? "حسابات التواصل الاجتماعي الرسمية (تُربط في Schema.org)" : "Official Social Links (Schema.org sameAs)"}
              </h4>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { key: "twitter" as const, label: "X (Twitter)" },
                  { key: "facebook" as const, label: "Facebook" },
                  { key: "instagram" as const, label: "Instagram" },
                  { key: "linkedin" as const, label: "LinkedIn" },
                  { key: "youtube" as const, label: "YouTube" },
                ].map((s) => (
                  <div key={s.key}>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      {s.label}
                    </label>
                    <input
                      type="url"
                      dir="ltr"
                      value={form.socialLinks[s.key]}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          socialLinks: { ...form.socialLinks, [s.key]: e.target.value },
                        })
                      }
                      placeholder="https://..."
                      className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-xs font-mono text-slate-950 dark:text-white"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Google Search Console, Analytics & Sitemap */}
      {subTab === "google" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
              {isAr ? "النطاق الرسمي وخريطة الموقع" : "Official Domain & Sitemap Options"}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? "رابط الموقع الرسمي (Domain / Site URL)" : "Official Site URL"}
                </label>
                <div className="relative">
                  <Globe className="h-4 w-4 text-slate-400 absolute top-3 start-3" />
                  <input
                    type="url"
                    required
                    dir="ltr"
                    value={form.siteUrl}
                    onChange={(e) => setForm({ ...form, siteUrl: e.target.value })}
                    placeholder="https://mistersmart.com"
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent ps-9 pe-4 py-2.5 text-sm font-mono text-slate-950 dark:text-cyan-300"
                  />
                </div>
              </div>
              <div className="flex items-end">
                <label className="w-full flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-white/15 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.sitemapIncludeEnglish}
                    onChange={(e) => setForm({ ...form, sitemapIncludeEnglish: e.target.checked })}
                    className="h-4 w-4 accent-purple-600"
                  />
                  <span>
                    {isAr ? "تضمين الصفحات الإنجليزية (/en) في خريطة الموقع" : "Include English (/en) in Sitemap"}
                  </span>
                </label>
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Meta Tag */}
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
                <h3 className="text-base font-bold text-slate-950 dark:text-white">
                  {isAr ? "الطريقة 1: علامة HTML (Meta Tag)" : "Method 1: HTML Meta Tag"}
                </h3>
              </div>
              <input
                type="text"
                dir="ltr"
                value={form.verificationMetaToken}
                onChange={(e) =>
                  setForm({ ...form, verificationMetaToken: extractGoogleVerificationToken(e.target.value) })
                }
                placeholder="google-site-verification token or <meta ... />"
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-mono text-slate-950 dark:text-cyan-300"
              />
              <div className="grid gap-3 sm:grid-cols-2 pt-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {isAr ? "Google Analytics 4 (اختياري)" : "Google Analytics 4 ID"}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.googleAnalyticsId}
                    onChange={(e) => setForm({ ...form, googleAnalyticsId: e.target.value })}
                    placeholder="G-XXXXXXXXXX"
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-xs font-mono text-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {isAr ? "Bing Webmaster (اختياري)" : "Bing Verification"}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.bingVerificationToken}
                    onChange={(e) => setForm({ ...form, bingVerificationToken: e.target.value })}
                    placeholder="msvalidate.01 token"
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-xs font-mono text-slate-950 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {/* HTML File Upload */}
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Upload className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
                <h3 className="text-base font-bold text-slate-950 dark:text-white">
                  {isAr ? "الطريقة 2: رفع ملف التحقق HTML من Google" : "Method 2: Upload Google HTML File"}
                </h3>
              </div>

              <label className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-purple-400/60 dark:border-cyan-400/40 bg-purple-50/50 dark:bg-white/[0.03] px-4 py-3 text-sm font-bold text-purple-900 dark:text-cyan-300 cursor-pointer hover:bg-purple-100/60 dark:hover:bg-white/[0.06] transition-colors">
                <Upload className="h-4 w-4" />
                <span>{isAr ? "اختر ملف التحقق (.html) من جهازك" : "Choose Verification File (.html)"}</span>
                <input type="file" accept=".html,text/html" onChange={handleVerificationFileUpload} className="hidden" />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  dir="ltr"
                  value={form.verificationFileName}
                  onChange={(e) => setForm({ ...form, verificationFileName: e.target.value })}
                  placeholder="google1234567890abcdef.html"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-xs font-mono text-slate-950 dark:text-white"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={form.verificationFileContent}
                  onChange={(e) => setForm({ ...form, verificationFileContent: e.target.value })}
                  placeholder="google-site-verification: google...html"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent px-3.5 py-2 text-xs font-mono text-slate-950 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Live Sitemap, Robots, Manifest Links */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B1026] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <MapIcon className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                {isAr ? "روابط خريطة الموقع وملفات الفهرسة الجاهزة" : "Live Sitemap, Robots & Manifest Links"}
              </h3>
            </div>
            <div className="space-y-2.5 text-xs">
              {[
                { key: "sitemap", label: isAr ? "خريطة الموقع (Sitemap)" : "XML Sitemap", url: sitemapUrl, href: "/sitemap.xml" },
                { key: "robots", label: "Robots.txt", url: robotsUrl, href: "/robots.txt" },
                { key: "manifest", label: "Web Manifest", url: manifestUrl, href: "/manifest.webmanifest" },
                ...(verifyFileUrl
                  ? [{ key: "verify", label: isAr ? "رابط ملف التحقق" : "Verification File", url: verifyFileUrl, href: `/${form.verificationFileName}` }]
                  : []),
              ].map((row) => (
                <div
                  key={row.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 px-4 py-2.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white shrink-0">{row.label}:</span>
                    <span className="font-mono text-purple-700 dark:text-cyan-300 truncate" dir="ltr">
                      {row.url}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyValue(row.key, row.url)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-white/15 px-2.5 py-1 font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                    >
                      {copiedKey === row.key ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey === row.key ? (isAr ? "نُسخ" : "Copied") : isAr ? "نسخ" : "Copy"}</span>
                    </button>
                    <a
                      href={row.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-white/15 px-2.5 py-1 font-semibold text-purple-700 dark:text-cyan-400 hover:bg-slate-100 dark:hover:bg-white/10"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>{isAr ? "معاينة" : "Open"}</span>
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Save Button & Feedback */}
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={status === "saving"}
          className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-semibold px-7 py-3 text-sm shadow-md shadow-purple-500/25 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {status === "saving"
            ? isAr
              ? "جاري الحفظ..."
              : "Saving..."
            : isAr
              ? "حفظ جميع الإعدادات والسيو"
              : "Save All Settings & SEO"}
        </button>

        {status === "saved" && (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            {isAr
              ? "تم حفظ وتحديث إعدادات الموقع والسيو بنجاح."
              : "All site settings and SEO configuration saved."}
          </span>
        )}
        {(status === "error" || errorMsg) && (
          <span className="text-sm font-semibold text-red-600">{errorMsg}</span>
        )}
      </div>
    </form>
  );
}
