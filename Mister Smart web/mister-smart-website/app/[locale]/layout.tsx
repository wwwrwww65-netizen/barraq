import { Suspense } from "react";
import type { Metadata } from "next";
import Script from "next/script";
import { notFound } from "next/navigation";
import { SUPPORTED_LOCALES, getDirection, getMessages, isValidLocale } from "@/lib/i18n";
import { getSeoConfig } from "@/lib/seo-server";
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
  const isAr = locale !== "en";
  const seo = await getSeoConfig();

  let metadataBase: URL | undefined;
  try {
    metadataBase = new URL(seo.siteUrl);
  } catch {
    metadataBase = new URL("http://localhost:3000");
  }

  const defaultTitle = isAr ? seo.defaultTitleAr : seo.defaultTitleEn;
  const template = isAr ? seo.titleTemplateAr : seo.titleTemplateEn;
  const description = isAr ? seo.defaultDescriptionAr : seo.defaultDescriptionEn;
  const siteName = isAr ? seo.siteNameAr : seo.siteNameEn;
  const keywordsRaw = isAr ? seo.keywordsAr : seo.keywordsEn;
  const keywords = keywordsRaw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  const ogImage = seo.ogImageUrl || seo.logoUrl || "/brand/logo.png";
  const favicon = seo.faviconUrl || "/icon.png";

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
      icon: favicon,
      apple: seo.logoUrl || favicon,
    },
    alternates: {
      canonical: `/${isAr ? "ar" : "en"}`,
      languages: {
        ar: "/ar",
        en: "/en",
        "x-default": "/ar",
      },
    },
    openGraph: {
      title: defaultTitle,
      description,
      url: `${seo.siteUrl}/${isAr ? "ar" : "en"}`,
      type: "website",
      locale: isAr ? "ar_SA" : "en_US",
      siteName,
      images: [{ url: ogImage, alt: siteName }],
    },
    twitter: {
      card: "summary_large_image",
      title: defaultTitle,
      description,
      images: [ogImage],
    },
    robots:
      seo.enabled && seo.allowIndexing
        ? {
            index: true,
            follow: true,
            googleBot: {
              index: true,
              follow: true,
              "max-snippet": -1,
              "max-image-preview": "large",
              "max-video-preview": -1,
            },
          }
        : { index: false, follow: false },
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
            <Suspense fallback={null}>
              <NavigationProgress locale={locale} />
              <AnalyticsTracker locale={locale} />
            </Suspense>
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
