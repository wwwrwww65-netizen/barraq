"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X, Sun, Moon, Globe, Home } from "lucide-react";
import { useTheme } from "@/components/ui/ThemeProvider";
import { useCurrency } from "@/components/ui/CurrencyProvider";
import { CURRENCY_LIST, type CurrencyCode } from "@/lib/currency";
import type { Locale } from "@/lib/i18n";
import { BrandLogo } from "@/components/ui/BrandLogo";

interface NavbarProps {
  locale: Locale;
  siteName?: string;
  logoUrl?: string;
  nav: {
    home: string;
    about: string;
    products: string;
    services: string;
    support: string;
    contact: string;
    login: string;
    marketer: string;
  };
}

export function Navbar({
  locale,
  siteName = "MISTER SMART",
  logoUrl = "/brand/logo.png?v=2",
  nav,
}: NavbarProps) {
  const [open, setOpen] = useState(false);
  const [userRole, setUserRole] = useState<string | null>(null);
  const { theme, toggleTheme } = useTheme();
  const { currency, setCurrency } = useCurrency();
  const pathname = usePathname();
  const isAuthArea =
    pathname?.includes("/account") ||
    pathname?.includes("/marketer") ||
    pathname?.includes("/admin") ||
    pathname?.includes("/login");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/account/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) setUserRole(d?.user?.role || null);
      })
      .catch(() => {
        if (!cancelled) setUserRole(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthArea]);

  const isMarketerLoggedIn = userRole === "MARKETER";
  const marketerBtnLabel = isMarketerLoggedIn
    ? locale === "ar"
      ? "لوحة المسوق"
      : "Marketer Panel"
    : nav.marketer;
  const otherLocale: Locale = locale === "ar" ? "en" : "ar";
  const switchedPath = pathname?.replace(/^\/(ar|en)/, `/${otherLocale}`) || `/${otherLocale}`;
  const isAdminPage = pathname?.includes("/admin") ?? false;
  const isMarketerPage = pathname?.includes("/marketer") ?? false;

  const marketerLinks = [
    { href: `/${locale}/marketer?tab=overview`, label: locale === "ar" ? "الرئيسية والشرائح" : "Overview & Tiers" },
    { href: `/${locale}/marketer?tab=team`, label: locale === "ar" ? "فريقي من المسوقين" : "My Marketer Team" },
    { href: `/${locale}/marketer?tab=visits`, label: locale === "ar" ? "عدد الزيارات" : "Total Visits" },
    { href: `/${locale}/marketer?tab=attributions`, label: locale === "ar" ? "الإحالات المسجلة" : "Attributions" },
    { href: `/${locale}/marketer?tab=conversions`, label: locale === "ar" ? "التحويلات المؤكدة" : "Verified Conversions" },
    { href: `/${locale}/marketer?tab=commissions`, label: locale === "ar" ? "العمولات المسجلة" : "Commissions" },
    { href: `/${locale}/marketer?tab=withdrawals`, label: locale === "ar" ? "سحب الأرباح" : "Withdrawals" },
  ];

  const links = [
    { href: `/${locale}`, label: nav.home },
    { href: `/${locale}/about`, label: nav.about },
    { href: `/${locale}/products`, label: nav.products },
    { href: `/${locale}/services`, label: nav.services },
    { href: `/${locale}/articles`, label: locale === "ar" ? "المقالات" : "Articles" },
    { href: `/${locale}/support`, label: nav.support },
    { href: `/${locale}/contact`, label: nav.contact },
  ];

  return (
    <>
    <header className="sticky top-0 z-50 border-b border-slate-200/80 dark:border-white/10 bg-white/85 dark:bg-[#070B1E]/85 backdrop-blur-xl">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between gap-4">
        <Link href={`/${locale}`} className="flex items-center gap-2.5 font-extrabold text-lg sm:text-xl tracking-tight">
          <BrandLogo
            src={logoUrl}
            alt={`${siteName} Logo`}
            width={56}
            height={56}
            priority={true}
            className="h-12 w-12 sm:h-14 sm:w-14 object-contain shrink-0"
          />
          <span className="text-brand-gradient">{siteName}</span>
        </Link>

        <nav className="hidden lg:flex items-center gap-1.5 text-xs font-bold shrink-0">
          {isAdminPage ? (
            <Link
              href={`/${locale}`}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 border border-purple-400/60 dark:border-cyan-400/50 bg-purple-50/90 dark:bg-cyan-500/15 text-purple-900 dark:text-cyan-300 hover:bg-purple-100 dark:hover:bg-cyan-500/25 shadow-sm transition-all"
            >
              <Home className="h-4 w-4" />
              <span>{locale === "ar" ? "الانتقال لموقعي الإلكتروني" : "Go to My Website"}</span>
            </Link>
          ) : isMarketerPage ? (
            <Link
              href={`/${locale}`}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 border border-purple-400/60 dark:border-cyan-400/50 bg-purple-50/90 dark:bg-cyan-500/15 text-purple-900 dark:text-cyan-300 hover:bg-purple-100 dark:hover:bg-cyan-500/25 shadow-sm transition-all"
            >
              <Home className="h-4 w-4" />
              <span>{locale === "ar" ? "العودة إلى الصفحة الرئيسية" : "Back to Home"}</span>
            </Link>
          ) : (
            links.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={true}
                  className={`whitespace-nowrap rounded-xl px-3 py-2 border active:scale-[0.97] transition-all duration-150 ${
                    isActive
                      ? "border-purple-500/60 dark:border-cyan-400/60 bg-purple-100/90 dark:bg-cyan-500/15 text-purple-900 dark:text-cyan-300 shadow-sm shadow-purple-500/15 dark:shadow-cyan-500/20"
                      : "border-slate-200/90 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] text-slate-900 dark:text-slate-100 hover:bg-purple-100/90 dark:hover:bg-cyan-500/15 hover:border-purple-400 dark:hover:border-cyan-400/60 hover:text-purple-900 dark:hover:text-cyan-300 hover:shadow-md hover:shadow-purple-500/20 dark:hover:shadow-cyan-400/25"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })
          )}
        </nav>

        <div className="hidden lg:flex items-center gap-2 shrink-0">
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
            aria-label="Select currency"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2.5 py-1.5 text-xs font-bold cursor-pointer"
          >
            {CURRENCY_LIST.map((c) => (
              <option key={c.code} value={c.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                {c.code}
              </option>
            ))}
          </select>
          <Link
            href={switchedPath}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-2.5 py-1.5 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Switch language"
          >
            <Globe className="h-4 w-4" />
            {otherLocale.toUpperCase()}
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-lg border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Toggle theme"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          {userRole !== "MARKETER" && userRole !== "CUSTOMER" && (
            <Link
              href={`/${locale}/login`}
              prefetch={true}
              className="whitespace-nowrap rounded-lg px-3 py-2 text-xs font-bold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.97] transition-transform"
            >
              {nav.login}
            </Link>
          )}
          {!isAdminPage && (
            <Link
              href={`/${locale}/marketer`}
              prefetch={true}
              className="whitespace-nowrap rounded-xl btn-brand-gradient text-white px-3.5 py-2 text-xs font-bold shadow-md shadow-purple-500/25 active:scale-[0.97] transition-all"
            >
              {marketerBtnLabel}
            </Link>
          )}
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="lg:hidden rounded-lg p-2 border border-slate-200 dark:border-slate-700"
          aria-label="Toggle menu"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
    </header>

      {open && (
        <div className="lg:hidden fixed inset-x-0 top-20 bottom-0 z-50 overflow-y-auto border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#070B1E] px-5 py-5 space-y-5 shadow-2xl">
          <div className="space-y-1.5">
            {isAdminPage ? (
              <Link
                href={`/${locale}`}
                onClick={() => setOpen(false)}
                className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold text-purple-900 dark:text-cyan-300 bg-purple-50 dark:bg-cyan-500/15 border border-purple-300 dark:border-cyan-400/40"
              >
                <Home className="h-4 w-4" />
                <span>{locale === "ar" ? "الانتقال لموقعي الإلكتروني" : "Go to My Website"}</span>
              </Link>
            ) : isMarketerPage ? (
              <Link
                href={`/${locale}`}
                onClick={() => setOpen(false)}
                className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold text-purple-900 dark:text-cyan-300 bg-purple-50 dark:bg-cyan-500/15 border border-purple-300 dark:border-cyan-400/40"
              >
                <Home className="h-4 w-4" />
                <span>{locale === "ar" ? "العودة إلى الصفحة الرئيسية" : "Back to Home"}</span>
              </Link>
            ) : (
              <>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-2">
                  {locale === "ar" ? "صفحات الموقع" : "Website Pages"}
                </p>
                {links.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={true}
                    onClick={() => setOpen(false)}
                    className="block rounded-xl px-3 py-2.5 text-sm font-bold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
                  >
                    {item.label}
                  </Link>
                ))}
              </>
            )}
          </div>

          {isMarketerPage && (
            <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-white/10">
              <p className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-cyan-400 px-2">
                {locale === "ar" ? "لوحة المسوق" : "Marketer Panel"}
              </p>
              {marketerLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="block rounded-xl px-3 py-2.5 text-sm font-bold text-slate-900 dark:text-slate-100 hover:bg-purple-50 dark:hover:bg-white/10"
                >
                  {item.label}
                </Link>
              ))}
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 dark:border-white/10 flex flex-wrap gap-2">
            {userRole !== "MARKETER" && userRole !== "CUSTOMER" && (
              <Link
                href={`/${locale}/login`}
                onClick={() => setOpen(false)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm"
              >
                {nav.login}
              </Link>
            )}
            {!isAdminPage && (
              <Link
                href={`/${locale}/marketer`}
                onClick={() => setOpen(false)}
                className="rounded-lg btn-brand-gradient text-white px-3 py-2 text-sm font-bold"
              >
                {marketerBtnLabel}
              </Link>
            )}
            <Link href={switchedPath} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm">
              {otherLocale.toUpperCase()}
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm"
            >
              {theme === "dark" ? "Light" : "Dark"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
