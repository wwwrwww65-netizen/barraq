import { getPublicSiteSettings } from "@/lib/site-settings";

export async function StructuredData({ locale }: { locale: "ar" | "en" }) {
  const isAr = locale === "ar";
  const { seo, pricing, contact } = await getPublicSiteSettings();

  const baseUrl = seo.siteUrl.replace(/\/$/, "");
  const logoAbsolute = seo.logoUrl.startsWith("http")
    ? seo.logoUrl
    : `${baseUrl}${seo.logoUrl.startsWith("/") ? "" : "/"}${seo.logoUrl}`;

  const sameAs = Object.values(seo.socialLinks).filter((u) => Boolean(u && u.startsWith("http")));
  const minPrice = Math.min(pricing.monthly, pricing.yearly, pricing.lifetimeLocal, pricing.lifetimeCloud);
  const maxPrice = Math.max(pricing.monthly, pricing.yearly, pricing.lifetimeLocal, pricing.lifetimeCloud);

  const organizationSchema = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: isAr ? seo.siteNameAr : seo.siteNameEn,
    legalName: seo.businessLegalName || seo.siteNameEn,
    url: baseUrl,
    logo: logoAbsolute,
    description: isAr ? seo.defaultDescriptionAr : seo.defaultDescriptionEn,
    ...(sameAs.length > 0 ? { sameAs } : {}),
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
      ...(contact.email ? { email: contact.email } : {}),
      contactType: "customer service",
      availableLanguage: ["Arabic", "English"],
    },
  };

  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: isAr ? seo.siteNameAr : seo.siteNameEn,
    url: baseUrl,
    inLanguage: ["ar", "en"],
  };

  const softwareSchema = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: `${seo.siteNameEn} POS & ERP`,
    operatingSystem: "Windows 10, Windows 11",
    applicationCategory: "BusinessApplication",
    description: isAr ? seo.defaultDescriptionAr : seo.defaultDescriptionEn,
    image: logoAbsolute,
    url: `${baseUrl}/${locale}/products`,
    offers: {
      "@type": "AggregateOffer",
      lowPrice: minPrice,
      highPrice: maxPrice,
      priceCurrency: "SAR",
      offerCount: 4,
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
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareSchema) }}
      />
    </>
  );
}
