import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const core = require('../../cashier-report-core.js');

function createMockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

describe('CashierReportCore — الهوية، الصلاحيات، الفلترة، الحسابات، والتقارير', () => {
  const employees = [
    { id: 'EMP-101', name: 'أحمد العتيبي', username: 'ahmed', role: 'كاشير نقطة البيع (Cashier)', status: 'active' },
    { id: 'EMP-102', name: 'سالم الدوسري', username: 'salem', role: 'كاشير نقطة البيع (Cashier)', status: 'active' },
    { id: 'EMP-103', name: 'خالد القديم', username: 'khaled', role: 'كاشير نقطة البيع (Cashier)', status: 'end' },
  ];

  const ownerMeta = { username: 'admin', fullName: 'أبو محمد' };

  describe('1) توحيد هوية الكاشير والمدير العام والتوافق الرجعي', () => {
    it('ينظف اسم المدير العام القديم "المدير العام System Admin" ويدمجه تحت حساب المالك', () => {
      const o1 = { orderId: '#INV-1', cashier: 'المدير العام System Admin', total: 100 };
      const o2 = { orderId: '#INV-2', cashier: 'المدير العام', total: 50 };
      const o3 = { orderId: '#INV-3', cashier: 'admin', total: 25 };
      const o4 = { orderId: '#INV-4', cashier: 'أبو محمد', cashierId: 'owner', total: 75 };

      for (const o of [o1, o2, o3, o4]) {
        const res = core.resolveOrderCashier(o, employees, ownerMeta);
        expect(res.key).toBe('owner');
        expect(res.isOwner).toBe(true);
        expect(res.name).toBe('أبو محمد');
      }
    });

    it('يطابق طلبات الموظف بالـ cashierId حتى لو تغيّر اسمه لاحقاً، وبالاسم القديم أو username أو o.emp', () => {
      const byIdRenamed = { orderId: '#INV-10', cashierId: 'EMP-101', cashier: 'أحمد القديم' };
      const byName = { orderId: '#INV-11', cashier: 'أحمد العتيبي' };
      const byUsername = { orderId: '#INV-12', cashier: 'ahmed' };
      const byLegacyEmp = { orderId: '#INV-13', emp: 'أحمد العتيبي' };

      for (const o of [byIdRenamed, byName, byUsername, byLegacyEmp]) {
        const res = core.resolveOrderCashier(o, employees, ownerMeta);
        expect(res.key).toBe('emp:EMP-101');
        expect(res.name).toBe('أحمد العتيبي');
        expect(res.isOwner).toBe(false);
      }
    });

    it('يميّز الكاشير السابق المحذوف ويضع الطلبات الخالية تحت unknown', () => {
      const deletedStaffOrder = { orderId: '#INV-20', cashier: 'موظف محذوف' };
      const unknownOrder = { orderId: '#INV-21', total: 40 };

      const resDeleted = core.resolveOrderCashier(deletedStaffOrder, employees, ownerMeta);
      expect(resDeleted.key).toBe('name:موظف محذوف');
      expect(resDeleted.isFormer).toBe(true);
      expect(resDeleted.name).toBe('موظف محذوف');

      const resUnknown = core.resolveOrderCashier(unknownOrder, employees, ownerMeta);
      expect(resUnknown.key).toBe('unknown');
      expect(resUnknown.isUnknown).toBe(true);
      expect(resUnknown.name).toBe('غير محدد');
    });

    it('يبني قائمة الفلتر مرتبة مع "جميع الكواشير" والمالك والنشطين والسابقين ذوي التاريخ فقط', () => {
      const orders = [
        { orderId: '#INV-1', cashierId: 'EMP-101', cashier: 'أحمد العتيبي', total: 50 },
        { orderId: '#INV-2', cashierId: 'EMP-103', cashier: 'خالد القديم', total: 30 },
        { orderId: '#INV-3', cashier: 'فهد المحذوف', total: 20 },
        { orderId: '#INV-4', total: 10 },
      ];
      const opts = core.buildCashierOptions(orders, employees, ownerMeta);
      expect(opts[0].key).toBe('all');
      expect(opts[0].label).toBe('جميع الكواشير');
      expect(opts[1].key).toBe('owner');
      expect(opts.some((o) => o.key === 'emp:EMP-101')).toBe(true);
      expect(opts.some((o) => o.key === 'emp:EMP-102')).toBe(true); // نشط يظهر حتى لو لم يبع بعد
      expect(opts.some((o) => o.key === 'emp:EMP-103' && o.isFormer)).toBe(true);
      expect(opts.some((o) => o.key === 'name:فهد المحذوف' && o.isFormer)).toBe(true);
      expect(opts.some((o) => o.key === 'unknown')).toBe(true);
    });
  });

  describe('2) صلاحيات الرؤية RBAC (sales_view_all و canClearSales)', () => {
    const rolesJson = JSON.stringify([
      {
        name: 'المدير العام (Super Admin)',
        perms: { sales_access: true, sales_view_all: true, sys_admin: true },
      },
      {
        name: 'مشرف فرع',
        perms: { sales_access: true, sales_view_all: true, sys_admin: false },
      },
      {
        name: 'كاشير نقطة البيع (Cashier)',
        perms: { sales_access: true, sales_view_all: false, sys_admin: false },
      },
    ]);

    it('المدير العام يرى جميع الكواشير ويملك صلاحية مسح السجل', () => {
      const st = createMockStorage({
        system_roles: rolesJson,
        currentUser: JSON.stringify({ username: 'أبو محمد', role: 'المدير العام', isOwner: true, empId: 'owner' }),
      });
      expect(core.canViewAllCashiers(st)).toBe(true);
      expect(core.canClearSales(st)).toBe(true);
    });

    it('مشرف الفرع مع sales_view_all يرى جميع الكواشير ولكن لا يملك مسح السجل', () => {
      const st = createMockStorage({
        system_roles: rolesJson,
        currentUser: JSON.stringify({ username: 'مشرف', role: 'مشرف فرع', empId: 'EMP-99' }),
      });
      expect(core.canViewAllCashiers(st)).toBe(true);
      expect(core.canClearSales(st)).toBe(false);
    });

    it('الكاشير العادي بدون sales_view_all يُقيَّد بعملياته فقط ولا يملك مسح السجل', () => {
      const st = createMockStorage({
        system_roles: rolesJson,
        currentUser: JSON.stringify({ username: 'أحمد العتيبي', role: 'كاشير نقطة البيع (Cashier)', empId: 'EMP-101' }),
      });
      expect(core.canViewAllCashiers(st)).toBe(false);
      expect(core.canClearSales(st)).toBe(false);
      const user = core.getCurrentSessionUser(st, ownerMeta);
      expect(core.getCurrentUserFilterKey(user, employees, ownerMeta, st)).toBe('emp:EMP-101');
    });
  });

  describe('3) الحسابات الموحدة (كاش / شبكة / مجزأ / توصيل / مرتجعات / ملخص كل كاشير)', () => {
    it('يحسب الإجماليات بدقة وينسب المرتجعات لصاحب الطلب الأصلي حتى لو نفذها المدير', () => {
      const allOrders = [
        { orderId: '#INV-1', cashierId: 'EMP-101', cashier: 'أحمد العتيبي', paymentMethod: 'كاش', total: 100 },
        { orderId: '#INV-2', cashierId: 'EMP-101', cashier: 'أحمد العتيبي', paymentMethod: 'مجزأ', splitCash: 40, splitNetwork: 60, total: 100 },
        { orderId: '#INV-3', cashierId: 'EMP-101', cashier: 'أحمد العتيبي', paymentMethod: 'كاش', total: 50, status: 'returned' },
        { orderId: '#INV-4', cashierId: 'EMP-102', cashier: 'سالم الدوسري', paymentMethod: 'شبكة / بطاقة', total: 200 },
        { orderId: '#INV-5', cashierId: 'EMP-102', cashier: 'سالم الدوسري', paymentMethod: 'هنقرستيشن', hungerStation: true, deliveryCompany: 'هنقرستيشن', hsPaymentStatus: 'unpaid', total: 100 },
      ];
      const returns = [
        { id: 'RET-1', orderId: '#INV-3', amount: 50, by: 'المدير العام', method: 'cash' },
      ];
      const returnedIds = core.buildReturnedIdsSet(returns);

      // الفحص الكلي لكل الكواشير
      const summaryAll = core.computeOrdersSummary(allOrders, returns, {
        employees,
        ownerMeta,
        returnedIds,
        ordersLookup: allOrders,
        cashierFilterKey: 'all',
      });

      expect(summaryAll.totalOrders).toBe(5);
      expect(summaryAll.completedCount).toBe(4);
      expect(summaryAll.returnedCount).toBe(1);
      expect(summaryAll.grossSales).toBe(500);
      expect(summaryAll.cashSales).toBe(140);
      expect(summaryAll.networkSales).toBe(260);
      expect(summaryAll.deliveryUnpaidSales).toBe(100);
      expect(summaryAll.returnsTotal).toBe(50);

      const ahmedRow = summaryAll.perCashier.find((r) => r.key === 'emp:EMP-101');
      const salemRow = summaryAll.perCashier.find((r) => r.key === 'emp:EMP-102');
      expect(ahmedRow.total).toBe(200);
      expect(ahmedRow.cash).toBe(140);
      expect(ahmedRow.network).toBe(60);
      expect(ahmedRow.returnsTotal).toBe(50); // منسوب لأحمد لأن الطلب الأصلي له!
      expect(ahmedRow.sharePct).toBe(40);
      expect(salemRow.total).toBe(300);
      expect(salemRow.network).toBe(200);
      expect(salemRow.delivery).toBe(100);
      expect(salemRow.sharePct).toBe(60);

      // عند التصفية على أحمد فقط بدون تضمين الطلب المرتجع في القائمة (كما في شاشة المبيعات/تقارير الكواشير)
      const ahmedCompletedOnly = allOrders.filter(
        (o) => !core.isOrderReturned(o, returnedIds) && core.matchesCashierFilter(o, 'emp:EMP-101', employees, ownerMeta)
      );
      const summaryAhmed = core.computeOrdersSummary(ahmedCompletedOnly, returns, {
        employees,
        ownerMeta,
        returnedIds,
        ordersLookup: allOrders,
        cashierFilterKey: 'emp:EMP-101',
      });
      expect(summaryAhmed.completedCount).toBe(2);
      expect(summaryAhmed.grossSales).toBe(200);
      expect(summaryAhmed.returnsTotal).toBe(50);
    });
  });

  describe('4) توليد تقارير Excel (CSV) و A4 PDF باسم الكاشير', () => {
    it('يولّد ملف CSV كامل بترميز UTF-8 BOM مع اسم الكاشير والإجماليات بدون قصّ', () => {
      const orders = [
        { orderId: '#INV-10', date: '2026-12-23 10:00', cashierId: 'EMP-101', cashier: 'أحمد العتيبي', type: 'محلي', paymentMethod: 'كاش', items: [{ name: 'برجر', qty: 2, price: 25 }], total: 50 },
        { orderId: '#INV-11', date: '2026-12-23 11:00', cashierId: 'EMP-101', cashier: 'أحمد العتيبي', type: 'سفري', paymentMethod: 'شبكة / بطاقة', items: [{ name: 'عصير', qty: 1, price: 15 }], total: 15 },
      ];
      const csv = core.buildOrdersCsvContent({
        orders,
        employees,
        ownerMeta,
        reportTitle: 'تقرير المبيعات',
        cashierLabel: 'أحمد العتيبي',
        periodLabel: 'اليوم',
        includeStatus: true,
      });
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('أحمد العتيبي');
      expect(csv).toContain('#INV-10');
      expect(csv).toContain('#INV-11');
      expect(csv).toContain('65.00');
      expect(csv).toContain('الإجمالي (المكتملة فقط)');
    });

    it('يولّد قالب HTML لتقرير PDF مقاس A4 يحوي اسم الكاشير والملخص ويحمي ضد XSS', () => {
      const orders = [
        { orderId: '#INV-99', date: '2026-12-23 12:00', cashierId: 'EMP-101', cashier: 'أحمد العتيبي', type: 'محلي', paymentMethod: 'كاش', items: [{ name: '<script>alert(1)</script>شاورما', qty: 1, price: 30 }], total: 30 },
      ];
      const html = core.buildCashierReportPdfHtml({
        orders,
        employees,
        ownerMeta,
        reportTitle: 'تقرير مبيعات الكاشير — أحمد العتيبي',
        cashierKey: 'emp:EMP-101',
        cashierLabel: 'أحمد العتيبي',
        periodLabel: 'اليوم',
        issuerName: 'أبو محمد',
        includeStatus: true,
      });
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('أحمد العتيبي');
      expect(html).toContain('توقيع الكاشير');
      expect(html).not.toContain('<script>alert(1)</script>');
      expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    });
  });

  describe('5) حالات حدّية للتواريخ والفلاتر المخصصة (Edge Cases)', () => {
    it('يرفض التواريخ الفارغة أو null أو 0 في الفترات المحددة ولا يُدرجها خطأً', () => {
      expect(core.isTimestampInPeriod(null, 'custom', { to: '2026-12-31' })).toBe(false);
      expect(core.isTimestampInPeriod('', 'custom', { to: '2026-12-31' })).toBe(false);
      expect(core.isTimestampInPeriod(0, 'custom', { to: '2026-12-31' })).toBe(false);
      expect(core.isTimestampInPeriod({}, 'today')).toBe(false);
    });

    it('يتعامل بدقة مع صيغة YYYY-MM-DD المحلية والنطاق المقلوب from > to', () => {
      expect(core.isTimestampInPeriod('2026-12-23', 'custom', { singleDate: '2026-12-23' })).toBe(true);
      expect(core.isTimestampInPeriod('2026-12-22', 'custom', { singleDate: '2026-12-23' })).toBe(false);
      expect(core.isTimestampInPeriod('2026-12-21', 'custom', { from: '2026-12-23', to: '2026-12-20' })).toBe(true);
      expect(core.isTimestampInPeriod('2026-12-19', 'custom', { from: '2026-12-23', to: '2026-12-20' })).toBe(false);
    });
  });
});
