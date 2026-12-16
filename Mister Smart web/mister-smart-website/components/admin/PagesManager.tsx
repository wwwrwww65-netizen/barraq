"use client";

import { useEffect, useState } from "react";
import {
  Globe,
  Plus,
  Save,
  X,
  ExternalLink,
  Copy,
  Archive,
  Trash2,
  Pencil,
  Search,
} from "lucide-react";
import {
  DEFAULT_SITE_PAGES,
  type PageStatus,
  type SitePageItem,
} from "@/lib/site-pages-config";

export function PagesManager({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const [pages, setPages] = useState<SitePageItem[]>(DEFAULT_SITE_PAGES);
  const [filter, setFilter] = useState<"ALL" | PageStatus>("ALL");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<SitePageItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    fetch("/api/admin/pages")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d?.pages)) setPages(d.pages);
      })
      .catch(() => {});
  }, []);

  async function persist(nextPages: SitePageItem[]) {
    setBusy(true);
    setSavedNotice(false);
    try {
      const res = await fetch("/api/admin/pages", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pages: nextPages }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.pages)) setPages(data.pages);
        setSavedNotice(true);
      }
    } finally {
      setBusy(false);
    }
  }

  function openNewPage() {
    setEditing({
      id: `custom-${Date.now()}`,
      slug: "",
      titleAr: "",
      titleEn: "",
      status: "PUBLISHED",
      isSystem: false,
      seoTitleAr: "",
      seoTitleEn: "",
      seoDescriptionAr: "",
      seoDescriptionEn: "",
      contentAr: "",
      contentEn: "",
      updatedAt: new Date().toISOString(),
    });
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const exists = pages.some((p) => p.id === editing.id);
    const next = exists
      ? pages.map((p) => (p.id === editing.id ? editing : p))
      : [...pages, editing];
    await persist(next);
    setEditing(null);
  }

  async function handleToggleArchive(page: SitePageItem) {
    const nextStatus: PageStatus = page.status === "ARCHIVED" ? "PUBLISHED" : "ARCHIVED";
    const next = pages.map((p) => (p.id === page.id ? { ...p, status: nextStatus } : p));
    await persist(next);
  }

  async function handleDelete(page: SitePageItem) {
    if (page.isSystem) return;
    if (!confirm(isAr ? "هل تريد حذف هذه الصفحة؟" : "Delete this page?")) return;
    const next = pages.filter((p) => p.id !== page.id);
    await persist(next);
  }

  const filtered = pages.filter((p) => {
    if (filter !== "ALL" && p.status !== filter) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      p.titleAr.toLowerCase().includes(q) ||
      p.titleEn.toLowerCase().includes(q) ||
      p.slug.toLowerCase().includes(q)
    );
  });

  const inputCls =
    "w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0B1026] px-3 py-2.5 text-sm text-slate-900 dark:text-white";

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Globe className="h-5 w-5 text-purple-700 dark:text-cyan-400" />
          <div>
            <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
              {isAr ? "إدارة الصفحات والروابط (SKU / Slugs)" : "Pages & Slugs Manager"}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              {isAr
                ? "استعرض جميع صفحات الموقع، عدّل أسماءها، الاسم اللطيف (SKU)، الحالة (منشور / مسودة / مؤرشف)، وبيانات SEO."
                : "Manage all site pages, titles, URL slugs (SKU), status, and SEO metadata."}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openNewPage}
          className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white px-4 py-2.5 text-sm font-bold"
        >
          <Plus className="h-4 w-4" />
          {isAr ? "صفحة جديدة" : "New Page"}
        </button>
      </header>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-4">
        <div className="flex flex-wrap items-center gap-2">
          {(["ALL", "PUBLISHED", "DRAFT", "ARCHIVED"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                filter === st
                  ? "bg-purple-700 text-white"
                  : "bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300"
              }`}
            >
              {st === "ALL"
                ? isAr
                  ? "الكل"
                  : "All"
                : st === "PUBLISHED"
                  ? isAr
                    ? "منشور"
                    : "Published"
                  : st === "DRAFT"
                    ? isAr
                      ? "مسودة"
                      : "Draft"
                    : isAr
                      ? "مؤرشف"
                      : "Archived"}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="h-4 w-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isAr ? "بحث بالاسم أو SKU..." : "Search by title or slug..."}
            className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-transparent ps-9 pe-3 py-2 text-xs text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {savedNotice && (
        <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
          {isAr ? "تم حفظ التغييرات بنجاح." : "Changes saved successfully."}
        </p>
      )}

      {/* Editor Modal / Panel */}
      {editing && (
        <form
          onSubmit={handleSaveEdit}
          className="rounded-2xl border border-purple-300 dark:border-cyan-500/30 bg-white dark:bg-[#0B1026] p-5 space-y-4 shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
            <h3 className="font-extrabold text-slate-950 dark:text-white">
              {isAr ? "تحرير بيانات الصفحة" : "Edit Page"}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="grid gap-1 text-xs font-bold text-slate-700 dark:text-slate-200">
              {isAr ? "اسم الصفحة (عربي)" : "Page Title (Arabic)"}
              <input
                required
                className={inputCls}
                value={editing.titleAr}
                onChange={(e) => setEditing({ ...editing, titleAr: e.target.value })}
              />
            </label>
            <label className="grid gap-1 text-xs font-bold text-slate-700 dark:text-slate-200">
              {isAr ? "اسم الصفحة (إنجليزي)" : "Page Title (English)"}
              <input
                required
                className={inputCls}
                value={editing.titleEn}
                onChange={(e) => setEditing({ ...editing, titleEn: e.target.value })}
              />
            </label>
            <label className="grid gap-1 text-xs font-bold text-slate-700 dark:text-slate-200">
              {isAr ? "الاسم اللطيف / SKU (Slug)" : "URL Slug / SKU"}
              <input
                dir="ltr"
                className={inputCls}
                value={editing.slug}
                onChange={(e) => setEditing({ ...editing, slug: e.target.value })}
                placeholder="privacy"
              />
            </label>
            <label className="grid gap-1 text-xs font-bold text-slate-700 dark:text-slate-200">
              {isAr ? "الحالة" : "Status"}
              <select
                className={inputCls}
                value={editing.status}
                onChange={(e) => setEditing({ ...editing, status: e.target.value as PageStatus })}
              >
                <option value="PUBLISHED">{isAr ? "منشور" : "Published"}</option>
                <option value="DRAFT">{isAr ? "مسودة" : "Draft"}</option>
                <option value="ARCHIVED">{isAr ? "مؤرشف" : "Archived"}</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs font-bold text-slate-700 dark:text-slate-200">
              {isAr ? "عنوان SEO (عربي)" : "SEO Title (Arabic)"}
              <input
                className={inputCls}
                value={editing.seoTitleAr}
                onChange={(e) => setEditing({ ...editing, seoTitleAr: e.target.value })}
              />
            </label>
            <label className="grid gap-1 text-xs font-bold text-slate-700 dark:text-slate-200">
              {isAr ? "وصف SEO (عربي)" : "SEO Description (Arabic)"}
              <input
                className={inputCls}
                value={editing.seoDescriptionAr}
                onChange={(e) => setEditing({ ...editing, seoDescriptionAr: e.target.value })}
              />
            </label>
            <label className="grid gap-1 text-xs font-bold text-slate-700 dark:text-slate-200 md:col-span-2">
              {isAr ? "محتوى الصفحة (عربي)" : "Page Content (Arabic)"}
              <textarea
                dir="rtl"
                rows={7}
                className={inputCls}
                value={editing.contentAr ?? ""}
                onChange={(e) => setEditing({ ...editing, contentAr: e.target.value })}
                placeholder={isAr ? "اكتب محتوى الصفحة بالعربية..." : "Write Arabic page content..."}
              />
            </label>
            <label className="grid gap-1 text-xs font-bold text-slate-700 dark:text-slate-200 md:col-span-2">
              {isAr ? "محتوى الصفحة (إنجليزي)" : "Page Content (English)"}
              <textarea
                dir="ltr"
                rows={7}
                className={inputCls}
                value={editing.contentEn ?? ""}
                onChange={(e) => setEditing({ ...editing, contentEn: e.target.value })}
                placeholder="Write English page content..."
              />
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-purple-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {isAr ? "حفظ" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2.5 text-sm font-bold"
            >
              {isAr ? "إلغاء" : "Cancel"}
            </button>
          </div>
        </form>
      )}

      {/* Pages Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026]">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400">
              <th className="p-4 text-start">{isAr ? "الصفحة" : "Page"}</th>
              <th className="p-4 text-start">{isAr ? "الاسم اللطيف (SKU)" : "Slug (SKU)"}</th>
              <th className="p-4 text-start">{isAr ? "الرابط" : "URL"}</th>
              <th className="p-4 text-start">{isAr ? "الحالة" : "Status"}</th>
              <th className="p-4 text-end">{isAr ? "إجراءات" : "Actions"}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((page) => {
              const url = page.slug ? `/${locale}/${page.slug}` : `/${locale}`;
              return (
                <tr
                  key={page.id}
                  className="border-b border-slate-100 dark:border-white/5 hover:bg-slate-50/70 dark:hover:bg-white/[0.02]"
                >
                  <td className="p-4 font-bold text-slate-950 dark:text-white">
                    {isAr ? page.titleAr : page.titleEn}
                  </td>
                  <td className="p-4 font-mono text-xs text-purple-700 dark:text-cyan-300" dir="ltr">
                    {page.slug || "/"}
                  </td>
                  <td className="p-4 font-mono text-xs text-slate-600 dark:text-slate-300" dir="ltr">
                    {url}
                  </td>
                  <td className="p-4">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        page.status === "PUBLISHED"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : page.status === "DRAFT"
                            ? "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                            : "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-300"
                      }`}
                    >
                      {page.status === "PUBLISHED"
                        ? isAr
                          ? "منشور"
                          : "Published"
                        : page.status === "DRAFT"
                          ? isAr
                            ? "مسودة"
                            : "Draft"
                          : isAr
                            ? "مؤرشف"
                            : "Archived"}
                    </span>
                  </td>
                  <td className="p-4">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(window.location.origin + url)}
                        title={isAr ? "نسخ الرابط" : "Copy URL"}
                        className="rounded-lg border border-slate-200 dark:border-white/15 p-1.5 text-slate-600 dark:text-slate-300"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        title={isAr ? "فتح الصفحة" : "Open Page"}
                        className="rounded-lg border border-slate-200 dark:border-white/15 p-1.5 text-slate-600 dark:text-slate-300"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => setEditing(page)}
                        title={isAr ? "تعديل" : "Edit"}
                        className="rounded-lg border border-slate-200 dark:border-white/15 p-1.5 text-slate-600 dark:text-slate-300"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleArchive(page)}
                        title={page.status === "ARCHIVED" ? (isAr ? "استعادة" : "Restore") : isAr ? "أرشفة" : "Archive"}
                        className="rounded-lg border border-slate-200 dark:border-white/15 p-1.5 text-amber-600"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                      {!page.isSystem && (
                        <button
                          type="button"
                          onClick={() => handleDelete(page)}
                          title={isAr ? "حذف" : "Delete"}
                          className="rounded-lg border border-red-200 dark:border-red-500/20 p-1.5 text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
