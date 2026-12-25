export interface MarketerTier {
  id: string;
  nameAr: string;
  nameEn: string;
  type: "PERCENTAGE" | "FIXED";
  value: number;
  renewalValue?: number;
  minConversions: number;
  isActive: boolean;
  perksAr: string;
  perksEn: string;
}

export type SubAffiliateCalculationBase = "SALE_AMOUNT" | "SUB_COMMISSION";

export interface SubAffiliateConfig {
  enabled: boolean;
  minActiveMarketers: number;
  commissionRate: number;
  applyOnRenewals: boolean;
  renewalRate?: number;
  calculationBase: SubAffiliateCalculationBase;
  requireSubConversion: boolean;
}

export const DEFAULT_SUB_AFFILIATE_CONFIG: SubAffiliateConfig = {
  enabled: true,
  minActiveMarketers: 5,
  commissionRate: 5,
  applyOnRenewals: true,
  renewalRate: 5,
  calculationBase: "SALE_AMOUNT",
  requireSubConversion: false,
};

export function getTierRenewalValue(tier: Pick<MarketerTier, "value" | "renewalValue">): number {
  if (typeof tier.renewalValue === "number" && Number.isFinite(tier.renewalValue) && tier.renewalValue >= 0) {
    return tier.renewalValue;
  }
  return tier.value;
}

export function getSubAffiliateRenewalRate(cfg: Pick<SubAffiliateConfig, "commissionRate" | "renewalRate">): number {
  if (typeof cfg.renewalRate === "number" && Number.isFinite(cfg.renewalRate) && cfg.renewalRate >= 0) {
    return cfg.renewalRate;
  }
  return cfg.commissionRate;
}

export function normalizeSubAffiliateConfig(raw?: Partial<SubAffiliateConfig> | null): SubAffiliateConfig {
  const base = raw || {};
  const commissionRate =
    typeof base.commissionRate === "number" && Number.isFinite(base.commissionRate)
      ? Math.min(50, Math.max(0, base.commissionRate))
      : DEFAULT_SUB_AFFILIATE_CONFIG.commissionRate;

  const renewalRate =
    typeof base.renewalRate === "number" && Number.isFinite(base.renewalRate)
      ? Math.min(50, Math.max(0, base.renewalRate))
      : commissionRate;

  const minActiveMarketers =
    typeof base.minActiveMarketers === "number" && Number.isFinite(base.minActiveMarketers)
      ? Math.min(500, Math.max(1, Math.floor(base.minActiveMarketers)))
      : DEFAULT_SUB_AFFILIATE_CONFIG.minActiveMarketers;

  const calculationBase: SubAffiliateCalculationBase =
    base.calculationBase === "SUB_COMMISSION" ? "SUB_COMMISSION" : "SALE_AMOUNT";

  return {
    enabled: typeof base.enabled === "boolean" ? base.enabled : DEFAULT_SUB_AFFILIATE_CONFIG.enabled,
    minActiveMarketers,
    commissionRate,
    applyOnRenewals:
      typeof base.applyOnRenewals === "boolean"
        ? base.applyOnRenewals
        : DEFAULT_SUB_AFFILIATE_CONFIG.applyOnRenewals,
    renewalRate,
    calculationBase,
    requireSubConversion:
      typeof base.requireSubConversion === "boolean"
        ? base.requireSubConversion
        : DEFAULT_SUB_AFFILIATE_CONFIG.requireSubConversion,
  };
}

export interface MarketerTiersConfig {
  attributionPolicy: "LAST_TOUCH" | "FIRST_TOUCH";
  cookieDays: number;
  minWithdrawalSar: number;
  tiers: MarketerTier[];
  subAffiliate: SubAffiliateConfig;
}

export const DEFAULT_TIERS_CONFIG: MarketerTiersConfig = {
  attributionPolicy: "LAST_TOUCH",
  cookieDays: 30,
  minWithdrawalSar: 100,
  subAffiliate: DEFAULT_SUB_AFFILIATE_CONFIG,
  tiers: [
    {
      id: "bronze",
      nameAr: "الشريحة البرونزية",
      nameEn: "Bronze Tier",
      type: "PERCENTAGE",
      value: 10,
      renewalValue: 10,
      minConversions: 0,
      isActive: true,
      perksAr: "نسبة عمولة أساسية لكل مسوق جديد معتمد مع عمولة متكررة عند كل تجديد.",
      perksEn: "Base commission rate for every approved marketer with recurring renewal commissions.",
    },
    {
      id: "silver",
      nameAr: "الشريحة الفضية",
      nameEn: "Silver Tier",
      type: "PERCENTAGE",
      value: 15,
      renewalValue: 15,
      minConversions: 5,
      isActive: true,
      perksAr: "ترقية تلقائية عند تحقيق 5 تحويلات مؤكدة مع أولوية في مراجعة السحوبات.",
      perksEn: "Unlocked at 5 verified conversions with priority withdrawal review.",
    },
    {
      id: "gold",
      nameAr: "الشريحة الذهبية",
      nameEn: "Gold Tier",
      type: "PERCENTAGE",
      value: 20,
      renewalValue: 20,
      minConversions: 15,
      isActive: true,
      perksAr: "نسبة عمولة مميزة للمسوقين النشطين مع دعم تسويقي مباشر.",
      perksEn: "Higher commission rate for active marketers with direct marketing support.",
    },
    {
      id: "platinum",
      nameAr: "الشريحة البلاتينية VIP",
      nameEn: "Platinum VIP Tier",
      type: "PERCENTAGE",
      value: 25,
      renewalValue: 25,
      minConversions: 30,
      isActive: true,
      perksAr: "أعلى شريحة عمولات لشركاء النجاح مع تسوية سريعة ومزايا خاصة.",
      perksEn: "Top commission tier for strategic partners with fast payouts.",
    },
  ],
};

export function normalizeMarketerTiersConfig(raw?: Partial<MarketerTiersConfig> | null): MarketerTiersConfig {
  const merged: MarketerTiersConfig = {
    ...DEFAULT_TIERS_CONFIG,
    ...(raw || {}),
    subAffiliate: normalizeSubAffiliateConfig(raw?.subAffiliate),
  };
  merged.tiers = (Array.isArray(merged.tiers) && merged.tiers.length > 0 ? merged.tiers : DEFAULT_TIERS_CONFIG.tiers).map(
    (t) => ({
      ...t,
      renewalValue: getTierRenewalValue(t),
    })
  );
  return merged;
}
