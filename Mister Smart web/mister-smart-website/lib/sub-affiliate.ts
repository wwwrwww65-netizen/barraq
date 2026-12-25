import { prisma } from "@/lib/db/prisma";
import {
  DEFAULT_TIERS_CONFIG,
  getSubAffiliateRenewalRate,
  normalizeMarketerTiersConfig,
  type MarketerTiersConfig,
  type SubAffiliateConfig,
} from "@/lib/commissions-config";

const TIERS_SETTING_KEY = "marketer_tiers_config";

export async function getMarketerTiersConfig(): Promise<MarketerTiersConfig> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: TIERS_SETTING_KEY } });
    if (row) {
      return normalizeMarketerTiersConfig(JSON.parse(row.value) as Partial<MarketerTiersConfig>);
    }
  } catch {
    // Fallback to defaults
  }
  return DEFAULT_TIERS_CONFIG;
}

export interface ResolvedSponsor {
  marketerId: string;
  userId: string;
  code: string;
  fullName: string;
  email: string;
  phone: string | null;
}

export function normalizePhoneDigits(phone?: string | null): string {
  return (phone || "").replace(/\D+/g, "");
}

/**
 * Resolves an active sponsor marketer from a referral code (case-insensitive).
 * Returns null if code does not exist, is inactive, or marketer is not ACTIVE.
 */
export async function resolveActiveSponsorByCode(rawCode?: string | null): Promise<ResolvedSponsor | null> {
  const clean = (rawCode || "").trim();
  if (!clean || clean.length < 2 || clean.length > 48) return null;

  const candidates = Array.from(new Set([clean, clean.toUpperCase(), clean.toLowerCase()]));
  for (const code of candidates) {
    const ref = await prisma.referralCode.findUnique({
      where: { code },
      include: {
        marketer: {
          include: {
            user: {
              select: { id: true, fullName: true, email: true, phone: true },
            },
          },
        },
      },
    });
    if (ref && ref.isActive && ref.marketer.status === "ACTIVE") {
      return {
        marketerId: ref.marketerId,
        userId: ref.marketer.user.id,
        code: ref.code,
        fullName: ref.marketer.user.fullName,
        email: ref.marketer.user.email,
        phone: ref.marketer.user.phone,
      };
    }
  }

  return null;
}

/**
 * Prevents self-referral and circular sponsorship chains (A -> B -> ... -> A).
 */
export async function wouldCreateSponsorCycle(
  marketerId: string,
  candidateSponsorId: string
): Promise<boolean> {
  if (!marketerId || !candidateSponsorId) return false;
  if (marketerId === candidateSponsorId) return true;

  let cursor: string | null = candidateSponsorId;
  const visited = new Set<string>([marketerId]);

  for (let depth = 0; depth < 12 && cursor; depth++) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    const parent: { referredByMarketerId: string | null } | null =
      await prisma.marketerProfile.findUnique({
        where: { id: cursor },
        select: { referredByMarketerId: true },
      });
    cursor = parent?.referredByMarketerId || null;
  }

  return false;
}

export interface TeamQualificationCounts {
  totalCount: number;
  activeCount: number;
  qualifiedCount: number;
}

/**
 * Counts a sponsor's direct sub-marketers and how many meet the qualification threshold.
 */
export async function countQualifiedSubMarketers(
  sponsorMarketerId: string,
  requireSubConversion: boolean
): Promise<TeamQualificationCounts> {
  const members = await prisma.marketerProfile.findMany({
    where: { referredByMarketerId: sponsorMarketerId },
    select: {
      id: true,
      status: true,
      _count: {
        select: {
          conversions: { where: { status: "CONFIRMED" } },
        },
      },
    },
  });

  let activeCount = 0;
  let qualifiedCount = 0;

  for (const m of members) {
    if (m.status === "ACTIVE") {
      activeCount++;
      if (!requireSubConversion || m._count.conversions > 0) {
        qualifiedCount++;
      }
    }
  }

  return {
    totalCount: members.length,
    activeCount,
    qualifiedCount,
  };
}

export interface SubAffiliatePayoutCalculation {
  eligible: boolean;
  appliedRate: number;
  baseAmount: number;
  commissionAmount: number;
}

/**
 * Pure deterministic Tier-2 commission calculator.
 * Supports SALE_AMOUNT (recommended SaaS standard) and SUB_COMMISSION bases.
 */
export function computeSubAffiliateCommission(params: {
  config: SubAffiliateConfig;
  qualifiedTeamCount: number;
  isRenewal: boolean;
  saleAmount: number;
  subMarketerCommissionAmount: number;
}): SubAffiliatePayoutCalculation {
  const { config, qualifiedTeamCount, isRenewal, saleAmount, subMarketerCommissionAmount } = params;

  if (!config.enabled) {
    return { eligible: false, appliedRate: 0, baseAmount: 0, commissionAmount: 0 };
  }
  if (qualifiedTeamCount < config.minActiveMarketers) {
    return { eligible: false, appliedRate: 0, baseAmount: 0, commissionAmount: 0 };
  }
  if (isRenewal && !config.applyOnRenewals) {
    return { eligible: false, appliedRate: 0, baseAmount: 0, commissionAmount: 0 };
  }

  const appliedRate = isRenewal ? getSubAffiliateRenewalRate(config) : config.commissionRate;
  if (appliedRate <= 0) {
    return { eligible: false, appliedRate: 0, baseAmount: 0, commissionAmount: 0 };
  }

  const baseAmount =
    config.calculationBase === "SUB_COMMISSION" ? subMarketerCommissionAmount : saleAmount;
  if (baseAmount <= 0) {
    return { eligible: false, appliedRate, baseAmount: 0, commissionAmount: 0 };
  }

  const commissionAmount = Number(((baseAmount * appliedRate) / 100).toFixed(2));
  return {
    eligible: commissionAmount > 0,
    appliedRate,
    baseAmount,
    commissionAmount,
  };
}
