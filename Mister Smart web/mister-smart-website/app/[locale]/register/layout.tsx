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
    path: "/register",
    titleAr: "إنشاء حساب عميل",
    titleEn: "Create Customer Account",
    descriptionAr: "إنشاء حساب عميل جديد في MISTER SMART.",
    descriptionEn: "Create a new customer account at MISTER SMART.",
    noIndex: true,
  });
}

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
