import Link from "next/link";

export default function RootNotFound() {
  return (
    <html lang="ar" dir="rtl">
      <body className="min-h-screen flex items-center justify-center bg-[#070B1E] text-white px-4">
        <div className="max-w-lg text-center space-y-5">
          <p className="text-xs font-extrabold tracking-widest uppercase text-cyan-400">
            404 — Page Not Found
          </p>
          <h1 className="text-3xl font-extrabold">الصفحة المطلوبة غير موجودة</h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            الرابط الذي تحاول الوصول إليه غير موجود. يمكنك الانتقال مباشرة إلى الصفحة الرئيسية
            لنظام مستر سمارت (MISTER SMART POS &amp; ERP).
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              href="/ar"
              className="rounded-xl btn-brand-gradient px-6 py-3 text-sm font-bold text-white"
            >
              الصفحة الرئيسية (العربية)
            </Link>
            <Link
              href="/en"
              className="rounded-xl border border-white/20 px-5 py-3 text-sm font-bold text-white hover:bg-white/10"
            >
              English Home
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
