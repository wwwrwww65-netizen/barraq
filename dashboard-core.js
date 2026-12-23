/**
 * dashboard-core.js — المحرك التحليلي والمحاسبي المركزي للشاشة الرئيسية (Mister Smart POS 2027)
 * يعمل في المتصفح/Electron (window.DashboardCore) وفي Node/Vitest (module.exports).
 * خالٍ من الآثار الجانبية (Pure Functions) لضمان دقة 100% وقابلية الاختبار الكامل.
 */
(function (root) {
    'use strict';

    const DAY_MS = 86400000;
    const ARABIC_DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

    const LEGACY_TITLE_TO_KPI_ID = {
        'مبيعات اليوم': 'sales',
        'مبيعات الوردية': 'sales',
        'مبيعات الأمس': 'sales',
        'مبيعات الـ 7 أيام': 'sales',
        'الطلبات المنجزة': 'orders',
        'نواقص المخزن': 'low_stock',
        'نواقص المخزون': 'low_stock',
        'المصروفات (الخوارج)': 'expenses',
        'إجمالي المصروفات': 'expenses',
        'رصيد الكاش': 'drawer_balance',
        'رصيد درج الكاشير': 'drawer_balance',
        'الخزينة الرئيسية': 'main_safe',
        'رصيد البنك والشبكة': 'bank_balance',
        'رصيد الشبكة': 'bank_balance',
        'دخل الشبكة': 'network_income',
        'تحصيل الشبكة': 'network_income',
        'دخل الكاش': 'cash_income',
        'تحصيل الكاش': 'cash_income',
    };

    function round2(n) {
        return Math.round((Number(n) || 0) * 100) / 100;
    }

    function escapeHtml(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getPaymentSplit() {
        if (root.PaymentSplit) return root.PaymentSplit;
        try {
            if (typeof require === 'function') return require('./payment-split.js');
        } catch (_) {}
        return null;
    }

    function getSafeCore() {
        if (root.SafeCore) return root.SafeCore;
        try {
            if (typeof require === 'function') return require('./safe-core.js');
        } catch (_) {}
        return null;
    }

    /**
     * تحويل أي قيمة تاريخ/وقت إلى timestamp محلي موثوق.
     * تواريخ YYYY-MM-DD تُفسَّر كمنتصف ليل محلي (لا UTC) منعاً لإزاحة المناطق الزمنية.
     */
    function toTs(v) {
        if (v == null || v === '') return 0;
        if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : 0;
        if (v instanceof Date) {
            const ms = v.getTime();
            return Number.isFinite(ms) ? ms : 0;
        }
        const s = String(v).trim();
        if (!s) return 0;
        if (/^\d+$/.test(s)) {
            const n = Number(s);
            return Number.isFinite(n) && n > 1000000000 ? n : 0;
        }
        const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (ymd) {
            return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 0, 0, 0, 0).getTime();
        }
        const parsed = new Date(s).getTime();
        return Number.isFinite(parsed) ? parsed : 0;
    }

    function isDateOnlyString(v) {
        return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
    }

    function startOfLocalDay(ms) {
        const d = new Date(Number.isFinite(Number(ms)) ? Number(ms) : Date.now());
        return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
    }

    function getOrderTs(o) {
        if (!o || typeof o !== 'object') return 0;
        return toTs(o.timestamp) || toTs(o.createdAt) || toTs(o.dateStr) || toTs(o.date) || 0;
    }

    function getRecordTs(rec) {
        if (!rec || typeof rec !== 'object') return 0;
        return toTs(rec.timestamp) || toTs(rec.createdAt) || toTs(rec.date) || 0;
    }

    function isExternalPm(pm) {
        const ps = getPaymentSplit();
        if (ps && typeof ps.isExternalPaymentMethod === 'function') return ps.isExternalPaymentMethod(pm);
        const s = String(pm || '').trim().toLowerCase();
        return s === 'external' || s === 'حساب خارجي' || s.includes('خارجي');
    }

    function isSafePm(pm) {
        const ps = getPaymentSplit();
        if (ps && typeof ps.isSafePaymentMethod === 'function') return ps.isSafePaymentMethod(pm);
        const s = String(pm || '').trim().toLowerCase();
        return (
            s === 'safe' ||
            s === 'main_safe' ||
            s === 'vault' ||
            s.includes('خزينة رئيسية') ||
            s.includes('الخزينة الرئيسية') ||
            s.includes('صندوق الإدارة')
        );
    }

    function isBankPm(pm) {
        const ps = getPaymentSplit();
        if (ps && typeof ps.isBankOrNetworkPaymentMethod === 'function') return ps.isBankOrNetworkPaymentMethod(pm);
        const s = String(pm || '').trim().toLowerCase();
        return ['bank', 'network', 'شبكة', 'card', 'بطاقة', 'بطاقة الصراف / مدى (شبكة)', 'بطاقة شبكة / مدى', 'حوالة بنكية', 'بنك', 'مدى', 'فيزا'].includes(s);
    }

    function hrAffectsLiquidity(h) {
        const ps = getPaymentSplit();
        if (ps && typeof ps.hrAffectsLiquidity === 'function') return ps.hrAffectsLiquidity(h);
        const t = String((h && h.type) || '');
        if (t.includes('سلفة')) return true;
        return !t.includes('خصم / جزاء') && !t.includes('جزاء');
    }

    function isDeliveryOrder(o) {
        if (!o || typeof o !== 'object') return false;
        return (
            o.hungerStation === true ||
            o.orderType === 'توصيل' ||
            o.orderType === 'هنقرستيشن' ||
            Boolean(o.deliveryCompany && String(o.deliveryCompany).trim())
        );
    }

    function getDeliveryCompanyName(o) {
        if (!o || typeof o !== 'object') return '';
        const explicit = String(o.deliveryCompany || '').trim();
        if (explicit) return explicit;
        if (o.hungerStation === true || o.orderType === 'هنقرستيشن') return 'هنقرستيشن';
        if (o.orderType === 'توصيل') return 'توصيل';
        return '';
    }

    /**
     * تقسيم موحّد لقيمة الطلب بين (كاش / شبكة / توصيل غير مسدد) متطابق مع PaymentSplit.
     */
    function splitOrderPayment(o) {
        const total = round2(o && o.total);
        if (!o || typeof o !== 'object' || o.status === 'returned' || total <= 0) {
            return { cash: 0, network: 0, deliveryUnpaid: 0, deliveryCompany: '', deliveryBreakdown: {} };
        }

        const isDeliv = isDeliveryOrder(o);
        const company = isDeliv ? (getDeliveryCompanyName(o) || 'توصيل') : '';
        const isPaid = o.hsPaymentStatus === 'paid';

        if (isDeliv && !isPaid) {
            const breakdown = {};
            breakdown[company] = total;
            return { cash: 0, network: 0, deliveryUnpaid: total, deliveryCompany: company, deliveryBreakdown: breakdown };
        }

        if (isDeliv && isPaid) {
            const hsMethod = String(o.hsPaymentMethod || '').trim().toLowerCase();
            if (hsMethod.includes('كاش') || hsMethod === 'cash' || hsMethod === 'نقد') {
                return { cash: total, network: 0, deliveryUnpaid: 0, deliveryCompany: company, deliveryBreakdown: {} };
            }
            return { cash: 0, network: total, deliveryUnpaid: 0, deliveryCompany: company, deliveryBreakdown: {} };
        }

        const ps = getPaymentSplit();
        if (ps && typeof ps.orderToCashBank === 'function') {
            const cb = ps.orderToCashBank(o);
            return {
                cash: round2(cb.c),
                network: round2(cb.b),
                deliveryUnpaid: 0,
                deliveryCompany: '',
                deliveryBreakdown: {},
            };
        }

        const pm = String(o.paymentMethod || '').trim().toLowerCase();
        if (pm === 'مجزأ') {
            const c = Number(o.splitCash) || 0;
            const n = Number(o.splitNetwork) || 0;
            if (c < 0 || n < 0) return { cash: total, network: 0, deliveryUnpaid: 0, deliveryCompany: '', deliveryBreakdown: {} };
            if (c || n) return { cash: round2(c), network: round2(n), deliveryUnpaid: 0, deliveryCompany: '', deliveryBreakdown: {} };
            return { cash: total, network: 0, deliveryUnpaid: 0, deliveryCompany: '', deliveryBreakdown: {} };
        }
        if (pm.includes('كاش') || pm === 'cash' || pm === 'نقد') {
            return { cash: total, network: 0, deliveryUnpaid: 0, deliveryCompany: '', deliveryBreakdown: {} };
        }
        return { cash: 0, network: total, deliveryUnpaid: 0, deliveryCompany: '', deliveryBreakdown: {} };
    }

    function classifyOrderChannel(o) {
        if (isDeliveryOrder(o)) {
            return {
                kind: 'delivery',
                label: getDeliveryCompanyName(o) || 'توصيل',
                badgeClass: 'delivery',
            };
        }
        const rawType = String((o && (o.type || o.orderType)) || '');
        if (rawType.includes('سفري')) {
            return { kind: 'takeaway', label: 'سفري', badgeClass: 'takeaway' };
        }
        return { kind: 'dine-in', label: 'محلي', badgeClass: 'dine-in' };
    }

    function getReturnedOrderIdSet(returns) {
        const set = new Set();
        (Array.isArray(returns) ? returns : []).forEach((r) => {
            if (r && r.orderId != null && String(r.orderId).trim()) {
                set.add(String(r.orderId).trim());
            }
        });
        return set;
    }

    function isOrderReturned(o, returnedIdSet) {
        if (!o || typeof o !== 'object') return true;
        if (o.status === 'returned') return true;
        if (returnedIdSet && o.orderId != null && returnedIdSet.has(String(o.orderId).trim())) return true;
        return false;
    }

    function getPeriodBounds(period, nowMs) {
        const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
        const todayStart = startOfLocalDay(now);
        const tomorrowStart = todayStart + DAY_MS;

        if (period === 'yesterday') {
            return {
                period: 'yesterday',
                startMs: todayStart - DAY_MS,
                endMs: todayStart,
                prevStartMs: todayStart - 2 * DAY_MS,
                prevEndMs: todayStart - DAY_MS,
                salesTitle: 'مبيعات الأمس',
                periodLabel: 'الأمس',
                prevLabel: 'عن أول أمس',
            };
        }
        if (period === 'week') {
            return {
                period: 'week',
                startMs: todayStart - 6 * DAY_MS,
                endMs: tomorrowStart,
                prevStartMs: todayStart - 13 * DAY_MS,
                prevEndMs: todayStart - 6 * DAY_MS,
                salesTitle: 'مبيعات الـ 7 أيام',
                periodLabel: 'آخر 7 أيام',
                prevLabel: 'عن الـ 7 أيام السابقة',
            };
        }
        return {
            period: 'today',
            startMs: todayStart,
            endMs: tomorrowStart,
            prevStartMs: todayStart - DAY_MS,
            prevEndMs: todayStart,
            salesTitle: 'مبيعات اليوم',
            periodLabel: 'اليوم',
            prevLabel: 'عن الأمس',
        };
    }

    /**
     * حساب رصيد درج الكاشير للوردية الحالية (1110) مرتبطاً بكافة الحركات المحاسبية للوردية:
     * الرصيد المرحّل + مبيعات كاش الوردية + إيرادات أخرى كاش + إيداع نقدي للدرج + تحويل من البنك للدرج
     * - تحويل من الدرج للبنك - مشتريات كاش الوردية - مصروفات كاش الوردية - المُرحَّل للخزينة + تغذية من الخزينة.
     */
    function computeShiftDrawerMetrics(params) {
        const p = params && typeof params === 'object' ? params : {};
        const nowMs = Number.isFinite(Number(p.nowMs)) ? Number(p.nowMs) : Date.now();
        const todayStart = startOfLocalDay(nowMs);
        const tomorrowStart = todayStart + DAY_MS;
        const lastZReport = Math.max(0, Number(p.lastZReport) || 0);
        const shiftStart = Math.max(todayStart, lastZReport);
        const shiftCashFloat = Number(p.shiftCashFloat) || 0;
        const taxRate = Number.isFinite(Number(p.taxRate)) ? Number(p.taxRate) : 15;
        const taxRatio = taxRate / 100;

        const ordersAll = Array.isArray(p.orders) ? p.orders : [];
        const returnsAll = Array.isArray(p.returns) ? p.returns : [];
        const expensesAll = (Array.isArray(p.hrExpenses) ? p.hrExpenses : []).concat(
            Array.isArray(p.expenses) ? p.expenses : []
        );
        const purchasesAll = Array.isArray(p.purchases) ? p.purchases : [];
        const bankTransfersAll = Array.isArray(p.bankTransfers) ? p.bankTransfers : [];
        const otherIncomeAll = Array.isArray(p.otherIncome) ? p.otherIncome : [];
        const drawerTransfersAll = Array.isArray(p.drawerTransfers) ? p.drawerTransfers : [];

        const returnedIdSet = getReturnedOrderIdSet(returnsAll);

        const inShift = (ts, rawDateField) => {
            if (!ts || ts < todayStart || ts >= tomorrowStart) return false;
            if (lastZReport > todayStart && !Number.isFinite(Number(rawDateField)) && isDateOnlyString(rawDateField)) {
                // تاريخ بدون ساعة بعد إغلاق وردية وسط اليوم لا يُحتسب مرتين
                return false;
            }
            return ts >= shiftStart;
        };

        let shiftSalesTotal = 0;
        let shiftCashSales = 0;
        let shiftNetworkSales = 0;
        let shiftTax = 0;
        let shiftOrdersCount = 0;
        let shiftDeliveryUnpaid = 0;
        const shiftDeliveryBreakdown = {};
        const shiftDeliveryStats = {};
        let firstShiftOrderTs = 0;

        ordersAll.forEach((o) => {
            if (isOrderReturned(o, returnedIdSet)) return;
            const ts = getOrderTs(o);
            if (!ts || ts < shiftStart || ts >= tomorrowStart) return;
            if (!firstShiftOrderTs || ts < firstShiftOrderTs) firstShiftOrderTs = ts;

            const tot = round2(o.total);
            shiftSalesTotal += tot;
            shiftOrdersCount += 1;
            if (taxRatio > 0) shiftTax += tot - tot / (1 + taxRatio);

            const pay = splitOrderPayment(o);
            shiftCashSales += pay.cash;
            shiftNetworkSales += pay.network;
            shiftDeliveryUnpaid += pay.deliveryUnpaid;
            if (pay.deliveryUnpaid > 0 && pay.deliveryBreakdown) {
                Object.entries(pay.deliveryBreakdown).forEach(([comp, amt]) => {
                    shiftDeliveryBreakdown[comp] = round2((shiftDeliveryBreakdown[comp] || 0) + amt);
                    if (!shiftDeliveryStats[comp]) shiftDeliveryStats[comp] = { amount: 0, count: 0 };
                    shiftDeliveryStats[comp].amount = round2(shiftDeliveryStats[comp].amount + amt);
                    shiftDeliveryStats[comp].count += 1;
                });
            }
        });

        let shiftReturnsAmt = 0;
        returnsAll.forEach((r) => {
            if (!r) return;
            const ts = toTs(r.timestamp) || toTs(r.date);
            if (!ts || ts < shiftStart || ts >= tomorrowStart) return;
            shiftReturnsAmt += round2(r.amount);
        });

        let shiftCashExpenses = 0;
        let shiftNetworkExpenses = 0;
        expensesAll.forEach((e) => {
            if (!e) return;
            if (e.type && !hrAffectsLiquidity(e)) return;
            const ts = getRecordTs(e);
            const rawDateForCheck = e.timestamp || e.createdAt ? Number(ts) : e.date;
            if (!inShift(ts, rawDateForCheck)) return;
            if (isExternalPm(e.pMethod) || isSafePm(e.pMethod)) return;
            const amt = round2(e.amount);
            if (amt <= 0) return;
            if (isBankPm(e.pMethod)) shiftNetworkExpenses += amt;
            else shiftCashExpenses += amt;
        });

        // المشتريات النقدية المدفوعة من درج الكاشير خلال الوردية
        let shiftCashPurchases = 0;
        purchasesAll.forEach((pur) => {
            if (!pur || pur.status === 'ملغاة' || pur.payMethod !== 'cash') return;
            const ts = toTs(pur.timestamp) || toTs(pur.date);
            const rawDateForCheck = pur.timestamp ? Number(ts) : pur.date;
            if (!inShift(ts, rawDateForCheck)) return;
            const amt = round2(pur.total);
            if (amt > 0) shiftCashPurchases += amt;
        });

        // الإيرادات الإضافية النقدية للدرج خلال الوردية
        let shiftOtherCashIncome = 0;
        otherIncomeAll.forEach((oi) => {
            if (!oi) return;
            if (isSafePm(oi.pMethod) || isBankPm(oi.pMethod) || oi.pMethod === 'bank') return;
            const ts = toTs(oi.timestamp) || toTs(oi.date);
            const rawDateForCheck = oi.timestamp ? Number(ts) : oi.date;
            if (!inShift(ts, rawDateForCheck)) return;
            const amt = round2(oi.amount);
            if (amt > 0) shiftOtherCashIncome += amt;
        });

        // إيداعات الدرج وتحويلات (درج ↔ بنك) من النظام المحاسبي خلال الوردية
        let shiftCashDeposits = 0;
        let shiftBankToCash = 0;
        let shiftCashToBank = 0;
        bankTransfersAll.forEach((bt) => {
            if (!bt) return;
            const ts = toTs(bt.timestamp) || toTs(bt.date);
            const rawDateForCheck = bt.timestamp ? Number(ts) : bt.date;
            if (!inShift(ts, rawDateForCheck)) return;
            const amt = round2(bt.amount);
            if (amt <= 0) return;
            if (bt.type === 'deposit_cash') shiftCashDeposits += amt;
            else if (bt.type === 'transfer_to_cash') shiftBankToCash += amt;
            else if (bt.type === 'transfer_to_bank') shiftCashToBank += amt;
        });

        // حركات الترحيل والتغذية بين الدرج والخزينة الرئيسية خلال الوردية (مقيدة بحد shiftStart حتى لا تُخصم ترحيلات أيام سابقة مرتين)
        const safeCore = getSafeCore();
        const safeMoves =
            safeCore && typeof safeCore.summarizeDrawerTransfers === 'function'
                ? safeCore.summarizeDrawerTransfers(drawerTransfersAll, shiftStart, tomorrowStart)
                : { drawerToSafe: 0, safeToDrawer: 0 };
        const shiftSafeDrops = round2(safeMoves.drawerToSafe || 0);
        const shiftSafeTopUps = round2(safeMoves.safeToDrawer || 0);

        const drawerBalance = round2(
            shiftCashFloat +
                shiftCashSales +
                shiftOtherCashIncome +
                shiftCashDeposits +
                shiftBankToCash -
                shiftCashToBank -
                shiftCashPurchases -
                shiftCashExpenses -
                shiftSafeDrops +
                shiftSafeTopUps
        );

        return {
            drawerBalance,
            shiftCashFloat: round2(shiftCashFloat),
            shiftSalesTotal: round2(shiftSalesTotal),
            shiftCashSales: round2(shiftCashSales),
            shiftNetworkSales: round2(shiftNetworkSales),
            shiftTax: round2(shiftTax),
            shiftOrdersCount,
            shiftReturnsAmt: round2(shiftReturnsAmt),
            shiftCashExpenses: round2(shiftCashExpenses),
            shiftNetworkExpenses: round2(shiftNetworkExpenses),
            shiftCashPurchases: round2(shiftCashPurchases),
            shiftOtherCashIncome: round2(shiftOtherCashIncome),
            shiftCashDeposits: round2(shiftCashDeposits),
            shiftBankToCash: round2(shiftBankToCash),
            shiftCashToBank: round2(shiftCashToBank),
            shiftSafeDrops,
            shiftSafeTopUps,
            shiftDeliveryUnpaid: round2(shiftDeliveryUnpaid),
            shiftDeliveryBreakdown,
            shiftDeliveryStats,
            firstShiftOrderTs,
        };
    }

    /**
     * بناء سلسلة حقيقية 100% للرسم البياني (آخر 7 أيام أو هذا الشهر).
     */
    function computeSalesChartSeries(orders, returns, chartMode, nowMs) {
        const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
        const todayStart = startOfLocalDay(now);
        const todayDate = new Date(todayStart);
        const returnedIdSet = getReturnedOrderIdSet(returns);
        const validOrders = (Array.isArray(orders) ? orders : []).filter((o) => !isOrderReturned(o, returnedIdSet));

        const buckets = [];
        const isMonth = chartMode === 'month' || chartMode === 'هذا الشهر';

        if (isMonth) {
            const year = todayDate.getFullYear();
            const month = todayDate.getMonth();
            const daysSoFar = todayDate.getDate();
            for (let day = 1; day <= daysSoFar; day++) {
                const start = new Date(year, month, day, 0, 0, 0, 0).getTime();
                buckets.push({
                    start,
                    end: start + DAY_MS,
                    label: day === daysSoFar ? `${day} (اليوم)` : String(day),
                    total: 0,
                    count: 0,
                });
            }
        } else {
            for (let offset = 6; offset >= 0; offset--) {
                const start = todayStart - offset * DAY_MS;
                const d = new Date(start);
                const label = offset === 0 ? 'اليوم' : ARABIC_DAYS[d.getDay()];
                buckets.push({
                    start,
                    end: start + DAY_MS,
                    label,
                    total: 0,
                    count: 0,
                });
            }
        }

        const minStart = buckets.length ? buckets[0].start : todayStart;
        const maxEnd = buckets.length ? buckets[buckets.length - 1].end : todayStart + DAY_MS;

        let totalSales = 0;
        let ordersCount = 0;

        validOrders.forEach((o) => {
            const ts = getOrderTs(o);
            if (!ts || ts < minStart || ts >= maxEnd) return;
            const idx = Math.floor((ts - minStart) / DAY_MS);
            if (idx >= 0 && idx < buckets.length) {
                const amt = round2(o.total);
                buckets[idx].total = round2(buckets[idx].total + amt);
                buckets[idx].count += 1;
                totalSales += amt;
                ordersCount += 1;
            }
        });

        return {
            mode: isMonth ? 'month' : 'week',
            title: isMonth ? 'مؤشر المبيعات (هذا الشهر)' : 'مؤشر المبيعات (آخر 7 أيام)',
            labels: buckets.map((b) => b.label),
            values: buckets.map((b) => b.total),
            counts: buckets.map((b) => b.count),
            totalSales: round2(totalSales),
            ordersCount,
        };
    }

    function computeTrend(curr, prev, prevLabel, invLogic) {
        const c = Number(curr) || 0;
        const p = Number(prev) || 0;
        const label = prevLabel || 'عن الفترة السابقة';

        if (p === 0 && c === 0) {
            return { text: `مستقر ${label}`, className: 'kpi-trend', icon: 'ph-minus', muted: true, pct: 0 };
        }
        if (p === 0 && c > 0) {
            return {
                text: `+100% ${label}`,
                className: `kpi-trend ${invLogic ? 'negative' : 'positive'}`,
                icon: 'ph-trend-up',
                muted: false,
                pct: 100,
            };
        }
        const pct = ((c - p) / p) * 100;
        if (Math.abs(pct) < 0.05) {
            return { text: `مطابق ${label}`, className: 'kpi-trend', icon: 'ph-minus', muted: true, pct: 0 };
        }
        const up = pct > 0;
        const cls = up ? (invLogic ? 'negative' : 'positive') : (invLogic ? 'positive' : 'negative');
        const sign = up ? '+' : '';
        return {
            text: `${sign}${pct.toFixed(1)}% ${label}`,
            className: `kpi-trend ${cls}`,
            icon: up ? 'ph-trend-up' : 'ph-trend-down',
            muted: false,
            pct: Math.round(pct * 10) / 10,
        };
    }

    function formatShiftDuration(lastZReport, firstOrderTs, nowMs) {
        const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
        const todayStart = startOfLocalDay(now);
        const startTs =
            Number(lastZReport) > 0
                ? Number(lastZReport)
                : Number(firstOrderTs) > 0
                  ? Number(firstOrderTs)
                  : todayStart;

        const diffMs = Math.max(0, now - startTs);
        const totalMins = Math.floor(diffMs / 60000);
        if (totalMins < 1) {
            return 'الوردية الحالية بدأت للتو (أقل من دقيقة)';
        }
        if (totalMins < 60) {
            return `الوردية الحالية مفتوحة منذ ${totalMins} دقيقة`;
        }
        const totalHours = Math.floor(totalMins / 60);
        const mins = totalMins % 60;
        const pad2 = (n) => String(n).padStart(2, '0');
        if (totalHours >= 24) {
            const days = Math.floor(totalHours / 24);
            const remHours = totalHours % 24;
            return `الوردية الحالية مفتوحة منذ ${days} يوم و ${pad2(remHours)}:${pad2(mins)} ساعة`;
        }
        return `الوردية الحالية مفتوحة منذ ${pad2(totalHours)}:${pad2(mins)} ساعة`;
    }

    function formatRelativeTimeAr(ts, nowMs) {
        const t = toTs(ts);
        if (!t) return 'منذ قليل';
        const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
        const diffMins = Math.floor((now - t) / 60000);
        if (diffMins < 1) return 'الآن';
        if (diffMins < 60) return `منذ ${diffMins} دقيقة`;
        const diffHours = Math.floor(diffMins / 60);
        if (diffHours < 24) return `منذ ${diffHours} ساعة`;
        const diffDays = Math.floor(diffHours / 24);
        if (diffDays === 1) return 'أمس';
        return `منذ ${diffDays} أيام`;
    }

    function warehouseLabel(wh) {
        if (wh === 'restaurant') return 'مخزن المطعم';
        if (wh === 'beverages') return 'مخزن المشروبات';
        return 'المستودع الرئيسي';
    }

    function buildLowStockAlerts(inventory, limit) {
        const maxItems = Number.isFinite(Number(limit)) ? Number(limit) : 6;
        const list = Array.isArray(inventory) ? inventory : [];
        const low = list
            .filter((it) => it && (Number(it.qty) || 0) <= (Number(it.minQty) || 0))
            .map((it) => {
                const qty = Number(it.qty) || 0;
                const minQty = Number(it.minQty) || 0;
                const isOut = qty <= 0;
                return {
                    name: String(it.name || it.sku || 'صنف غير مسمى').trim(),
                    sku: String(it.sku || '').trim(),
                    qty,
                    minQty,
                    unit: String(it.unit || 'وحدة').trim(),
                    warehouse: warehouseLabel(it.warehouseId),
                    severity: isOut ? 'critical' : 'warning',
                    ratio: minQty > 0 ? qty / minQty : qty <= 0 ? -1 : 1,
                };
            })
            .sort((a, b) => {
                if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
                if (a.ratio !== b.ratio) return a.ratio - b.ratio;
                return a.qty - b.qty;
            });

        return {
            totalCount: low.length,
            outOfStockCount: low.filter((x) => x.severity === 'critical').length,
            items: low.slice(0, maxItems),
        };
    }

    function buildTopSellingItems(orders, returns, limit) {
        const maxItems = Number.isFinite(Number(limit)) ? Number(limit) : 4;
        const returnedIdSet = getReturnedOrderIdSet(returns);
        const map = {};

        (Array.isArray(orders) ? orders : []).forEach((o) => {
            if (isOrderReturned(o, returnedIdSet)) return;
            if (!Array.isArray(o.items)) return;
            o.items.forEach((itm) => {
                if (!itm || !itm.name) return;
                const key = String(itm.name).trim();
                if (!key) return;
                const qty = Number(itm.qty) || 0;
                const price = Number(itm.price) || 0;
                if (qty <= 0) return;
                if (!map[key]) {
                    map[key] = {
                        name: key,
                        qty: 0,
                        revenue: 0,
                        category: String(itm.category || itm.cat || 'أصناف المنيو').trim(),
                        image: itm.image || itm.imgSrc || 'placeholder.svg',
                    };
                }
                map[key].qty += qty;
                map[key].revenue = round2(map[key].revenue + price * qty);
            });
        });

        return Object.values(map)
            .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
            .slice(0, maxItems);
    }

    function buildRecentOrders(orders, returns, limit, nowMs) {
        const maxItems = Number.isFinite(Number(limit)) ? Number(limit) : 5;
        const returnedIdSet = getReturnedOrderIdSet(returns);

        return (Array.isArray(orders) ? orders : [])
            .filter((o) => !isOrderReturned(o, returnedIdSet))
            .slice()
            .sort((a, b) => getOrderTs(b) - getOrderTs(a))
            .slice(0, maxItems)
            .map((o) => {
                const channel = classifyOrderChannel(o);
                const ts = getOrderTs(o);
                const customerName = String(o.customerName || o.customer || '').trim() || 'عميل عام';
                let cashierName = String(o.cashierName || o.cashier || o.createdBy || '').trim();
                if (cashierName) {
                    cashierName = cashierName.replace(/\s*system\s*admin\s*/gi, '').trim() || 'المدير العام';
                }
                return {
                    orderId: String(o.orderId || '—'),
                    channel,
                    customerName,
                    cashierName,
                    timestamp: ts,
                    relativeTime: formatRelativeTimeAr(ts, nowMs),
                    total: round2(o.total),
                };
            });
    }

    function normalizeKpiOrder(savedOrder) {
        if (!Array.isArray(savedOrder)) return [];
        const out = [];
        const seen = new Set();
        savedOrder.forEach((entry) => {
            const raw = String(entry || '').trim();
            if (!raw) return;
            let id = raw;
            if (LEGACY_TITLE_TO_KPI_ID[raw]) {
                id = LEGACY_TITLE_TO_KPI_ID[raw];
            } else if (raw.startsWith('دخل ') && !raw.startsWith('delivery:')) {
                id = 'delivery:' + raw.slice(4).trim();
            }
            if (!seen.has(id)) {
                seen.add(id);
                out.push(id);
            }
        });
        return out;
    }

    function isSuperAdminUser(user) {
        if (!user || typeof user !== 'object') return false;
        if (user.isOwner === true) return true;
        const role = String(user.role || '');
        return role === 'المدير العام' || role.includes('Super Admin') || role.includes('المدير العام');
    }

    function computeDashboardPermissions(hasPermFn, currentUser) {
        const isSuperAdmin = isSuperAdminUser(currentUser);
        const check = (key) => {
            if (isSuperAdmin) return true;
            if (typeof hasPermFn === 'function') return Boolean(hasPermFn(key));
            return false;
        };

        const canPos = check('pos_access');
        const canSales = check('sales_access');
        const canSysAdmin = check('sys_admin');
        const canSalesViewAll = isSuperAdmin || canSysAdmin || check('sales_view_all');
        const canStats = check('stats_access');
        const canHr = check('hr_manage');
        const canInv = check('inv_manage');
        const canMenu = check('menu_manage');
        const canSafeView = check('safe_view');
        const canDrawerDrop = check('drawer_drop');
        const canShiftClose = check('shift_close');
        const canDayClose = check('day_close');

        const showSalesKpis = isSuperAdmin || canSales || canStats || canHr;
        const scopeOrdersToSelf = !isSuperAdmin && !canSalesViewAll && !canStats && !canHr && canSales;
        const showLowStock = isSuperAdmin || canInv;
        const showExpensesKpi = isSuperAdmin || canHr;
        const showDrawerKpi = isSuperAdmin || canPos || canDrawerDrop || canShiftClose || canSafeView || canHr;
        const showMainSafeKpi = isSuperAdmin || canSafeView;
        const showBankKpi = isSuperAdmin || canSafeView;
        const showChart = isSuperAdmin || canStats;
        const showTopItems = isSuperAdmin || canSales || canStats;
        const showRecentOrders = isSuperAdmin || canSales;
        const showInventoryAlerts = isSuperAdmin || canInv;
        const showTimeFilters = showSalesKpis || showExpensesKpi || showTopItems || showRecentOrders;

        const hasAnyKpi =
            showSalesKpis || showLowStock || showExpensesKpi || showDrawerKpi || showMainSafeKpi || showBankKpi;

        return {
            isSuperAdmin,
            canPos,
            canSales,
            canSalesViewAll,
            canStats,
            canHr,
            canInv,
            canMenu,
            canSafeView,
            canDrawerDrop,
            canShiftClose,
            canDayClose,
            showSalesKpis,
            scopeOrdersToSelf,
            showLowStock,
            showExpensesKpi,
            showDrawerKpi,
            showMainSafeKpi,
            showBankKpi,
            showChart,
            showTopItems,
            showRecentOrders,
            showInventoryAlerts,
            showTimeFilters,
            hasAnyKpi,
        };
    }

    /**
     * بحث شامل ذكي ومقيّد بالصلاحيات لشريط البحث العلوي في الشاشة الرئيسية.
     */
    function searchDashboardEntities(query, data, perms) {
        const q = String(query || '').trim().toLowerCase();
        if (q.length < 1) return { orders: [], products: [], customers: [], inventory: [], total: 0 };

        const d = data && typeof data === 'object' ? data : {};
        const p = perms && typeof perms === 'object' ? perms : {};

        const orders = [];
        if (p.showRecentOrders || p.canSales) {
            const list = Array.isArray(d.orders) ? d.orders : [];
            const retSet = getReturnedOrderIdSet(d.returns || d._chartReturns || []);
            for (let i = 0; i < list.length && orders.length < 5; i++) {
                const o = list[i];
                if (isOrderReturned(o, retSet)) continue;
                const hay = `${o.orderId || ''} ${o.customerName || o.customer || ''} ${o.cashierName || o.cashier || ''} ${o.deliveryCompany || ''}`.toLowerCase();
                if (hay.includes(q)) {
                    orders.push({
                        orderId: String(o.orderId || ''),
                        total: round2(o.total),
                        customerName: String(o.customerName || o.customer || 'عميل عام'),
                        channel: classifyOrderChannel(o).label,
                        href: 'orders.html',
                    });
                }
            }
        }

        const products = [];
        if (p.canMenu || p.canPos) {
            const list = Array.isArray(d.products) ? d.products : [];
            for (let i = 0; i < list.length && products.length < 4; i++) {
                const prod = list[i];
                if (!prod) continue;
                const hay = `${prod.name || ''} ${prod.category || ''} ${prod.barcode || ''}`.toLowerCase();
                if (hay.includes(q)) {
                    products.push({
                        name: String(prod.name || ''),
                        price: round2(prod.price),
                        category: String(prod.category || ''),
                        href: p.canMenu ? 'menu.html' : 'pos.html',
                    });
                }
            }
        }

        const customers = [];
        if (p.canSales || p.isSuperAdmin) {
            const list = Array.isArray(d.customers) ? d.customers : [];
            for (let i = 0; i < list.length && customers.length < 4; i++) {
                const c = list[i];
                if (!c) continue;
                const hay = `${c.name || ''} ${c.phone || ''}`.toLowerCase();
                if (hay.includes(q)) {
                    customers.push({
                        name: String(c.name || ''),
                        phone: String(c.phone || ''),
                        href: 'customers.html',
                    });
                }
            }
        }

        const inventory = [];
        if (p.canInv || p.isSuperAdmin) {
            const list = Array.isArray(d.inventory) ? d.inventory : [];
            for (let i = 0; i < list.length && inventory.length < 4; i++) {
                const inv = list[i];
                if (!inv) continue;
                const hay = `${inv.name || ''} ${inv.sku || ''}`.toLowerCase();
                if (hay.includes(q)) {
                    inventory.push({
                        name: String(inv.name || inv.sku || ''),
                        qty: Number(inv.qty) || 0,
                        minQty: Number(inv.minQty) || 0,
                        unit: String(inv.unit || 'وحدة'),
                        warehouse: warehouseLabel(inv.warehouseId),
                        href: 'inventory.html',
                    });
                }
            }
        }

        return {
            orders,
            products,
            customers,
            inventory,
            total: orders.length + products.length + customers.length + inventory.length,
        };
    }

    const api = {
        DAY_MS,
        round2,
        escapeHtml,
        toTs,
        startOfLocalDay,
        getOrderTs,
        getRecordTs,
        isExternalPm,
        isSafePm,
        isBankPm,
        hrAffectsLiquidity,
        isDeliveryOrder,
        getDeliveryCompanyName,
        splitOrderPayment,
        classifyOrderChannel,
        getReturnedOrderIdSet,
        isOrderReturned,
        getPeriodBounds,
        computeShiftDrawerMetrics,
        computeSalesChartSeries,
        computeTrend,
        formatShiftDuration,
        formatRelativeTimeAr,
        warehouseLabel,
        buildLowStockAlerts,
        buildTopSellingItems,
        buildRecentOrders,
        normalizeKpiOrder,
        isSuperAdminUser,
        computeDashboardPermissions,
        searchDashboardEntities,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    root.DashboardCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
