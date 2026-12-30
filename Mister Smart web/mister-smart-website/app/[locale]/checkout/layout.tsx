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
    path: "/checkout",
    titleAr: "الباقات والاشتراك والدفع الإلكتروني",
    titleEn: "Plans, Subscription & Secure Checkout",
    descriptionAr:
      "اختر باقتك في نظام مستر سمارت (شهرية، سنوية، أو دائمة مدى الحياة) وأكمل الاشتراك الآمن بالدولار الأمريكي (USD).",
    descriptionEn:
      "Choose your MISTER SMART plan (Monthly, Annual, or Lifetime) and complete secure checkout in USD.",
    noIndex: true,
  });
}

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
