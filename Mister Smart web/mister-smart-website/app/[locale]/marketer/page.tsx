import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { isValidLocale } from "@/lib/i18n";
import {
  DEFAULT_MARKETER_LANDING_CONFIG,
  type MarketerLandingConfig,
} from "@/lib/marketer-landing-config";
import { getMarketerTiersConfig } from "@/lib/sub-affiliate";
import { MarketerPortalClient } from "@/components/marketer/MarketerPortalClient";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";

export const revalidate = 300;

async function getMarketerLandingConfig(): Promise<MarketerLandingConfig> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: "marketer_landing_config" } });
    if (row) {
      return { ...DEFAULT_MARKETER_LANDING_CONFIG, ...JSON.parse(row.value) };
    }
  } catch {
    // Graceful fallback
  }
  return DEFAULT_MARKETER_LANDING_CONFIG;
}

export default async function MarketerPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();
  const isAr = locale === "ar";
  const [initialLandingConfig, tiersConfig] = await Promise.all([
    getMarketerLandingConfig(),
    getMarketerTiersConfig(),
  ]);

  return (
    <>
      <BreadcrumbSchema
        locale={locale}
        items={[
          { name: isAr ? "برنامج المسوقين" : "Marketer Program", path: "/marketer" },
        ]}
      />
      <MarketerPortalClient
        locale={locale}
        initialLandingConfig={initialLandingConfig}
        initialSubAffiliateConfig={tiersConfig.subAffiliate}
      />
    </>
  );
}
