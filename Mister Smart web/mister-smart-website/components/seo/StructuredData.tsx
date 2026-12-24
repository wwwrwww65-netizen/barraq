import { getPublicSiteSettings } from "@/lib/site-settings";
import { resolveOgImage, resolveSocialSameAs } from "@/lib/seo-server";

export async function StructuredData({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const { seo, pricing, contact, download } = await getPublicSiteSettings();

  const baseUrl = seo.siteUrl.replace(/\/$/, "");
  const canonicalHome = `${baseUrl}/${locale}`;
  const ogImage = resolveOgImage(seo, locale);
  const logoAbsolute = `${baseUrl}/api/public/icon?size=512`;
  const sameAs = resolveSocialSameAs(seo);

  const officialEmail =
    contact.email && !contact.email.toLowerCase().includes("gmail.com")
      ? contact.email
      : "info@basmasoft.com";

  const prices = [pricing.monthly, pricing.yearly, pricing.lifetimeLocal, pricing.lifetimeCloud].filter(
    (n) => typeof n === "number" && n > 0
  );
  const minPrice = prices.length ? Math.min(...prices) : 100;
  const maxPrice = prices.length ? Math.max(...prices) : 1000;

  const orgId = `${baseUrl}/#organization`;
  const websiteId = `${baseUrl}/#website`;
  const softwareId = `${baseUrl}/#software`;

  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: isAr ? seo.siteNameAr : seo.siteNameEn,
        alternateName: ["MISTER SMART", "مستر سمارت", "BasmaSoft"],
        legalName: seo.businessLegalName || "BasmaSoft — MISTER SMART",
        url: canonicalHome,
        logo: {
          "@type": "ImageObject",
          "@id": `${baseUrl}/#logo`,
          url: logoAbsolute,
          width: 512,
          height: 512,
        },
        image: ogImage.url,
        description: isAr ? seo.defaultDescriptionAr : seo.defaultDescriptionEn,
        email: officialEmail,
        ...(sameAs.length > 0 ? { sameAs } : {}),
        areaServed: ["SA", "AE", "KW", "QA", "BH", "OM", "YE", "EG", "JO"],
        ...(seo.city || seo.streetAddress || seo.country
          ? {
              address: {
                "@type": "PostalAddress",
                ...(seo.streetAddress ? { streetAddress: seo.streetAddress } : {}),
                ...(seo.city ? { addressLocality: seo.city } : {}),
                ...(seo.postalCode ? { postalCode: seo.postalCode } : {}),
                ...(seo.country ? { addressCountry: seo.country } : {}),
              },
            }
          : {}),
        contactPoint: {
          "@type": "ContactPoint",
          telephone: contact.phoneNumber,
          email: officialEmail,
          contactType: "customer service",
          areaServed: ["SA", "AE", "KW", "QA", "BH", "OM", "YE", "EG"],
          availableLanguage: ["Arabic", "English"],
        },
      },
      {
        "@type": "WebSite",
        "@id": websiteId,
        name: isAr ? seo.siteNameAr : seo.siteNameEn,
        alternateName: isAr ? seo.siteNameEn : seo.siteNameAr,
        url: canonicalHome,
        inLanguage: ["ar", "en"],
        publisher: { "@id": orgId },
      },
      {
        "@type": "SoftwareApplication",
        "@id": softwareId,
        name: isAr ? "مستر سمارت — نظام نقاط البيع والمحاسبة (POS & ERP)" : "MISTER SMART POS & ERP",
        operatingSystem: "Windows 10, Windows 11",
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "Point of Sale (POS), Restaurant Management & ERP",
        softwareVersion: download.version || "1.0",
        description: isAr ? seo.defaultDescriptionAr : seo.defaultDescriptionEn,
        image: ogImage.url,
        screenshot: ogImage.url,
        url: `${baseUrl}/${locale}/products`,
        downloadUrl: `${baseUrl}/${locale}/install`,
        publisher: { "@id": orgId },
        offers: {
          "@type": "AggregateOffer",
          lowPrice: minPrice,
          highPrice: maxPrice,
          priceCurrency: "SAR",
          offerCount: 4,
          offers: [
            {
              "@type": "Offer",
              name: isAr ? "الباقة الشهرية" : "Monthly Plan",
              price: pricing.monthly,
              priceCurrency: "SAR",
              availability: "https://schema.org/InStock",
              url: `${baseUrl}/${locale}/install`,
            },
            {
              "@type": "Offer",
              name: isAr ? "الباقة السنوية" : "Annual Plan",
              price: pricing.yearly,
              priceCurrency: "SAR",
              availability: "https://schema.org/InStock",
              url: `${baseUrl}/${locale}/install`,
            },
            {
              "@type": "Offer",
              name: isAr ? "النسخة الدائمة (محلي)" : "Lifetime Local License",
              price: pricing.lifetimeLocal,
              priceCurrency: "SAR",
              availability: "https://schema.org/InStock",
              url: `${baseUrl}/${locale}/install`,
            },
            {
              "@type": "Offer",
              name: isAr ? "النسخة الدائمة الشاملة (محلي + سحابي)" : "Lifetime Local + Cloud License",
              price: pricing.lifetimeCloud,
              priceCurrency: "SAR",
              availability: "https://schema.org/InStock",
              url: `${baseUrl}/${locale}/install`,
            },
          ],
        },
        featureList: [
          "Offline-First SQLite POS",
          "Smart LAN Sync",
          "ZATCA Phase 2 E-Invoicing",
          "Full Accounting & Financial Statements",
          "HR & Payroll Management",
          "Inventory & Supplier Ledger",
          "Kitchen Display System (KDS)",
          "Built-in WhatsApp Integration",
          "Delivery Apps Integration",
        ],
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, "\\u003c") }}
    />
  );
}
