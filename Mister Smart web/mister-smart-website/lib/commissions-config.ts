export interface MarketerTier {
  id: string;
  nameAr: string;
  nameEn: string;
  type: "PERCENTAGE" | "FIXED";
  value: number;
  minConversions: number;
  isActive: boolean;
  perksAr: string;
  perksEn: string;
}

export interface MarketerTiersConfig {
  attributionPolicy: "LAST_TOUCH" | "FIRST_TOUCH";
  cookieDays: number;
  minWithdrawalSar: number;
  tiers: MarketerTier[];
}

export const DEFAULT_TIERS_CONFIG: MarketerTiersConfig = {
  attributionPolicy: "LAST_TOUCH",
  cookieDays: 30,
  minWithdrawalSar: 100,
  tiers: [
    {
      id: "bronze",
      nameAr: "الشريحة البرونزية",
      nameEn: "Bronze Tier",
      type: "PERCENTAGE",
      value: 10,
      minConversions: 0,
      isActive: true,
      perksAr: "نسبة عمولة أساسية لكل مسوق جديد معتمد مع رابط إحالة فريد.",
      perksEn: "Base commission rate for every approved marketer with a unique referral link.",
    },
    {
      id: "silver",
      nameAr: "الشريحة الفضية",
      nameEn: "Silver Tier",
      type: "PERCENTAGE",
      value: 15,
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
      minConversions: 30,
      isActive: true,
      perksAr: "أعلى شريحة عمولات لشركاء النجاح مع تسوية سريعة ومزايا خاصة.",
      perksEn: "Top commission tier for strategic partners with fast payouts.",
    },
  ],
};
