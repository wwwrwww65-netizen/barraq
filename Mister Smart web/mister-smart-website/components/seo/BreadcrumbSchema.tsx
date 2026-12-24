import { getPublicSiteSettings } from "@/lib/site-settings";

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export async function BreadcrumbSchema({
  locale,
  items,
}: {
  locale: "ar" | "en";
  items: BreadcrumbItem[];
}) {
  const { seo } = await getPublicSiteSettings();
  const baseUrl = seo.siteUrl.replace(/\/$/, "");
  const isAr = locale === "ar";

  const listItems = [
    {
      "@type": "ListItem",
      position: 1,
      name: isAr ? "الرئيسية" : "Home",
      item: `${baseUrl}/${locale}`,
    },
    ...items.map((item, idx) => {
      const normalizedPath = item.path.startsWith("/") ? item.path : `/${item.path}`;
      return {
        "@type": "ListItem",
        position: idx + 2,
        name: item.name,
        item: `${baseUrl}/${locale}${normalizedPath === "/" ? "" : normalizedPath}`,
      };
    }),
  ];

  const schema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: listItems,
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
    />
  );
}
