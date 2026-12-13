import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-server";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildPageMetadata({
    locale,
    path: "/marketer",
    titleAr: "برنامج المسوقين والإحالات — اربح عمولات مجزية",
    titleEn: "Marketer & Affiliate Program — Earn Recurring Commissions",
    descriptionAr:
      "انضم إلى برنامج المسوقين المعتمد من MISTER SMART واحصل على رابط إحالة فريد وشرائح عمولات تصاعدية.",
    descriptionEn:
      "Join the MISTER SMART Affiliate Program and earn tiered commissions with your unique referral link.",
  });
}

export default function MarketerLayout({ children }: { children: React.ReactNode }) {
  return children;
}
