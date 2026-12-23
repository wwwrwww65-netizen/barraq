import { describe, it, expect } from 'vitest';
import StatisticsCore from '../../statistics-core.js';

describe('StatisticsCore — المحرك المحاسبي والتحليلي لشاشة الإحصائيات', () => {
    const nowMs = new Date(2026, 11, 23, 14, 0, 0, 0).getTime(); // 2026-12-23 14:00 local
    const todayStart = new Date(2026, 11, 23, 0, 0, 0, 0).getTime();

    it('يمنع الخصم المزدوج للمرتجعات ويشمل المصروفات التشغيلية والإيرادات الإضافية ويستبعد المشتريات الملغاة والجزاءات', () => {
        const db = {
            orders: [
                { orderId: 'O1', total: 230, paymentMethod: 'كاش', type: 'محلي', timestamp: todayStart + 3600000, items: [{ name: 'شاورما', qty: 2, price: 115 }] },
                { orderId: 'O2', total: 115, paymentMethod: 'شبكة', type: 'سفري', timestamp: todayStart + 7200000, items: [{ name: 'عصير', qty: 1, price: 115 }] },
                // طلب مرتجع عبر status — لا يدخل في الإيرادات ولا يُخصم مرتين!
                { orderId: 'O3', total: 100, paymentMethod: 'كاش', status: 'returned', timestamp: todayStart + 7300000 },
                // طلب توصيل غير مسدد
                { orderId: 'O4', total: 100, deliveryCompany: 'جاهز', orderType: 'توصيل', timestamp: todayStart + 7400000, items: [{ name: 'برجر', qty: 2, price: 50 }] },
            ],
            returns: [
                { orderId: 'O3', amount: 100, method: 'كاش', timestamp: todayStart + 7350000 },
            ],
            otherIncome: [
                { amount: 55, pMethod: 'cash', timestamp: todayStart + 7500000 },
            ],
            expenses: [
                { amount: 80, pMethod: 'cash', date: '2026-12-23' }, // مصروف تشغيلي (كان ساقطاً سابقاً!)
            ],
            hrExpenses: [
                { amount: 40, type: 'سلفة', pMethod: 'cash', timestamp: todayStart + 7600000 },
                { amount: 50, type: 'خصم / جزاء', pMethod: 'cash', timestamp: todayStart + 7650000 }, // لا يدخل
            ],
            purchases: [
                { total: 70, payMethod: 'cash', timestamp: todayStart + 7700000 },
                { total: 300, payMethod: 'cash', status: 'ملغاة', timestamp: todayStart + 7750000 }, // ملغاة لا تدخل
            ],
        };

        const bounds = StatisticsCore.getRangeBounds('today', null, null, nowMs);
        const fin = StatisticsCore.computePeriodFinancials(db, bounds.startMs, bounds.endMs, 15);

        // صافي المبيعات = 230 + 115 + 100 = 445 (بدون خصم 100 مرتين!)
        expect(fin.ordersCount).toBe(3);
        expect(fin.netSalesRevenue).toBe(445);
        expect(fin.otherIncomeTotal).toBe(55);
        expect(fin.totalRevenue).toBe(500); // 445 + 55
        expect(fin.totalReturns).toBe(100); // مؤشر مستقل
        expect(fin.cashSales).toBe(230);
        expect(fin.cardSales).toBe(115);
        expect(fin.deliveryUnpaidTotal).toBe(100);
        expect(fin.deliveryBreakdown).toEqual({ 'جاهز': 100 });
        expect(fin.opExpenses).toBe(80);
        expect(fin.hrExpenses).toBe(40);
        expect(fin.purchasesTotal).toBe(70);
        expect(fin.totalExpenses).toBe(190); // 80 + 40 + 70
        expect(fin.netProfit).toBe(310); // 500 - 190
        expect(fin.profitMargin).toBe(62); // 310 / 500 * 100
        expect(fin.channels.dineIn.count).toBe(1);
        expect(fin.channels.takeaway.count).toBe(1);
        expect(fin.channels.delivery.count).toBe(1);
    });

    it('يبني سلسلة «هذا الأسبوع» بأرقام timestamp حقيقية دون Crash (إصلاح TypeError .substring)', () => {
        const db = {
            orders: [
                { orderId: 'W1', total: 200, timestamp: todayStart + 3600000 },
                { orderId: 'W2', total: 350, timestamp: todayStart - 2 * StatisticsCore.DAY_MS + 10000 },
                { orderId: 'W3', total: 999, status: 'returned', timestamp: todayStart + 5000 },
            ],
            expenses: [
                { amount: 60, date: '2026-12-23' },
            ],
            hrExpenses: [
                { amount: 25, type: 'راتب', timestamp: todayStart - 2 * StatisticsCore.DAY_MS + 20000 },
                { amount: 90, type: 'خصم / جزاء', timestamp: todayStart + 15000 },
            ],
            purchases: [
                { total: 40, timestamp: todayStart + 20000 },
                { total: 500, status: 'ملغاة', timestamp: todayStart + 25000 },
            ],
        };

        const bounds = StatisticsCore.getRangeBounds('week', null, null, nowMs);
        const series = StatisticsCore.buildTrendSeries(db, bounds, nowMs);

        expect(series.labels.length).toBe(7);
        expect(series.labels[6]).toBe('اليوم');
        expect(series.revenueData[6]).toBe(200);
        expect(series.revenueData[4]).toBe(350);
        expect(series.expenseData[6]).toBe(100); // 60 op + 40 pur (penalty & cancelled excluded!)
        expect(series.expenseData[4]).toBe(25);
    });

    it('يدعم النطاق المخصص (مع تصحيح التواريخ المعكوسة) والشهر الكامل المتطابق مع البطاقات', () => {
        const customInverted = StatisticsCore.getRangeBounds('custom', '2026-12-20', '2026-12-10', nowMs);
        expect(customInverted.customFrom).toBe('2026-12-10');
        expect(customInverted.customTo).toBe('2026-12-20');
        expect(customInverted.endMs - customInverted.startMs).toBe(11 * StatisticsCore.DAY_MS);

        const monthBounds = StatisticsCore.getRangeBounds('month', null, null, nowMs);
        const monthSeries = StatisticsCore.buildTrendSeries({ orders: [] }, monthBounds, nowMs);
        expect(monthSeries.labels.length).toBe(23); // 1 Dec .. 23 Dec
    });

    it('يحسب نسب الأصناف الأكثر مبيعاً من إجمالي كل الأصناف وليس من أعلى 7 فقط', () => {
        const orders = [
            {
                items: [
                    { name: 'صنف 1', qty: 10, price: 10 },
                    { name: 'صنف 2', qty: 10, price: 10 },
                    { name: 'صنف 3', qty: 10, price: 10 },
                    { name: 'صنف 4', qty: 10, price: 10 },
                    { name: 'صنف 5', qty: 10, price: 10 },
                    { name: 'صنف 6', qty: 10, price: 10 },
                    { name: 'صنف 7', qty: 10, price: 10 },
                    { name: 'صنف 8', qty: 30, price: 10 }, // الإجمالي = 100 قطعة
                ],
            },
        ];
        const res = StatisticsCore.buildTopItemsAnalytics(orders, 7);
        expect(res.grandTotalQty).toBe(100);
        expect(res.topItems[0].name).toBe('صنف 8');
        expect(res.topItems[0].pctOfAllQty).toBe(30); // 30/100 وليس 30/90!
        expect(res.topItems[1].pctOfAllQty).toBe(10);
    });

    it('يولّد ملف CSV شامل بترميز UTF-8 BOM يضم كل الأقسام والكواشير', () => {
        const csv = StatisticsCore.buildFullStatisticsCsv({
            restaurantName: 'مطعم النخبة',
            periodLabel: 'اليوم',
            currencySymbol: 'ر.س',
            financials: {
                totalRevenue: 500, netSalesRevenue: 450, otherIncomeTotal: 50, ordersCount: 5,
                totalExpenses: 150, opExpenses: 50, hrExpenses: 50, purchasesTotal: 50,
                netProfit: 350, profitMargin: 70, taxAmount: 58.7, totalReturns: 0, returnsCount: 0,
                avgOrderValue: 90, cashSales: 300, cardSales: 150, deliveryBreakdown: { 'جاهز': 0 },
                channels: { dineIn: { label: 'محلي', count: 3, amount: 300 }, takeaway: { label: 'سفري', count: 2, amount: 150 }, delivery: { label: 'توصيل', count: 0, amount: 0 } },
            },
            allItems: [{ name: 'شاورما', qty: 10, revenue: 250, pctOfAllQty: 100 }],
            cashiers: [{ name: 'أحمد', ordersCount: 5, revenue: 450, avgOrder: 90, sharePct: 100 }],
        });
        expect(csv.startsWith('\uFEFF')).toBe(true);
        expect(csv).toContain('المصروفات التشغيلية');
        expect(csv).toContain('أداء الكواشير');
        expect(csv).toContain('شاورما');
        expect(csv).toContain('أحمد');
        // شركة التوصيل ذات الرصيد 0 لا تُصدر كصف فارغ
        expect(csv).not.toContain('توصيل — جاهز');
    });

    it('يعالج شارات الاتجاه عند القيم السالبة من صفر سابق بدون -Infinity% ويحافظ على نص مضغوط + tooltip', () => {
        const lossFromZero = StatisticsCore.computeTrendBadge(-250, 0, 'عن الأمس', false);
        expect(lossFromZero.text).toBe('-100%');
        expect(lossFromZero.text).not.toContain('Infinity');
        expect(lossFromZero.dir).toBe('down');
        expect(lossFromZero.tooltip).toBe('عن الأمس');

        const zeroToZero = StatisticsCore.computeTrendBadge(0, 0, 'عن الـ 7 أيام السابقة', false);
        expect(zeroToZero.text).toBe('0%');
        expect(zeroToZero.tooltip).toBe('عن الـ 7 أيام السابقة');

        const expDropFromZero = StatisticsCore.computeTrendBadge(-50, 0, 'عن الأمس', true);
        expect(expDropFromZero.dir).toBe('up');
    });

    it('يحفظ السجلات القديمة غير المؤرخة في نطاق «الكل» ولا يقص الكواشير عن التصدير', () => {
        const legacyOrders = Array.from({ length: 8 }, (_, idx) => ({
            orderId: `L${idx + 1}`,
            total: (idx + 1) * 100,
            paymentMethod: 'كاش',
            cashierId: `emp_${idx + 1}`,
            cashierName: `كاشير ${idx + 1}`,
            // أول سجل بدون تاريخ قديم!
            timestamp: idx === 0 ? undefined : todayStart + (idx + 1) * 1000,
        }));

        const allBounds = StatisticsCore.getRangeBounds('all', null, null, nowMs);
        const fin = StatisticsCore.computePeriodFinancials({ orders: legacyOrders, expenses: [{ amount: 50 }] }, allBounds.startMs, allBounds.endMs, 15);
        expect(fin.ordersCount).toBe(8);
        expect(fin.netSalesRevenue).toBe(3600);
        expect(fin.opExpenses).toBe(50);

        const cashierRes = StatisticsCore.buildCashierAnalytics(fin.activeOrders, [], null, null, 6);
        expect(cashierRes.topRows.length).toBe(6);
        expect(cashierRes.allRows.length).toBe(8);
    });
});
