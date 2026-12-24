import type { MetadataRoute } from "next";
import { getSeoConfig } from "@/lib/seo-server";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const config = await getSeoConfig();
  const baseUrl = config.siteUrl.replace(/\/$/, "");

  if (!config.enabled || !config.allowIndexing) {
    return {
      rules: [
        {
          userAgent: "*",
          disallow: "/",
        },
      ],
    };
  }

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/ar/admin",
          "/en/admin",
          "/ar/account",
          "/en/account",
          "/ar/login",
          "/en/login",
          "/ar/register",
          "/en/register",
          "/ar/checkout",
          "/en/checkout",
          "/ref/",
          "/api/",
          "/v1/",
          "/health",
          "/admin",
          "/admin-dashboard.html",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
