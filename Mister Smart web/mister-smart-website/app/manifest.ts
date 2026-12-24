import type { MetadataRoute } from "next";
import { getSeoConfig } from "@/lib/seo-server";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const seo = await getSeoConfig();

  return {
    name: seo.defaultTitleAr,
    short_name: seo.siteNameEn || "MISTER SMART",
    description: seo.defaultDescriptionAr,
    start_url: "/ar",
    display: "standalone",
    background_color: "#070B1E",
    theme_color: seo.themeColor || "#0B1026",
    icons: [
      {
        src: "/api/public/icon?size=192",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/api/public/icon?size=512",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
