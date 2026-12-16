export type PageStatus = "PUBLISHED" | "DRAFT" | "ARCHIVED";

export interface SitePageItem {
  id: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  status: PageStatus;
  isSystem: boolean;
  seoTitleAr: string;
  seoTitleEn: string;
  seoDescriptionAr: string;
  seoDescriptionEn: string;
  contentAr?: string;
  contentEn?: string;
  updatedAt: string;
}

export const DEFAULT_SITE_PAGES: SitePageItem[] = [
  {
    id: "home",
    slug: "",
    titleAr: "الصفحة الرئيسية",
    titleEn: "Home",
    status: "PUBLISHED",
    isSystem: true,
    seoTitleAr: "Mister Smart POS & ERP",
    seoTitleEn: "Mister Smart POS & ERP",
    seoDescriptionAr: "منظومة نقاط البيع والمحاسبة المتكاملة للمطاعم والمنشآت التجارية",
    seoDescriptionEn: "Complete POS & ERP ecosystem for restaurants and businesses",
    updatedAt: "2026-12-16T00:00:00.000Z",
  },
  {
    id: "about",
    slug: "about",
    titleAr: "من نحن",
    titleEn: "About Us",
    status: "PUBLISHED",
    isSystem: true,
    seoTitleAr: "من نحن | Mister Smart",
    seoTitleEn: "About Us | Mister Smart",
    seoDescriptionAr: "تعرف على منظومة Mister Smart وفريق العمل",
    seoDescriptionEn: "Learn about Mister Smart and our mission",
    updatedAt: "2026-12-16T00:00:00.000Z",
  },
  {
    id: "pricing",
    slug: "pricing",
    titleAr: "الباقات والأسعار",
    titleEn: "Pricing",
    status: "PUBLISHED",
    isSystem: true,
    seoTitleAr: "الباقات والأسعار | Mister Smart",
    seoTitleEn: "Pricing | Mister Smart",
    seoDescriptionAr: "خطط الاشتراك والأسعار",
    seoDescriptionEn: "Subscription plans and pricing",
    updatedAt: "2026-12-16T00:00:00.000Z",
  },
  {
    id: "download",
    slug: "download",
    titleAr: "تحميل البرنامج",
    titleEn: "Download",
    status: "PUBLISHED",
    isSystem: true,
    seoTitleAr: "تحميل البرنامج | Mister Smart",
    seoTitleEn: "Download | Mister Smart",
    seoDescriptionAr: "تحميل أحدث إصدار من Mister Smart",
    seoDescriptionEn: "Download the latest Mister Smart release",
    updatedAt: "2026-12-16T00:00:00.000Z",
  },
  {
    id: "marketer",
    slug: "marketer",
    titleAr: "برنامج المسوقين ولوحة المسوق",
    titleEn: "Marketer Program & Dashboard",
    status: "PUBLISHED",
    isSystem: true,
    seoTitleAr: "برنامج شركاء Mister Smart",
    seoTitleEn: "Mister Smart Partner Program",
    seoDescriptionAr: "انضم إلى برنامج المسوقين واحصل على عمولات متكررة",
    seoDescriptionEn: "Join the partner program and earn recurring commissions",
    updatedAt: "2026-12-16T00:00:00.000Z",
  },
  {
    id: "articles",
    slug: "articles",
    titleAr: "المقالات",
    titleEn: "Articles",
    status: "PUBLISHED",
    isSystem: true,
    seoTitleAr: "المقالات | Mister Smart",
    seoTitleEn: "Articles | Mister Smart",
    seoDescriptionAr: "مقالات وشروحات إدارة المطاعم ونقاط البيع",
    seoDescriptionEn: "Articles and guides for restaurant and POS management",
    updatedAt: "2026-12-16T00:00:00.000Z",
  },
  {
    id: "contact",
    slug: "contact",
    titleAr: "تواصل معنا",
    titleEn: "Contact Us",
    status: "PUBLISHED",
    isSystem: true,
    seoTitleAr: "تواصل معنا | Mister Smart",
    seoTitleEn: "Contact Us | Mister Smart",
    seoDescriptionAr: "قنوات التواصل الرسمية مع فريق Mister Smart",
    seoDescriptionEn: "Official contact channels for Mister Smart",
    updatedAt: "2026-12-16T00:00:00.000Z",
  },
  {
    id: "privacy",
    slug: "privacy",
    titleAr: "سياسة الخصوصية",
    titleEn: "Privacy Policy",
    status: "PUBLISHED",
    isSystem: true,
    seoTitleAr: "سياسة الخصوصية | Mister Smart",
    seoTitleEn: "Privacy Policy | Mister Smart",
    seoDescriptionAr: "سياسة الخصوصية وحماية البيانات",
    seoDescriptionEn: "Privacy policy and data protection",
    updatedAt: "2026-12-16T00:00:00.000Z",
  },
  {
    id: "terms",
    slug: "terms",
    titleAr: "الشروط والأحكام",
    titleEn: "Terms & Conditions",
    status: "PUBLISHED",
    isSystem: true,
    seoTitleAr: "الشروط والأحكام | Mister Smart",
    seoTitleEn: "Terms & Conditions | Mister Smart",
    seoDescriptionAr: "الشروط والأحكام الخاصة باستخدام المنصة",
    seoDescriptionEn: "Terms and conditions for using the platform",
    updatedAt: "2026-12-16T00:00:00.000Z",
  },
];
