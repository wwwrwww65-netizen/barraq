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
    path: "/login",
    titleAr: "تسجيل الدخول",
    titleEn: "Sign In",
    descriptionAr: "تسجيل الدخول إلى حسابك في MISTER SMART.",
    descriptionEn: "Sign in to your MISTER SMART account.",
    noIndex: true,
  });
}

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
