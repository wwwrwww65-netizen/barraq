export type CurrencyCode = "USD";

export const SITE_CURRENCY: CurrencyCode = "USD";
export const CURRENCY_SYMBOL = "$";

export interface EditablePricing {
  monthly: number;
  yearly: number;
  lifetimeLocal: number;
  lifetimeCloud: number;
  annualMaintenance: number;
}

/**
 * Setting key stored in SQLite `Setting` table for USD-native plan prices.
 * Deliberately separated from legacy `pricing_plans_sar` so historical SAR numbers
 * are never accidentally interpreted as USD amounts.
 */
export const PRICING_SETTING_KEY = "pricing_plans_usd";

export const DEFAULT_PRICING_USD: EditablePricing = {
  monthly: 30,
  yearly: 220,
  lifetimeLocal: 550,
  lifetimeCloud: 550,
  annualMaintenance: 30,
};

/**
 * Formats a USD amount cleanly for display (e.g., 30 -> "30", 550 -> "550", 29.5 -> "29.50").
 */
export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) && amount >= 0 ? amount : 0;
  if (Math.abs(safe - Math.round(safe)) < 1e-6) {
    return Math.round(safe).toLocaleString("en-US");
  }
  return safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Converts a USD amount to US Dollar minor units (cents) for payment gateways.
 * Example: $30 -> { amountMinor: 3000, usdAmount: 30, usdFormatted: "30.00" }.
 */
export function usdToMinor(usdAmount: number): {
  amountMinor: number;
  usdAmount: number;
  usdFormatted: string;
} {
  const safeUsd = Number.isFinite(usdAmount) && usdAmount > 0 ? usdAmount : 0;
  const amountMinor = Math.round(safeUsd * 100);
  const normalized = Number((amountMinor / 100).toFixed(2));
  return {
    amountMinor,
    usdAmount: normalized,
    usdFormatted: normalized.toFixed(2),
  };
}
