"use client";

import { useEffect, useState } from "react";
import { FileText, Plus, Save, X, ExternalLink, Copy, Trash2 } from "lucide-react";

type Article = {
  id: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  excerptAr: string;
  excerptEn: string;
  contentAr: string;
  contentEn: string;
  seoTitleAr: string | null;
  seoTitleEn: string | null;
  seoDescriptionAr: string | null;
  seoDescriptionEn: string | null;
  isPublished: boolean;
  updatedAt: string;
};
type Draft = Omit<Article, "id" | "updatedAt">;
const blank: Draft = {
  slug: "",
  titleAr: "",
  titleEn: "",
  excerptAr: "",
  excerptEn: "",
  contentAr: "",
  contentEn: "",
  seoTitleAr: "",
  seoTitleEn: "",
  seoDescriptionAr: "",
  seoDescriptionEn: "",
  isPublished: true,
};

export function ArticlesManager({ locale }: { locale: "ar" | "en" }) {
  const ar = locale === "ar";
  const [articles, setArticles] = useState<Article[]>([]);
  const [draft, setDraft] = useState<Draft>(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const response = await fetch("/api/admin/articles");
    if (response.ok) setArticles((await response.json()).articles);
  }

  useEffect(() => {
    void load();
  }, []);

  function edit(article?: Article) {
    setFormOpen(true);
    setEditing(article?.id ?? null);
    setDraft(
      article
        ? {
            slug: article.slug,
            titleAr: article.titleAr,
            titleEn: article.titleEn,
            excerptAr: article.excerptAr,
            excerptEn: article.excerptEn,
            contentAr: article.contentAr,
            contentEn: article.contentEn,
            seoTitleAr: article.seoTitleAr ?? "",
            seoTitleEn: article.seoTitleEn ?? "",
            seoDescriptionAr: article.seoDescriptionAr ?? "",
            seoDescriptionEn: article.seoDescriptionEn ?? "",
            isPublished: article.isPublished,
          }
        : blank
    );
    setError("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/articles", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, id: editing }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || (ar ? "تعذر حفظ المقال" : "Could not save article"));
        return;
      }
      setEditing(null);
      setFormOpen(false);
      setDraft(blank);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm(ar ? "هل أنت متأكد من حذف هذا المقال؟" : "Delete this article?")) return;
    await fetch(`/api/admin/articles?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await load();
  }

  const input =
    "w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0B1026] px-3 py-2.5 text-sm text-slate-900 dark:text-white";
  const label = "grid gap-1.5 text-sm font-bold text-slate-800 dark:text-slate-200";
  const cleanSlug = draft.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  const previewPath = `/${locale}/articles/${cleanSlug || "your-slug"}`;

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
            {ar ? "مقالات الموقع" : "Website articles"}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {ar
              ? "اكتب مقالات مفيدة، حدد الاسم اللطيف (SKU / Slug) للرابط، ثم انشرها."
              : "Write useful articles, set the URL slug (SKU), then publish."}
          </p>
        </div>
        <button
          onClick={() => edit()}
          className="inline-flex items-center gap-2 rounded-xl bg-purple-700 px-4 py-2.5 text-sm font-bold text-white"
        >
          <Plus className="h-4 w-4" />
          {ar ? "مقال جديد" : "New article"}
        </button>
      </header>

      {formOpen ? (
        <form
          onSubmit={save}
          className="space-y-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-5"
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-1.5">
              <label className={label}>
                {ar ? "الاسم اللطيف / SKU (Slug بالإنجليزية)" : "URL Slug / SKU (English)"}
                <input
                  required
                  dir="ltr"
                  className={input}
                  value={draft.slug}
                  onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                  placeholder="attract-marketers"
                />
              </label>
              <p className="text-xs font-mono text-purple-700 dark:text-cyan-300" dir="ltr">
                {ar ? "رابط المقال: " : "Article URL: "}
                {previewPath}
              </p>
            </div>
            <label className={label}>
              {ar ? "عنوان المقال بالعربية" : "Title (Arabic)"}
              <input
                required
                className={input}
                value={draft.titleAr}
                onChange={(e) => setDraft({ ...draft, titleAr: e.target.value })}
              />
            </label>
            <label className={label}>
              {ar ? "عنوان المقال بالإنجليزية" : "Title (English)"}
              <input
                required
                className={input}
                value={draft.titleEn}
                onChange={(e) => setDraft({ ...draft, titleEn: e.target.value })}
              />
            </label>
            <label className={label}>
              {ar ? "ملخص بالعربية" : "Excerpt (Arabic)"}
              <textarea
                required
                rows={2}
                className={input}
                value={draft.excerptAr}
                onChange={(e) => setDraft({ ...draft, excerptAr: e.target.value })}
              />
            </label>
            <label className={label}>
              Summary in English
              <textarea
                required
                rows={2}
                className={input}
                value={draft.excerptEn}
                onChange={(e) => setDraft({ ...draft, excerptEn: e.target.value })}
              />
            </label>
            <label className={label}>
              {ar ? "محتوى المقال بالعربية" : "Content (Arabic)"}
              <textarea
                required
                rows={9}
                className={input}
                value={draft.contentAr}
                onChange={(e) => setDraft({ ...draft, contentAr: e.target.value })}
              />
            </label>
            <label className={label}>
              Article content in English
              <textarea
                required
                rows={9}
                className={input}
                value={draft.contentEn}
                onChange={(e) => setDraft({ ...draft, contentEn: e.target.value })}
              />
            </label>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-white/5 p-4">
            <h3 className="mb-3 font-extrabold">SEO</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <label className={label}>
                {ar ? "عنوان البحث بالعربية" : "SEO Title (Arabic)"}
                <input
                  className={input}
                  maxLength={200}
                  value={draft.seoTitleAr ?? ""}
                  onChange={(e) => setDraft({ ...draft, seoTitleAr: e.target.value })}
                />
              </label>
              <label className={label}>
                Search title in English
                <input
                  className={input}
                  maxLength={200}
                  value={draft.seoTitleEn ?? ""}
                  onChange={(e) => setDraft({ ...draft, seoTitleEn: e.target.value })}
                />
              </label>
              <label className={label}>
                {ar ? "وصف البحث بالعربية" : "SEO Description (Arabic)"}
                <input
                  className={input}
                  maxLength={320}
                  value={draft.seoDescriptionAr ?? ""}
                  onChange={(e) => setDraft({ ...draft, seoDescriptionAr: e.target.value })}
                />
              </label>
              <label className={label}>
                Search description in English
                <input
                  className={input}
                  maxLength={320}
                  value={draft.seoDescriptionEn ?? ""}
                  onChange={(e) => setDraft({ ...draft, seoDescriptionEn: e.target.value })}
                />
              </label>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={draft.isPublished}
              onChange={(e) => setDraft({ ...draft, isPublished: e.target.checked })}
            />
            {ar ? "نشر المقال وإتاحته للزوار ومحركات البحث" : "Publish article for visitors and search engines"}
          </label>
          {error && (
            <p role="alert" className="text-sm font-bold text-red-600">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-purple-700 px-4 py-2.5 font-bold text-white disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {ar ? "حفظ" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setFormOpen(false);
                setDraft(blank);
              }}
              className="inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 font-bold"
            >
              <X className="h-4 w-4" />
              {ar ? "إلغاء" : "Cancel"}
            </button>
          </div>
        </form>
      ) : null}

      <div className="space-y-2">
        {articles.map((article) => {
          const articleUrl = `/${locale}/articles/${article.slug}`;
          return (
            <div
              key={article.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-4"
            >
              <div className="flex items-start gap-3">
                <FileText className="mt-1 h-5 w-5 text-purple-600 shrink-0" />
                <div>
                  <p className="font-extrabold text-slate-950 dark:text-white">{article.titleAr}</p>
                  <p className="text-xs font-mono text-slate-600 dark:text-slate-300 mt-0.5" dir="ltr">
                    {articleUrl} ·{" "}
                    <span className={article.isPublished ? "text-emerald-600 font-bold" : "text-amber-600 font-bold"}>
                      {article.isPublished ? (ar ? "منشور" : "Published") : ar ? "مسودة" : "Draft"}
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(window.location.origin + articleUrl)}
                  title={ar ? "نسخ الرابط" : "Copy URL"}
                  className="rounded-lg border border-slate-200 dark:border-white/15 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5"
                >
                  <Copy className="h-4 w-4" />
                </button>
                <a
                  href={articleUrl}
                  target="_blank"
                  rel="noreferrer"
                  title={ar ? "فتح المقال" : "Open Article"}
                  className="rounded-lg border border-slate-200 dark:border-white/15 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
                <button
                  onClick={() => edit(article)}
                  className="rounded-lg border border-slate-200 dark:border-white/15 px-3 py-2 text-sm font-bold"
                >
                  {ar ? "تعديل" : "Edit"}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(article.id)}
                  title={ar ? "حذف" : "Delete"}
                  className="rounded-lg border border-red-200 dark:border-red-500/20 p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
        {articles.length === 0 && (
          <p className="rounded-xl border p-5 text-sm text-slate-600">{ar ? "لا توجد مقالات بعد." : "No articles yet."}</p>
        )}
      </div>
    </section>
  );
}
