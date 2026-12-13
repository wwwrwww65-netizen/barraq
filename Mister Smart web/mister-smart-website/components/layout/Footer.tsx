import Link from "next/link";
import type { Locale } from "@/lib/i18n";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_CONTACT_INFO, buildWhatsappUrl, type SiteContactInfo } from "@/lib/contact-config";

interface FooterProps {
  locale: Locale;
  siteName?: string;
  logoUrl?: string;
  nav: Record<string, string>;
  footer: Record<string, string>;
}

async function getFooterContact(): Promise<SiteContactInfo> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: "site_contact_info" } });
    if (row) return { ...DEFAULT_CONTACT_INFO, ...JSON.parse(row.value) };
  } catch {
    // fallback
  }
  return DEFAULT_CONTACT_INFO;
}

export async function Footer({
  locale,
  siteName = "MISTER SMART",
  logoUrl = "/brand/logo.png?v=2",
  nav,
  footer,
}: FooterProps) {
  const otherLocale: Locale = locale === "ar" ? "en" : "ar";
  const contact = await getFooterContact();

  return (
    <footer className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 mt-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12 grid gap-8 md:grid-cols-4">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5 font-bold text-lg text-brand-navy dark:text-white">
            <img
              src={logoUrl}
              alt={`${siteName} Logo`}
              width={96}
              height={96}
              className="h-24 w-24 object-contain shrink-0"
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
            {contact.email && (
              <div>
                <a
                  href={`mailto:${contact.email}`}
                  className="text-sky-700 dark:text-sky-400 hover:underline"
                  dir="ltr"
                >
                  Email: {contact.email}
                </a>
              </div>
            )}
          </div>
        </div>

        <div>
          <h3 className="font-bold text-sm text-slate-950 dark:text-white mb-3">{footer.pages}</h3>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <li><Link href={`/${locale}`} className="hover:text-brand-blue">{nav.home}</Link></li>
            <li><Link href={`/${locale}/about`} className="hover:text-brand-blue">{nav.about}</Link></li>
            <li><Link href={`/${locale}/support`} className="hover:text-brand-blue">{nav.support}</Link></li>
            <li><Link href={`/${locale}/contact`} className="hover:text-brand-blue">{nav.contact}</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="font-bold text-sm text-slate-950 dark:text-white mb-3">{footer.offerings}</h3>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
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
