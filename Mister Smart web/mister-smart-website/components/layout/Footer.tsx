import Link from "next/link";
import type { Locale } from "@/lib/i18n";
import { buildWhatsappUrl } from "@/lib/contact-config";
import { getPublicSiteSettings } from "@/lib/site-settings";
import { resolveSocialSameAs } from "@/lib/seo-server";
import { BrandLogo } from "@/components/ui/BrandLogo";

interface FooterProps {
  locale: Locale;
  siteName?: string;
  logoUrl?: string;
  nav: Record<string, string>;
  footer: Record<string, string>;
}

export async function Footer({
  locale,
  siteName = "MISTER SMART",
  logoUrl = "/brand/logo.png?v=2",
  nav,
  footer,
}: FooterProps) {
  const isAr = locale === "ar";
  const otherLocale: Locale = isAr ? "en" : "ar";
  const { seo, contact } = await getPublicSiteSettings();
  const socialUrls = resolveSocialSameAs(seo);
  const officialEmail =
    contact.email && !contact.email.toLowerCase().includes("gmail.com")
      ? contact.email
      : "info@basmasoft.com";

  return (
    <footer className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 mt-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12 grid gap-8 md:grid-cols-4">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5 font-bold text-lg text-brand-navy dark:text-white">
            <BrandLogo
              src={logoUrl}
              alt={`${siteName} Logo`}
              width={56}
              height={56}
              className="h-14 w-14 object-contain shrink-0"
            />
            <span>{siteName}</span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">{footer.about}</p>
          <div className="space-y-1.5 pt-1 text-xs font-semibold">
            <div>
              <a
                href={buildWhatsappUrl(contact.whatsappNumber)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-600 dark:text-emerald-400 hover:underline"
                dir="ltr"
              >
                WhatsApp: {contact.whatsappDisplay}
              </a>
            </div>
            <div>
              <a
                href={`tel:${contact.phoneNumber}`}
                className="text-purple-700 dark:text-cyan-400 hover:underline"
                dir="ltr"
              >
                Phone: {contact.phoneDisplay}
              </a>
            </div>
            <div>
              <a
                href={`mailto:${officialEmail}`}
                className="text-sky-700 dark:text-sky-400 hover:underline"
                dir="ltr"
              >
                Email: {officialEmail}
              </a>
            </div>
            {socialUrls.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {socialUrls.map((url) => {
                  const label = url.includes("instagram.com")
                    ? "Instagram"
                    : url.includes("facebook.com")
                      ? "Facebook"
                      : url.includes("twitter.com") || url.includes("x.com")
                        ? "X"
                        : url.includes("linkedin.com")
                          ? "LinkedIn"
                          : url.includes("youtube.com")
                            ? "YouTube"
                            : "Social";
                  return (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg border border-slate-200 dark:border-white/10 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-300 hover:border-purple-400 dark:hover:border-cyan-400 hover:text-purple-700 dark:hover:text-cyan-300 transition-colors"
                    >
                      {label}
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div>
          <h3 className="font-bold text-sm text-slate-950 dark:text-white mb-3">{footer.pages}</h3>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <li><Link href={`/${locale}`} className="hover:text-brand-blue">{nav.home}</Link></li>
            <li><Link href={`/${locale}/about`} className="hover:text-brand-blue">{nav.about}</Link></li>
            <li><Link href={`/${locale}/articles`} className="hover:text-brand-blue">{isAr ? "المقالات والأدلة" : "Articles & Guides"}</Link></li>
            <li><Link href={`/${locale}/support`} className="hover:text-brand-blue">{nav.support}</Link></li>
            <li><Link href={`/${locale}/contact`} className="hover:text-brand-blue">{nav.contact}</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="font-bold text-sm text-slate-950 dark:text-white mb-3">{footer.offerings}</h3>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <li><Link href={`/${locale}/install`} className="hover:text-brand-blue">{isAr ? "التحميل والتجربة المجانية" : "Download & Free Trial"}</Link></li>
            <li><Link href={`/${locale}/products`} className="hover:text-brand-blue">{nav.products}</Link></li>
            <li><Link href={`/${locale}/services`} className="hover:text-brand-blue">{nav.services}</Link></li>
            <li><Link href={`/${locale}/marketer`} className="hover:text-brand-blue">{nav.marketer}</Link></li>
            <li><Link href={`/${locale}/account`} className="hover:text-brand-blue">{nav.account}</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="font-bold text-sm text-slate-950 dark:text-white mb-3">{footer.legal}</h3>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <li><Link href={`/${locale}/privacy`} className="hover:text-brand-blue">{footer.privacy}</Link></li>
            <li><Link href={`/${locale}/terms`} className="hover:text-brand-blue">{footer.terms}</Link></li>
            <li><Link href={`/${locale}/marketer-terms`} className="hover:text-brand-blue">{footer.marketerTerms}</Link></li>
            <li>
              <Link href={`/${otherLocale}`} className="inline-block mt-2 text-brand-blue font-medium">
                {otherLocale === "en" ? "English" : "العربية"}
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-slate-200 dark:border-slate-800 py-4 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} {footer.rights}
      </div>
    </footer>
  );
}
