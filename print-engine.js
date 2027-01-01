/**
 * Mister Smart — Unified Print Customization, Waiter Category-Split, Adaptive Report Formatter & Tax Engine
 * Works in both Electron Renderer (window.MisterSmartPrint) and Node/Vitest (module.exports).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.MisterSmartPrint = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
    'use strict';

    const STORAGE_KEY_SETTINGS = 'print_settings';
    const STORAGE_KEY_DEVICE_PRINTERS = 'print_device_printers';

    const DEFAULT_RESTAURANT_NAMES = new Set([
        'Mister Smart',
        'Mister Casher',
        'مطابخ ومحائذ Mister Casher',
    ]);

    const LEGACY_PLACEHOLDER_TAX_NUMBERS = new Set([
        '300123456780003',
        '310000000000003',
    ]);

    const PAPER_SIZES = [
        { value: '80mm', label: 'حراري 80mm (كاشير قياسي)', group: 'thermal', widthMm: 80 },
        { value: '58mm', label: 'حراري 58mm (كاشير صغير)', group: 'thermal', widthMm: 58 },
        { value: 'A4', label: 'ورق A4 (مكتبي قياسي)', group: 'sheet', widthMm: 210 },
        { value: 'A5', label: 'ورق A5 (نصف A4)', group: 'sheet', widthMm: 148 },
        { value: 'Letter', label: 'ورق Letter (أمريكي)', group: 'sheet', widthMm: 216 },
        { value: 'printer-default', label: 'حسب إعداد الطابعة الافتراضي', group: 'auto', widthMm: 210 },
    ];

    const REPORT_CATALOG = [
        // 1. المبيعات والعمليات
        { key: 'sales', title: 'تقرير المبيعات', group: 'المبيعات والعمليات', icon: 'ph-chart-line-up', page: 'sales.html', defaultPaperSize: 'A4', desc: 'قائمة فواتير المبيعات وتفاصيل الكاش والشبكة والتوصيل.' },
        { key: 'orders', title: 'تقرير سجل الطلبات', group: 'المبيعات والعمليات', icon: 'ph-list-bullets', page: 'orders.html', defaultPaperSize: 'A4', desc: 'كشف الطلبات المكتملة والمسترجعة حسب الفترة والكاشير.' },
        { key: 'cashier_report', title: 'تقرير أداء الكواشير', group: 'المبيعات والعمليات', icon: 'ph-user-focus', page: 'cashier-report.html', defaultPaperSize: 'A4', desc: 'تحليل مبيعات وعمليات كل كاشير خلال الفترة.' },
        { key: 'shift_report', title: 'تقرير إغلاق الوردية (Z-Report)', group: 'المبيعات والعمليات', icon: 'ph-clock-countdown', page: 'index.html', defaultPaperSize: '80mm', desc: 'ملخص الوردية والدرج عند الإغلاق.' },
        { key: 'day_closure', title: 'تقرير إقفال اليوم الكامل', group: 'المبيعات والعمليات', icon: 'ph-calendar-check', page: 'day-closures.html', defaultPaperSize: '80mm', desc: 'تقرير إقفال اليوم المفصل (الحالي أو التاريخي).' },
        { key: 'day_closures_list', title: 'سجل إقفالات الأيام التاريخي', group: 'المبيعات والعمليات', icon: 'ph-archive', page: 'day-closures.html', defaultPaperSize: 'A4', desc: 'جدول كافة إقفالات الأيام السابقة.' },
        { key: 'returns', title: 'تقرير المرتجعات والاسترداد', group: 'المبيعات والعمليات', icon: 'ph-arrow-u-up-left', page: 'returns.html', defaultPaperSize: 'A4', desc: 'سجل الفواتير المسترجعة والمبالغ المستردة.' },
        { key: 'delivery_orders', title: 'تقرير طلبات التوصيل وهنقرستيشن', group: 'المبيعات والعمليات', icon: 'ph-motorcycle', page: 'hungerstation.html', defaultPaperSize: 'A4', desc: 'حسابات وتصفيات شركات التوصيل.' },

        // 2. المالية والمحاسبة والمصروفات
        { key: 'expenses', title: 'تقرير وسجل المصروفات العامة', group: 'المالية والمحاسبة', icon: 'ph-receipt', page: 'acc-expenses.html', defaultPaperSize: 'A4', desc: 'سندات الصرف والمصروفات التشغيلية حسب الفلتر والفترة.' },
        { key: 'acc_reports', title: 'التقارير الختامية (الدخل / الأستاذ / الميزانية)', group: 'المالية والمحاسبة', icon: 'ph-scales', page: 'acc-reports.html', defaultPaperSize: 'A4', desc: 'قائمة الدخل ودفتر الأستاذ العام والمركز المالي.' },
        { key: 'profit_loss', title: 'تقرير الأرباح والخسائر', group: 'المالية والمحاسبة', icon: 'ph-trend-up', page: 'profit-loss.html', defaultPaperSize: 'A4', desc: 'ملخص الإيرادات والتكاليف وصافي الربح.' },
        { key: 'journal', title: 'تقرير القيود المحاسبية', group: 'المالية والمحاسبة', icon: 'ph-rows', page: 'journal.html', defaultPaperSize: 'A4', desc: 'دفتر اليومية والقيود المحاسبية المزدوجة.' },
        { key: 'safe_voucher', title: 'سندات الخزينة وترحيل الدرج', group: 'المالية والمحاسبة', icon: 'ph-vault', page: 'acc-banks.html', defaultPaperSize: '80mm', desc: 'سندات التسليم والتوريد والتغذية بين الدرج والخزينة.' },

        // 3. التحليلات والإحصائيات
        { key: 'statistics', title: 'تقرير الإحصائيات الشاملة', group: 'التحليلات والإحصائيات', icon: 'ph-chart-bar', page: 'statistics.html', defaultPaperSize: 'A4', desc: 'المؤشرات المالية وتحليل الأداء والقنوات.' },
        { key: 'analytics_bestsellers', title: 'تحليلات الأصناف الأكثر مبيعاً', group: 'التحليلات والإحصائيات', icon: 'ph-trophy', page: 'analytics-bestsellers.html', defaultPaperSize: 'A4', desc: 'ترتيب المنتجات حسب المبيعات والكميات.' },
        { key: 'analytics_delivery', title: 'تحليلات شركات التوصيل', group: 'التحليلات والإحصائيات', icon: 'ph-moped', page: 'analytics-delivery.html', defaultPaperSize: 'A4', desc: 'مقارنة أداء وعمولات تطبيقات التوصيل.' },

        // 4. المخزون والمشتريات والمطبخ
        { key: 'inventory', title: 'تقرير جرد المخزون وسندات المستودع', group: 'المخزون والمشتريات', icon: 'ph-warehouse', page: 'inventory.html', defaultPaperSize: 'A4', desc: 'جرد المستودعات وسندات الاستلام والصرف المخزني.' },
        { key: 'purchases', title: 'سجل وفواتير المشتريات', group: 'المخزون والمشتريات', icon: 'ph-shopping-cart', page: 'purchases.html', defaultPaperSize: 'A4', desc: 'سجل فواتير التوريد والمشتريات من الموردين.' },
        { key: 'suppliers', title: 'كشف حساب الموردين', group: 'المخزون والمشتريات', icon: 'ph-truck', page: 'suppliers.html', defaultPaperSize: 'A4', desc: 'كشوفات حركات ومديونيات الموردين.' },
        { key: 'kitchen_production', title: 'تقارير وسندات المطبخ والإنتاج', group: 'المخزون والمشتريات', icon: 'ph-cooking-pot', page: 'kitchen-production.html', defaultPaperSize: '80mm', desc: 'تقارير وسندات استلام وتسليم الإنتاج بالمطبخ.' },

        // 5. شؤون الموظفين
        { key: 'staff', title: 'كشوفات الموظفين والرواتب والسلف', group: 'شؤون الموظفين', icon: 'ph-users-three', page: 'staff.html', defaultPaperSize: 'A4', desc: 'كشف حساب الموظف، سجل العمليات، وإجماليات الأرصدة.' },
    ];

    const PAGE_TO_REPORT_KEY = {
        'sales.html': 'sales',
        'orders.html': 'orders',
        'cashier-report.html': 'cashier_report',
        'day-closures.html': 'day_closures_list',
        'returns.html': 'returns',
        'hungerstation.html': 'delivery_orders',
        'acc-expenses.html': 'expenses',
        'acc-reports.html': 'acc_reports',
        'profit-loss.html': 'profit_loss',
        'journal.html': 'journal',
        'acc-banks.html': 'safe_voucher',
        'statistics.html': 'statistics',
        'analytics-bestsellers.html': 'analytics_bestsellers',
        'analytics-delivery.html': 'analytics_delivery',
        'inventory.html': 'inventory',
        'purchases.html': 'purchases',
        'suppliers.html': 'suppliers',
        'kitchen-production.html': 'kitchen_production',
        'staff.html': 'staff',
    };

    function getDefaultPrintSettings() {
        return {
            version: 1,
            customerInvoice: {
                autoPrint: true,
                paperSize: '80mm',
                orientation: 'portrait',
                copies: 1,
                printMode: 'silent', // 'silent' | 'preview' | 'dialog'
                showLogo: true,
                showBranch: true,
                showPhone: true,
                showQr: true,
                showCashier: true,
                showNotes: true,
                showFooter: true,
            },
            waiterTicket: {
                mode: 'split_by_category', // 'split_by_category' | 'combined' | 'category_printers_only' | 'off'
                categoryPrinterBehavior: 'always_waiter_printer', // 'always_waiter_printer' | 'prefer_category_printer'
                paperSize: '80mm',
                copies: 1,
                showLogo: false,
                showPrices: false,
                showCashier: true,
                showSectionBadge: true,
                showOrderNotes: true,
                excludedCategoryIds: [],
                fallbackCategoryName: 'أصناف عامة',
            },
            reports: {
                defaultPaperSize: 'A4',
                defaultOrientation: 'portrait',
                defaultPrintMode: 'silent', // 'silent' | 'preview' | 'dialog'
                defaultCopies: 1,
                showHeaderBranding: true,
                showSummaryKpis: true,
                overrides: {},
            },
        };
    }

    function getDefaultDevicePrinters() {
        return {
            customerPrinter: '',
            waiterPrinter: '',
            defaultReportPrinter: '',
            reportPrinters: {},
        };
    }

    function getStorage(customStorage) {
        if (customStorage) return customStorage;
        try {
            if (typeof localStorage !== 'undefined') return localStorage;
        } catch (_) {}
        return null;
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function isThermalPaperSize(paperSize) {
        const s = String(paperSize || '').toLowerCase();
        return s === '80mm' || s === '58mm';
    }

    function normalizePaperSize(val, fallback) {
        const fb = fallback || '80mm';
        const raw = String(val || '').trim();
        if (!raw) return fb;
        const lower = raw.toLowerCase();
        if (lower === '80mm') return '80mm';
        if (lower === '58mm') return '58mm';
        if (lower === 'a4') return 'A4';
        if (lower === 'a5') return 'A5';
        if (lower === 'letter') return 'Letter';
        if (lower === 'printer-default' || lower === 'default') return 'printer-default';
        return fb;
    }

    function normalizeOrientation(val, fallback) {
        const raw = String(val || '').toLowerCase();
        if (raw === 'landscape') return 'landscape';
        if (raw === 'portrait') return 'portrait';
        return fallback === 'landscape' ? 'landscape' : 'portrait';
    }

    function normalizePrintMode(val, fallback) {
        const raw = String(val || '').toLowerCase();
        if (raw === 'silent' || raw === 'preview' || raw === 'dialog') return raw;
        return fallback || 'silent';
    }

    function normalizeCopies(val, fallback) {
        const n = parseInt(val, 10);
        if (Number.isFinite(n) && n >= 1 && n <= 20) return n;
        return fallback || 1;
    }

    function normalizeOrderIdDisplay(orderId) {
        const raw = String(orderId == null ? '' : orderId).trim();
        if (!raw) return '#—';
        if (raw.startsWith('#')) return raw.replace(/^#+/, '#');
        return '#' + raw;
    }

    function formatMoney(amount) {
        const num = Number(amount);
        const safe = Number.isFinite(num) ? num : 0;
        if (typeof globalThis !== 'undefined' && globalThis.MisterCasherCurrency && typeof globalThis.MisterCasherCurrency.format === 'function') {
            return globalThis.MisterCasherCurrency.format(safe);
        }
        return safe.toFixed(2) + ' ر.س';
    }

    function isNonZeroMoneyDisplay(s) {
        if (s == null || s === '') return false;
        if (typeof globalThis !== 'undefined' && globalThis.MisterCasherCurrency && typeof globalThis.MisterCasherCurrency.parseLoose === 'function') {
            const v = globalThis.MisterCasherCurrency.parseLoose(s);
            return Number.isFinite(v) && Math.abs(v) > 0.0001;
        }
        const m = String(s).match(/-?\d+(?:\.\d+)?/);
        return !!(m && Math.abs(parseFloat(m[0])) > 0.0001);
    }

    // =========================================================================
    // 1. UNIFIED TAX / VAT CONFIG (Strict zero/empty hiding rule)
    // =========================================================================

    function readRestaurantSettingsRaw(storage) {
        const st = getStorage(storage);
        if (!st) return null;
        try {
            const raw = st.getItem('restaurant_settings');
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch (_) {
            return null;
        }
    }

    /**
     * يقرأ إعدادات الضريبة بدقة:
     * - عند عدم إدخال رقم (فارغ / null / undefined / 0 / سالب) => enabled = false، percent = 0، ratio = 0
     * - تُفعّل الضريبة فقط عند وجود رقم موجب أكبر من الصفر (مثل 1 أو 5 أو 15 أو 0.5)
     */
    function getSystemTaxConfig(storage) {
        const settings = readRestaurantSettingsRaw(storage);
        if (!settings) {
            return {
                enabled: false,
                percent: 0,
                ratio: 0,
                rawInput: '',
                taxNumber: '',
                hasExplicitSettings: false,
            };
        }

        const rawVal = settings.taxRate;
        const rawStr = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();
        const parsed = rawStr === '' ? NaN : parseFloat(rawStr);
        const isPositive = Number.isFinite(parsed) && parsed > 0;
        const percent = isPositive ? Math.round(parsed * 100) / 100 : 0;
        const rawTaxNum = String(settings.taxNumber || settings.tax || '').trim();
        const taxNumber = LEGACY_PLACEHOLDER_TAX_NUMBERS.has(rawTaxNum) ? '' : rawTaxNum;

        return {
            enabled: isPositive,
            percent,
            ratio: isPositive ? percent / 100 : 0,
            rawInput: isPositive ? String(percent) : '',
            taxNumber: isPositive ? taxNumber : '',
            rawTaxNumber: taxNumber,
            hasExplicitSettings: true,
        };
    }

    function isTaxEnabled(storage) {
        return getSystemTaxConfig(storage).enabled;
    }

    function getEffectiveTaxRate(storage) {
        return getSystemTaxConfig(storage).ratio;
    }

    function getEffectiveTaxPercent(storage) {
        return getSystemTaxConfig(storage).percent;
    }

    function computeInclusiveTax(totalAmount, storageOrRatio) {
        const total = Math.max(0, Number(totalAmount) || 0);
        const ratio = typeof storageOrRatio === 'number'
            ? (Number.isFinite(storageOrRatio) && storageOrRatio > 0 ? storageOrRatio : 0)
            : getEffectiveTaxRate(storageOrRatio);
        if (ratio <= 0) return 0;
        return total - (total / (1 + ratio));
    }

    function getRestaurantBranding(storage) {
        const settings = readRestaurantSettingsRaw(storage) || {};
        const rawName = String(settings.name || '').trim();
        const isPersonalizedName = Boolean(rawName && !DEFAULT_RESTAURANT_NAMES.has(rawName));
        const restName = isPersonalizedName ? rawName : 'Mister Smart';
        const taxCfg = getSystemTaxConfig(storage);
        const rawLogo = typeof settings.logo === 'string' ? settings.logo.trim() : '';
        const isPersonalizedLogo = Boolean(rawLogo && (rawLogo.startsWith('data:') || rawLogo !== '2222.png'));
        const personalized = isPersonalizedName || isPersonalizedLogo;
        const footerMessage = String(settings.footer || '').trim() || 'شكراً لزيارتكم! بالهناء والشفاء';
        const footerLine = personalized ? restName : 'Mister Smart — نظام نقاط البيع';

        return {
            restName,
            branch: String(settings.branch || '').trim(),
            phone: String(settings.phone || '').trim(),
            whatsapp: String(settings.whatsapp || '').trim(),
            taxNumber: taxCfg.taxNumber,
            taxEnabled: taxCfg.enabled,
            taxPercent: taxCfg.percent,
            taxRatio: taxCfg.ratio,
            logo: rawLogo,
            footerMessage,
            footerLine,
            personalized,
        };
    }

    async function resolveLogoBase64(storage, cachedLogo) {
        if (cachedLogo && typeof cachedLogo === 'string' && cachedLogo.startsWith('data:')) {
            return cachedLogo;
        }
        const branding = getRestaurantBranding(storage);
        if (branding.logo && branding.logo.startsWith('data:')) {
            return branding.logo;
        }
        const api = typeof globalThis !== 'undefined' && globalThis.api ? globalThis.api : null;
        if (api && typeof api.readLocalImage === 'function') {
            if (branding.logo) {
                try {
                    const b64 = await api.readLocalImage(branding.logo);
                    if (b64) return b64;
                } catch (_) {}
            }
            try {
                const def = await api.readLocalImage('2222.png');
                if (def) return def;
            } catch (_) {}
        }
        return cachedLogo || '';
    }

    // =========================================================================
    // 2. PRINT SETTINGS & DEVICE PRINTER RESOLUTION
    // =========================================================================

    function sanitizePrintSettings(raw) {
        const def = getDefaultPrintSettings();
        const src = raw && typeof raw === 'object' ? raw : {};
        const ci = src.customerInvoice && typeof src.customerInvoice === 'object' ? src.customerInvoice : {};
        const wt = src.waiterTicket && typeof src.waiterTicket === 'object' ? src.waiterTicket : {};
        const rp = src.reports && typeof src.reports === 'object' ? src.reports : {};
        const validWaiterModes = new Set(['split_by_category', 'combined', 'category_printers_only', 'off']);
        const validCatBehavior = new Set(['always_waiter_printer', 'prefer_category_printer']);

        const cleanOverrides = {};
        if (rp.overrides && typeof rp.overrides === 'object') {
            for (const [k, v] of Object.entries(rp.overrides)) {
                if (!k || !v || typeof v !== 'object') continue;
                const meta = REPORT_CATALOG.find((r) => r.key === k);
                const defPaper = meta ? meta.defaultPaperSize : normalizePaperSize(rp.defaultPaperSize, 'A4');
                cleanOverrides[k] = {
                    inheritDefault: v.inheritDefault !== false,
                    paperSize: normalizePaperSize(v.paperSize, defPaper),
                    orientation: normalizeOrientation(v.orientation, 'portrait'),
                    copies: normalizeCopies(v.copies, 1),
                    printMode: normalizePrintMode(v.printMode, 'silent'),
                };
            }
        }

        return {
            version: 1,
            customerInvoice: {
                autoPrint: ci.autoPrint !== false,
                paperSize: normalizePaperSize(ci.paperSize, def.customerInvoice.paperSize),
                orientation: normalizeOrientation(ci.orientation, 'portrait'),
                copies: normalizeCopies(ci.copies, 1),
                printMode: normalizePrintMode(ci.printMode, 'silent'),
                showLogo: ci.showLogo !== false,
                showBranch: ci.showBranch !== false,
                showPhone: ci.showPhone !== false,
                showQr: ci.showQr !== false,
                showCashier: ci.showCashier !== false,
                showNotes: ci.showNotes !== false,
                showFooter: ci.showFooter !== false,
            },
            waiterTicket: {
                mode: validWaiterModes.has(wt.mode) ? wt.mode : def.waiterTicket.mode,
                categoryPrinterBehavior: validCatBehavior.has(wt.categoryPrinterBehavior)
                    ? wt.categoryPrinterBehavior
                    : def.waiterTicket.categoryPrinterBehavior,
                paperSize: normalizePaperSize(wt.paperSize, def.waiterTicket.paperSize),
                copies: normalizeCopies(wt.copies, 1),
                showLogo: wt.showLogo === true,
                showPrices: wt.showPrices === true,
                showCashier: wt.showCashier !== false,
                showSectionBadge: wt.showSectionBadge !== false,
                showOrderNotes: wt.showOrderNotes !== false,
                excludedCategoryIds: Array.isArray(wt.excludedCategoryIds)
                    ? [...new Set(wt.excludedCategoryIds.map((x) => String(x).trim()).filter(Boolean))]
                    : [],
                fallbackCategoryName: String(wt.fallbackCategoryName || def.waiterTicket.fallbackCategoryName).trim() || 'أصناف عامة',
            },
            reports: {
                defaultPaperSize: normalizePaperSize(rp.defaultPaperSize, def.reports.defaultPaperSize),
                defaultOrientation: normalizeOrientation(rp.defaultOrientation, 'portrait'),
                defaultPrintMode: normalizePrintMode(rp.defaultPrintMode, 'silent'),
                defaultCopies: normalizeCopies(rp.defaultCopies, 1),
                showHeaderBranding: rp.showHeaderBranding !== false,
                showSummaryKpis: rp.showSummaryKpis !== false,
                overrides: cleanOverrides,
            },
        };
    }

    function getPrintSettings(storage) {
        const st = getStorage(storage);
        if (!st) return getDefaultPrintSettings();
        try {
            const raw = st.getItem(STORAGE_KEY_SETTINGS);
            if (!raw) return getDefaultPrintSettings();
            return sanitizePrintSettings(JSON.parse(raw));
        } catch (_) {
            return getDefaultPrintSettings();
        }
    }

    function savePrintSettings(nextSettings, storage) {
        const clean = sanitizePrintSettings(nextSettings);
        const st = getStorage(storage);
        if (st) {
            st.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(clean));
        }
        return clean;
    }

    function getDevicePrinters(storage) {
        const def = getDefaultDevicePrinters();
        const st = getStorage(storage);
        if (!st) return def;
        try {
            const raw = st.getItem(STORAGE_KEY_DEVICE_PRINTERS);
            const parsed = raw ? JSON.parse(raw) : {};
            const reportPrinters = parsed && parsed.reportPrinters && typeof parsed.reportPrinters === 'object'
                ? { ...parsed.reportPrinters }
                : {};
            return {
                customerPrinter: String((parsed && parsed.customerPrinter) || '').trim(),
                waiterPrinter: String((parsed && parsed.waiterPrinter) || '').trim(),
                defaultReportPrinter: String((parsed && parsed.defaultReportPrinter) || '').trim(),
                reportPrinters,
            };
        } catch (_) {
            return def;
        }
    }

    function saveDevicePrinters(printersConfig, storage) {
        const src = printersConfig && typeof printersConfig === 'object' ? printersConfig : {};
        const cleanReportPrinters = {};
        if (src.reportPrinters && typeof src.reportPrinters === 'object') {
            for (const [k, v] of Object.entries(src.reportPrinters)) {
                const name = String(v || '').trim();
                if (k && name) cleanReportPrinters[k] = name;
            }
        }
        const clean = {
            customerPrinter: String(src.customerPrinter || '').trim(),
            waiterPrinter: String(src.waiterPrinter || '').trim(),
            defaultReportPrinter: String(src.defaultReportPrinter || '').trim(),
            reportPrinters: cleanReportPrinters,
        };
        const st = getStorage(storage);
        if (st) {
            st.setItem(STORAGE_KEY_DEVICE_PRINTERS, JSON.stringify(clean));
            // مزامنة طابعة الكاشير مع المفتاح التقليدي لضمان التوافق التام
            if (clean.customerPrinter) {
                st.setItem('cashier_printer', clean.customerPrinter);
            }
        }
        return clean;
    }

    function resolveCustomerPrinterName(storage) {
        const st = getStorage(storage);
        const dev = getDevicePrinters(st);
        if (dev.customerPrinter) return dev.customerPrinter;
        return st ? String(st.getItem('cashier_printer') || '').trim() : '';
    }

    function resolveWaiterPrinterName(storage) {
        const dev = getDevicePrinters(storage);
        if (dev.waiterPrinter) return dev.waiterPrinter;
        return resolveCustomerPrinterName(storage);
    }

    function resolveReportPrintConfig(reportKey, storage) {
        const settings = getPrintSettings(storage);
        const dev = getDevicePrinters(storage);
        const catalogItem = REPORT_CATALOG.find((r) => r.key === reportKey) || null;
        const override = settings.reports.overrides && settings.reports.overrides[reportKey];
        const useOverride = Boolean(override && override.inheritDefault === false);

        const paperSize = useOverride
            ? normalizePaperSize(override.paperSize, catalogItem ? catalogItem.defaultPaperSize : settings.reports.defaultPaperSize)
            : (catalogItem && settings.reports.overrides && settings.reports.overrides[reportKey]
                ? settings.reports.defaultPaperSize
                : (catalogItem && catalogItem.defaultPaperSize === '80mm' && !override
                    ? catalogItem.defaultPaperSize
                    : settings.reports.defaultPaperSize));

        const orientation = useOverride
            ? normalizeOrientation(override.orientation, settings.reports.defaultOrientation)
            : settings.reports.defaultOrientation;

        const printMode = useOverride
            ? normalizePrintMode(override.printMode, settings.reports.defaultPrintMode)
            : settings.reports.defaultPrintMode;

        const copies = useOverride
            ? normalizeCopies(override.copies, settings.reports.defaultCopies)
            : settings.reports.defaultCopies;

        // Smart printer resolution: specific report printer -> default report printer -> cashier printer for thermal -> OS default
        let printerName = (dev.reportPrinters && dev.reportPrinters[reportKey]) || '';
        if (!printerName) {
            if (isThermalPaperSize(paperSize)) {
                printerName = resolveCustomerPrinterName(storage) || dev.defaultReportPrinter || '';
            } else {
                printerName = dev.defaultReportPrinter || '';
            }
        }

        return {
            reportKey,
            title: catalogItem ? catalogItem.title : 'تقرير النظام',
            paperSize,
            isThermal: isThermalPaperSize(paperSize),
            orientation: isThermalPaperSize(paperSize) ? 'portrait' : orientation,
            printMode,
            copies,
            printerName,
            showHeaderBranding: settings.reports.showHeaderBranding !== false,
            showSummaryKpis: settings.reports.showSummaryKpis !== false,
            isCustomOverride: useOverride,
        };
    }

    function detectCurrentPageReportKey() {
        try {
            if (typeof window === 'undefined' || !window.location) return 'sales';
            const pathname = String(window.location.pathname || '');
            const file = pathname.split('/').pop().split('\\').pop().toLowerCase();
            return PAGE_TO_REPORT_KEY[file] || 'sales';
        } catch (_) {
            return 'sales';
        }
    }

    // =========================================================================
    // 3. WAITER / DEPARTMENT TICKET SPLITTING ENGINE (SAME ORDER/INVOICE NUMBER!)
    // =========================================================================

    /**
     * يقسم أصناف الطلب حسب أقسام المنيو بدقة مع الحفاظ الكامل على نفس رقم الفاتورة والطلب.
     */
    function groupOrderItemsByCategory(order, products, categories, waiterCfg) {
        const cfg = waiterCfg && typeof waiterCfg === 'object' ? waiterCfg : getDefaultPrintSettings().waiterTicket;
        const items = Array.isArray(order && order.items) ? order.items : [];
        const prodList = Array.isArray(products) ? products : [];
        const catList = Array.isArray(categories) ? categories : [];
        const excludedSet = new Set((cfg.excludedCategoryIds || []).map((id) => String(id)));
        const fallbackName = String(cfg.fallbackCategoryName || 'أصناف عامة').trim() || 'أصناف عامة';

        const prodById = new Map();
        prodList.forEach((p) => {
            if (p && p.id != null) prodById.set(String(p.id).trim(), p);
        });
        const catById = new Map();
        catList.forEach((c) => {
            if (c && c.id != null) catById.set(String(c.id).trim(), c);
        });

        const groupsMap = new Map();

        items.forEach((itm) => {
            if (!itm) return;
            const qty = Number(itm.qty) || 0;
            if (qty <= 0) return;

            const prod = prodById.get(String(itm.id || '').trim()) || null;
            const resolvedCatId = String(
                (itm.categoryId != null && itm.categoryId !== '' ? itm.categoryId : '') ||
                (prod && prod.categoryId != null ? prod.categoryId : '')
            ).trim();

            const catObj = resolvedCatId ? (catById.get(resolvedCatId) || null) : null;
            if (resolvedCatId && excludedSet.has(resolvedCatId)) {
                return; // قسم مستثنى من فاتورة المباشر
            }

            const groupKey = catObj
                ? String(catObj.id)
                : (resolvedCatId || (itm.categoryName ? 'NAME_' + String(itm.categoryName).trim() : '__uncategorized__'));

            const categoryName = (catObj && (catObj.nameAr || catObj.nameEn))
                || String(itm.categoryName || '').trim()
                || fallbackName;

            const categoryOrder = catObj && Number.isFinite(Number(catObj.order))
                ? Number(catObj.order)
                : 999999;

            const categoryPrinters = catObj && Array.isArray(catObj.printers)
                ? catObj.printers.map((p) => String(p || '').trim()).filter(Boolean)
                : [];

            if (!groupsMap.has(groupKey)) {
                groupsMap.set(groupKey, {
                    categoryId: catObj ? String(catObj.id) : (resolvedCatId || '__uncategorized__'),
                    categoryName,
                    categoryOrder,
                    categoryPrinters,
                    items: [],
                });
            }
            groupsMap.get(groupKey).items.push({
                id: itm.id,
                name: String(itm.name || (prod && prod.nameAr) || 'صنف').trim(),
                qty,
                price: Number(itm.price) || 0,
                notes: String(itm.notes || itm.note || '').trim(),
            });
        });

        return Array.from(groupsMap.values()).sort((a, b) => {
            if (a.categoryOrder !== b.categoryOrder) return a.categoryOrder - b.categoryOrder;
            return a.categoryName.localeCompare(b.categoryName, 'ar');
        });
    }

    /**
     * يبني HTML لفاتورة المباشر (تجهيز قسم منفصل أو موحدة) بنفس رقم الفاتورة والطلب
     * ويدعم مقاسات: 80mm / 58mm / A4 / A5
     */
    function buildWaiterTicketHTML(payload) {
        const p = payload && typeof payload === 'object' ? payload : {};
        const paperSize = normalizePaperSize(p.paperSize, '80mm');
        const is58 = paperSize === '58mm';
        const isThermal = isThermalPaperSize(paperSize);
        const widthMm = is58 ? 58 : (paperSize === '80mm' ? 80 : (paperSize === 'A5' ? 148 : 210));

        const restName = escapeHtml(p.restName || 'Mister Smart');
        const logoBase64 = p.showLogo && p.logoBase64 ? p.logoBase64 : '';
        const orderIdDisplay = escapeHtml(normalizeOrderIdDisplay(p.orderId));
        const orderType = escapeHtml(p.orderType || 'محلي');
        const tableLabel = escapeHtml(p.tableText || '');
        const cashierName = p.showCashier !== false && p.cashierName ? escapeHtml(p.cashierName) : '';
        const dateText = escapeHtml(p.date || '');
        const orderNotes = p.showOrderNotes !== false && p.orderNotes ? escapeHtml(p.orderNotes) : '';
        const showPrices = p.showPrices === true;
        const slipIndex = Number(p.slipIndex) || 1;
        const totalSlips = Number(p.totalSlips) || 1;
        const isSplit = p.isSplit !== false;
        const categoryName = escapeHtml(p.categoryName || 'المطبخ');
        const showSectionBadge = p.showSectionBadge !== false && isSplit && totalSlips > 1;

        const sections = Array.isArray(p.sections) && p.sections.length > 0
            ? p.sections
            : [{ categoryName: p.categoryName || 'الأصناف', items: Array.isArray(p.items) ? p.items : [] }];

        const totalQty = sections.reduce((sum, sec) =>
            sum + (sec.items || []).reduce((s2, it) => s2 + (Number(it.qty) || 0), 0), 0);

        const bodyRowsHtml = sections.map((sec) => {
            const showGroupHeading = !isSplit && sections.length > 1;
            const groupHeader = showGroupHeading
                ? `<tr class="group-row"><td colspan="${showPrices ? 3 : 2}">▸ قسم: ${escapeHtml(sec.categoryName)}</td></tr>`
                : '';
            const rows = (sec.items || []).map((it) => `
                <tr class="ticket-item-row">
                    <td class="item-name-cell">
                        <div class="item-title">● ${escapeHtml(it.name)}</div>
                        ${it.notes ? `<div class="item-note">ملاحظة: ${escapeHtml(it.notes)}</div>` : ''}
                    </td>
                    <td class="item-qty-cell">${escapeHtml(it.qty)}</td>
                    ${showPrices ? `<td class="item-price-cell">${escapeHtml(formatMoney((Number(it.price) || 0) * (Number(it.qty) || 0)))}</td>` : ''}
                </tr>
            `).join('');
            return groupHeader + rows;
        }).join('');

        const pageRule = isThermal
            ? `@page { size: ${widthMm}mm auto; margin: 0; }`
            : `@page { size: ${paperSize} portrait; margin: ${paperSize === 'A5' ? '8mm' : '12mm'}; }`;

        const baseFontPt = is58 ? 8.5 : (isThermal ? 10 : (paperSize === 'A5' ? 11 : 12));
        const itemFontPt = is58 ? 10.5 : (isThermal ? 12.5 : (paperSize === 'A5' ? 13 : 14));
        const qtyFontPt = is58 ? 15 : (isThermal ? 20 : 18);
        const padSide = is58 ? '2.5mm' : (isThermal ? '4.5mm' : '0');

        return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>فاتورة مباشر — ${orderIdDisplay}</title>
<style>
    *, *::before, *::after {
        margin: 0; padding: 0; box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
    }
    ${pageRule}
    html { -webkit-text-size-adjust: none; text-size-adjust: none; overflow: visible; }
    body {
        width: 100%;
        ${isThermal ? `max-width: ${widthMm}mm; margin: 0 auto;` : 'max-width: 100%; margin: 0;'}
        background: #ffffff;
        color: #000000;
        direction: rtl;
        unicode-bidi: embed;
        font-family: 'Cairo', 'Segoe UI', 'Tahoma', 'Arial', sans-serif;
        font-size: ${baseFontPt}pt;
        line-height: 1.4;
        text-align: center;
        word-break: break-word;
        overflow-wrap: anywhere;
    }
    .ticket-wrap {
        width: 100%;
        padding: ${isThermal ? `3mm ${padSide} 4mm ${is58 ? '2.5mm' : '5.5mm'}` : '4mm 2mm'};
    }
    .ticket-logo {
        width: ${is58 ? '18mm' : '24mm'};
        height: ${is58 ? '18mm' : '24mm'};
        object-fit: contain;
        margin: 0 auto 2mm auto;
        display: block;
        filter: grayscale(100%);
    }
    .rest-name {
        font-size: ${is58 ? '9pt' : '10pt'};
        font-weight: 700;
        color: #333333;
        margin-bottom: 1.5mm;
    }
    .ticket-badge-row {
        display: flex;
        justify-content: center;
        align-items: center;
        gap: 2mm;
        flex-wrap: wrap;
        margin-bottom: 2mm;
    }
    .ticket-kind {
        font-size: ${is58 ? '8.5pt' : '9.5pt'};
        font-weight: 800;
        border: 1.5px solid #000;
        padding: 0.8mm 2.5mm;
        border-radius: 3px;
    }
    .slip-counter {
        font-size: ${is58 ? '8.5pt' : '9.5pt'};
        font-weight: 900;
        background: #f1f5f9;
        border: 1.5px solid #000;
        padding: 0.8mm 2.5mm;
        border-radius: 3px;
        font-variant-numeric: tabular-nums;
    }
    .dept-banner {
        background: #000000;
        color: #ffffff;
        font-size: ${is58 ? '13pt' : (isThermal ? '16pt' : '18pt')};
        font-weight: 900;
        padding: ${is58 ? '2mm 2mm' : '2.5mm 4mm'};
        margin: 1.5mm 0 2.5mm 0;
        border-radius: 4px;
        letter-spacing: 0.01em;
    }
    .order-id-box {
        border: 2px solid #000000;
        border-radius: 4px;
        padding: 1.8mm 2.5mm;
        margin-bottom: 2mm;
        background: #f8fafc;
    }
    .order-id-label {
        font-size: ${is58 ? '7.5pt' : '8.5pt'};
        font-weight: 700;
        color: #333333;
    }
    .order-id-num {
        font-size: ${is58 ? '13pt' : '16pt'};
        font-weight: 900;
        font-variant-numeric: tabular-nums;
        direction: ltr;
        display: inline-block;
    }
    .meta-grid {
        text-align: right;
        font-size: ${is58 ? '8.5pt' : '9.5pt'};
        margin: 2mm 0;
        padding: 1.5mm 0;
        border-top: 1.5px dashed #000;
        border-bottom: 1.5px dashed #000;
    }
    .meta-line {
        display: flex;
        justify-content: space-between;
        gap: 2mm;
        padding: 0.5mm 0;
    }
    .meta-line strong { font-weight: 800; }
    .table-highlight {
        margin: 2mm 0;
        padding: 1.8mm;
        border: 2px solid #000;
        font-size: ${is58 ? '11pt' : '13pt'};
        font-weight: 900;
        background: #ffffff;
    }
    .notes-box {
        margin: 2mm 0;
        padding: 2mm;
        border: 1.5px dashed #000;
        background: #f8fafc;
        font-size: ${is58 ? '9pt' : '10.5pt'};
        font-weight: 800;
        text-align: right;
    }
    .items-table {
        width: 100%;
        border-collapse: collapse;
        margin: 2.5mm 0;
        border: 1.5px solid #000000;
        table-layout: fixed;
    }
    .items-table thead th {
        background: #eaeaea;
        border: 1px solid #000000;
        padding: 1.5mm;
        font-size: ${is58 ? '8pt' : '9.5pt'};
        font-weight: 800;
    }
    .items-table thead th:first-child { text-align: right; }
    .items-table thead th.qty-col { width: ${is58 ? '14mm' : (isThermal ? '18mm' : '24mm')}; text-align: center; }
    .items-table thead th.price-col { width: ${is58 ? '17mm' : (isThermal ? '21mm' : '32mm')}; text-align: left; }
    .group-row td {
        background: #111111;
        color: #ffffff;
        font-weight: 900;
        font-size: ${is58 ? '9.5pt' : '11pt'};
        padding: 1.5mm 2mm;
        text-align: right;
    }
    .ticket-item-row td {
        border: 1px solid #000000;
        vertical-align: middle;
    }
    .item-name-cell {
        text-align: right;
        padding: 2mm 2mm;
        font-size: ${itemFontPt}pt;
        font-weight: 800;
    }
    .item-note {
        font-size: ${is58 ? '7.5pt' : '8.5pt'};
        font-weight: 600;
        color: #333;
        margin-top: 1mm;
    }
    .item-qty-cell {
        text-align: center;
        font-size: ${qtyFontPt}pt;
        font-weight: 900;
        padding: 1.5mm;
        font-variant-numeric: tabular-nums;
    }
    .item-price-cell {
        text-align: left;
        font-size: ${is58 ? '8pt' : '9pt'};
        font-weight: 700;
        padding: 1.5mm;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
    }
    .ticket-footer {
        border-top: 1.5px dashed #000;
        margin-top: 2.5mm;
        padding-top: 2mm;
        font-size: ${is58 ? '7.5pt' : '8.5pt'};
        font-weight: 700;
        color: #333;
    }
</style>
</head>
<body>
<div class="ticket-wrap">
    ${logoBase64 ? `<img src="${logoBase64}" alt="Logo" class="ticket-logo">` : ''}
    <div class="rest-name">${restName}</div>
    <div class="ticket-badge-row">
        <span class="ticket-kind">${isSplit ? 'فاتورة مباشر — تجهيز قسم' : 'فاتورة مباشر — تجهيز الطلب'}</span>
        ${showSectionBadge ? `<span class="slip-counter">ورقة ${slipIndex} من ${totalSlips}</span>` : ''}
    </div>

    <div class="dept-banner">${isSplit ? `قسم: ${categoryName}` : 'كامل أقسام الطلب'}</div>

    <div class="order-id-box">
        <div class="order-id-label">رقم الفاتورة / الطلب</div>
        <div class="order-id-num">${orderIdDisplay}</div>
    </div>

    ${tableLabel ? `<div class="table-highlight">${tableLabel}</div>` : ''}

    <div class="meta-grid">
        <div class="meta-line"><span>نوع الطلب:</span><strong>${orderType}</strong></div>
        ${cashierName ? `<div class="meta-line"><span>المباشر / الكاشير:</span><strong>${cashierName}</strong></div>` : ''}
        ${dateText ? `<div class="meta-line"><span>الوقت والتاريخ:</span><strong dir="ltr">${dateText}</strong></div>` : ''}
        <div class="meta-line"><span>إجمالي الكميات بالقسم:</span><strong>${totalQty}</strong></div>
    </div>

    ${orderNotes ? `<div class="notes-box">ملاحظات الطلب: ${orderNotes}</div>` : ''}

    <table class="items-table">
        <thead>
            <tr>
                <th>الصنف</th>
                <th class="qty-col">الكمية</th>
                ${showPrices ? '<th class="price-col">السعر</th>' : ''}
            </tr>
        </thead>
        <tbody>
            ${bodyRowsHtml}
        </tbody>
    </table>

    <div class="ticket-footer">
        ${isSplit
            ? `فاتورة قسم (${categoryName}) — تابعة لرقم الفاتورة الموحد ${orderIdDisplay}`
            : `فاتورة تجهيز الطلب رقم ${orderIdDisplay}`}
    </div>
</div>
</body>
</html>`;
    }

    /**
     * يُنشئ خطة الطباعة لفواتير المباشر (بدون تنفيذ IPC — قابلة للاختبار المباشر)
     */
    function buildWaiterPrintJobs(order, products, categories, options) {
        const opts = options && typeof options === 'object' ? options : {};
        const storage = opts.storage;
        const settings = opts.printSettings || getPrintSettings(storage);
        const waiterCfg = settings.waiterTicket;
        if (!waiterCfg || waiterCfg.mode === 'off') return [];

        const branding = getRestaurantBranding(storage);
        const waiterPrinter = opts.waiterPrinter != null ? opts.waiterPrinter : resolveWaiterPrinterName(storage);
        const grouped = groupOrderItemsByCategory(order, products, categories, waiterCfg);
        if (grouped.length === 0) return [];

        const commonMeta = {
            restName: branding.restName,
            logoBase64: opts.logoBase64 || '',
            orderId: order && order.orderId ? order.orderId : '',
            orderType: opts.orderTypeLabel || (order && order.type) || 'محلي',
            tableText: opts.tableText || (order && order.table ? 'طاولة: ' + order.table : ''),
            cashierName: (order && (order.cashier || order.emp)) || '',
            date: (order && order.date) || new Date().toLocaleString('ar-SA-u-nu-latn'),
            orderNotes: (order && (order.orderNotes || order.notes)) || '',
            paperSize: waiterCfg.paperSize,
            showLogo: waiterCfg.showLogo === true,
            showPrices: waiterCfg.showPrices === true,
            showCashier: waiterCfg.showCashier !== false,
            showSectionBadge: waiterCfg.showSectionBadge !== false,
            showOrderNotes: waiterCfg.showOrderNotes !== false,
        };

        const jobs = [];

        if (waiterCfg.mode === 'split_by_category') {
            const totalSlips = grouped.length;
            grouped.forEach((grp, idx) => {
                const targetPrinters = (waiterCfg.categoryPrinterBehavior === 'prefer_category_printer' && grp.categoryPrinters.length > 0)
                    ? grp.categoryPrinters
                    : [waiterPrinter];

                const html = buildWaiterTicketHTML({
                    ...commonMeta,
                    isSplit: true,
                    categoryName: grp.categoryName,
                    items: grp.items,
                    slipIndex: idx + 1,
                    totalSlips,
                });

                targetPrinters.forEach((printerName) => {
                    jobs.push({
                        kind: 'waiter_split',
                        orderId: commonMeta.orderId,
                        categoryId: grp.categoryId,
                        categoryName: grp.categoryName,
                        slipIndex: idx + 1,
                        totalSlips,
                        printerName: printerName || '',
                        paperSize: waiterCfg.paperSize,
                        copies: waiterCfg.copies || 1,
                        html,
                    });
                });
            });
            return jobs;
        }

        if (waiterCfg.mode === 'combined') {
            const html = buildWaiterTicketHTML({
                ...commonMeta,
                isSplit: false,
                categoryName: 'كامل الطلب',
                sections: grouped,
                slipIndex: 1,
                totalSlips: 1,
            });
            jobs.push({
                kind: 'waiter_combined',
                orderId: commonMeta.orderId,
                categoryId: '__all__',
                categoryName: 'كامل الطلب',
                slipIndex: 1,
                totalSlips: 1,
                printerName: waiterPrinter || '',
                paperSize: waiterCfg.paperSize,
                copies: waiterCfg.copies || 1,
                html,
            });
            return jobs;
        }

        if (waiterCfg.mode === 'category_printers_only') {
            const byPrinter = new Map();
            grouped.forEach((grp) => {
                if (!grp.categoryPrinters.length) return;
                grp.categoryPrinters.forEach((pName) => {
                    if (!byPrinter.has(pName)) byPrinter.set(pName, []);
                    byPrinter.get(pName).push(grp);
                });
            });
            let slipIdx = 0;
            const totalSlips = byPrinter.size;
            for (const [pName, sections] of byPrinter.entries()) {
                slipIdx++;
                const singleCat = sections.length === 1;
                const html = buildWaiterTicketHTML({
                    ...commonMeta,
                    isSplit: singleCat,
                    categoryName: singleCat ? sections[0].categoryName : 'تجهيز الطلب',
                    sections,
                    slipIndex: slipIdx,
                    totalSlips,
                });
                jobs.push({
                    kind: 'category_printer',
                    orderId: commonMeta.orderId,
                    categoryId: singleCat ? sections[0].categoryId : '__multi__',
                    categoryName: singleCat ? sections[0].categoryName : 'تجهيز الطلب',
                    slipIndex: slipIdx,
                    totalSlips,
                    printerName: pName,
                    paperSize: waiterCfg.paperSize,
                    copies: waiterCfg.copies || 1,
                    html,
                });
            }
        }

        return jobs;
    }

    async function sendToElectronPrint(payload) {
        try {
            if (typeof require === 'function') {
                const electron = require('electron');
                if (electron && electron.ipcRenderer && typeof electron.ipcRenderer.invoke === 'function') {
                    return await electron.ipcRenderer.invoke('print-to-device', payload);
                }
            }
        } catch (err) {
            console.error('[MisterSmartPrint] IPC print error:', err);
            return { success: false, error: err && err.message ? err.message : String(err) };
        }
        return { success: false, error: 'طباعة Electron غير متاحة في المتصفح.' };
    }

    async function printWaiterTickets(order, products, categories, options) {
        const opts = options && typeof options === 'object' ? options : {};
        const logoBase64 = opts.logoBase64 || await resolveLogoBase64(opts.storage, '');
        const jobs = buildWaiterPrintJobs(order, products, categories, { ...opts, logoBase64 });
        const results = [];
        for (const job of jobs) {
            const res = await sendToElectronPrint({
                html: job.html,
                printerName: job.printerName,
                paperSize: job.paperSize,
                orientation: 'portrait',
                copies: job.copies,
                silent: true,
                jobLabel: `waiter:${job.categoryName}:${job.orderId}`,
            });
            results.push({ ...job, result: res });
        }
        return results;
    }

    // =========================================================================
    // 4. CUSTOMER INVOICE MULTI-PAPER BUILDER (80mm / 58mm / A4 / A5) + STRICT VAT
    // =========================================================================

    function buildCustomerInvoiceHTML(params) {
        const p = params && typeof params === 'object' ? params : {};
        const storage = p.storage;
        const printCfg = (p.printSettings && p.printSettings.customerInvoice)
            ? p.printSettings.customerInvoice
            : getPrintSettings(storage).customerInvoice;

        const paperSize = normalizePaperSize(p.paperSize || printCfg.paperSize, '80mm');
        const is58 = paperSize === '58mm';
        const isThermal = isThermalPaperSize(paperSize);
        const widthMm = is58 ? 58 : (paperSize === '80mm' ? 80 : (paperSize === 'A5' ? 148 : 210));

        const branding = getRestaurantBranding(storage);
        const restName = escapeHtml(p.restName || branding.restName);
        const restBranch = (printCfg.showBranch !== false) ? escapeHtml(p.restBranch != null ? p.restBranch : branding.branch) : '';
        const restPhone = (printCfg.showPhone !== false) ? escapeHtml(p.restPhone != null ? p.restPhone : branding.phone) : '';
        const logoBase64 = (printCfg.showLogo !== false && p.logoBase64) ? p.logoBase64 : '';

        // Strict VAT determination: ONLY show tax when taxEnabled === true (positive rate > 0)
        const taxCfg = getSystemTaxConfig(storage);
        let taxEnabled;
        if (typeof p.taxEnabled === 'boolean') {
            taxEnabled = p.taxEnabled;
        } else if (taxCfg.hasExplicitSettings) {
            taxEnabled = taxCfg.enabled;
        } else {
            taxEnabled = isNonZeroMoneyDisplay(p.taxText);
        }

        const rawTaxNumber = String(p.restTax != null ? p.restTax : branding.taxNumber).trim();
        const showTaxNumber = taxEnabled && Boolean(rawTaxNumber);

        const orderType = escapeHtml(p.orderType || 'محلي');
        const tableText = escapeHtml(p.tableText || '');
        const orderIdDisplay = escapeHtml(normalizeOrderIdDisplay(p.orderId));
        const dateText = escapeHtml(p.date || '');
        const cashierName = (printCfg.showCashier !== false && p.cashierName) ? escapeHtml(p.cashierName) : '';
        const notesText = (printCfg.showNotes !== false && p.notesText) ? escapeHtml(p.notesText) : '';
        const itemsHtml = p.itemsHtml || '';
        const rawSubtotalText = p.subtotalText || p.totalText || '';
        const discountText = p.discountText || '';
        const showDiscount = isNonZeroMoneyDisplay(discountText);
        const taxLabel = escapeHtml(p.taxLabel || (taxCfg.percent > 0 ? `قيمة الضريبة المضافة (${taxCfg.percent}%):` : 'قيمة الضريبة المضافة:'));
        const taxText = escapeHtml(p.taxText || '');
        const totalText = escapeHtml(p.totalText || '');
        let computedSubtotal = rawSubtotalText;
        try {
            const _calcTotal = parseFloat(String(p.totalText || '').replace(/[^\d.-]/g, ''));
            const _calcTax = taxEnabled ? (parseFloat(String(p.taxText || '').replace(/[^\d.-]/g, '')) || 0) : 0;
            const _calcDis = parseFloat(String(discountText || '').replace(/[^\d.-]/g, '')) || 0;
            if (Number.isFinite(_calcTotal)) {
                const rawSub = _calcTotal - _calcTax + _calcDis;
                if (rawSub >= 0) {
                    const curMatch = String(p.totalText || '').match(/[^\d.\s,-]+/g);
                    const curSym = curMatch ? curMatch.join('').trim() : '';
                    computedSubtotal = rawSub.toFixed(2) + (curSym ? ' ' + curSym : '');
                }
            }
        } catch (_) {}
        const subtotalText = escapeHtml(computedSubtotal);
        const paymentText = escapeHtml(p.paymentText || '');
        const qrSrc = (printCfg.showQr !== false && taxEnabled && p.qrSrc && String(p.qrSrc).length > 100) ? p.qrSrc : '';
        const footerMessage = printCfg.showFooter !== false ? escapeHtml(p.footerMessage || branding.footerMessage) : '';
        const footerLine = escapeHtml(p.footerLine != null ? p.footerLine : branding.footerLine);

        const totalLabelText = taxEnabled ? 'الإجمالي النهائي (شامل الضريبة):' : 'الإجمالي النهائي:';

        const pageRule = isThermal
            ? `@page { size: ${widthMm}mm auto; margin: 0; }`
            : `@page { size: ${paperSize} ${printCfg.orientation === 'landscape' ? 'landscape' : 'portrait'}; margin: ${paperSize === 'A5' ? '8mm' : '12mm'}; }`;

        if (!isThermal) {
            // Executive A4 / A5 Invoice Layout
            const isA5 = paperSize === 'A5';
            return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>فاتورة ${orderIdDisplay}</title>
<style>
    *, *::before, *::after { margin: 0; padding: 0; box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    ${pageRule}
    body {
        font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
        background: #ffffff;
        color: #0f172a;
        direction: rtl;
        font-size: ${isA5 ? '9.5pt' : '10.5pt'};
        line-height: 1.5;
    }
    .inv-sheet { width: 100%; padding: ${isA5 ? '3mm' : '4mm'}; }
    .inv-header {
        display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;
        border-bottom: 2.5px solid #0f172a; padding-bottom: 12px; margin-bottom: 14px;
    }
    .brand-col { display: flex; align-items: center; gap: 12px; }
    .brand-logo { width: ${isA5 ? '56px' : '74px'}; height: ${isA5 ? '56px' : '74px'}; object-fit: contain; border-radius: 10px; }
    .brand-name { font-size: ${isA5 ? '16pt' : '20pt'}; font-weight: 900; color: #0f172a; line-height: 1.2; }
    .brand-meta { font-size: ${isA5 ? '8.5pt' : '9.5pt'}; color: #475569; margin-top: 2px; }
    .inv-meta-box {
        background: #f8fafc; border: 1.5px solid #cbd5e1; border-radius: 10px;
        padding: 10px 14px; min-width: ${isA5 ? '160px' : '220px'}; text-align: right;
    }
    .inv-badge {
        display: inline-block; background: #0f172a; color: #fff; font-weight: 800;
        font-size: ${isA5 ? '8.5pt' : '9.5pt'}; padding: 2px 10px; border-radius: 6px; margin-bottom: 6px;
    }
    .inv-meta-row { display: flex; justify-content: space-between; gap: 10px; font-size: ${isA5 ? '8.5pt' : '9.5pt'}; margin-top: 3px; }
    .inv-meta-row strong { font-weight: 800; font-variant-numeric: tabular-nums; }
    .notes-strip {
        margin: 10px 0; padding: 8px 12px; border: 1.5px dashed #64748b;
        background: #f8fafc; border-radius: 8px; font-weight: 700;
    }
    .items-table { width: 100%; border-collapse: collapse; margin: 14px 0; }
    .items-table thead th {
        background: #0f172a; color: #ffffff; padding: ${isA5 ? '7px 8px' : '10px 12px'};
        font-weight: 800; font-size: ${isA5 ? '9pt' : '10pt'}; text-align: center;
    }
    .items-table thead th:first-child { text-align: right; }
    .items-table tbody td {
        padding: ${isA5 ? '7px 8px' : '9px 12px'}; border-bottom: 1px solid #e2e8f0;
        text-align: center; vertical-align: middle; font-size: ${isA5 ? '9pt' : '10pt'};
    }
    .items-table tbody tr:nth-child(even) td { background: #f8fafc; }
    .items-table tbody td:first-child, .items-table .item-name { text-align: right !important; font-weight: 700; }
    .items-table .item-price { text-align: left !important; font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .bottom-grid {
        display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;
        margin-top: 16px; break-inside: avoid;
    }
    .qr-box { text-align: center; }
    .qr-box img { width: ${isA5 ? '90px' : '116px'}; height: ${isA5 ? '90px' : '116px'}; border: 1px solid #cbd5e1; padding: 4px; border-radius: 8px; }
    .totals-card {
        width: ${isA5 ? '220px' : '300px'}; margin-right: auto;
        border: 1.5px solid #cbd5e1; border-radius: 10px; padding: 12px 14px; background: #f8fafc;
    }
    .tot-row { display: flex; justify-content: space-between; gap: 10px; padding: 4px 0; font-size: ${isA5 ? '9pt' : '10pt'}; }
    .tot-row strong { font-variant-numeric: tabular-nums; }
    .tot-row.grand {
        border-top: 2px solid #0f172a; margin-top: 8px; padding-top: 8px;
        font-size: ${isA5 ? '11pt' : '13pt'}; font-weight: 900; color: #0f172a;
    }
    .pay-pill {
        margin-top: 10px; text-align: center; padding: 6px 10px;
        border: 1.5px solid #0f172a; border-radius: 8px; font-weight: 800; background: #ffffff;
    }
    .inv-footer {
        margin-top: 22px; padding-top: 10px; border-top: 1px solid #cbd5e1;
        text-align: center; color: #475569; font-size: ${isA5 ? '8.5pt' : '9.5pt'};
    }
    .inv-footer .thanks { font-weight: 800; color: #0f172a; margin-bottom: 3px; }
</style>
</head>
<body>
<div class="inv-sheet">
    <div class="inv-header">
        <div class="brand-col">
            ${logoBase64 ? `<img src="${logoBase64}" alt="Logo" class="brand-logo">` : ''}
            <div>
                <div class="brand-name">${restName}</div>
                ${showTaxNumber ? `<div class="brand-meta">الرقم الضريبي: <span dir="ltr">${escapeHtml(rawTaxNumber)}</span></div>` : ''}
                ${restBranch ? `<div class="brand-meta">${restBranch}</div>` : ''}
                ${restPhone ? `<div class="brand-meta">هاتف: <span dir="ltr">${restPhone}</span></div>` : ''}
            </div>
        </div>
        <div class="inv-meta-box">
            <div class="inv-badge">${taxEnabled ? 'فاتورة ضريبية مبسطة' : 'فاتورة مبيعات'}</div>
            <div class="inv-meta-row"><span>رقم الفاتورة:</span><strong dir="ltr">${orderIdDisplay}</strong></div>
            <div class="inv-meta-row"><span>نوع الطلب:</span><strong>${orderType}</strong></div>
            ${tableText ? `<div class="inv-meta-row"><span>الطاولة:</span><strong>${tableText}</strong></div>` : ''}
            ${cashierName ? `<div class="inv-meta-row"><span>الكاشير:</span><strong>${cashierName}</strong></div>` : ''}
            ${dateText ? `<div class="inv-meta-row"><span>التاريخ:</span><strong dir="ltr">${dateText}</strong></div>` : ''}
        </div>
    </div>

    ${notesText ? `<div class="notes-strip">ملاحظات: ${notesText}</div>` : ''}

    <table class="items-table">
        <thead>
            <tr>
                <th>الصنف</th>
                <th style="width:75px;">الكمية</th>
                <th style="width:120px;text-align:left;">الإجمالي</th>
            </tr>
        </thead>
        <tbody>${itemsHtml}</tbody>
    </table>

    <div class="bottom-grid">
        <div class="totals-card">
            <div class="tot-row"><span>مجموع الأصناف:</span><strong>${subtotalText}</strong></div>
            ${showDiscount ? `<div class="tot-row"><span>الخصم:</span><strong>${escapeHtml(discountText)}</strong></div>` : ''}
            ${taxEnabled ? `<div class="tot-row"><span>${taxLabel}</span><strong>${taxText}</strong></div>` : ''}
            <div class="tot-row grand"><span>${totalLabelText}</span><strong>${totalText}</strong></div>
            ${paymentText ? `<div class="pay-pill">طريقة الدفع: ${paymentText}</div>` : ''}
        </div>
        ${qrSrc ? `<div class="qr-box"><img src="${qrSrc}" alt="QR"></div>` : ''}
    </div>

    <div class="inv-footer">
        ${footerMessage ? `<div class="thanks">${footerMessage}</div>` : ''}
        <div>${footerLine}</div>
    </div>
</div>
</body>
</html>`;
        }

        // Thermal 80mm / 58mm Customer Receipt Layout
        const padLeft = is58 ? '2.5mm' : '4mm';
        const padRight = is58 ? '3mm' : '6mm';
        const logoMm = is58 ? '20mm' : '29mm';
        const basePt = is58 ? '8.5pt' : '10.5pt';
        const tblPt = is58 ? '8pt' : '9.5pt';

        return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
    *, *::before, *::after {
        margin: 0; padding: 0; box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
    }
    ${pageRule}
    html { -webkit-text-size-adjust: none; text-size-adjust: none; overflow: visible; }
    body {
        width: 100%;
        max-width: ${widthMm}mm;
        margin: 0 auto;
        padding: 0;
        background: #ffffff;
        color: #000000;
        direction: rtl;
        unicode-bidi: embed;
        font-family: 'Cairo', 'Segoe UI', 'Arial', 'Tahoma', sans-serif;
        text-align: center;
        line-height: 1.4;
        font-size: ${basePt};
        -webkit-font-smoothing: antialiased;
        overflow: visible;
        word-break: break-word;
        overflow-wrap: anywhere;
    }
    .receipt-wrapper {
        width: 100%;
        padding: 3mm ${padRight} 3mm ${padLeft};
        margin: 0 auto;
        box-sizing: border-box;
    }
    .store-logo {
        width: ${logoMm}; height: ${logoMm};
        max-width: ${logoMm}; max-height: ${logoMm};
        object-fit: contain; display: block;
        margin: 0 auto 2mm auto;
        filter: grayscale(100%);
        image-rendering: -webkit-optimize-contrast;
        image-rendering: crisp-edges;
    }
    .store-name { font-size: ${is58 ? '13px' : '16px'}; font-weight: 900; margin: 1.5mm 0 1mm 0; line-height: 1.2; }
    .store-info { font-size: ${is58 ? '8.5px' : '10px'}; margin: 0.5mm 0; line-height: 1.4; }
    .tax-number { font-size: ${is58 ? '8.5px' : '10px'}; font-weight: 700; margin: 1mm 0; }
    .divider { border-top: 1.5px dashed #000000; margin: 2.5mm 0; width: 100%; }
    .divider-thick { border-top: 2px solid #000000; margin: 2.5mm 0; width: 100%; }
    .order-type { font-size: ${is58 ? '12px' : '14px'}; font-weight: 800; margin: 1.5mm 0 1mm 0; }
    .order-number { font-size: ${is58 ? '11px' : '13px'}; font-weight: 700; margin: 1mm 0; font-variant-numeric: tabular-nums; }
    .order-date { font-size: ${is58 ? '8px' : '9px'}; margin: 1mm 0; text-align: right; }
    .items-table {
        width: 100%; table-layout: fixed; border-collapse: collapse;
        margin: 2mm 0; font-size: ${tblPt}; border: 1.5px solid #000000;
        break-inside: avoid; page-break-inside: avoid;
    }
    .items-table thead th {
        padding: 1.2mm 1mm; border: 1px solid #000000;
        font-weight: 800; font-size: ${is58 ? '7.5pt' : '8.5pt'};
        text-align: center; background: #f0f0f0;
    }
    .items-table tbody td {
        padding: 1.2mm 1mm; text-align: center; vertical-align: middle;
        overflow-wrap: anywhere; word-break: break-word; border: 1px solid #cccccc;
    }
    .item-name { text-align: start !important; font-weight: 600; padding-right: ${is58 ? '1.5mm' : '3mm'} !important; }
    .item-qty { text-align: center !important; font-weight: 700; }
    .item-price { text-align: end !important; font-weight: 600; font-size: ${is58 ? '7.5pt' : '8.5pt'}; white-space: nowrap; }
    .totals-section { margin: 2mm 0; font-size: ${is58 ? '8.5pt' : '10.5pt'}; break-inside: avoid; }
    .total-row { display: flex; justify-content: space-between; align-items: baseline; padding: 0.8mm 0; gap: 2mm; min-width: 0; }
    .total-label { text-align: start; flex: 1; min-width: 0; }
    .total-value { text-align: end; font-weight: 700; flex-shrink: 0; max-width: 52%; font-variant-numeric: tabular-nums; }
    .grand-total { font-size: ${is58 ? '8.5pt' : '9.5pt'}; font-weight: 900; border-top: 2px solid #000000; padding-top: 2mm; margin-top: 1mm; }
    .payment-method {
        font-size: ${is58 ? '9.5pt' : '11pt'}; font-weight: 700;
        margin: 2mm 0; padding: 1.5mm 3mm; border: 1.5px solid #000000;
        display: inline-block; min-width: ${is58 ? '32mm' : '42mm'};
    }
    .qr-container { margin: 3mm auto; text-align: center; break-inside: avoid; }
    .qr-code { width: ${is58 ? '22mm' : '28mm'}; height: ${is58 ? '22mm' : '28mm'}; margin: 0 auto; display: block; image-rendering: pixelated; }
    .footer-message { font-size: ${is58 ? '9pt' : '10.5pt'}; font-weight: 700; margin: 2.5mm 0 1mm 0; line-height: 1.5; }
    .powered-by { font-size: ${is58 ? '6.5pt' : '7.5pt'}; color: #555555; margin: 1mm 0; }
</style>
</head>
<body>
<div class="receipt-wrapper">
    ${logoBase64 ? `<img src="${logoBase64}" alt="Logo" class="store-logo">` : ''}
    <div class="store-name">${restName}</div>
    ${showTaxNumber ? `<div class="tax-number">الرقم الضريبي: ${escapeHtml(rawTaxNumber)}</div>` : ''}
    ${restBranch ? `<div class="store-info">${restBranch}</div>` : ''}
    ${restPhone ? `<div class="store-info">هاتف: ${restPhone}</div>` : ''}

    <div class="divider"></div>

    <div class="order-type">${orderType}</div>
    ${tableText ? `<div class="order-number">${tableText}</div>` : ''}
    <div class="order-number">رقم الطلب: ${orderIdDisplay}</div>
    ${cashierName ? `<div class="store-info">الكاشير: ${cashierName}</div>` : ''}
    <div class="order-date">${dateText}</div>
    ${notesText ? `<div style="margin:2mm 0;padding:1.5mm;border:1px dashed #000;font-weight:700;font-size:${is58 ? '8.5pt' : '10pt'};text-align:center;">ملاحظات: ${notesText}</div>` : ''}

    <div class="divider-thick"></div>

    <table class="items-table">
        <thead>
            <tr>
                <th style="text-align:right;">الصنف</th>
                <th style="width:${is58 ? '9mm' : '11mm'};">كمية</th>
                <th style="width:${is58 ? '16mm' : '21mm'};">السعر</th>
            </tr>
        </thead>
        <tbody>${itemsHtml}</tbody>
    </table>

    <div class="divider-thick"></div>

    <div class="totals-section">
        <div class="total-row">
            <span class="total-label">مجموع الأصناف:</span>
            <span class="total-value">${subtotalText}</span>
        </div>
        ${showDiscount ? `
        <div class="total-row">
            <span class="total-label">الخصم:</span>
            <span class="total-value">${escapeHtml(discountText)}</span>
        </div>` : ''}
        ${taxEnabled ? `
        <div class="total-row">
            <span class="total-label">${taxLabel}</span>
            <span class="total-value">${taxText}</span>
        </div>` : ''}
        <div class="total-row grand-total">
            <span class="total-label">${totalLabelText}</span>
            <span class="total-value">${totalText}</span>
        </div>
    </div>

    <div class="divider"></div>

    ${paymentText ? `<div class="payment-method">${paymentText}</div>` : ''}

    ${qrSrc ? `<div class="qr-container"><img id="thermal-qr" src="${qrSrc}" class="qr-code" alt="QR"></div>` : ''}

    ${footerMessage ? `<div class="footer-message">${footerMessage}</div>` : ''}
    <div class="powered-by">${footerLine}</div>
</div>
</body>
</html>`;
    }

    // =========================================================================
    // 5. ADAPTIVE REPORT FORMATTER (80mm / 58mm / A4 / A5 / Letter)
    // =========================================================================

    function isElementVisible(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.classList && el.classList.contains('no-print')) return false;
        if (el.hidden) return false;
        if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
            let cur = el;
            while (cur && cur.nodeType === 1 && cur !== document.body) {
                const cs = window.getComputedStyle(cur);
                if (cs.display === 'none' || cs.visibility === 'hidden') return false;
                cur = cur.parentElement;
            }
        }
        return true;
    }

    function cleanCellText(node) {
        if (!node) return '';
        const clone = node.cloneNode(true);
        clone.querySelectorAll('.no-print, button, select, input[type="checkbox"], input[type="button"], .action-btn, .safe-voucher-btns').forEach((n) => n.remove());
        return String(clone.innerText || clone.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function extractTableData(tableEl) {
        if (!tableEl) return null;
        const headers = [];
        const skipIndexes = new Set();

        const theadRow = tableEl.querySelector('thead tr');
        if (theadRow) {
            Array.from(theadRow.children).forEach((th, idx) => {
                const txt = cleanCellText(th);
                const isNoPrint = (th.classList && th.classList.contains('no-print'))
                    || /^(إجراء|إجراءات|الإجراء|خيارات|تحكم|actions?)$/i.test(txt);
                if (isNoPrint) {
                    skipIndexes.add(idx);
                } else {
                    headers.push(txt || `#${idx + 1}`);
                }
            });
        }

        const rows = [];
        const tbodyList = tableEl.querySelectorAll('tbody');
        const bodyRows = tbodyList.length > 0
            ? Array.from(tableEl.querySelectorAll('tbody tr'))
            : Array.from(tableEl.querySelectorAll('tr')).slice(theadRow ? 1 : 0);

        bodyRows.forEach((tr) => {
            if (tr.classList && tr.classList.contains('no-print')) return;
            if (tr.style && tr.style.display === 'none') return;
            const cells = [];
            Array.from(tr.children).forEach((td, idx) => {
                if (skipIndexes.has(idx)) return;
                if (td.classList && td.classList.contains('no-print')) return;
                cells.push(cleanCellText(td));
            });
            const nonEmpty = cells.some((c) => c.length > 0);
            if (nonEmpty) {
                rows.push({
                    cells,
                    isSectionRow: tr.children.length === 1 || (tr.children[0] && Number(tr.children[0].getAttribute('colspan') || 1) >= Math.max(2, headers.length)),
                });
            }
        });

        const footerRows = [];
        tableEl.querySelectorAll('tfoot tr').forEach((tr) => {
            if (tr.classList && tr.classList.contains('no-print')) return;
            if (tr.style && tr.style.display === 'none') return;
            const cells = [];
            Array.from(tr.children).forEach((td, idx) => {
                if (skipIndexes.has(idx)) return;
                if (td.classList && td.classList.contains('no-print')) return;
                const txt = cleanCellText(td);
                if (txt) cells.push(txt);
            });
            if (cells.length) footerRows.push(cells);
        });

        if (headers.length === 0 && rows.length === 0) return null;
        return { headers, rows, footerRows };
    }

    function detectActivePeriodLabel() {
        if (typeof document === 'undefined') return '';
        const periodLabelMap = {
            all: 'كل الفترات', today: 'اليوم', day: 'اليوم', yesterday: 'أمس',
            week: 'هذا الأسبوع', '1week': 'هذا الأسبوع', '7days': 'آخر 7 أيام',
            last10: 'آخر 10 أيام', month: 'هذا الشهر', this_month: 'هذا الشهر',
            last_month: 'الشهر الماضي', quarter: 'هذا الربع', year: 'هذه السنة', custom: 'فترة مخصصة',
        };
        const btn = document.querySelector('.date-btn.active[data-range], .glass-btn.active[data-range]');
        const sel = document.querySelector('select[id*="period-filter"], #filter-period, #history-date-filter, select[id*="date-filter"]');
        let val = '';
        let label = '';
        if (btn) {
            val = btn.getAttribute('data-range') || '';
            label = periodLabelMap[val] || btn.innerText.trim();
        } else if (sel) {
            val = sel.value || '';
            label = periodLabelMap[val] || (sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text.trim() : '');
        }
        if (val === 'custom') {
            const from = document.querySelector('input[id*="date-from"]')?.value || '';
            const to = document.querySelector('input[id*="date-to"]')?.value || '';
            if (from || to) label = `${label} (${from || '...'} → ${to || '...'})`;
        }
        return label;
    }

    function extractPageReportModel(reportKey, customOptions) {
        const opts = customOptions && typeof customOptions === 'object' ? customOptions : {};
        if (typeof document === 'undefined') {
            return {
                title: opts.title || 'تقرير النظام',
                subtitle: opts.subtitle || '',
                meta: opts.meta || [],
                kpis: opts.kpis || [],
                tables: opts.tables || [],
                totals: opts.totals || [],
                notes: opts.notes || '',
            };
        }

        // Trigger beforeprint hooks gently if pages build dedicated print tables (like orders.js / sales.js)
        let title = opts.title || '';
        if (!title) {
            const titleEl = document.getElementById('page-title')
                || document.querySelector('.top-header h2')
                || document.querySelector('.page-title h1')
                || document.querySelector('h2');
            title = titleEl ? cleanCellText(titleEl) : document.title;
        }

        const meta = Array.isArray(opts.meta) ? [...opts.meta] : [];
        const periodLabel = detectActivePeriodLabel();
        if (periodLabel && !meta.some((m) => m.label === 'الفترة')) {
            meta.push({ label: 'الفترة', value: periodLabel });
        }

        // Detect active secondary filter selects (payment method, cashier, warehouse, etc.)
        const payFilter = document.getElementById('exp-payment-filter') || document.querySelector('select[id*="payment-filter"]');
        if (payFilter && payFilter.value && payFilter.value !== 'all') {
            const txt = payFilter.options[payFilter.selectedIndex]?.text?.trim();
            if (txt) meta.push({ label: 'طريقة الدفع', value: txt });
        }
        const cashierFilter = document.querySelector('select[id*="cashier-filter"], #filter-cashier');
        if (cashierFilter && cashierFilter.value && cashierFilter.value !== 'all') {
            const txt = cashierFilter.options[cashierFilter.selectedIndex]?.text?.trim();
            if (txt) meta.push({ label: 'الكاشير', value: txt });
        }

        // Extract KPI summary cards (even if marked no-print on A4 screen, we capture clean summary figures!)
        const kpis = Array.isArray(opts.kpis) ? [...opts.kpis] : [];
        if (kpis.length === 0) {
            const kpiSelectors = '.kpi-card, .stat-box, .pl-kpi-card, .pur-kpi, .cr-kpi-card, .stats-kpi-card, .analytics-kpi';
            document.querySelectorAll(kpiSelectors).forEach((card) => {
                // Skip KPI cards inside hidden views/modals
                let hiddenAncestor = false;
                let cur = card.parentElement;
                while (cur && cur !== document.body) {
                    if (cur.classList && (cur.classList.contains('modal-overlay') || cur.classList.contains('factory-modal-overlay'))) {
                        hiddenAncestor = true; break;
                    }
                    const cs = window.getComputedStyle(cur);
                    if (cs.display === 'none') { hiddenAncestor = true; break; }
                    cur = cur.parentElement;
                }
                if (hiddenAncestor) return;
                const labelEl = card.querySelector('.kpi-title, .kpi-label, .stat-label, .pl-kpi-title, h4, p, span');
                const valEl = card.querySelector('h3, h2, .kpi-value, .kpi-val, .stat-value, strong');
                const lTxt = labelEl ? cleanCellText(labelEl) : '';
                const vTxt = valEl ? cleanCellText(valEl) : '';
                if (lTxt && vTxt && lTxt !== vTxt) {
                    kpis.push({ label: lTxt, value: vTxt });
                }
            });
        }

        // Extract visible tables (or explicit root element if provided)
        const tables = Array.isArray(opts.tables) ? [...opts.tables] : [];
        if (tables.length === 0) {
            const rootScope = opts.rootElement || document.querySelector('.main-content') || document.body;

            // Special dedicated print containers (orders-print-report, stats-print-section, .print-only .pt-table)
            const specialPrintContainers = [
                document.getElementById('orders-print-report'),
                document.getElementById('sales-print-report'),
                document.getElementById('stats-print-section'),
            ].filter((c) => c && c.querySelector('table'));

            const printOnlyPtTables = specialPrintContainers.length === 0
                ? Array.from(rootScope.querySelectorAll('.print-only table.pt-table')).filter((t) => {
                    const sec = t.closest('.pt-section');
                    if (sec && sec.style && sec.style.display === 'none') return false;
                    return true;
                })
                : [];

            const candidateTables = [];
            if (specialPrintContainers.length > 0) {
                specialPrintContainers.forEach((c) => {
                    c.querySelectorAll('table').forEach((t) => {
                        const sec = t.closest('.pt-section');
                        if (sec && sec.style && sec.style.display === 'none') return;
                        candidateTables.push(t);
                    });
                });
            } else if (printOnlyPtTables.length > 0) {
                printOnlyPtTables.forEach((t) => candidateTables.push(t));
            } else {
                rootScope.querySelectorAll('table').forEach((t) => {
                    if (t.closest('.modal-overlay:not(.active), .factory-modal-overlay:not(.active), #print-zone, #exp-voucher-container')) return;
                    if (!isElementVisible(t)) return;
                    candidateTables.push(t);
                });
            }

            candidateTables.forEach((tbl) => {
                const parsed = extractTableData(tbl);
                if (parsed && (parsed.rows.length > 0 || parsed.footerRows.length > 0)) {
                    const ptSec = tbl.closest('.pt-section');
                    const ptTitle = ptSec ? ptSec.querySelector('.pt-title') : null;
                    const panel = tbl.closest('.table-card, .acc-panel, .card, .sales-table-card, .inv-main-table-card, .pl-report-panel');
                    const headingEl = ptTitle || (panel ? panel.querySelector('.table-card-header h3, .acc-panel-title > span, h3, h2') : null);
                    tables.push({
                        title: headingEl ? cleanCellText(headingEl) : '',
                        ...parsed,
                    });
                }
            });

            // Handle Profit & Loss list breakdown (profit-loss.html) which uses ul.pl-breakdown-list instead of <table>
            const plList = rootScope.querySelector('.pl-breakdown-list');
            if (tables.length === 0 && plList && isElementVisible(plList)) {
                const plRows = [];
                plList.querySelectorAll('.pl-breakdown-item').forEach((li) => {
                    const spans = li.querySelectorAll('span');
                    if (spans.length >= 2) {
                        plRows.push({ cells: [cleanCellText(spans[0]), cleanCellText(spans[spans.length - 1])] });
                    }
                });
                const grandBox = rootScope.querySelector('.grand-total-box');
                const grandTitle = grandBox ? cleanCellText(grandBox.querySelector('h4')) : 'النتيجة النهائية';
                const grandVal = grandBox ? cleanCellText(grandBox.querySelector('.huge-amount, #bd-grand-total')) : '';
                if (plRows.length > 0) {
                    tables.push({
                        title: 'تفصيل قائمة الدخل والأرباح والخسائر',
                        headers: ['البند', 'المبلغ'],
                        rows: plRows,
                        footerRows: grandVal ? [[grandTitle, grandVal]] : [],
                    });
                }
            }

            // Handle Balance Sheet view (#view-balance) in acc-reports.html (flex key-value rows)
            const balanceView = document.getElementById('view-balance');
            if (tables.length === 0 && balanceView && isElementVisible(balanceView)) {
                const kvRows = [];
                balanceView.querySelectorAll('div[style*="justify-content:space-between"]').forEach((row) => {
                    const spans = row.querySelectorAll('span, strong');
                    if (spans.length >= 2) {
                        kvRows.push({ cells: [cleanCellText(spans[0]), cleanCellText(spans[1])] });
                    }
                });
                if (kvRows.length > 0) {
                    tables.push({
                        title: 'الميزانية العمومية والمركز المالي',
                        headers: ['البند', 'المبلغ'],
                        rows: kvRows,
                        footerRows: [],
                    });
                }
            }
        }

        return {
            title: title || (REPORT_CATALOG.find((r) => r.key === reportKey)?.title || 'تقرير النظام'),
            subtitle: opts.subtitle || '',
            meta,
            kpis,
            tables,
            totals: opts.totals || [],
            signatures: opts.signatures || [],
            notes: opts.notes || '',
        };
    }

    /**
     * يصيغ HTML تكيّفي احترافي لأي تقرير وفق نوع الورق المختار:
     * - 80mm / 58mm: صياغة حرارية أصلية (بطاقات عمودية واضحة ومقروءة وليست جداول مصغّرة!)
     * - A4 / A5 / Letter: صياغة مستند رسمي تنفيذي (عمودي أو أفقي)
     */
    function buildAdaptiveReportHTML(model, config) {
        const m = model && typeof model === 'object' ? model : {};
        const cfg = config && typeof config === 'object' ? config : {};
        const storage = cfg.storage;
        const paperSize = normalizePaperSize(cfg.paperSize, 'A4');
        const isThermal = isThermalPaperSize(paperSize);
        const is58 = paperSize === '58mm';
        const isA5 = paperSize === 'A5';
        const isLandscape = !isThermal && (cfg.orientation === 'landscape' || cfg.landscape === true);
        const widthMm = is58 ? 58 : (paperSize === '80mm' ? 80 : (isA5 ? 148 : 210));

        const branding = getRestaurantBranding(storage);
        const showBranding = cfg.showHeaderBranding !== false;
        const showKpis = cfg.showSummaryKpis !== false;
        const logoBase64 = showBranding && cfg.logoBase64 ? cfg.logoBase64 : '';
        const title = escapeHtml(m.title || 'تقرير النظام');
        const subtitle = m.subtitle ? escapeHtml(m.subtitle) : '';
        const dateStr = escapeHtml(m.generatedAt || new Date().toLocaleString('en-GB', {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hour12: false,
        }));

        const metaList = Array.isArray(m.meta) ? m.meta.filter((x) => x && (x.label || x.value)) : [];
        const kpiList = showKpis && Array.isArray(m.kpis) ? m.kpis.filter((x) => x && (x.label || x.value)) : [];
        const tableList = Array.isArray(m.tables) ? m.tables : [];
        const totalsList = Array.isArray(m.totals) ? m.totals.filter((x) => x && (x.label || x.value)) : [];
        const signaturesList = Array.isArray(m.signatures) ? m.signatures : [];
        const notesText = m.notes ? escapeHtml(m.notes) : '';

        if (isThermal) {
            // ── THERMAL 80mm / 58mm ADAPTIVE REPORT LAYOUT ──
            const basePt = is58 ? '8pt' : '9.5pt';
            const padSide = is58 ? '2.5mm' : '4.5mm';

            const kpisHtml = kpiList.length > 0 ? `
                <div class="sec-title">ملخص المؤشرات</div>
                <table class="kv-table">
                    <tbody>
                        ${kpiList.map((k) => `
                            <tr>
                                <td class="kv-k">${escapeHtml(k.label)}</td>
                                <td class="kv-v">${escapeHtml(k.value)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            ` : '';

            const tablesHtml = tableList.map((tbl) => {
                const headers = Array.isArray(tbl.headers) ? tbl.headers : [];
                const rows = Array.isArray(tbl.rows) ? tbl.rows : [];
                const footerRows = Array.isArray(tbl.footerRows) ? tbl.footerRows : [];
                const colCount = Math.max(headers.length, rows[0] ? rows[0].cells.length : 0);

                let contentHtml = '';
                if (colCount <= 2) {
                    // 2-column compact key-value table
                    contentHtml = `
                        <table class="kv-table">
                            ${headers.length > 0 ? `<thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>` : ''}
                            <tbody>
                                ${rows.map((r) => r.isSectionRow
                                    ? `<tr class="sec-row"><td colspan="2">${escapeHtml(r.cells.join(' '))}</td></tr>`
                                    : `<tr><td class="kv-k">${escapeHtml(r.cells[0] || '')}</td><td class="kv-v">${escapeHtml(r.cells[1] || '')}</td></tr>`
                                ).join('')}
                            </tbody>
                        </table>
                    `;
                } else if (colCount === 3 && !is58) {
                    // 3-column crisp thermal table (80mm)
                    contentHtml = `
                        <table class="mini-table">
                            ${headers.length > 0 ? `<thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>` : ''}
                            <tbody>
                                ${rows.map((r) => `<tr>${r.cells.slice(0, 3).map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}
                            </tbody>
                        </table>
                    `;
                } else {
                    // Wide table (4+ cols like Expenses, Sales, Orders, Inventory, Staff):
                    // Transform each row into a high-contrast readable vertical thermal card!
                    contentHtml = `
                        <div class="cards-list">
                            ${rows.map((r, rIdx) => {
                                if (r.isSectionRow) {
                                    return `<div class="card-section-banner">${escapeHtml(r.cells.join(' — '))}</div>`;
                                }
                                const pairs = r.cells.map((val, cIdx) => ({
                                    label: headers[cIdx] || `بند ${cIdx + 1}`,
                                    value: String(val || '').trim(),
                                })).filter((pair) => pair.value && pair.value !== '—' && pair.value !== '-');

                                if (pairs.length === 0) return '';
                                const firstPair = pairs[0];
                                const restPairs = pairs.slice(1);
                                return `
                                    <div class="entry-card">
                                        <div class="entry-head">
                                            <span class="entry-idx">#${rIdx + 1}</span>
                                            <span class="entry-main">${escapeHtml(firstPair.label)}: <strong>${escapeHtml(firstPair.value)}</strong></span>
                                        </div>
                                        <div class="entry-body">
                                            ${restPairs.map((pair) => `
                                                <div class="entry-line">
                                                    <span class="el-k">${escapeHtml(pair.label)}:</span>
                                                    <span class="el-v">${escapeHtml(pair.value)}</span>
                                                </div>
                                            `).join('')}
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `;
                }

                const footHtml = footerRows.length > 0 ? `
                    <div class="tfoot-box">
                        ${footerRows.map((cells) => `<div class="tfoot-line">${escapeHtml(cells.join('  |  '))}</div>`).join('')}
                    </div>
                ` : '';

                return `
                    ${tbl.title ? `<div class="sec-title">${escapeHtml(tbl.title)}</div>` : ''}
                    ${contentHtml}
                    ${footHtml}
                `;
            }).join('');

            const totalsHtml = totalsList.length > 0 ? `
                <div class="totals-box">
                    ${totalsList.map((t) => `
                        <div class="tot-line ${t.highlight ? 'tot-grand' : ''}">
                            <span>${escapeHtml(t.label)}</span>
                            <strong>${escapeHtml(t.value)}</strong>
                        </div>
                    `).join('')}
                </div>
            ` : '';

            const sigsHtml = signaturesList.length > 0 ? `
                <div class="sigs-row">
                    ${signaturesList.map((s) => `<div class="sig-item">${escapeHtml(s)}</div>`).join('')}
                </div>
            ` : '';

            return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
    *, *::before, *::after {
        margin: 0; padding: 0; box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
    }
    @page { size: ${widthMm}mm auto; margin: 0; }
    html { -webkit-text-size-adjust: none; text-size-adjust: none; overflow: visible; }
    body {
        width: 100%; max-width: ${widthMm}mm; margin: 0 auto;
        background: #ffffff; color: #000000; direction: rtl; unicode-bidi: embed;
        font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
        font-size: ${basePt}; line-height: 1.4;
        word-break: break-word; overflow-wrap: anywhere;
    }
    .wrap { width: 100%; padding: 3mm ${is58 ? '2.5mm' : '5.5mm'} 4mm ${padSide}; }
    .hdr { text-align: center; border-bottom: 2px solid #000; padding-bottom: 2.5mm; margin-bottom: 2.5mm; }
    .hdr-logo { width: ${is58 ? '18mm' : '24mm'}; height: ${is58 ? '18mm' : '24mm'}; object-fit: contain; margin: 0 auto 1.5mm auto; display: block; filter: grayscale(100%); }
    .hdr-store { font-size: ${is58 ? '11pt' : '13pt'}; font-weight: 900; }
    .hdr-sub { font-size: ${is58 ? '7.5pt' : '8.5pt'}; color: #333; margin-top: 0.5mm; }
    .rpt-title {
        background: #000; color: #fff; font-weight: 900;
        font-size: ${is58 ? '9.5pt' : '11pt'};
        padding: 1.5mm 2.5mm; margin: 2mm 0 1.5mm 0; border-radius: 3px;
    }
    .rpt-subtitle { font-size: ${is58 ? '7.5pt' : '8.5pt'}; font-weight: 700; color: #222; }
    .meta-box { font-size: ${is58 ? '7.5pt' : '8.5pt'}; margin-bottom: 2mm; border-bottom: 1px dashed #000; padding-bottom: 1.5mm; }
    .meta-row { display: flex; justify-content: space-between; gap: 2mm; padding: 0.4mm 0; }
    .sec-title {
        background: #eeeeee; border: 1px solid #000; font-weight: 800;
        font-size: ${is58 ? '8pt' : '9pt'}; padding: 1mm 2mm; margin: 2.5mm 0 1.5mm 0; text-align: right;
    }
    .kv-table, .mini-table { width: 100%; border-collapse: collapse; margin-bottom: 2mm; border: 1px solid #000; }
    .kv-table th, .mini-table th { background: #eee; border: 1px solid #000; padding: 1mm; font-size: ${is58 ? '7.5pt' : '8.5pt'}; font-weight: 800; }
    .kv-table td, .mini-table td { border: 1px solid #666; padding: 1mm 1.5mm; font-size: ${is58 ? '7.5pt' : '8.5pt'}; }
    .kv-k { text-align: right; font-weight: 600; width: 56%; }
    .kv-v { text-align: left; font-weight: 800; width: 44%; font-variant-numeric: tabular-nums; }
    .sec-row td { background: #111; color: #fff; font-weight: 800; text-align: right; }
    .cards-list { display: flex; flex-direction: column; gap: 2mm; margin-bottom: 2mm; }
    .card-section-banner { background: #111; color: #fff; font-weight: 800; padding: 1.2mm 2mm; font-size: ${is58 ? '8pt' : '9pt'}; }
    .entry-card { border: 1px solid #000; border-radius: 3px; overflow: hidden; break-inside: avoid; }
    .entry-head {
        background: #f0f0f0; border-bottom: 1px solid #000; padding: 1mm 1.5mm;
        display: flex; justify-content: space-between; align-items: center; gap: 2mm;
        font-size: ${is58 ? '7.5pt' : '8.5pt'}; font-weight: 700;
    }
    .entry-idx { background: #000; color: #fff; padding: 0 1.5mm; border-radius: 2px; font-weight: 800; font-size: ${is58 ? '7pt' : '7.5pt'}; }
    .entry-main { flex: 1; text-align: right; }
    .entry-body { padding: 1mm 1.5mm; }
    .entry-line {
        display: flex; justify-content: space-between; gap: 2mm; padding: 0.5mm 0;
        border-bottom: 1px dotted #ccc; font-size: ${is58 ? '7.5pt' : '8.5pt'};
    }
    .entry-line:last-child { border-bottom: none; }
    .el-k { color: #333; font-weight: 600; flex-shrink: 0; }
    .el-v { font-weight: 800; text-align: left; font-variant-numeric: tabular-nums; }
    .tfoot-box, .totals-box {
        border: 1.5px solid #000; background: #f8fafc; padding: 1.5mm 2mm; margin: 2mm 0;
        font-size: ${is58 ? '8pt' : '9pt'}; font-weight: 800; break-inside: avoid;
    }
    .tfoot-line { padding: 0.6mm 0; border-bottom: 1px dashed #999; text-align: right; }
    .tfoot-line:last-child { border-bottom: none; }
    .tot-line { display: flex; justify-content: space-between; padding: 0.8mm 0; border-bottom: 1px dashed #aaa; }
    .tot-line:last-child { border-bottom: none; }
    .tot-grand { font-size: ${is58 ? '9.5pt' : '10.5pt'}; font-weight: 900; border-top: 2px solid #000; padding-top: 1.2mm; margin-top: 1mm; }
    .notes-box { margin: 2mm 0; padding: 1.5mm; border: 1px dashed #000; font-size: ${is58 ? '7.5pt' : '8.5pt'}; }
    .sigs-row { display: flex; justify-content: space-between; gap: 2mm; margin-top: 5mm; text-align: center; font-size: 7.5pt; font-weight: 700; }
    .sig-item { flex: 1; border-top: 1px dashed #000; padding-top: 1.5mm; margin-top: 5mm; }
    .foot { text-align: center; border-top: 1.5px dashed #000; margin-top: 3mm; padding-top: 2mm; font-size: ${is58 ? '7pt' : '7.5pt'}; color: #444; }
</style>
</head>
<body>
<div class="wrap">
    <div class="hdr">
        ${logoBase64 ? `<img src="${logoBase64}" alt="Logo" class="hdr-logo">` : ''}
        ${showBranding ? `<div class="hdr-store">${escapeHtml(branding.restName)}</div>` : ''}
        ${showBranding && branding.branch ? `<div class="hdr-sub">${escapeHtml(branding.branch)}</div>` : ''}
        ${showBranding && branding.phone ? `<div class="hdr-sub" dir="ltr">${escapeHtml(branding.phone)}</div>` : ''}
        <div class="rpt-title">${title}</div>
        ${subtitle ? `<div class="rpt-subtitle">${subtitle}</div>` : ''}
    </div>

    <div class="meta-box">
        <div class="meta-row"><span>تاريخ الطباعة:</span><strong dir="ltr">${dateStr}</strong></div>
        ${metaList.map((mi) => `<div class="meta-row"><span>${escapeHtml(mi.label)}:</span><strong>${escapeHtml(mi.value)}</strong></div>`).join('')}
        ${branding.taxEnabled ? `<div class="meta-row"><span>نسبة الضريبة:</span><strong>${branding.taxPercent}%</strong></div>` : ''}
    </div>

    ${kpisHtml}
    ${tablesHtml || '<div style="text-align:center;padding:4mm;font-weight:700;">لا توجد بيانات لعرضها في هذا التقرير.</div>'}
    ${totalsHtml}
    ${notesText ? `<div class="notes-box">${notesText}</div>` : ''}
    ${sigsHtml}
    <div class="foot">${escapeHtml(branding.footerLine)} — ${paperSize}</div>
</div>
</body>
</html>`;
        }

        // ── EXECUTIVE SHEET LAYOUT (A4 / A5 / Letter — Portrait or Landscape) ──
        const marginMm = isA5 ? '8mm' : '10mm';
        const basePt = isA5 ? '8.5pt' : (isLandscape ? '9pt' : '9.5pt');
        const kpiCols = isA5 ? 2 : (isLandscape ? 4 : 3);

        const kpisHtml = kpiList.length > 0 ? `
            <div class="kpi-grid">
                ${kpiList.map((k) => `
                    <div class="kpi-card">
                        <div class="kpi-label">${escapeHtml(k.label)}</div>
                        <div class="kpi-val">${escapeHtml(k.value)}</div>
                    </div>
                `).join('')}
            </div>
        ` : '';

        const tablesHtml = tableList.map((tbl) => {
            const headers = Array.isArray(tbl.headers) ? tbl.headers : [];
            const rows = Array.isArray(tbl.rows) ? tbl.rows : [];
            const footerRows = Array.isArray(tbl.footerRows) ? tbl.footerRows : [];
            const colSpanAll = Math.max(1, headers.length || (rows[0] ? rows[0].cells.length : 1));

            return `
                <div class="table-section">
                    ${tbl.title ? `<div class="table-sec-title">${escapeHtml(tbl.title)}</div>` : ''}
                    <table class="data-table">
                        ${headers.length > 0 ? `<thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>` : ''}
                        <tbody>
                            ${rows.map((r) => r.isSectionRow
                                ? `<tr class="group-banner"><td colspan="${colSpanAll}">${escapeHtml(r.cells.join(' — '))}</td></tr>`
                                : `<tr>${r.cells.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`
                            ).join('')}
                        </tbody>
                        ${footerRows.length > 0 ? `
                            <tfoot>
                                ${footerRows.map((cells) => `
                                    <tr><td colspan="${colSpanAll}" class="tfoot-summary">${escapeHtml(cells.join('   |   '))}</td></tr>
                                `).join('')}
                            </tfoot>
                        ` : ''}
                    </table>
                </div>
            `;
        }).join('');

        const totalsHtml = totalsList.length > 0 ? `
            <div class="totals-panel">
                ${totalsList.map((t) => `
                    <div class="tot-row ${t.highlight ? 'tot-grand' : ''}">
                        <span>${escapeHtml(t.label)}</span>
                        <strong>${escapeHtml(t.value)}</strong>
                    </div>
                `).join('')}
            </div>
        ` : '';

        const sigsHtml = signaturesList.length > 0 ? `
            <div class="sigs-grid">
                ${signaturesList.map((s) => `<div class="sig-col"><div class="sig-line"></div><div>${escapeHtml(s)}</div></div>`).join('')}
            </div>
        ` : '';

        return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
    *, *::before, *::after {
        margin: 0; padding: 0; box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
    }
    @page {
        size: ${paperSize} ${isLandscape ? 'landscape' : 'portrait'};
        margin: ${marginMm};
    }
    body {
        font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
        background: #ffffff;
        color: #0f172a;
        direction: rtl;
        font-size: ${basePt};
        line-height: 1.45;
    }
    .sheet { width: 100%; }
    .letterhead {
        display: flex; justify-content: space-between; align-items: center; gap: 14px;
        border-bottom: 2.5px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px;
    }
    .lh-brand { flex: 1; text-align: right; }
    .lh-name { font-size: ${isA5 ? '14pt' : '18pt'}; font-weight: 900; color: #0f172a; }
    .lh-info { font-size: ${isA5 ? '8pt' : '9pt'}; color: #475569; margin-top: 2px; }
    .lh-center { text-align: center; flex: 1.1; }
    .lh-logo { max-height: ${isA5 ? '46px' : '64px'}; max-width: 140px; object-fit: contain; margin-bottom: 6px; }
    .lh-title-pill {
        display: inline-block; background: #f8fafc; border: 1.5px solid #0f172a;
        border-radius: 999px; padding: 4px 16px; font-weight: 900; font-size: ${isA5 ? '10pt' : '12pt'};
    }
    .lh-subtitle { font-size: ${isA5 ? '8pt' : '9pt'}; color: #475569; margin-top: 4px; font-weight: 700; }
    .lh-meta {
        flex: 0.9; text-align: right; background: #f8fafc; border: 1px solid #cbd5e1;
        border-radius: 8px; padding: 8px 10px; font-size: ${isA5 ? '7.5pt' : '8.5pt'};
    }
    .lh-meta-line { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 2px; }
    .lh-meta-line:last-child { margin-bottom: 0; }
    .kpi-grid {
        display: grid; grid-template-columns: repeat(${kpiCols}, 1fr);
        gap: 8px; margin-bottom: 14px; break-inside: avoid;
    }
    .kpi-card {
        border: 1.5px solid #cbd5e1; border-radius: 8px; padding: ${isA5 ? '7px 9px' : '10px 12px'};
        background: #f8fafc;
    }
    .kpi-label { font-size: ${isA5 ? '7.5pt' : '8.5pt'}; color: #475569; font-weight: 700; }
    .kpi-val { font-size: ${isA5 ? '11pt' : '13pt'}; font-weight: 900; color: #0f172a; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .table-section { margin-bottom: 14px; }
    .table-sec-title {
        font-size: ${isA5 ? '9.5pt' : '11pt'}; font-weight: 800; color: #0f172a;
        margin-bottom: 6px; padding-right: 8px; border-right: 3px solid #0f172a;
    }
    .data-table { width: 100%; border-collapse: collapse; page-break-inside: auto; }
    .data-table thead { display: table-header-group; }
    .data-table tfoot { display: table-footer-group; }
    .data-table tr { page-break-inside: avoid; }
    .data-table th {
        background: #0f172a; color: #ffffff; font-weight: 800;
        padding: ${isA5 ? '5px 5px' : '7px 8px'}; border: 1px solid #0f172a;
        text-align: right; font-size: ${isA5 ? '8pt' : '9pt'};
    }
    .data-table td {
        padding: ${isA5 ? '5px 5px' : '6px 8px'}; border: 1px solid #cbd5e1;
        text-align: right; font-size: ${isA5 ? '8pt' : '9pt'};
        font-variant-numeric: tabular-nums;
    }
    .data-table tbody tr:nth-child(even) td { background: #f8fafc; }
    .group-banner td { background: #e2e8f0 !important; font-weight: 900; color: #0f172a; }
    .tfoot-summary { background: #f1f5f9 !important; font-weight: 900; border-top: 2px solid #0f172a !important; }
    .totals-panel {
        max-width: ${isA5 ? '220px' : '320px'}; margin-right: auto; margin-top: 12px;
        border: 1.5px solid #0f172a; border-radius: 8px; padding: 10px 14px; background: #f8fafc;
        break-inside: avoid;
    }
    .tot-row { display: flex; justify-content: space-between; padding: 3px 0; font-size: ${isA5 ? '8.5pt' : '9.5pt'}; }
    .tot-grand { border-top: 2px solid #0f172a; margin-top: 6px; padding-top: 6px; font-size: ${isA5 ? '10.5pt' : '12pt'}; font-weight: 900; }
    .notes-box { margin-top: 12px; padding: 8px 12px; border: 1px dashed #64748b; border-radius: 8px; background: #f8fafc; }
    .sigs-grid { display: flex; justify-content: space-around; gap: 20px; margin-top: 28px; break-inside: avoid; }
    .sig-col { flex: 1; text-align: center; font-weight: 700; font-size: 9pt; }
    .sig-line { border-top: 1.5px dashed #475569; margin-bottom: 6px; }
    .sheet-footer {
        margin-top: 18px; padding-top: 8px; border-top: 1px solid #cbd5e1;
        display: flex; justify-content: space-between; font-size: 8pt; color: #64748b;
    }
</style>
</head>
<body>
<div class="sheet">
    <div class="letterhead">
        <div class="lh-brand">
            ${showBranding ? `<div class="lh-name">${escapeHtml(branding.restName)}</div>` : ''}
            ${showBranding && branding.branch ? `<div class="lh-info">${escapeHtml(branding.branch)}</div>` : ''}
            ${showBranding && branding.phone ? `<div class="lh-info" dir="ltr">${escapeHtml(branding.phone)}</div>` : ''}
            ${showBranding && branding.taxEnabled && branding.taxNumber ? `<div class="lh-info">الرقم الضريبي: <span dir="ltr">${escapeHtml(branding.taxNumber)}</span></div>` : ''}
        </div>
        <div class="lh-center">
            ${logoBase64 ? `<img src="${logoBase64}" alt="Logo" class="lh-logo"><br>` : ''}
            <div class="lh-title-pill">${title}</div>
            ${subtitle ? `<div class="lh-subtitle">${subtitle}</div>` : ''}
        </div>
        <div class="lh-meta">
            <div class="lh-meta-line"><span>التاريخ:</span><strong dir="ltr">${dateStr}</strong></div>
            ${metaList.map((mi) => `<div class="lh-meta-line"><span>${escapeHtml(mi.label)}:</span><strong>${escapeHtml(mi.value)}</strong></div>`).join('')}
            ${branding.taxEnabled ? `<div class="lh-meta-line"><span>الضريبة:</span><strong>${branding.taxPercent}%</strong></div>` : ''}
        </div>
    </div>

    ${kpisHtml}
    ${tablesHtml || '<div style="text-align:center;padding:24px;border:1px dashed #cbd5e1;border-radius:8px;color:#64748b;font-weight:700;">لا توجد بيانات للطباعة حالياً.</div>'}
    ${totalsHtml}
    ${notesText ? `<div class="notes-box">${notesText}</div>` : ''}
    ${sigsHtml}

    <div class="sheet-footer">
        <span>${escapeHtml(branding.footerLine)}</span>
        <span>مقاس الورق: ${paperSize} ${isLandscape ? '(أفقي)' : '(عمودي)'}</span>
    </div>
</div>
</body>
</html>`;
    }

    // =========================================================================
    // 6. INTERACTIVE PRINT PREVIEW MODAL + DIRECT REPORT PRINT EXECUTOR
    // =========================================================================

    function showToast(msg, isError) {
        if (typeof document === 'undefined') return;
        const el = document.createElement('div');
        el.className = 'no-print';
        el.style.cssText = `position:fixed;bottom:24px;left:24px;z-index:9999999;padding:12px 20px;border-radius:12px;font-family:'Cairo',sans-serif;font-weight:700;font-size:14px;color:#fff;box-shadow:0 12px 30px rgba(0,0,0,0.35);display:flex;align-items:center;gap:8px;background:${isError ? '#dc2626' : '#059669'};`;
        el.textContent = msg;
        document.body.appendChild(el);
        setTimeout(() => {
            el.style.opacity = '0';
            el.style.transition = 'opacity 0.35s ease';
            setTimeout(() => el.remove(), 380);
        }, 3200);
    }

    function openPrintPreviewModal(opts) {
        if (typeof document === 'undefined') return Promise.resolve({ success: false });
        return new Promise((resolve) => {
            const existing = document.getElementById('ms-print-preview-overlay');
            if (existing) existing.remove();

            let currentPaper = normalizePaperSize(opts.paperSize, 'A4');
            let currentOrientation = normalizeOrientation(opts.orientation, 'portrait');
            let currentPrinter = String(opts.printerName || '');
            let currentCopies = normalizeCopies(opts.copies, 1);

            const overlay = document.createElement('div');
            overlay.id = 'ms-print-preview-overlay';
            overlay.className = 'no-print';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:999999;background:rgba(2,6,23,0.82);display:flex;align-items:center;justify-content:center;padding:20px;direction:rtl;font-family:"Cairo",sans-serif;';

            overlay.innerHTML = `
                <div style="width:100%;max-width:980px;height:90vh;background:#0f172a;color:#f8fafc;border:1px solid rgba(148,163,184,0.28);border-radius:18px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,0.6);">
                    <div style="padding:14px 20px;border-bottom:1px solid rgba(148,163,184,0.2);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;background:#1e293b;">
                        <div style="display:flex;align-items:center;gap:10px;">
                            <i class="ph-fill ph-printer" style="font-size:22px;color:#38bdf8;"></i>
                            <div>
                                <div style="font-weight:800;font-size:15px;">معاينة قبل الطباعة — ${escapeHtml(opts.title || 'مستند')}</div>
                                <div id="ms-prev-sub" style="font-size:12px;color:#94a3b8;">الطابعة: ${escapeHtml(currentPrinter || 'افتراضي النظام')}</div>
                            </div>
                        </div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <select id="ms-prev-paper" style="background:#0f172a;color:#fff;border:1px solid #334155;border-radius:8px;padding:6px 10px;font-family:inherit;font-size:13px;">
                                ${PAPER_SIZES.map((ps) => `<option value="${ps.value}" ${ps.value === currentPaper ? 'selected' : ''}>${ps.label}</option>`).join('')}
                            </select>
                            <select id="ms-prev-orient" style="background:#0f172a;color:#fff;border:1px solid #334155;border-radius:8px;padding:6px 10px;font-family:inherit;font-size:13px;${isThermalPaperSize(currentPaper) ? 'display:none;' : ''}">
                                <option value="portrait" ${currentOrientation === 'portrait' ? 'selected' : ''}>عمودي</option>
                                <option value="landscape" ${currentOrientation === 'landscape' ? 'selected' : ''}>أفقي</option>
                            </select>
                            <button type="button" id="ms-prev-do-print" style="background:linear-gradient(135deg,#10b981,#059669);color:#fff;border:none;border-radius:9px;padding:8px 18px;font-family:inherit;font-weight:800;font-size:13px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;">
                                <i class="ph-fill ph-printer"></i> طباعة الآن
                            </button>
                            <button type="button" id="ms-prev-close" style="background:rgba(239,68,68,0.16);color:#fca5a5;border:1px solid rgba(239,68,68,0.35);border-radius:9px;padding:8px 14px;font-family:inherit;font-weight:700;font-size:13px;cursor:pointer;">إغلاق</button>
                        </div>
                    </div>
                    <div style="flex:1;overflow:auto;background:#334155;padding:20px;display:flex;justify-content:center;align-items:flex-start;">
                        <iframe id="ms-prev-frame" style="background:#fff;border:none;border-radius:8px;box-shadow:0 12px 40px rgba(0,0,0,0.45);min-height:100%;"></iframe>
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);

            const frame = overlay.querySelector('#ms-prev-frame');
            const selPaper = overlay.querySelector('#ms-prev-paper');
            const selOrient = overlay.querySelector('#ms-prev-orient');
            const btnPrint = overlay.querySelector('#ms-prev-do-print');
            const btnClose = overlay.querySelector('#ms-prev-close');

            let currentHtml = opts.html || '';

            const refreshFrame = () => {
                if (typeof opts.rebuildHtml === 'function') {
                    currentHtml = opts.rebuildHtml(currentPaper, currentOrientation);
                }
                const wPx = currentPaper === '58mm' ? '245px'
                    : currentPaper === '80mm' ? '330px'
                    : currentPaper === 'A5' ? (currentOrientation === 'landscape' ? '790px' : '560px')
                    : (currentOrientation === 'landscape' ? '1040px' : '794px');
                frame.style.width = wPx;
                frame.style.height = isThermalPaperSize(currentPaper) ? '680px' : '100%';
                frame.srcdoc = currentHtml;
                selOrient.style.display = isThermalPaperSize(currentPaper) ? 'none' : '';
            };

            selPaper.addEventListener('change', () => {
                currentPaper = selPaper.value;
                refreshFrame();
            });
            selOrient.addEventListener('change', () => {
                currentOrientation = selOrient.value;
                refreshFrame();
            });
            btnClose.addEventListener('click', () => {
                overlay.remove();
                resolve({ success: false, cancel: true });
            });
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) {
                    overlay.remove();
                    resolve({ success: false, cancel: true });
                }
            });
            btnPrint.addEventListener('click', async () => {
                btnPrint.disabled = true;
                btnPrint.textContent = 'جاري الطباعة...';
                const res = await sendToElectronPrint({
                    html: currentHtml,
                    printerName: currentPrinter,
                    paperSize: currentPaper,
                    orientation: currentOrientation,
                    copies: currentCopies,
                    silent: true,
                    jobLabel: opts.jobLabel || 'preview-print',
                });
                overlay.remove();
                if (res && res.success) {
                    showToast('تم إرسال المستند إلى الطابعة بنجاح ✓', false);
                } else {
                    showToast('تعذرت الطباعة: ' + ((res && (res.error || res.reason)) || 'تحقق من الطابعة'), true);
                }
                resolve(res);
            });

            refreshFrame();
        });
    }

    async function printReport(reportKey, customOptions) {
        const opts = customOptions && typeof customOptions === 'object' ? customOptions : {};
        const key = reportKey || detectCurrentPageReportKey();
        const cfg = resolveReportPrintConfig(key, opts.storage);
        const paperSize = opts.paperSize ? normalizePaperSize(opts.paperSize, cfg.paperSize) : cfg.paperSize;
        const orientation = opts.orientation ? normalizeOrientation(opts.orientation, cfg.orientation) : cfg.orientation;
        const printerName = opts.printerName !== undefined ? opts.printerName : cfg.printerName;
        const printMode = opts.printMode ? normalizePrintMode(opts.printMode, cfg.printMode) : cfg.printMode;
        const copies = opts.copies ? normalizeCopies(opts.copies, cfg.copies) : cfg.copies;

        const logoBase64 = await resolveLogoBase64(opts.storage, opts.logoBase64 || '');

        // Fire beforeprint briefly if page builds a print-only table (like orders.js)
        let firedBeforePrint = false;
        if (!opts.model && typeof window !== 'undefined' && opts.skipBeforePrint !== true) {
            try {
                window.dispatchEvent(new Event('beforeprint'));
                firedBeforePrint = true;
            } catch (_) {}
        }

        const model = opts.model || extractPageReportModel(key, opts);

        if (firedBeforePrint && typeof window !== 'undefined') {
            try {
                const hdr = document.getElementById('global-print-header');
                if (hdr) hdr.remove();
                window.dispatchEvent(new Event('afterprint'));
            } catch (_) {}
        }

        const buildFor = (ps, ori) => buildAdaptiveReportHTML(model, {
            ...cfg,
            paperSize: ps,
            orientation: ori,
            logoBase64,
            storage: opts.storage,
        });

        const html = buildFor(paperSize, orientation);

        if (printMode === 'preview') {
            return openPrintPreviewModal({
                title: model.title,
                html,
                paperSize,
                orientation,
                printerName,
                copies,
                jobLabel: `report:${key}`,
                rebuildHtml: buildFor,
            });
        }

        const res = await sendToElectronPrint({
            html,
            printerName,
            paperSize,
            orientation,
            copies,
            silent: printMode !== 'dialog',
            jobLabel: `report:${key}`,
        });

        if (res && res.success) {
            if (!opts.quiet) {
                showToast(`تمت طباعة "${model.title}" (${paperSize}) بنجاح ✓`, false);
            }
        } else if (!opts.quiet) {
            showToast('تعذرت طباعة التقرير: ' + ((res && (res.error || res.reason)) || 'تحقق من الطابعة'), true);
        }
        return res;
    }

    return {
        STORAGE_KEY_SETTINGS,
        STORAGE_KEY_DEVICE_PRINTERS,
        PAPER_SIZES,
        REPORT_CATALOG,
        PAGE_TO_REPORT_KEY,
        getDefaultPrintSettings,
        getDefaultDevicePrinters,
        sanitizePrintSettings,
        getPrintSettings,
        savePrintSettings,
        getDevicePrinters,
        saveDevicePrinters,
        resolveCustomerPrinterName,
        resolveWaiterPrinterName,
        resolveReportPrintConfig,
        detectCurrentPageReportKey,
        // Tax / VAT
        getSystemTaxConfig,
        isTaxEnabled,
        getEffectiveTaxRate,
        getEffectiveTaxPercent,
        computeInclusiveTax,
        getRestaurantBranding,
        resolveLogoBase64,
        // Invoices & Waiter Splits
        normalizeOrderIdDisplay,
        groupOrderItemsByCategory,
        buildWaiterTicketHTML,
        buildWaiterPrintJobs,
        printWaiterTickets,
        buildCustomerInvoiceHTML,
        // Adaptive Reports
        extractPageReportModel,
        buildAdaptiveReportHTML,
        openPrintPreviewModal,
        printReport,
        sendToElectronPrint,
        // Utils
        escapeHtml,
        isThermalPaperSize,
        normalizePaperSize,
        isNonZeroMoneyDisplay,
    };
}));
