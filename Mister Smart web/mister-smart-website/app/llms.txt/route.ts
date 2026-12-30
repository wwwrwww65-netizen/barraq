import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getPublicSiteSettings } from "@/lib/site-settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const { seo, pricing, contact, download } = await getPublicSiteSettings();
  const baseUrl = seo.siteUrl.replace(/\/$/, "");
  const email =
    contact.email && !contact.email.toLowerCase().includes("gmail.com")
      ? contact.email
      : "info@basmasoft.com";

  let articlesSection = "";
  try {
    const articles = await prisma.article.findMany({
      where: { isPublished: true },
      select: { slug: true, titleAr: true, titleEn: true, contentAr: true, contentEn: true },
      orderBy: [{ publishedAt: "desc" }, { updatedAt: "desc" }],
      take: 20,
    });
    const quality = articles.filter(
      (a) => (a.contentAr || "").trim().length >= 120 || (a.contentEn || "").trim().length >= 120
    );
    if (quality.length > 0) {
      articlesSection =
        "\n## Articles & Guides\n" +
        quality
          .map((a) => `- [${a.titleEn || a.titleAr}](${baseUrl}/ar/articles/${a.slug})`)
          .join("\n") +
        "\n";
    }
  } catch {
    // ignore
  }

  const body = `# MISTER SMART (مستر سمارت) — Enterprise POS & ERP System

> Official commercial platform for MISTER SMART POS & ERP by BasmaSoft: an Offline-First Point of Sale, Accounting, Inventory, HR & Payroll, Kitchen Display System (KDS), WhatsApp Automation, and Saudi ZATCA Phase 2 E-Invoicing software for restaurants, cafes, food trucks, and retail businesses across Saudi Arabia, the Gulf, and the Arab world.

## Key Capabilities
- **Offline-First POS + LAN Sync:** Runs reliably without internet using local SQLite and instant terminal-to-terminal LAN synchronization, plus direct cloud backup.
- **ZATCA Phase 2 Compliant:** Full Saudi e-invoicing compliance (cryptographic keys, CSID, UBL XML signing, encrypted QR codes).
- **All 16 Modules Unlocked:** POS, Full Accounting & Financial Statements, Inventory & Suppliers, HR & Payroll, Kitchen Display System (KDS), Built-in WhatsApp Integration, Delivery Apps, Thermal Printing (80mm / 58mm).
- **Platform:** ${download.platform || "Windows 10 / 11 (64-bit)"} (v${download.version || "1.0"}) — 7-day full-featured free trial with no credit card required.

## Pricing (USD — All 16 Modules Unlocked)
- Monthly Plan: $${pricing.monthly} USD / month
- Annual Plan: $${pricing.yearly} USD / year
- Lifetime Local License: $${pricing.lifetimeLocal} USD one-time
- Lifetime Local + Cloud License: $${pricing.lifetimeCloud} USD one-time (+ $${pricing.annualMaintenance} USD/year maintenance & support)

## Official Pages
- [Arabic Home (الصفحة الرئيسية)](${baseUrl}/ar)
- [English Home](${baseUrl}/en)
- [Free 7-Day Trial & Download (التحميل والتثبيت)](${baseUrl}/ar/install)
- [System & Full Specifications (النظام والمميزات)](${baseUrl}/ar/products)
- [Onboarding, Migration & ZATCA Services (الخدمات)](${baseUrl}/ar/services)
- [About MISTER SMART (من نحن)](${baseUrl}/ar/about)
- [Articles & Guides (المقالات)](${baseUrl}/ar/articles)
- [Partner & Marketer Program (برنامج المسوقين)](${baseUrl}/ar/marketer)
- [Technical Support (الدعم الفني)](${baseUrl}/ar/support)
- [Contact Us (تواصل معنا)](${baseUrl}/ar/contact)
${articlesSection}
## Contact & Official Channels
- Email: ${email}
- Phone / WhatsApp: ${contact.phoneDisplay || "+966 534 143 859"}
- Instagram: https://www.instagram.com/mister_smart_pos/
- Facebook: https://www.facebook.com/share/1CUyGwivKp/
- Sitemap: ${baseUrl}/sitemap.xml
`;

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
