export const WHATSAPP_URL = "https://wa.me/967777310606";
export const WHATSAPP_DISPLAY = "+967 777 310 606";

export interface PricingPlan {
  id: string;
  nameAr: string;
  nameEn: string;
  price: string;
  currencyAr: string;
  currencyEn: string;
  periodAr: string;
  periodEn: string;
  badgeAr?: string;
  badgeEn?: string;
  highlighted?: boolean;
  featuresAr: string[];
  featuresEn: string[];
}

export const PRICING_PLANS: PricingPlan[] = [
  {
    id: "monthly",
    nameAr: "الباقة الشهرية",
    nameEn: "Monthly Plan",
    price: "100",
    currencyAr: "ر.س",
    currencyEn: "SAR",
    periodAr: "/ شهرياً",
    periodEn: "/ month",
    featuresAr: [
      "جميع المميزات والوحدات مفتوحة بالكامل",
      "عمل محلي (Offline-First) + تخزين سحابي مباشر",
      "الربط مع ZATCA المرحلة الثانية والواتساب",
      "مزامنة محلية بين الأجهزة بدون سيرفر خارجي",
    ],
    featuresEn: [
      "All 16 modules & features fully unlocked",
      "Offline-First local + direct cloud storage",
      "ZATCA Phase 2 & built-in WhatsApp integration",
      "Instant LAN Sync across POS terminals",
    ],
  },
  {
    id: "yearly",
    nameAr: "الباقة السنوية",
    nameEn: "Annual Plan",
    price: "700",
    currencyAr: "ر.س",
    currencyEn: "SAR",
    periodAr: "/ سنوياً",
    periodEn: "/ year",
    badgeAr: "وفر 500 ر.س",
    badgeEn: "Save 500 SAR",
    featuresAr: [
      "جميع المميزات والوحدات مفتوحة بالكامل",
      "عمل محلي (Offline-First) + تخزين سحابي مباشر",
      "نسخ احتياطي سحابي وتقارير وتحليلات متقدمة",
      "دعم فني وتحديثات مستمرة طوال العام",
    ],
    featuresEn: [
      "All 16 modules & features fully unlocked",
      "Offline-First local + direct cloud storage",
      "Cloud backups & advanced analytics",
      "Continuous updates & technical support",
    ],
  },
  {
    id: "lifetime-local",
    nameAr: "النسخة الدائمة (محلي)",
    nameEn: "Lifetime Local",
    price: "800",
    currencyAr: "ر.س",
    currencyEn: "SAR",
    periodAr: "دفعة واحدة مدى الحياة",
    periodEn: "One-time lifetime license",
    featuresAr: [
      "ترخيص دائم مدى الحياة بدون اشتراكات إلزامية",
      "جميع المميزات والوحدات مفتوحة بالكامل",
      "تشغيل محلي فائق السرعة (SQLite + LAN Sync)",
      "متوافق مع ZATCA المرحلة الثانية والواتساب",
    ],
    featuresEn: [
      "Permanent lifetime license, no recurring fees",
      "All 16 modules & features fully unlocked",
      "High-speed local operation (SQLite + LAN Sync)",
      "ZATCA Phase 2 & WhatsApp ready",
    ],
  },
  {
    id: "lifetime-cloud",
    nameAr: "النسخة الدائمة الشاملة",
    nameEn: "Lifetime Local + Cloud",
    price: "1,000",
    currencyAr: "ر.س",
    currencyEn: "SAR",
    periodAr: "مدى الحياة + 100 ر.س/سنوياً صيانة ودعم",
    periodEn: "Lifetime + 100 SAR/yr maintenance & support",
    badgeAr: "الأكثر طلباً",
    badgeEn: "Most Popular",
    highlighted: true,
    featuresAr: [
      "ترخيص دائم مدى الحياة — محلي + تخزين سحابي",
      "جميع المميزات والوحدات الـ 16 مفتوحة بالكامل",
      "صيانة ودعم فني مستمر مقابل 100 ر.س سنوياً فقط",
      "نسخ احتياطي سحابي مباشر على سيرفراتنا",
    ],
    featuresEn: [
      "Lifetime license — Local + Direct Cloud Storage",
      "All 16 modules & features fully unlocked",
      "Ongoing maintenance & support for 100 SAR/yr",
      "Direct cloud backup on our servers",
    ],
  },
];

export interface SystemModule {
  id: number;
  titleAr: string;
  titleEn: string;
  pointsAr: string[];
  pointsEn: string[];
}

export const SYSTEM_MODULES: SystemModule[] = [
  {
    id: 1,
    titleAr: "البنية التقنية والتشغيلية",
    titleEn: "Technical & Operational Architecture",
    pointsAr: [
      "العمل دون اتصال (Offline-First) بقاعدة بيانات SQLite سريعة ومستقرة.",
      "مزامنة محلية ذكية (LAN Sync) عبر UDP بين الأجهزة بدون سيرفر خارجي.",
      "نسخ احتياطي سحابي (Google Drive + سيرفراتنا المباشرة).",
      "وضع الرسوميات الآمن (Safe Graphics Mode) للعمل بسلاسة على أجهزة الكاشير الاقتصادية مثل J1900.",
      "الحماية من التلاعب بساعة الجهاز (Time Tamper Detection).",
    ],
    pointsEn: [
      "Offline-First architecture powered by fast local SQLite.",
      "Smart LAN Sync over UDP between terminals without external servers.",
      "Automated cloud backups (Google Drive & direct cloud servers).",
      "Safe Graphics Mode optimized even for economical POS hardware (e.g., J1900).",
      "Built-in Time Tamper Detection to prevent shift/invoice manipulation.",
    ],
  },
  {
    id: 2,
    titleAr: "نقطة البيع وإدارة المبيعات (POS)",
    titleEn: "POS & Sales Management",
    pointsAr: [
      "واجهة كاشير سريعة تدعم المحلي، السفري، الطاولات، وطلبات التوصيل.",
      "طرق دفع شاملة: كاش، شبكة، آجل، والدفع المقسّم (Split Payment).",
      "خصومات مرنة على الصنف أو الفاتورة وإدارة المرتجعات الجزئية والكلية.",
      "إقفال الورديات والأيام (Z-Report & X-Report) بدقة مالية كاملة.",
    ],
    pointsEn: [
      "Fast cashier UI supporting dine-in, takeaway, tables, and delivery.",
      "Cash, card, credit, and Split Payment support.",
      "Item/invoice discounts and secure partial/full returns.",
      "Accurate shift & end-of-day closing (X-Report & Z-Report).",
    ],
  },
  {
    id: 3,
    titleAr: "النظام المحاسبي والمالي المتكامل",
    titleEn: "Comprehensive Accounting System",
    pointsAr: [
      "شجرة حسابات مرنة وقيود محاسبية آلية لكل حركة بيع وشراء مع دعم القيود اليدوية.",
      "إدارة المصروفات والخزينة والبنوك والتحويلات بين الصناديق.",
      "تقارير ختامية بضغطة زر: قائمة الدخل، الميزانية العمومية، وكشوفات الحساب.",
    ],
    pointsEn: [
      "Flexible Chart of Accounts with automated & manual journal entries.",
      "Expenses, treasury, banks, and cash-box transfer management.",
      "One-click Income Statement, Balance Sheet, and Account Statements.",
    ],
  },
  {
    id: 4,
    titleAr: "شؤون الموظفين والرواتب (HR)",
    titleEn: "HR & Staff Management",
    pointsAr: [
      "ملفات وظيفية كاملة ومسير رواتب آلي (Payroll).",
      "إدارة السلف والخصومات والبدلات وإصدار سندات الصرف.",
      "متابعة الحضور والانصراف وسجل كامل للعمليات المالية والإدارية.",
    ],
    pointsEn: [
      "Complete employee profiles and automated Payroll.",
      "Advances, deductions, allowances, and disbursement vouchers.",
      "Attendance tracking and full administrative/financial history.",
    ],
  },
  {
    id: 5,
    titleAr: "المخازن والمشتريات والموردون",
    titleEn: "Inventory, Purchases & Suppliers",
    pointsAr: [
      "ربط مكونات المنيو بالمخزون مع خصم آلي وتنبيهات النواقص (Low Stock Alerts).",
      "فواتير المشتريات بالضريبة وتوجيهها للمخازن.",
      "دليل الموردين وكشف حساب تفصيلي (Supplier Ledger) وسداد الدفعات نقداً أو بنكياً.",
    ],
    pointsEn: [
      "Menu-to-inventory linking with automatic stock deduction & low-stock alerts.",
      "Detailed purchase invoices with tax handling.",
      "Supplier Ledger with credit purchases, payments, and PDF statements.",
    ],
  },
  {
    id: 6,
    titleAr: "المطبخ والإنتاج (KDS)",
    titleEn: "Kitchen & Production (KDS)",
    pointsAr: [
      "شاشات تحضير المطبخ التفاعلية (قيد الانتظار، جاري التحضير، مكتمل).",
      "توجيه تلقائي للطباعة المتعددة (المشروبات لقسم العصائر والمأكولات للمطبخ).",
      "سندات الاستلام والتسليم بين المستودع والمطبخ.",
    ],
    pointsEn: [
      "Interactive Kitchen Display System (Pending, Preparing, Ready).",
      "Automated multi-printer routing by department.",
      "Warehouse-to-kitchen raw material transfer vouchers.",
    ],
  },
  {
    id: 7,
    titleAr: "الربط مع ZATCA والواتساب وشركات التوصيل",
    titleEn: "ZATCA Phase 2, WhatsApp & Delivery Apps",
    pointsAr: [
      "متوافق تماماً مع هيئة الزكاة والضريبة والجمارك السعودية (ZATCA المرحلة الثانية — فاتورة، CSID، UBL XML، QR).",
      "واتساب مدمج بدون اشتراكات خارجية لإرسال الفواتير PDF وتقارير الإقفال للمدير.",
      "إدارة شركات التوصيل (مثل هنقرستيشن) مع فصل مالي دقيق وتحليل الأداء.",
    ],
    pointsEn: [
      "Fully compliant with Saudi ZATCA Phase 2 e-invoicing (CSID, UBL XML, QR).",
      "Built-in WhatsApp (via QR) for PDF invoices, vouchers, and shift reports.",
      "Unlimited delivery apps management with strict financial separation.",
    ],
  },
  {
    id: 8,
    titleAr: "العملاء والولاء والتحليلات والصلاحيات",
    titleEn: "CRM, Advanced Analytics & Security",
    pointsAr: [
      "دليل العملاء ونظام ولاء VIP مع تواصل مباشر عبر واتساب.",
      "تحليلات متقدمة: الصنف النجم، التوقع الذكي للطلب، تقارير الكاشيرين، وتصدير Excel/PDF.",
      "مصفوفة صلاحيات مرنة (RBAC)، سجل تدقيق (Audit Trail)، ودعم الطابعات الحرارية 80mm/58mm والطباعة الصامتة.",
    ],
    pointsEn: [
      "Customer CRM & VIP loyalty tracking with direct WhatsApp outreach.",
      "Top Star item analytics, smart demand forecasting, cashier reports, Excel/PDF export.",
      "Granular RBAC, Audit Trail, 80mm/58mm thermal printers & Silent Print.",
    ],
  },
];
