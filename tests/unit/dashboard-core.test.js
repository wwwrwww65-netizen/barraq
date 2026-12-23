import { describe, it, expect } from 'vitest';
import DashboardCore from '../../dashboard-core.js';

describe('DashboardCore — المحرك المحاسبي والتحليلي للشاشة الرئيسية', () => {
    const baseNow = new Date(2026, 11, 23, 15, 30, 0, 0).getTime(); // 2026-12-23 15:30 local
    const startToday = new Date(2026, 11, 23, 0, 0, 0, 0).getTime();

    it('يقسّم المدفوعات بدقة شاملة (كاش / شبكة / مجزأ / توصيل غير مسدد / توصيل مسدد)', () => {
        expect(DashboardCore.splitOrderPayment({ total: 100, paymentMethod: 'كاش' })).toMatchObject({
            cash: 100, network: 0, deliveryUnpaid: 0,
        });
        expect(DashboardCore.splitOrderPayment({ total: 150, paymentMethod: 'شبكة' })).toMatchObject({
            cash: 0, network: 150, deliveryUnpaid: 0,
        });
        expect(DashboardCore.splitOrderPayment({ total: 200, paymentMethod: 'مجزأ', splitCash: 80, splitNetwork: 120 })).toMatchObject({
            cash: 80, network: 120, deliveryUnpaid: 0,
        });
        // طلب توصيل محدد فقط عبر deliveryCompany بدون orderType
        const deliv = DashboardCore.splitOrderPayment({ total: 95, deliveryCompany: 'جاهز', paymentMethod: 'كاش' });
        expect(deliv.cash).toBe(0);
        expect(deliv.network).toBe(0);
        expect(deliv.deliveryUnpaid).toBe(95);
        expect(deliv.deliveryBreakdown).toEqual({ 'جاهز': 95 });
        // طلب توصيل مسدد شبكة
        const delivPaid = DashboardCore.splitOrderPayment({
            total: 95, deliveryCompany: 'جاهز', hsPaymentStatus: 'paid', hsPaymentMethod: 'شبكة',
        });
        expect(delivPaid).toMatchObject({ cash: 0, network: 95, deliveryUnpaid: 0 });
    });

    it('يحسب رصيد درج الكاشير للوردية مرتبطاً بالنظام المحاسبي (تغذية + إيداع + تحويلات + مشتريات كاش + مصروفات)', () => {
        const res = DashboardCore.computeShiftDrawerMetrics({
            shiftCashFloat: 500,
            lastZReport: startToday + 3600000, // 01:00
            nowMs: baseNow,
            taxRate: 15,
            orders: [
                { orderId: '1', total: 300, paymentMethod: 'كاش', timestamp: startToday + 7200000 },
                { orderId: '2', total: 200, paymentMethod: 'شبكة', timestamp: startToday + 7300000 },
                // قبل إغلاق الوردية السابقة — لا يدخل
                { orderId: '0', total: 999, paymentMethod: 'كاش', timestamp: startToday + 1000 },
                // مرتجع — لا يدخل
                { orderId: '3', total: 120, paymentMethod: 'كاش', status: 'returned', timestamp: startToday + 7400000 },
            ],
            returns: [],
            expenses: [
                { amount: 50, pMethod: 'cash', timestamp: startToday + 7500000 },
                { amount: 70, pMethod: 'safe', timestamp: startToday + 7550000 }, // من الخزينة لا يخصم من الدرج
                { amount: 40, pMethod: 'external', timestamp: startToday + 7560000 }, // خارجي لا يخصم من الدرج
                { amount: 30, pMethod: 'network', timestamp: startToday + 7570000 }, // شبكة لا يخصم من الدرج
            ],
            hrExpenses: [
                { amount: 25, pMethod: 'cash', type: 'سلفة', timestamp: startToday + 7600000 },
                { amount: 100, pMethod: 'cash', type: 'خصم / جزاء', timestamp: startToday + 7650000 }, // لا يؤثر على السيولة
            ],
            purchases: [
                { total: 60, payMethod: 'cash', timestamp: startToday + 7700000 },
                { total: 400, payMethod: 'bank', timestamp: startToday + 7750000 },
                { total: 90, payMethod: 'cash', status: 'ملغاة', timestamp: startToday + 7760000 },
            ],
            otherIncome: [
                { amount: 20, pMethod: 'cash', timestamp: startToday + 7800000 },
                { amount: 150, pMethod: 'safe', timestamp: startToday + 7850000 },
            ],
            bankTransfers: [
                { type: 'deposit_cash', amount: 100, timestamp: startToday + 7900000 },
                { type: 'transfer_to_cash', amount: 50, timestamp: startToday + 7950000 },
                { type: 'transfer_to_bank', amount: 40, timestamp: startToday + 7960000 },
            ],
            drawerTransfers: [
                { type: 'drawer_to_safe', amount: 200, timestamp: startToday + 8000000 },
                { type: 'safe_to_drawer', amount: 80, timestamp: startToday + 8100000 },
            ],
        });

        // 500 (float) + 300 (cash sales) + 20 (other cash) + 100 (deposit_cash) + 50 (bank->cash)
        // - 40 (cash->bank) - 60 (cash purchase) - 50 (cash exp) - 25 (hr advance) - 200 (drop) + 80 (topup) = 675
        expect(res.drawerBalance).toBe(675);
        expect(res.shiftCashSales).toBe(300);
        expect(res.shiftNetworkSales).toBe(200);
        expect(res.shiftSalesTotal).toBe(500);
        expect(res.shiftCashExpenses).toBe(75);
        expect(res.shiftNetworkExpenses).toBe(30);
        expect(res.shiftCashPurchases).toBe(60);
        expect(res.shiftSafeDrops).toBe(200);
        expect(res.shiftSafeTopUps).toBe(80);
    });

    it('يبني سلسلة رسم بياني حقيقية 100% للأسبوع (آخر 7 أيام) وللشهر (من يوم 1 حتى اليوم)', () => {
        const orders = [
            { orderId: 'A', total: 100, timestamp: startToday + 10000 },
            { orderId: 'B', total: 250, timestamp: startToday - 2 * DashboardCore.DAY_MS + 5000 },
            { orderId: 'C', total: 500, status: 'returned', timestamp: startToday + 20000 },
        ];
        const week = DashboardCore.computeSalesChartSeries(orders, [], 'week', baseNow);
        expect(week.labels.length).toBe(7);
        expect(week.labels[6]).toBe('اليوم');
        expect(week.values[6]).toBe(100);
        expect(week.values[4]).toBe(250);
        expect(week.totalSales).toBe(350);

        const month = DashboardCore.computeSalesChartSeries(orders, [], 'month', baseNow);
        expect(month.labels.length).toBe(23);
        expect(month.values[22]).toBe(100);
        expect(month.values[20]).toBe(250);
        expect(month.totalSales).toBe(350);
    });

    it('يحسب نسب التغير مع منطق عكسي للمصروفات وبدون نصوص قديمة عالقة', () => {
        const salesUp = DashboardCore.computeTrend(150, 100, 'عن الأمس', false);
        expect(salesUp.text).toBe('+50.0% عن الأمس');
        expect(salesUp.className).toContain('positive');

        const expUp = DashboardCore.computeTrend(200, 100, 'عن أول أمس', true);
        expect(expUp.text).toBe('+100.0% عن أول أمس');
        expect(expUp.className).toContain('negative');

        const expDown = DashboardCore.computeTrend(50, 100, 'عن الـ 7 أيام السابقة', true);
        expect(expDown.text).toBe('-50.0% عن الـ 7 أيام السابقة');
        expect(expDown.className).toContain('positive');
    });

    it('يحسب مدة الوردية الفعلية بدقة (دقائق، ساعات، وأكثر من يوم)', () => {
        expect(DashboardCore.formatShiftDuration(baseNow - 20000, 0, baseNow)).toContain('بدأت للتو');
        expect(DashboardCore.formatShiftDuration(baseNow - 35 * 60000, 0, baseNow)).toBe('الوردية الحالية مفتوحة منذ 35 دقيقة');
        expect(DashboardCore.formatShiftDuration(baseNow - (4 * 60 + 22) * 60000, 0, baseNow)).toBe('الوردية الحالية مفتوحة منذ 04:22 ساعة');
    });

    it('يرتّب تنبيهات المخزون بالأكثر حرجاً ويحول ترتيب KPI القديم لمعرفات ثابتة', () => {
        const alerts = DashboardCore.buildLowStockAlerts([
            { name: 'زيت', qty: 2, minQty: 5, warehouseId: 'restaurant' },
            { name: 'دجاج', qty: 0, minQty: 10, warehouseId: 'main' },
            { name: 'ملح', qty: 50, minQty: 5, warehouseId: 'main' },
        ]);
        expect(alerts.totalCount).toBe(2);
        expect(alerts.outOfStockCount).toBe(1);
        expect(alerts.items[0].name).toBe('دجاج');
        expect(alerts.items[0].severity).toBe('critical');

        expect(DashboardCore.normalizeKpiOrder(['رصيد الكاش', 'مبيعات اليوم', 'دخل هنقرستيشن', 'main_safe'])).toEqual([
            'drawer_balance', 'sales', 'delivery:هنقرستيشن', 'main_safe',
        ]);
    });

    it('يطبق مصفوفة الصلاحيات (RBAC) بدقة لكل دور (مدير / كاشير / كاشير مبيعات شخصية / مخازن)', () => {
        const adminPerms = DashboardCore.computeDashboardPermissions(() => false, { role: 'المدير العام', isOwner: true });
        expect(adminPerms.showMainSafeKpi).toBe(true);
        expect(adminPerms.showBankKpi).toBe(true);
        expect(adminPerms.scopeOrdersToSelf).toBe(false);

        // كاشير عادي: pos_access + shift_close + day_close فقط
        const cashierFlags = { pos_access: true, shift_close: true, day_close: true };
        const cashierPerms = DashboardCore.computeDashboardPermissions((k) => Boolean(cashierFlags[k]), { role: 'كاشير نقطة البيع (Cashier)' });
        expect(cashierPerms.showSalesKpis).toBe(false);
        expect(cashierPerms.showMainSafeKpi).toBe(false);
        expect(cashierPerms.showBankKpi).toBe(false);
        expect(cashierPerms.showExpensesKpi).toBe(false);
        expect(cashierPerms.showChart).toBe(false);
        expect(cashierPerms.showDrawerKpi).toBe(true);
        expect(cashierPerms.canShiftClose).toBe(true);
        expect(cashierPerms.canDayClose).toBe(true);

        // كاشير يملك sales_access بدون sales_view_all
        const selfSalesFlags = { pos_access: true, sales_access: true, sales_view_all: false };
        const selfSalesPerms = DashboardCore.computeDashboardPermissions((k) => Boolean(selfSalesFlags[k]), { role: 'كاشير' });
        expect(selfSalesPerms.showSalesKpis).toBe(true);
        expect(selfSalesPerms.scopeOrdersToSelf).toBe(true);
        expect(selfSalesPerms.showMainSafeKpi).toBe(false);

        // محاسب لديه hr_manage ولكن تم إيقاف safe_view عنه — لا يرى الخزينة الرئيسية ولا رصيد البنك!
        const hrNoSafeFlags = { hr_manage: true, safe_view: false };
        const hrNoSafePerms = DashboardCore.computeDashboardPermissions((k) => Boolean(hrNoSafeFlags[k]), { role: 'محاسب بدون خزينة' });
        expect(hrNoSafePerms.showMainSafeKpi).toBe(false);
        expect(hrNoSafePerms.showBankKpi).toBe(false);
        expect(hrNoSafePerms.showExpensesKpi).toBe(true);

        // مدير نظام لديه sys_admin يرى كل الكواشير تلقائياً
        const sysAdminFlags = { sys_admin: true, sales_access: true };
        const sysAdminPerms = DashboardCore.computeDashboardPermissions((k) => Boolean(sysAdminFlags[k]), { role: 'مدير فرع' });
        expect(sysAdminPerms.canSalesViewAll).toBe(true);
        expect(sysAdminPerms.scopeOrdersToSelf).toBe(false);

        // مشرف مخازن
        const invFlags = { inv_manage: true, menu_manage: true };
        const invPerms = DashboardCore.computeDashboardPermissions((k) => Boolean(invFlags[k]), { role: 'مشرف المشتريات والمخازن' });
        expect(invPerms.showLowStock).toBe(true);
        expect(invPerms.showInventoryAlerts).toBe(true);
        expect(invPerms.showSalesKpis).toBe(false);
        expect(invPerms.showDrawerKpi).toBe(false);
        expect(invPerms.canShiftClose).toBe(false);
        expect(invPerms.canDayClose).toBe(false);
    });

    it('لا يخصم ترحيلات أيام سابقة من درج اليوم إذا كان lastZReport أقدم من بداية اليوم', () => {
        const yesterdayZ = startToday - DashboardCore.DAY_MS + 3600000; // أمس 01:00
        const res = DashboardCore.computeShiftDrawerMetrics({
            shiftCashFloat: 200,
            lastZReport: yesterdayZ,
            nowMs: baseNow,
            orders: [{ orderId: 'T1', total: 100, paymentMethod: 'كاش', timestamp: startToday + 7200000 }],
            drawerTransfers: [
                // ترحيل قديم من الأمس لا يجب خصمه من درج اليوم
                { type: 'drawer_to_safe', amount: 500, timestamp: startToday - 3600000 },
                // ترحيل اليوم يُخصم
                { type: 'drawer_to_safe', amount: 50, timestamp: startToday + 8000000 },
            ],
        });
        expect(res.drawerBalance).toBe(250); // 200 + 100 - 50
        expect(res.shiftSafeDrops).toBe(50);
    });

    it('يعزل نتائج البحث الشامل حسب صلاحيات المستخدم ويستبعد الطلبات المرتجعة من جدول returns', () => {
        const data = {
            orders: [
                { orderId: 'ORD-101', total: 80, customerName: 'أحمد' },
                { orderId: 'ORD-102', total: 60, customerName: 'أحمد مرتجع' },
            ],
            returns: [{ orderId: 'ORD-102', amount: 60 }],
            products: [{ name: 'شاورما أحمد', price: 25 }],
            customers: [{ name: 'أحمد علي', phone: '050123' }],
            inventory: [{ name: 'أحمد بهارات', qty: 3, minQty: 5 }],
        };
        const invOnly = DashboardCore.searchDashboardEntities('أحمد', data, { canInv: true });
        expect(invOnly.orders.length).toBe(0);
        expect(invOnly.customers.length).toBe(0);
        expect(invOnly.products.length).toBe(0);
        expect(invOnly.inventory.length).toBe(1);

        const salesSearch = DashboardCore.searchDashboardEntities('أحمد', data, { canSales: true, showRecentOrders: true });
        expect(salesSearch.orders.length).toBe(1);
        expect(salesSearch.orders[0].orderId).toBe('ORD-101');
    });
});
