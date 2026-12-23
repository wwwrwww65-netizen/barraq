/**
 * statistics-core.js — المحرك المحاسبي والتحليلي المركزي لشاشة الإحصائيات (Mister Smart POS 2027)
 * يعمل في المتصفح/Electron (window.StatisticsCore) وفي Node/Vitest (module.exports).
 * خالٍ تماماً من الآثار الجانبية (Pure Functions) لضمان دقة محاسبية 100% وقابلية الاختبار الكامل.
 */
(function (root) {
    'use strict';

    const DAY_MS = 86400000;
    const ARABIC_DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    const ARABIC_MONTHS = [
        'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
        'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
    ];
    const HOUR_BUCKET_LABELS = [
        '12ص–3ص', '3ص–6ص', '6ص–9ص', '9ص–12م',
        '12م–3م', '3م–6م', '6م–9م', '9م–12ص',
    ];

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

    function csvCell(v) {
        const s = String(v == null ? '' : v).replace(/"/g, '""');
        return '"' + s + '"';
    }

    function getPaymentSplit() {
        if (root.PaymentSplit) return root.PaymentSplit;
        try {
            if (typeof require === 'function') return require('./payment-split.js');
        } catch (_) {}
        return null;
    }

    function getCashierCore() {
        if (root.CashierReportCore) return root.CashierReportCore;
        try {
            if (typeof require === 'function') return require('./cashier-report-core.js');
        } catch (_) {}
        return null;
    }

    /**
     * تحويل موثوق لأي قيمة تاريخ/وقت إلى timestamp محلي.
     * تواريخ YYYY-MM-DD تُفسَّر كمنتصف ليل محلي (بدون إزاحة UTC!).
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

    function startOfLocalDay(ms) {
        const d = new Date(Number.isFinite(Number(ms)) ? Number(ms) : Date.now());
        return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
    }

    function addLocalDays(ms, deltaDays) {
        const d = new Date(Number.isFinite(Number(ms)) ? Number(ms) : Date.now());
        return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (Number(deltaDays) || 0), 0, 0, 0, 0).getTime();
    }

    function formatLocalYmd(ms) {
        const d = new Date(Number.isFinite(Number(ms)) ? Number(ms) : Date.now());
        if (Number.isNaN(d.getTime())) return '';
        return (
            d.getFullYear() +
            '-' +
            String(d.getMonth() + 1).padStart(2, '0') +
            '-' +
            String(d.getDate()).padStart(2, '0')
        );
    }

    function getOrderTs(o) {
        if (!o || typeof o !== 'object') return 0;
        return toTs(o.timestamp) || toTs(o.createdAt) || toTs(o.dateStr) || toTs(o.date) || 0;
    }

    function getRecordTs(rec) {
        if (!rec || typeof rec !== 'object') return 0;
        return toTs(rec.timestamp) || toTs(rec.createdAt) || toTs(rec.date) || 0;
    }

    function hrAffectsLiquidity(hr) {
        const ps = getPaymentSplit();
        if (ps && typeof ps.hrAffectsLiquidity === 'function') return ps.hrAffectsLiquidity(hr);
        const t = String((hr && hr.type) || '');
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

    function classifyOrderChannel(o) {
        if (isDeliveryOrder(o)) return 'delivery';
        const raw = String((o && (o.type || o.orderType)) || '');
        if (raw.includes('سفري')) return 'takeaway';
        return 'dineIn';
    }

    function splitOrderPayment(o) {
        const total = round2(o && o.total);
        if (!o || typeof o !== 'object' || o.status === 'returned' || total <= 0) {
            return { cash: 0, card: 0, deliveryUnpaid: 0, compName: '' };
        }

        const isDeliv = isDeliveryOrder(o);
        const compName = isDeliv ? (getDeliveryCompanyName(o) || 'توصيل') : '';
        const isPaid = o.hsPaymentStatus === 'paid';

        if (isDeliv && !isPaid) {
            return { cash: 0, card: 0, deliveryUnpaid: total, compName };
        }
        if (isDeliv && isPaid) {
            const hm = String(o.hsPaymentMethod || '').trim().toLowerCase();
            if (hm.includes('كاش') || hm === 'cash' || hm === 'نقد') {
                return { cash: total, card: 0, deliveryUnpaid: 0, compName };
            }
            return { cash: 0, card: total, deliveryUnpaid: 0, compName };
        }

        const ps = getPaymentSplit();
        if (ps && typeof ps.orderToCashBank === 'function') {
            const cb = ps.orderToCashBank(o);
            return { cash: round2(cb.c), card: round2(cb.b), deliveryUnpaid: 0, compName: '' };
        }

        const pm = String(o.paymentMethod || '').trim().toLowerCase();
        if (pm === 'مجزأ') {
            const c = Number(o.splitCash) || 0;
            const n = Number(o.splitNetwork) || 0;
            if (c < 0 || n < 0) return { cash: total, card: 0, deliveryUnpaid: 0, compName: '' };
            if (c || n) return { cash: round2(c), card: round2(n), deliveryUnpaid: 0, compName: '' };
            return { cash: total, card: 0, deliveryUnpaid: 0, compName: '' };
        }
        if (pm.includes('كاش') || pm === 'cash' || pm === 'نقد') {
            return { cash: total, card: 0, deliveryUnpaid: 0, compName: '' };
        }
        return { cash: 0, card: total, deliveryUnpaid: 0, compName: '' };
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

    function inWindow(ts, startMs, endMs) {
        if (startMs == null && endMs == null) return true;
        if (!ts) return false;
        if (startMs != null && ts < startMs) return false;
        if (endMs != null && ts >= endMs) return false;
        return true;
    }

    /**
     * حساب حدود الفترة الزمنية النشطة والفترة السابقة المقابلة بدقة محلية (مقاومة للتوقيت الصيفي DST).
     */
    function getRangeBounds(range, customFrom, customTo, nowMs) {
        const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
        const todayStart = startOfLocalDay(now);
        const tomorrowStart = addLocalDays(todayStart, 1);
        const todayDate = new Date(todayStart);

        if (range === 'today') {
            return {
                range: 'today',
                startMs: todayStart,
                endMs: tomorrowStart,
                prevStartMs: addLocalDays(todayStart, -1),
                prevEndMs: todayStart,
                label: 'اليوم',
                prevLabel: 'عن الأمس',
            };
        }
        if (range === 'yesterday') {
            const yesterdayStart = addLocalDays(todayStart, -1);
            return {
                range: 'yesterday',
                startMs: yesterdayStart,
                endMs: todayStart,
                prevStartMs: addLocalDays(todayStart, -2),
                prevEndMs: yesterdayStart,
                label: 'الأمس',
                prevLabel: 'عن أول أمس',
            };
        }
        if (range === 'week') {
            const weekStart = addLocalDays(todayStart, -6);
            return {
                range: 'week',
                startMs: weekStart,
                endMs: tomorrowStart,
                prevStartMs: addLocalDays(todayStart, -13),
                prevEndMs: weekStart,
                label: 'آخر 7 أيام',
                prevLabel: 'عن الـ 7 أيام السابقة',
            };
        }
        if (range === 'month') {
            const monthStart = new Date(todayDate.getFullYear(), todayDate.getMonth(), 1, 0, 0, 0, 0).getTime();
            const prevMonthStart = new Date(todayDate.getFullYear(), todayDate.getMonth() - 1, 1, 0, 0, 0, 0).getTime();
            return {
                range: 'month',
                startMs: monthStart,
                endMs: tomorrowStart,
                prevStartMs: prevMonthStart,
                prevEndMs: monthStart,
                label: 'هذا الشهر',
                prevLabel: 'عن الشهر الماضي',
            };
        }
        if (range === 'year') {
            const yearStart = new Date(todayDate.getFullYear(), 0, 1, 0, 0, 0, 0).getTime();
            const prevYearStart = new Date(todayDate.getFullYear() - 1, 0, 1, 0, 0, 0, 0).getTime();
            return {
                range: 'year',
                startMs: yearStart,
                endMs: tomorrowStart,
                prevStartMs: prevYearStart,
                prevEndMs: yearStart,
                label: `عام ${todayDate.getFullYear()}`,
                prevLabel: `عن عام ${todayDate.getFullYear() - 1}`,
            };
        }
        if (range === 'custom') {
            let s = toTs(customFrom);
            let eDay = toTs(customTo);
            if (!s && !eDay) {
                return getRangeBounds('month', null, null, now);
            }
            if (!s) s = eDay;
            if (!eDay) eDay = s;
            if (s > eDay) {
                const tmp = s;
                s = eDay;
                eDay = tmp;
            }
            const startMs = startOfLocalDay(s);
            const endDayStart = startOfLocalDay(eDay);
            const endMs = addLocalDays(endDayStart, 1);
            const spanDays = Math.max(1, Math.round((endMs - startMs) / DAY_MS));
            const fromStr = formatLocalYmd(startMs);
            const toStr = formatLocalYmd(endDayStart);
            return {
                range: 'custom',
                startMs,
                endMs,
                prevStartMs: addLocalDays(startMs, -spanDays),
                prevEndMs: startMs,
                label: fromStr === toStr ? fromStr : `${fromStr} ← ${toStr}`,
                prevLabel: 'عن الفترة السابقة',
                customFrom: fromStr,
                customTo: toStr,
            };
        }

        return {
            range: 'all',
            startMs: null,
            endMs: null,
            prevStartMs: null,
            prevEndMs: null,
            label: 'جميع الفترات',
            prevLabel: '',
        };
    }

    /**
     * حساب المؤشرات المالية والتشغيلية الكاملة للفترة المحددة:
     * - استبعاد المرتجعات مرة واحدة فقط (بدون خصم مزدوج!)
     * - شمول الإيرادات الإضافية (otherIncome)
     * - شمول كافة المصروفات الفعلية: تشغيلية (expenses) + رواتب وسلف (hrExpenses بدون الجزاءات) + مشتريات (purchases غير الملغاة)
     */
    function computePeriodFinancials(db, startMs, endMs, taxRate) {
        const data = db && typeof db === 'object' ? db : {};
        const ordersAll = Array.isArray(data.orders) ? data.orders : [];
        const returnsAll = Array.isArray(data.returns) ? data.returns : [];
        const expensesAll = Array.isArray(data.expenses) ? data.expenses : [];
        const hrExpensesAll = Array.isArray(data.hrExpenses) ? data.hrExpenses : [];
        const purchasesAll = Array.isArray(data.purchases) ? data.purchases : [];
        const otherIncomeAll = Array.isArray(data.otherIncome) ? data.otherIncome : [];

        const returnedIdSet = getReturnedOrderIdSet(returnsAll);
        const taxPct = Number.isFinite(Number(taxRate)) ? Number(taxRate) : 15;
        const taxRatio = taxPct > 0 ? taxPct / 100 : 0;

        const activeOrders = [];
        let netSalesRevenue = 0;
        let cashSales = 0;
        let cardSales = 0;
        let deliveryUnpaidTotal = 0;
        const deliveryBreakdown = {};
        const channels = {
            dineIn: { label: 'محلي', count: 0, amount: 0 },
            takeaway: { label: 'سفري', count: 0, amount: 0 },
            delivery: { label: 'توصيل', count: 0, amount: 0 },
        };

        ordersAll.forEach((o) => {
            if (isOrderReturned(o, returnedIdSet)) return;
            const ts = getOrderTs(o);
            if (!inWindow(ts, startMs, endMs)) return;

            activeOrders.push(o);
            const amt = round2(o.total);
            netSalesRevenue += amt;

            const pay = splitOrderPayment(o);
            cashSales += pay.cash;
            cardSales += pay.card;
            deliveryUnpaidTotal += pay.deliveryUnpaid;
            if (pay.deliveryUnpaid > 0 && pay.compName) {
                deliveryBreakdown[pay.compName] = round2((deliveryBreakdown[pay.compName] || 0) + pay.deliveryUnpaid);
            }

            const ch = classifyOrderChannel(o);
            channels[ch].count += 1;
            channels[ch].amount = round2(channels[ch].amount + amt);
        });

        let otherIncomeTotal = 0;
        otherIncomeAll.forEach((oi) => {
            if (!oi) return;
            const ts = getRecordTs(oi);
            if (!inWindow(ts, startMs, endMs)) return;
            const a = round2(oi.amount);
            if (a > 0) otherIncomeTotal += a;
        });

        let totalReturns = 0;
        let returnsCount = 0;
        returnsAll.forEach((r) => {
            if (!r) return;
            const ts = toTs(r.timestamp) || toTs(r.date);
            if (!inWindow(ts, startMs, endMs)) return;
            const a = round2(r.amount);
            if (a > 0) {
                totalReturns += a;
                returnsCount += 1;
            }
        });

        let opExpenses = 0;
        expensesAll.forEach((e) => {
            if (!e) return;
            const ts = getRecordTs(e);
            if (!inWindow(ts, startMs, endMs)) return;
            const a = round2(e.amount);
            if (a > 0) opExpenses += a;
        });

        let hrExpenses = 0;
        hrExpensesAll.forEach((h) => {
            if (!h || !hrAffectsLiquidity(h)) return;
            const ts = getRecordTs(h);
            if (!inWindow(ts, startMs, endMs)) return;
            const a = round2(h.amount);
            if (a > 0) hrExpenses += a;
        });

        let purchasesTotal = 0;
        purchasesAll.forEach((p) => {
            if (!p || p.status === 'ملغاة') return;
            const ts = toTs(p.timestamp) || toTs(p.date);
            if (!inWindow(ts, startMs, endMs)) return;
            const a = round2(p.total != null ? p.total : p.amount);
            if (a > 0) purchasesTotal += a;
        });

        netSalesRevenue = round2(netSalesRevenue);
        otherIncomeTotal = round2(otherIncomeTotal);
        const totalRevenue = round2(netSalesRevenue + otherIncomeTotal);
        const taxAmount = taxRatio > 0 ? round2(netSalesRevenue - netSalesRevenue / (1 + taxRatio)) : 0;

        opExpenses = round2(opExpenses);
        hrExpenses = round2(hrExpenses);
        purchasesTotal = round2(purchasesTotal);
        const totalExpenses = round2(opExpenses + hrExpenses + purchasesTotal);

        const netProfit = round2(totalRevenue - totalExpenses);
        const profitMargin = totalRevenue > 0 ? round2((netProfit / totalRevenue) * 100) : 0;
        const ordersCount = activeOrders.length;
        const avgOrderValue = ordersCount > 0 ? round2(netSalesRevenue / ordersCount) : 0;

        return {
            ordersCount,
            netSalesRevenue,
            otherIncomeTotal,
            totalRevenue,
            taxAmount,
            totalReturns: round2(totalReturns),
            returnsCount,
            cashSales: round2(cashSales),
            cardSales: round2(cardSales),
            deliveryUnpaidTotal: round2(deliveryUnpaidTotal),
            deliveryBreakdown,
            channels,
            opExpenses,
            hrExpenses,
            purchasesTotal,
            totalExpenses,
            netProfit,
            profitMargin,
            avgOrderValue,
            activeOrders,
        };
    }

    function computeTrendBadge(curr, prev, prevLabel, invLogic) {
        if (prev == null || !prevLabel) {
            return { show: false, text: '', tooltip: '', dir: 'flat', className: 'trend-badge', icon: 'ph-minus' };
        }
        const c = Number(curr) || 0;
        const p = Number(prev) || 0;
        const tooltip = String(prevLabel);
        if (p === 0 && c === 0) {
            return { show: true, text: '0%', tooltip, dir: 'flat', className: 'trend-badge flat', icon: 'ph-minus' };
        }
        if (p === 0 && c > 0) {
            return {
                show: true,
                text: '+100%',
                tooltip,
                dir: invLogic ? 'down' : 'up',
                className: `trend-badge ${invLogic ? 'down' : 'up'}`,
                icon: 'ph-trend-up',
            };
        }
        if (p === 0 && c < 0) {
            return {
                show: true,
                text: '-100%',
                tooltip,
                dir: invLogic ? 'up' : 'down',
                className: `trend-badge ${invLogic ? 'up' : 'down'}`,
                icon: 'ph-trend-down',
            };
        }
        const pct = ((c - p) / Math.abs(p)) * 100;
        if (!Number.isFinite(pct) || Math.abs(pct) < 0.05) {
            return { show: true, text: '0%', tooltip, dir: 'flat', className: 'trend-badge flat', icon: 'ph-minus' };
        }
        const up = pct > 0;
        const good = invLogic ? !up : up;
        return {
            show: true,
            text: `${up ? '+' : ''}${pct.toFixed(1)}%`,
            tooltip,
            dir: good ? 'up' : 'down',
            className: `trend-badge ${good ? 'up' : 'down'}`,
            icon: up ? 'ph-trend-up' : 'ph-trend-down',
        };
    }

    /**
     * بناء السلسلة الزمنية للرسم البياني الرئيسي بشكل مطابق 100% للبطاقات (بلا أخطاء substring ولا UTC ولا DST!).
     */
    function buildTrendSeries(db, bounds, nowMs) {
        const data = db && typeof db === 'object' ? db : {};
        const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
        const b = bounds || getRangeBounds('today', null, null, now);

        const returnsAll = Array.isArray(data.returns) ? data.returns : [];
        const returnedIdSet = getReturnedOrderIdSet(returnsAll);

        const validOrders = (Array.isArray(data.orders) ? data.orders : []).filter((o) => !isOrderReturned(o, returnedIdSet));
        const otherIncomes = Array.isArray(data.otherIncome) ? data.otherIncome : [];
        const opExpenses = Array.isArray(data.expenses) ? data.expenses : [];
        const hrExpenses = (Array.isArray(data.hrExpenses) ? data.hrExpenses : []).filter((h) => h && hrAffectsLiquidity(h));
        const purchases = (Array.isArray(data.purchases) ? data.purchases : []).filter((p) => p && p.status !== 'ملغاة');

        const buckets = [];

        if (b.range === 'today' || b.range === 'yesterday') {
            for (let i = 0; i < 8; i++) {
                const start = b.startMs + i * 3 * 3600000;
                const end = i === 7 ? b.endMs : start + 3 * 3600000;
                buckets.push({ start, end, label: HOUR_BUCKET_LABELS[i], rev: 0, exp: 0 });
            }
        } else if (b.range === 'week') {
            for (let i = 0; i < 7; i++) {
                const start = addLocalDays(b.startMs, i);
                const end = addLocalDays(b.startMs, i + 1);
                const d = new Date(start);
                buckets.push({
                    start,
                    end,
                    label: i === 6 ? 'اليوم' : ARABIC_DAYS[d.getDay()],
                    rev: 0,
                    exp: 0,
                });
            }
        } else if (b.range === 'month') {
            const days = Math.max(1, Math.round((b.endMs - b.startMs) / DAY_MS));
            for (let i = 0; i < days; i++) {
                const start = addLocalDays(b.startMs, i);
                const end = addLocalDays(b.startMs, i + 1);
                const d = new Date(start);
                buckets.push({
                    start,
                    end,
                    label: String(d.getDate()),
                    rev: 0,
                    exp: 0,
                });
            }
        } else if (b.range === 'year') {
            const year = new Date(b.startMs).getFullYear();
            for (let m = 0; m < 12; m++) {
                const start = new Date(year, m, 1, 0, 0, 0, 0).getTime();
                const end = new Date(year, m + 1, 1, 0, 0, 0, 0).getTime();
                buckets.push({ start, end, label: ARABIC_MONTHS[m], rev: 0, exp: 0 });
            }
        } else if (b.range === 'custom' && b.startMs != null && b.endMs != null) {
            const days = Math.max(1, Math.round((b.endMs - b.startMs) / DAY_MS));
            if (days === 1) {
                for (let i = 0; i < 8; i++) {
                    const start = b.startMs + i * 3 * 3600000;
                    const end = i === 7 ? b.endMs : start + 3 * 3600000;
                    buckets.push({ start, end, label: HOUR_BUCKET_LABELS[i], rev: 0, exp: 0 });
                }
            } else if (days <= 35) {
                for (let i = 0; i < days; i++) {
                    const start = addLocalDays(b.startMs, i);
                    const end = addLocalDays(b.startMs, i + 1);
                    const d = new Date(start);
                    buckets.push({
                        start,
                        end,
                        label: `${d.getDate()}/${d.getMonth() + 1}`,
                        rev: 0,
                        exp: 0,
                    });
                }
            } else {
                const cur = new Date(b.startMs);
                cur.setDate(1);
                cur.setHours(0, 0, 0, 0);
                while (cur.getTime() < b.endMs) {
                    const start = cur.getTime();
                    const next = new Date(cur.getFullYear(), cur.getMonth() + 1, 1, 0, 0, 0, 0);
                    buckets.push({
                        start: Math.max(start, b.startMs),
                        end: Math.min(next.getTime(), b.endMs),
                        label: `${ARABIC_MONTHS[cur.getMonth()]} ${cur.getFullYear()}`,
                        rev: 0,
                        exp: 0,
                    });
                    cur.setMonth(cur.getMonth() + 1);
                }
            }
        } else {
            // 'all' — تجميع شهري مرتب عبر كامل التاريخ
            const monthMap = new Map();
            const touch = (ts) => {
                if (!ts) return null;
                const d = new Date(ts);
                if (Number.isNaN(d.getTime())) return null;
                const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                if (!monthMap.has(key)) {
                    monthMap.set(key, {
                        label: `${ARABIC_MONTHS[d.getMonth()]} ${d.getFullYear()}`,
                        rev: 0,
                        exp: 0,
                    });
                }
                return monthMap.get(key);
            };

            validOrders.forEach((o) => {
                const slot = touch(getOrderTs(o));
                if (slot) slot.rev = round2(slot.rev + (Number(o.total) || 0));
            });
            otherIncomes.forEach((oi) => {
                const slot = touch(getRecordTs(oi));
                const a = Number(oi && oi.amount) || 0;
                if (slot && a > 0) slot.rev = round2(slot.rev + a);
            });
            opExpenses.forEach((e) => {
                const slot = touch(getRecordTs(e));
                const a = Number(e && e.amount) || 0;
                if (slot && a > 0) slot.exp = round2(slot.exp + a);
            });
            hrExpenses.forEach((h) => {
                const slot = touch(getRecordTs(h));
                const a = Number(h && h.amount) || 0;
                if (slot && a > 0) slot.exp = round2(slot.exp + a);
            });
            purchases.forEach((p) => {
                const slot = touch(toTs(p.timestamp) || toTs(p.date));
                const a = Number(p && (p.total != null ? p.total : p.amount)) || 0;
                if (slot && a > 0) slot.exp = round2(slot.exp + a);
            });

            const sortedKeys = Array.from(monthMap.keys()).sort();
            if (sortedKeys.length === 0) {
                const dNow = new Date(now);
                for (let i = 5; i >= 0; i--) {
                    const d = new Date(dNow.getFullYear(), dNow.getMonth() - i, 1);
                    buckets.push({ label: `${ARABIC_MONTHS[d.getMonth()]} ${d.getFullYear()}`, rev: 0, exp: 0 });
                }
            } else {
                sortedKeys.forEach((k) => buckets.push(monthMap.get(k)));
            }

            return {
                labels: buckets.map((bk) => bk.label),
                revenueData: buckets.map((bk) => round2(bk.rev)),
                expenseData: buckets.map((bk) => round2(bk.exp)),
            };
        }

        const placeInBucket = (ts, field, amount) => {
            if (!ts || !amount || amount <= 0) return;
            for (let i = 0; i < buckets.length; i++) {
                if (ts >= buckets[i].start && ts < buckets[i].end) {
                    buckets[i][field] = round2(buckets[i][field] + amount);
                    return;
                }
            }
        };

        validOrders.forEach((o) => placeInBucket(getOrderTs(o), 'rev', Number(o.total) || 0));
        otherIncomes.forEach((oi) => placeInBucket(getRecordTs(oi), 'rev', Number(oi && oi.amount) || 0));
        opExpenses.forEach((e) => placeInBucket(getRecordTs(e), 'exp', Number(e && e.amount) || 0));
        hrExpenses.forEach((h) => placeInBucket(getRecordTs(h), 'exp', Number(h && h.amount) || 0));
        purchases.forEach((p) => placeInBucket(toTs(p.timestamp) || toTs(p.date), 'exp', Number(p && (p.total != null ? p.total : p.amount)) || 0));

        return {
            labels: buckets.map((bk) => bk.label),
            revenueData: buckets.map((bk) => round2(bk.rev)),
            expenseData: buckets.map((bk) => round2(bk.exp)),
        };
    }

    /**
     * تحليل الأصناف الأكثر مبيعاً (النسب المئوية محسوبة من كامل المبيعات وليس من أعلى 7 فقط!).
     */
    function buildTopItemsAnalytics(activeOrders, limit) {
        const maxItems = Number.isFinite(Number(limit)) ? Number(limit) : 7;
        const map = new Map();
        let grandTotalQty = 0;
        let grandTotalRevenue = 0;

        (Array.isArray(activeOrders) ? activeOrders : []).forEach((order) => {
            const items = Array.isArray(order && order.items) ? order.items : [];
            items.forEach((it) => {
                if (!it) return;
                const name = String(it.name || 'غير محدد').trim() || 'غير محدد';
                const qty = Number(it.qty) || 0;
                if (qty <= 0) return;
                const rev = round2((Number(it.price) || 0) * qty);
                grandTotalQty += qty;
                grandTotalRevenue = round2(grandTotalRevenue + rev);
                if (!map.has(name)) map.set(name, { name, qty: 0, revenue: 0 });
                const rec = map.get(name);
                rec.qty += qty;
                rec.revenue = round2(rec.revenue + rev);
            });
        });

        const sorted = Array.from(map.values()).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
        const maxQty = sorted.length > 0 ? sorted[0].qty : 1;

        const allItems = sorted.map((it) => ({
            name: it.name,
            qty: it.qty,
            revenue: it.revenue,
            pctOfAllQty: grandTotalQty > 0 ? round2((it.qty / grandTotalQty) * 100) : 0,
            barWidthPct: maxQty > 0 ? Math.round((it.qty / maxQty) * 100) : 0,
        }));

        return {
            topItems: allItems.slice(0, maxItems),
            allItems,
            grandTotalQty,
            grandTotalRevenue,
        };
    }

    /**
     * تحليل أداء الكواشير للفترة (مرتبط بهوية الكاشير الموحّدة في CashierReportCore).
     */
    function buildCashierAnalytics(activeOrders, employees, ownerMeta, storageOverride, limit) {
        const maxItems = Number.isFinite(Number(limit)) ? Number(limit) : 6;
        const crc = getCashierCore();
        const empIndex =
            crc && typeof crc.buildEmployeeIndexes === 'function'
                ? crc.buildEmployeeIndexes(Array.isArray(employees) ? employees : [])
                : null;

        const map = new Map();
        let totalRevenue = 0;

        (Array.isArray(activeOrders) ? activeOrders : []).forEach((o) => {
            if (!o) return;
            const amt = round2(o.total);
            totalRevenue = round2(totalRevenue + amt);
            let key = 'unknown';
            let name = 'غير محدد';
            let role = '';

            if (crc && typeof crc.resolveOrderCashier === 'function') {
                const resolved = crc.resolveOrderCashier(o, empIndex, ownerMeta, storageOverride);
                key = resolved.key || 'unknown';
                name = resolved.name || 'غير محدد';
                role = resolved.role || '';
            } else {
                const rawName = String(o.cashierName || o.cashier || o.createdBy || '').trim() || 'غير محدد';
                key = String(o.cashierId || rawName).toLowerCase();
                name = rawName.replace(/\s*system\s*admin\s*/gi, '').trim() || 'المدير العام';
            }

            if (!map.has(key)) {
                map.set(key, { key, name, role, ordersCount: 0, revenue: 0 });
            }
            const entry = map.get(key);
            entry.ordersCount += 1;
            entry.revenue = round2(entry.revenue + amt);
        });

        const allRows = Array.from(map.values())
            .sort((a, b) => b.revenue - a.revenue || b.ordersCount - a.ordersCount)
            .map((r) => ({
                ...r,
                avgOrder: r.ordersCount > 0 ? round2(r.revenue / r.ordersCount) : 0,
                sharePct: totalRevenue > 0 ? round2((r.revenue / totalRevenue) * 100) : 0,
            }));

        const topRows = allRows.slice(0, maxItems);
        return { rows: topRows, topRows, allRows, totalRevenue };
    }

    /**
     * إنشاء ملف CSV شامل ومتكامل لجميع جداول الإحصائيات (جاهز لـ Excel بالعربية UTF-8 BOM).
     */
    function buildFullStatisticsCsv(report) {
        const r = report || {};
        const f = r.financials || {};
        const sym = r.currencySymbol || 'ر.س';
        const lines = [];

        lines.push([csvCell('تقرير الإحصائيات والتحليلات'), csvCell(r.restaurantName || 'Mister Smart')].join(','));
        lines.push([csvCell('الفترة'), csvCell(r.periodLabel || '—')].join(','));
        lines.push([csvCell('تاريخ الإصدار'), csvCell(r.generatedAt || '')].join(','));
        lines.push('');

        lines.push([csvCell('أولاً: المؤشرات المالية الرئيسية'), csvCell(`القيمة (${sym})`), csvCell('ملاحظة')].join(','));
        lines.push([csvCell('إجمالي الإيرادات الصافية'), csvCell(round2(f.totalRevenue)), csvCell('مبيعات بعد المرتجعات + إيرادات إضافية')].join(','));
        lines.push([csvCell('صافي المبيعات'), csvCell(round2(f.netSalesRevenue)), csvCell(`${f.ordersCount || 0} طلب مكتمل`)].join(','));
        lines.push([csvCell('الإيرادات الإضافية'), csvCell(round2(f.otherIncomeTotal)), csvCell('إيرادات أخرى مسجلة')].join(','));
        lines.push([csvCell('إجمالي المصروفات والتكاليف'), csvCell(round2(f.totalExpenses)), csvCell('تشغيلية + رواتب وسلف + مشتريات')].join(','));
        lines.push([csvCell('المصروفات التشغيلية'), csvCell(round2(f.opExpenses)), csvCell('سجل المصروفات')].join(','));
        lines.push([csvCell('الرواتب والسلف'), csvCell(round2(f.hrExpenses)), csvCell('شؤون الموظفين (بدون الجزاءات)')].join(','));
        lines.push([csvCell('المشتريات والموردين'), csvCell(round2(f.purchasesTotal)), csvCell('الفواتير غير الملغاة')].join(','));
        lines.push([csvCell('صافي الربح التشغيلي'), csvCell(round2(f.netProfit)), csvCell(`هامش الربح: ${round2(f.profitMargin)}%`)].join(','));
        lines.push([csvCell('ضريبة القيمة المضافة المشمولة'), csvCell(round2(f.taxAmount)), csvCell('مشمولة ضمن صافي المبيعات')].join(','));
        lines.push([csvCell('إجمالي المرتجعات'), csvCell(round2(f.totalReturns)), csvCell(`${f.returnsCount || 0} عملية مرتجع`)].join(','));
        lines.push([csvCell('متوسط قيمة الطلب'), csvCell(round2(f.avgOrderValue)), csvCell('صافي المبيعات / عدد الطلبات')].join(','));
        lines.push('');

        lines.push([csvCell('ثانياً: توزيع طرق الدفع وقنوات البيع'), csvCell(`المبلغ (${sym})`), csvCell('التفاصيل')].join(','));
        lines.push([csvCell('مبيعات كاش'), csvCell(round2(f.cashSales)), csvCell('نقدي')].join(','));
        lines.push([csvCell('مبيعات شبكة'), csvCell(round2(f.cardSales)), csvCell('مدى / بطاقة')].join(','));
        Object.entries(f.deliveryBreakdown || {}).forEach(([comp, amt]) => {
            if (round2(amt) > 0) {
                lines.push([csvCell('توصيل — ' + comp), csvCell(round2(amt)), csvCell('آجل شركات التوصيل')].join(','));
            }
        });
        if (f.channels) {
            ['dineIn', 'takeaway', 'delivery'].forEach((ck) => {
                const ch = f.channels[ck];
                if (ch) lines.push([csvCell('قناة: ' + ch.label), csvCell(round2(ch.amount)), csvCell(`${ch.count} طلب`)].join(','));
            });
        }
        lines.push('');

        const topItems = Array.isArray(r.allItems) ? r.allItems : [];
        lines.push([csvCell('ثالثاً: الأصناف الأكثر مبيعاً'), csvCell('الكمية (قطعة)'), csvCell(`الإيراد (${sym})`), csvCell('النسبة من الإجمالي %')].join(','));
        topItems.forEach((it) => {
            lines.push([csvCell(it.name), csvCell(it.qty), csvCell(round2(it.revenue)), csvCell(it.pctOfAllQty + '%')].join(','));
        });

        if (Array.isArray(r.cashiers) && r.cashiers.length > 0) {
            lines.push('');
            lines.push([csvCell('رابعاً: أداء الكواشير'), csvCell('عدد الطلبات'), csvCell(`المبيعات (${sym})`), csvCell('متوسط الطلب'), csvCell('الحصة %')].join(','));
            r.cashiers.forEach((c) => {
                lines.push([csvCell(c.name), csvCell(c.ordersCount), csvCell(round2(c.revenue)), csvCell(round2(c.avgOrder)), csvCell(c.sharePct + '%')].join(','));
            });
        }

        return '\uFEFF' + lines.join('\r\n');
    }

    const api = {
        DAY_MS,
        round2,
        escapeHtml,
        toTs,
        startOfLocalDay,
        addLocalDays,
        formatLocalYmd,
        getOrderTs,
        getRecordTs,
        hrAffectsLiquidity,
        isDeliveryOrder,
        getDeliveryCompanyName,
        classifyOrderChannel,
        splitOrderPayment,
        getReturnedOrderIdSet,
        isOrderReturned,
        getRangeBounds,
        computePeriodFinancials,
        computeTrendBadge,
        buildTrendSeries,
        buildTopItemsAnalytics,
        buildCashierAnalytics,
        buildFullStatisticsCsv,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    root.StatisticsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
