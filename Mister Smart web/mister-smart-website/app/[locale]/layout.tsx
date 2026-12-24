import type { Metadata } from "next";
import Script from "next/script";
import { notFound } from "next/navigation";
import { SUPPORTED_LOCALES, getDirection, getMessages, isValidLocale } from "@/lib/i18n";
import { getSeoConfig, resolveFaviconUrl, resolveOgImage, resolveTitleTemplate } from "@/lib/seo-server";
import { ThemeProvider } from "@/components/ui/ThemeProvider";
import { CurrencyProvider } from "@/components/ui/CurrencyProvider";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { ConditionalFooter } from "@/components/layout/ConditionalFooter";
import { InteractiveHeroBg } from "@/components/ui/InteractiveHeroBg";
import { NavigationProgress } from "@/components/ui/NavigationProgress";
import { AnalyticsTracker } from "@/components/analytics/AnalyticsTracker";
import { StructuredData } from "@/components/seo/StructuredData";

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const safeLocale: "ar" | "en" = locale === "en" ? "en" : "ar";
  const isAr = safeLocale === "ar";
  const seo = await getSeoConfig();
  const baseUrl = seo.siteUrl.replace(/\/$/, "");

  let metadataBase: URL | undefined;
  try {
    metadataBase = new URL(baseUrl);
  } catch {
    metadataBase = new URL("https://mr-smart.basmasoft.com");
  }

  const defaultTitle = isAr ? seo.defaultTitleAr : seo.defaultTitleEn;
  const template = resolveTitleTemplate(seo, safeLocale);
  const description = isAr ? seo.defaultDescriptionAr : seo.defaultDescriptionEn;
  const siteName = isAr ? seo.siteNameAr : seo.siteNameEn;
  const keywordsRaw = isAr ? seo.keywordsAr : seo.keywordsEn;
  const keywords = keywordsRaw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  const ogImage = resolveOgImage(seo, safeLocale);
  const favicon = resolveFaviconUrl(seo);

  return {
    metadataBase,
    title: {
      default: defaultTitle,
      template: template.includes("%s") ? template : `%s | ${siteName}`,
    },
    description,
    keywords,
    applicationName: siteName,
    authors: [{ name: seo.businessLegalName || siteName }],
    creator: seo.businessLegalName || siteName,
    publisher: seo.businessLegalName || siteName,
    icons: {
      icon: [
        { url: favicon, sizes: "32x32", type: "image/png" },
        { url: "/api/public/icon?size=192", sizes: "192x192", type: "image/png" },
      ],
      shortcut: "/favicon.ico",
      apple: [{ url: "/api/public/icon?size=180", sizes: "180x180", type: "image/png" }],
    },
    openGraph: {
      title: defaultTitle,
      description,
      url: `${baseUrl}/${safeLocale}`,
      type: "website",
      locale: isAr ? "ar_SA" : "en_US",
      alternateLocale: isAr ? ["en_US"] : ["ar_SA"],
      siteName,
      images: [
        {
          url: ogImage.url,
          ...(ogImage.width ? { width: ogImage.width } : {}),
          ...(ogImage.height ? { height: ogImage.height } : {}),
          alt: siteName,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: defaultTitle,
      description,
      images: [ogImage.url],
    },
    verification: seo.enabled
      ? {
          ...(seo.verificationMetaToken ? { google: seo.verificationMetaToken } : {}),
          ...(seo.bingVerificationToken ? { other: { "msvalidate.01": seo.bingVerificationToken } } : {}),
        }
      : undefined,
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();

  const dir = getDirection(locale);
  const messages = getMessages(locale);
  const seo = await getSeoConfig();
  const siteName = locale === "ar" ? seo.siteNameAr : seo.siteNameEn;
  const logoUrl = seo.logoUrl || "/brand/logo.png?v=2";

  const gaId = seo.enabled && /^G-[A-Z0-9]+$/i.test(seo.googleAnalyticsId) ? seo.googleAnalyticsId : "";
  const gtmId = seo.enabled && /^GTM-[A-Z0-9]+$/i.test(seo.googleTagManagerId) ? seo.googleTagManagerId : "";

  return (
    <html lang={locale} dir={dir} suppressHydrationWarning>
      <body className="min-h-screen flex flex-col relative">
        <StructuredData locale={locale} />

        {gaId && (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} strategy="afterInteractive" />
            <Script id="ga4-init" strategy="afterInteractive">
              {`window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', '${gaId}');`}
            </Script>
          </>
        )}

        {gtmId && (
          <Script id="gtm-init" strategy="afterInteractive">
            {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${gtmId}');`}
          </Script>
        )}

        <ThemeProvider>
          <CurrencyProvider>
            <NavigationProgress locale={locale} />
            <AnalyticsTracker locale={locale} />
            <InteractiveHeroBg />
            <Navbar locale={locale} siteName={siteName} logoUrl={logoUrl} nav={messages.nav} />
            <main className="relative z-10 flex-1">{children}</main>
            <ConditionalFooter>
              <Footer locale={locale} siteName={siteName} logoUrl={logoUrl} nav={messages.nav} footer={messages.footer} />
            </ConditionalFooter>
          </CurrencyProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
