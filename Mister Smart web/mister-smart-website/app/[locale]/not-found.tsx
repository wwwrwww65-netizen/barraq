import Link from "next/link";

export default function LocaleNotFound() {
  return (
    <section className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-24 text-center space-y-6">
      <div className="inline-flex items-center justify-center rounded-2xl border border-purple-300/60 dark:border-cyan-400/30 bg-purple-50 dark:bg-cyan-500/10 px-4 py-1.5 text-xs font-extrabold text-purple-800 dark:text-cyan-300">
        404 — Page Not Found
      </div>
      <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950 dark:text-white">
        الصفحة المطلوبة غير موجودة
      </h1>
      <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-xl mx-auto leading-relaxed">
        يبدو أن الرابط الذي تحاول الوصول إليه غير صحيح أو تم نقله. يمكنك العودة إلى الصفحة الرئيسية
        لنظام مستر سمارت (MISTER SMART POS &amp; ERP) أو استعراض المميزات والتجربة المجانية.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <Link
          href="/ar"
          className="inline-flex items-center justify-center rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm shadow-md shadow-purple-500/25"
        >
          العودة للرئيسية
        </Link>
        <Link
          href="/ar/products"
          className="inline-flex items-center justify-center rounded-xl border border-slate-300 dark:border-white/15 px-5 py-3 text-sm font-bold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10"
        >
          النظام والمميزات
        </Link>
        <Link
          href="/ar/install"
          className="inline-flex items-center justify-center rounded-xl border border-slate-300 dark:border-white/15 px-5 py-3 text-sm font-bold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10"
        >
          التجربة المجانية 7 أيام
        </Link>
        <Link
          href="/en"
          className="inline-flex items-center justify-center rounded-xl border border-slate-300 dark:border-white/15 px-5 py-3 text-sm font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
        >
          English Home
        </Link>
      </div>
    </section>
  );
}
