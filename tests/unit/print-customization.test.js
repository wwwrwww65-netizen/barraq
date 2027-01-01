/**
 * اختبارات شاملة لنظام تخصيص طباعة الفواتير والتقارير وتقسيم فاتورة المباشر وقواعد الضريبة المضافة
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const PE = require('../../print-engine.js');

function createMockStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => { map.set(k, String(v)); },
        removeItem: (k) => { map.delete(k); },
    };
}

describe('قواعد ضريبة القيمة المضافة الصارمة (VAT Hiding)', () => {
    it('عند ترك نسبة الضريبة فارغة أو 0 أو سالبة تكون الضريبة معطلة تماماً ولا تُذكر في الفاتورة', () => {
        const disabledCases = ['', '   ', 0, '0', -5, null, undefined];
        for (const val of disabledCases) {
            const st = createMockStorage({
                restaurant_settings: JSON.stringify({
                    name: 'مطعم النخبة',
                    tax: '300123456780003',
                    taxRate: val,
                }),
            });
            const cfg = PE.getSystemTaxConfig(st);
            expect(cfg.enabled).toBe(false);
            expect(cfg.percent).toBe(0);
            expect(cfg.ratio).toBe(0);
            expect(PE.computeInclusiveTax(100, st)).toBe(0);

            const html = PE.buildCustomerInvoiceHTML({
                storage: st,
                orderId: '#INV-00055',
                orderType: 'محلي',
                date: '2027-01-01',
                itemsHtml: '<tr><td class="item-name">شاورما</td><td class="item-qty">2</td><td class="item-price">30.00 ر.س</td></tr>',
                subtotalText: '30.00 ر.س',
                discountText: '0.00 ر.س',
                totalText: '30.00 ر.س',
                taxLabel: 'قيمة الضريبة المضافة 0%:',
                taxText: '0.00 ر.س',
                paymentText: 'كاش',
            });

            expect(html).not.toContain('الضريبة');
            expect(html).not.toContain('ضريبة');
            expect(html).not.toContain('شامل الضريبة');
            expect(html).not.toContain('الرقم الضريبي');
            expect(html).toContain('الإجمالي النهائي:');
        }
    });

    it('عند كتابة رقم موجب أكبر من الصفر (مثل 1 أو 5 أو 15) تظهر الضريبة ونصها بدقة', () => {
        for (const pct of [1, 5, 15, 0.5]) {
            const st = createMockStorage({
                restaurant_settings: JSON.stringify({
                    name: 'مطعم النخبة',
                    tax: '311223344556673',
                    taxRate: pct,
                }),
            });
            const cfg = PE.getSystemTaxConfig(st);
            expect(cfg.enabled).toBe(true);
            expect(cfg.percent).toBe(pct);
            expect(cfg.taxNumber).toBe('311223344556673');

            const taxVal = PE.computeInclusiveTax(115, st);
            expect(taxVal).toBeGreaterThan(0);

            const html = PE.buildCustomerInvoiceHTML({
                storage: st,
                orderId: '#INV-00056',
                orderType: 'سفري',
                date: '2027-01-01',
                itemsHtml: '<tr><td class="item-name">مشاوي</td><td class="item-qty">1</td><td class="item-price">115.00 ر.س</td></tr>',
                subtotalText: '100.00 ر.س',
                discountText: '0.00 ر.س',
                totalText: '115.00 ر.س',
                taxLabel: `قيمة الضريبة المضافة ${pct}%:`,
                taxText: `${taxVal.toFixed(2)} ر.س`,
                paymentText: 'شبكة',
            });

            expect(html).toContain(`قيمة الضريبة المضافة ${pct}%:`);
            expect(html).toContain('الإجمالي النهائي (شامل الضريبة):');
            expect(html).toContain('311223344556673');
        }
    });

    it('يحسب مجموع الأصناف قبل الضريبة بدقة عندما يكون السعر في الكاشير شاملاً للضريبة (115 مع ضريبة 15% => مجموع الأصناف 100)', () => {
        const st = createMockStorage({
            restaurant_settings: JSON.stringify({ name: 'مطعم النخبة', tax: '311223344556673', taxRate: 15 }),
        });
        const html = PE.buildCustomerInvoiceHTML({
            storage: st,
            orderId: '#INV-00057',
            orderType: 'محلي',
            date: '2027-01-01',
            itemsHtml: '<tr><td class="item-name">مشاوي</td><td class="item-qty">1</td><td class="item-price">115.00 ر.س</td></tr>',
            subtotalText: '115.00 ر.س',
            discountText: '0.00 ر.س',
            totalText: '115.00 ر.س',
            taxLabel: 'قيمة الضريبة المضافة 15%:',
            taxText: '15.00 ر.س',
            paymentText: 'كاش',
        });
        expect(html).toContain('100.00');
        expect(html).toContain('15.00 ر.س');
        expect(html).toContain('115.00 ر.س');
    });

    it('يدعم طباعة فاتورة العميل بمقاسات 80mm و 58mm و A4 و A5 مع احترام إخفاء الضريبة', () => {
        const st = createMockStorage({
            restaurant_settings: JSON.stringify({ name: 'مقهى السعادة', taxRate: 0 }),
        });
        for (const paperSize of ['80mm', '58mm', 'A4', 'A5']) {
            const html = PE.buildCustomerInvoiceHTML({
                storage: st,
                paperSize,
                orderId: '#INV-00099',
                orderType: 'محلي',
                date: '2027-01-01',
                itemsHtml: '<tr><td class="item-name">قهوة مختصة</td><td class="item-qty">1</td><td class="item-price">18.00 ر.س</td></tr>',
                subtotalText: '18.00 ر.س',
                totalText: '18.00 ر.س',
                paymentText: 'كاش',
            });
            expect(html).toContain(paperSize);
            expect(html).toContain('#INV-00099');
            expect(html).not.toContain('الضريبة');
        }
    });
});

describe('تقسيم فاتورة المباشر حسب أقسام المنيو (بنفس رقم الفاتورة والطلب)', () => {
    const categories = [
        { id: 'CAT_GRILL', nameAr: 'المشويات', order: 1, printers: [] },
        { id: 'CAT_JUICE', nameAr: 'العصائر', order: 2, printers: ['Juice_Thermal'] },
        { id: 'CAT_SWEET', nameAr: 'الحلويات', order: 3, printers: [] },
    ];
    const products = [
        { id: 'P1', nameAr: 'كباب لحم', categoryId: 'CAT_GRILL', price: 45 },
        { id: 'P2', nameAr: 'شيش طاووق', categoryId: 'CAT_GRILL', price: 38 },
        { id: 'P3', nameAr: 'عصير مانجو', categoryId: 'CAT_JUICE', price: 14 },
        { id: 'P4', nameAr: 'كنافة بالقشطة', categoryId: 'CAT_SWEET', price: 22 },
    ];
    const order = {
        orderId: '#INV-00142',
        type: 'محلي',
        table: 'A4',
        cashier: 'سالم',
        date: '2027-01-01 20:30',
        orderNotes: 'بدون شطة',
        items: [
            { id: 'P4', name: 'كنافة بالقشطة', qty: 1, price: 22, categoryId: 'CAT_SWEET' },
            { id: 'P1', name: 'كباب لحم', qty: 2, price: 45, categoryId: 'CAT_GRILL' },
            { id: 'P3', name: 'عصير مانجو', qty: 3, price: 14, categoryId: 'CAT_JUICE' },
            { id: 'P2', name: 'شيش طاووق', qty: 1, price: 38, categoryId: 'CAT_GRILL' },
        ],
    };

    it('يقسّم الطلب إلى 3 أوراق منفصلة حسب أقسام المنيو تحمل جميعها نفس رقم الفاتورة #INV-00142 بالضبط', () => {
        const st = createMockStorage({
            cashier_printer: 'Main_Cashier_80mm',
            restaurant_settings: JSON.stringify({ name: 'مطعم الأصالة', taxRate: 0 }),
        });

        const jobs = PE.buildWaiterPrintJobs(order, products, categories, { storage: st });
        expect(jobs).toHaveLength(3);

        // الترتيب حسب ترتيب الأقسام (1: المشويات، 2: العصائر، 3: الحلويات)
        expect(jobs[0].categoryName).toBe('المشويات');
        expect(jobs[1].categoryName).toBe('العصائر');
        expect(jobs[2].categoryName).toBe('الحلويات');

        // كل الأوراق تحمل نفس رقم الفاتورة والطلب حرفياً وعلى نفس طابعة الكاشير عند عدم وجود طابعات أقسام
        jobs.forEach((job, idx) => {
            expect(job.orderId).toBe('#INV-00142');
            expect(job.printerName).toBe('Main_Cashier_80mm');
            expect(job.html).toContain('#INV-00142');
            expect(job.html).toContain(`ورقة ${idx + 1} من 3`);
            expect(job.html).toContain(`قسم: ${job.categoryName}`);
            expect(job.html).toContain('طاولة: A4');
            expect(job.html).toContain('بدون شطة');
        });

        // عزل الأصناف بدقة: ورقة المشويات تحتوي الكباب والشيش فقط ولا تحتوي العصير أو الكنافة
        expect(jobs[0].html).toContain('كباب لحم');
        expect(jobs[0].html).toContain('شيش طاووق');
        expect(jobs[0].html).not.toContain('عصير مانجو');
        expect(jobs[0].html).not.toContain('كنافة بالقشطة');

        expect(jobs[1].html).toContain('عصير مانجو');
        expect(jobs[1].html).not.toContain('كباب لحم');

        expect(jobs[2].html).toContain('كنافة بالقشطة');
        expect(jobs[2].html).not.toContain('عصير مانجو');
    });

    it('يدعم استثناء قسم محدد وتوجيه الأقسام ذات الطابعة الخاصة عند اختيار prefer_category_printer', () => {
        const st = createMockStorage({ cashier_printer: 'Main_Cashier_80mm' });
        const customSettings = PE.getDefaultPrintSettings();
        customSettings.waiterTicket.excludedCategoryIds = ['CAT_SWEET'];
        customSettings.waiterTicket.categoryPrinterBehavior = 'prefer_category_printer';
        PE.savePrintSettings(customSettings, st);

        const jobs = PE.buildWaiterPrintJobs(order, products, categories, { storage: st });
        expect(jobs).toHaveLength(2);
        expect(jobs[0].categoryName).toBe('المشويات');
        expect(jobs[0].printerName).toBe('Main_Cashier_80mm');
        expect(jobs[1].categoryName).toBe('العصائر');
        expect(jobs[1].printerName).toBe('Juice_Thermal');
        expect(jobs[0].html).toContain('ورقة 1 من 2');
        expect(jobs[1].html).toContain('ورقة 2 من 2');
    });

    it('يحفظ الأصناف بدون قسم تحت قسم احتياطي حتى لا يضيع أي صنف', () => {
        const st = createMockStorage({ cashier_printer: 'Cashier_P1' });
        const orphanOrder = {
            orderId: '#INV-00200',
            type: 'سفري',
            items: [{ id: 'UNKNOWN_ITEM', name: 'ماء معدني', qty: 2, price: 2 }],
        };
        const jobs = PE.buildWaiterPrintJobs(orphanOrder, products, categories, { storage: st });
        expect(jobs).toHaveLength(1);
        expect(jobs[0].categoryName).toBe('أصناف عامة');
        expect(jobs[0].html).toContain('ماء معدني');
        expect(jobs[0].html).toContain('#INV-00200');
    });

    it('يدعم الوضع الموحد (ورقة واحدة) ووضع الإيقاف (0 أوراق)', () => {
        const st = createMockStorage({ cashier_printer: 'Cashier_P1' });
        const s1 = PE.getDefaultPrintSettings();
        s1.waiterTicket.mode = 'combined';
        PE.savePrintSettings(s1, st);
        const combinedJobs = PE.buildWaiterPrintJobs(order, products, categories, { storage: st });
        expect(combinedJobs).toHaveLength(1);
        expect(combinedJobs[0].html).toContain('المشويات');
        expect(combinedJobs[0].html).toContain('العصائر');
        expect(combinedJobs[0].html).toContain('الحلويات');
        expect(combinedJobs[0].html).toContain('#INV-00142');

        s1.waiterTicket.mode = 'off';
        PE.savePrintSettings(s1, st);
        expect(PE.buildWaiterPrintJobs(order, products, categories, { storage: st })).toHaveLength(0);
    });
});

describe('تخصيص طباعة جميع التقارير وصياغتها التكيّفية حسب مقاس الورق', () => {
    it('يضم الدليل كافة التقارير الأساسية بما فيها المصروفات والمبيعات والوردية والإقفال والمخزون والموظفين', () => {
        const keys = PE.REPORT_CATALOG.map((r) => r.key);
        expect(keys).toContain('expenses');
        expect(keys).toContain('sales');
        expect(keys).toContain('orders');
        expect(keys).toContain('cashier_report');
        expect(keys).toContain('shift_report');
        expect(keys).toContain('day_closure');
        expect(keys).toContain('acc_reports');
        expect(keys).toContain('profit_loss');
        expect(keys).toContain('journal');
        expect(keys).toContain('safe_voucher');
        expect(keys).toContain('statistics');
        expect(keys).toContain('inventory');
        expect(keys).toContain('purchases');
        expect(keys).toContain('suppliers');
        expect(keys).toContain('kitchen_production');
        expect(keys).toContain('staff');
    });

    it('يصيغ تقرير المصروفات تلقائياً كبطاقات حرارية واضحة على 80mm وكمستند جدولي رسمي على A4', () => {
        const st = createMockStorage({
            cashier_printer: 'Thermal_80_Cashier',
            restaurant_settings: JSON.stringify({ name: 'مطاعم السعادة', taxRate: 0 }),
        });

        const settings = PE.getDefaultPrintSettings();
        settings.reports.overrides.expenses = {
            inheritDefault: false,
            paperSize: '80mm',
            orientation: 'portrait',
            copies: 1,
            printMode: 'silent',
        };
        PE.savePrintSettings(settings, st);

        const resolvedExp = PE.resolveReportPrintConfig('expenses', st);
        expect(resolvedExp.paperSize).toBe('80mm');
        expect(resolvedExp.isThermal).toBe(true);
        // التوجيه الذكي: 80mm يتجه تلقائياً لطابعة الكاشير الحرارية
        expect(resolvedExp.printerName).toBe('Thermal_80_Cashier');

        const expensesModel = {
            title: 'سجل المصروفات العامة',
            meta: [{ label: 'الفترة', value: 'اليوم' }],
            kpis: [{ label: 'إجمالي المصروفات', value: '450.00 ر.س' }],
            tables: [{
                title: 'سندات الصرف',
                headers: ['رقم السند', 'التاريخ', 'التصنيف', 'البيان', 'المبلغ', 'طريقة الدفع'],
                rows: [
                    { cells: ['EXP-01', '2027-01-01', 'مواد غذائية', 'خضار طازجة', '250.00 ر.س', 'كاش'] },
                    { cells: ['EXP-02', '2027-01-01', 'نظافة', 'منظفات للمطبخ', '200.00 ر.س', 'الخزينة'] },
                ],
                footerRows: [['الإجمالي', '450.00 ر.س']],
            }],
        };

        const html80 = PE.buildAdaptiveReportHTML(expensesModel, { ...resolvedExp, storage: st });
        expect(html80).toContain('@page { size: 80mm auto; margin: 0; }');
        expect(html80).toContain('entry-card'); // تحويل الجدول العريض لبطاقات حرارية مقروءة
        expect(html80).toContain('EXP-01');
        expect(html80).toContain('خضار طازجة');
        expect(html80).not.toContain('نسبة الضريبة');

        const htmlA4 = PE.buildAdaptiveReportHTML(expensesModel, {
            paperSize: 'A4',
            orientation: 'landscape',
            storage: st,
        });
        expect(htmlA4).toContain('size: A4 landscape');
        expect(htmlA4).toContain('data-table');
        expect(htmlA4).toContain('EXP-02');
        expect(htmlA4).not.toContain('entry-card');
    });

    it('يحترم الطابعة المخصصة لكل تقرير بشكل مستقل عن الطابعة الافتراضية', () => {
        const st = createMockStorage({ cashier_printer: 'Thermal_POS' });
        PE.saveDevicePrinters({
            customerPrinter: 'Thermal_POS',
            waiterPrinter: 'Kitchen_Waiter_Printer',
            defaultReportPrinter: 'HP_LaserJet_Office',
            reportPrinters: {
                expenses: 'Canon_Accounting_A4',
            },
        }, st);

        expect(PE.resolveCustomerPrinterName(st)).toBe('Thermal_POS');
        expect(PE.resolveWaiterPrinterName(st)).toBe('Kitchen_Waiter_Printer');
        expect(PE.resolveReportPrintConfig('expenses', st).printerName).toBe('Canon_Accounting_A4');
        expect(PE.resolveReportPrintConfig('sales', st).printerName).toBe('HP_LaserJet_Office');
    });
});
