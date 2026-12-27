export type CurrencyCode =
  | "SAR"
  | "USD"
  | "AED"
  | "KWD"
  | "QAR"
  | "BHD"
  | "OMR"
  | "EGP"
  | "YER"
  | "EUR";

export interface CurrencyInfo {
  code: CurrencyCode;
  symbolAr: string;
  symbolEn: string;
  nameAr: string;
  nameEn: string;
  rateFromSar: number; // 1 SAR = rateFromSar in this currency
}

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  SAR: { code: "SAR", symbolAr: "ر.س", symbolEn: "SAR", nameAr: "ريال سعودي", nameEn: "Saudi Riyal", rateFromSar: 1 },
  USD: { code: "USD", symbolAr: "$", symbolEn: "USD", nameAr: "دولار أمريكي", nameEn: "US Dollar", rateFromSar: 0.2667 },
  AED: { code: "AED", symbolAr: "د.إ", symbolEn: "AED", nameAr: "درهم إماراتي", nameEn: "UAE Dirham", rateFromSar: 0.979 },
  KWD: { code: "KWD", symbolAr: "د.ك", symbolEn: "KWD", nameAr: "دينار كويتي", nameEn: "Kuwaiti Dinar", rateFromSar: 0.082 },
  QAR: { code: "QAR", symbolAr: "ر.ق", symbolEn: "QAR", nameAr: "ريال قطري", nameEn: "Qatari Riyal", rateFromSar: 0.971 },
  BHD: { code: "BHD", symbolAr: "د.ب", symbolEn: "BHD", nameAr: "دينار بحريني", nameEn: "Bahraini Dinar", rateFromSar: 0.1005 },
  OMR: { code: "OMR", symbolAr: "ر.ع", symbolEn: "OMR", nameAr: "ريال عماني", nameEn: "Omani Rial", rateFromSar: 0.1027 },
  EGP: { code: "EGP", symbolAr: "ج.م", symbolEn: "EGP", nameAr: "جنيه مصري", nameEn: "Egyptian Pound", rateFromSar: 13.0 },
  YER: { code: "YER", symbolAr: "ر.ي", symbolEn: "YER", nameAr: "ريال يمني", nameEn: "Yemeni Rial", rateFromSar: 142.0 },
  EUR: { code: "EUR", symbolAr: "€", symbolEn: "EUR", nameAr: "يورو", nameEn: "Euro", rateFromSar: 0.246 },
};

export const CURRENCY_LIST = Object.values(CURRENCIES);

export function detectCurrencyByTimezone(): CurrencyCode {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (tz.includes("Riyadh")) return "SAR";
    if (tz.includes("Dubai")) return "AED";
    if (tz.includes("Kuwait")) return "KWD";
    if (tz.includes("Qatar")) return "QAR";
    if (tz.includes("Bahrain")) return "BHD";
    if (tz.includes("Muscat")) return "OMR";
    if (tz.includes("Cairo")) return "EGP";
    if (tz.includes("Aden")) return "YER";
    if (tz.startsWith("Europe/")) return "EUR";
    if (tz.startsWith("America/")) return "USD";
  } catch {
    // ignore
  }
  return "SAR";
}

export function convertFromSar(sarAmount: number, currency: CurrencyCode): string {
  const info = CURRENCIES[currency] || CURRENCIES.SAR;
  const converted = sarAmount * info.rateFromSar;
  if (currency === "KWD" || currency === "BHD" || currency === "OMR") {
    return converted.toFixed(2);
  }
  return Math.round(converted).toLocaleString("en-US");
}

export interface EditablePricing {
  monthly: number;
  yearly: number;
  lifetimeLocal: number;
  lifetimeCloud: number;
  annualMaintenance: number;
}

export const DEFAULT_PRICING_SAR: EditablePricing = {
  monthly: 100,
  yearly: 700,
  lifetimeLocal: 800,
  lifetimeCloud: 1000,
  annualMaintenance: 100,
};

export const DEFAULT_USD_SAR_RATE = 3.75;

/**
 * Converts a SAR amount to US Dollar minor units (cents) using the official peg rate.
 * Example: 100 SAR / 3.75 = $26.67 -> 2667 cents.
 */
export function sarToUsdMinor(
  sarAmount: number,
  sarPerUsd = DEFAULT_USD_SAR_RATE
): { amountMinor: number; usdAmount: number; usdFormatted: string } {
  const safeRate = Number.isFinite(sarPerUsd) && sarPerUsd > 0 ? sarPerUsd : DEFAULT_USD_SAR_RATE;
  const safeSar = Number.isFinite(sarAmount) && sarAmount > 0 ? sarAmount : 0;
  const amountMinor = Math.round((safeSar / safeRate) * 100);
  const usdAmount = Number((amountMinor / 100).toFixed(2));
  return {
    amountMinor,
    usdAmount,
    usdFormatted: usdAmount.toFixed(2),
  };
}
