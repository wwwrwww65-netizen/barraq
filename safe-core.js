/**
 * safe-core.js — المحرك المحاسبي المركزي للخزينة الرئيسية وترحيل الدرج (Safe Management & Cash Drop)
 * يعمل في المتصفح/Electron (window.SafeCore) وفي Node (module.exports).
 * يحافظ على المعادلة الذهبية للسيولة الثلاثية:
 *   إجمالي السيولة = درج الكاشير (1110) + الخزينة الرئيسية (1115) + البنك/الشبكة (1120)
 */
(function (root) {
    'use strict';

    const DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5, 1];

    const TRANSFER_TYPES = {
        drawer_to_safe: {
            code: 'drawer_to_safe',
            label: 'ترحيل من الدرج ← إلى الخزينة الرئيسية',
            shortLabel: 'توريد للخزينة',
            voucherTitle: 'سند توريد نقدي (من الدرج إلى الخزينة الرئيسية)',
            color: '#10b981',
            icon: 'ph-vault',
            direction: 'in_safe',
        },
        safe_to_drawer: {
            code: 'safe_to_drawer',
            label: 'تغذية الدرج ← من الخزينة الرئيسية',
            shortLabel: 'تغذية الدرج',
            voucherTitle: 'سند تغذية عهدة درج (من الخزينة إلى الدرج)',
            color: '#f59e0b',
            icon: 'ph-hand-coins',
            direction: 'out_safe',
        },
        safe_to_bank: {
            code: 'safe_to_bank',
            label: 'إيداع بنكي ← من الخزينة الرئيسية',
            shortLabel: 'إيداع للبنك',
            voucherTitle: 'سند إيداع بنكي (من الخزينة الرئيسية إلى البنك)',
            color: '#3b82f6',
            icon: 'ph-bank',
            direction: 'out_safe',
        },
        bank_to_safe: {
            code: 'bank_to_safe',
            label: 'سحب من البنك ← إلى الخزينة الرئيسية',
            shortLabel: 'سحب من البنك',
            voucherTitle: 'سند سحب بنكي (من البنك إلى الخزينة الرئيسية)',
            color: '#6366f1',
            icon: 'ph-arrow-down-left',
            direction: 'in_safe',
        },
        safe_deposit: {
            code: 'safe_deposit',
            label: 'إيداع رأس مال / تغذية للخزينة الرئيسية',
            shortLabel: 'إيداع بالخزينة',
            voucherTitle: 'سند قبض وتغذية خزينة رئيسية',
            color: '#14b8a6',
            icon: 'ph-plus-circle',
            direction: 'in_safe',
        },
        safe_withdraw: {
            code: 'safe_withdraw',
            label: 'مسحوبات المالك / الشركاء من الخزينة',
            shortLabel: 'مسحوبات مالك (خزينة)',
            voucherTitle: 'سند صرف مسحوبات مالك من الخزينة الرئيسية',
            color: '#ef4444',
            icon: 'ph-arrow-up-right',
            direction: 'out_safe',
        },
        bank_withdraw: {
            code: 'bank_withdraw',
            label: 'مسحوبات المالك / الشركاء من البنك',
            shortLabel: 'مسحوبات مالك (بنك)',
            voucherTitle: 'سند صرف مسحوبات مالك من الحساب البنكي',
            color: '#dc2626',
            icon: 'ph-arrow-up-right',
            direction: 'out_bank',
        },
    };

    function round2(n) {
        return Math.round((Number(n) || 0) * 100) / 100;
    }

    function getPaymentSplit() {
        if (root.PaymentSplit) return root.PaymentSplit;
        try {
            if (typeof require === 'function') return require('./payment-split.js');
        } catch (_) {}
        return null;
    }

    function isExtPm(pm) {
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
            s === 'الخزينة الرئيسية' ||
            s === 'خزينة رئيسية' ||
            s === 'صندوق الإدارة' ||
            s.includes('الخزينة الرئيسية') ||
            s.includes('خزينة رئيسية') ||
            s.includes('صندوق الإدارة')
        );
    }

    function isBankPm(pm) {
        const ps = getPaymentSplit();
        if (ps && typeof ps.isBankOrNetworkPaymentMethod === 'function') return ps.isBankOrNetworkPaymentMethod(pm);
        const s = String(pm || '').trim().toLowerCase();
        return ['bank', 'network', 'شبكة', 'card', 'بطاقة', 'بطاقة الصراف / مدى (شبكة)', 'بطاقة شبكة / مدى', 'حوالة بنكية', 'بنك'].includes(s);
    }

    function hrAffectsLiquidity(h) {
        const ps = getPaymentSplit();
        if (ps && typeof ps.hrAffectsLiquidity === 'function') return ps.hrAffectsLiquidity(h);
        const t = String((h && h.type) || '');
        if (t.includes('سلفة')) return true;
        return !t.includes('خصم / جزاء') && !t.includes('جزاء');
    }

    function orderToCashBank(o) {
        const ps = getPaymentSplit();
        if (ps && typeof ps.orderToCashBank === 'function') return ps.orderToCashBank(o);
        if (o && o.status === 'returned') return { c: 0, b: 0 };
        const t = round2(o && o.total);
        const pm = String((o && o.paymentMethod) || '').trim();
        if (pm === 'cash' || pm === 'كاش' || pm === 'نقد') return { c: t, b: 0 };
        if (['card', 'bank', 'شبكة / بطاقة', 'شبكة', 'مدى', 'فيزا'].includes(pm)) return { c: 0, b: t };
        if (pm === 'مجزأ') return { c: round2(o && o.splitCash), b: round2(o && o.splitNetwork) };
        return { c: 0, b: t };
    }

    function returnRefundCashBank(r) {
        const ps = getPaymentSplit();
        if (ps && typeof ps.returnRefundCashBank === 'function') return ps.returnRefundCashBank(r);
        const amt = round2(r && r.amount);
        const pm = String((r && r.method) || '').trim();
        if (pm === 'cash' || pm === 'كاش' || pm === 'نقد') return { c: amt, b: 0 };
        if (['card', 'bank', 'شبكة / بطاقة', 'شبكة', 'مدى', 'فيزا'].includes(pm)) return { c: 0, b: amt };
        if (pm === 'مجزأ') {
            const c = round2(r && r.splitCash);
            const b = round2(r && r.splitNetwork);
            return c || b ? { c, b } : { c: 0, b: amt };
        }
        return { c: 0, b: amt };
    }

    function toTimestamp(v) {
        if (!v) return 0;
        if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
        const n = Number(v);
        if (Number.isFinite(n) && n > 1000000000) return n;
        const parsed = new Date(v).getTime();
        return Number.isFinite(parsed) ? parsed : 0;
    }

    function formatLocalYmd(ts) {
        const d = ts ? new Date(ts) : new Date();
        if (Number.isNaN(d.getTime())) {
            const now = new Date();
            return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
        }
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    function generateTransferId(ts) {
        const d = ts ? new Date(ts) : new Date();
        const ymd =
            d.getFullYear() +
            String(d.getMonth() + 1).padStart(2, '0') +
            String(d.getDate()).padStart(2, '0');
        const rnd = String(Math.floor(1000 + Math.random() * 9000));
        return 'SAFE-' + ymd + '-' + rnd;
    }

    function getTransferMeta(type) {
        return (
            TRANSFER_TYPES[type] || {
                code: String(type || 'unknown'),
                label: String(type || 'حركة خزينة'),
                shortLabel: 'حركة خزينة',
                voucherTitle: 'سند حركة خزينة رئيسية',
                color: '#94a3b8',
                icon: 'ph-arrows-left-right',
                direction: 'neutral',
            }
        );
    }

    /**
     * تلخيص حركات الترحيل والتغذية بين الدرج والخزينة ضمن فترة زمنية (وردية أو يوم كامل).
     */
    function summarizeDrawerTransfers(transfers, startTs, endTs) {
        const list = Array.isArray(transfers) ? transfers : [];
        const hasStart = startTs != null && Number.isFinite(Number(startTs));
        const hasEnd = endTs != null && Number.isFinite(Number(endTs));
        const sTs = hasStart ? Number(startTs) : 0;
        const eTs = hasEnd ? Number(endTs) : Infinity;

        let drawerToSafe = 0;
        let safeToDrawer = 0;
        const items = [];

        list.forEach((tr) => {
            if (!tr || typeof tr !== 'object') return;
            if (tr.type !== 'drawer_to_safe' && tr.type !== 'safe_to_drawer') return;
            const t = toTimestamp(tr.timestamp || tr.date);
            if (hasStart && t < sTs) return;
            if (hasEnd && t >= eTs) return;
            const amt = round2(tr.amount);
            if (amt <= 0) return;
            if (tr.type === 'drawer_to_safe') drawerToSafe += amt;
            else if (tr.type === 'safe_to_drawer') safeToDrawer += amt;
            items.push(tr);
        });

        drawerToSafe = round2(drawerToSafe);
        safeToDrawer = round2(safeToDrawer);
        return {
            drawerToSafe,
            safeToDrawer,
            netOutFromDrawer: round2(drawerToSafe - safeToDrawer),
            count: items.length,
            items,
        };
    }

    /**
     * حساب السيولة الثلاثية الكاملة من قاعدة البيانات:
     *  - درج الكاشير المحاسبي (1110)
     *  - الخزينة الرئيسية / صندوق الإدارة (1115)
     *  - البنك والشبكة (1120)
     * مع اختياري cutoffTs للحساب حتى لحظة معينة.
     */
    function computeLiquiditySummary(db, cutoffTs) {
        const data = db && typeof db === 'object' ? db : {};
        const hasCutoff = cutoffTs != null && Number.isFinite(Number(cutoffTs));
        const limitTs = hasCutoff ? Number(cutoffTs) : Infinity;
        const inRange = (raw) => {
            if (!hasCutoff) return true;
            const t = toTimestamp(raw);
            return t > 0 ? t < limitTs : true;
        };

        const ps = getPaymentSplit();
        const posOrders = Array.isArray(data.orders) ? data.orders : [];
        const erpPurchases = Array.isArray(data.purchases) ? data.purchases : [];
        const erpExpenses = Array.isArray(data.expenses) ? data.expenses : [];
        const hrExps = Array.isArray(data.hrExpenses) ? data.hrExpenses : [];
        const returnsRows = Array.isArray(data.returns) ? data.returns : [];
        const otherIncomeRows = Array.isArray(data.otherIncome) ? data.otherIncome : [];
        const bankTransfers = Array.isArray(data.bankTransfers) ? data.bankTransfers : [];
        const drawerTransfers = Array.isArray(data.drawerTransfers) ? data.drawerTransfers : [];

        // 1. المبيعات والإيرادات الأخرى
        let drawerSales = 0;
        let bankSales = 0;
        let safeOtherIncome = 0;

        posOrders.forEach((o) => {
            if (!o || o.status === 'returned') return;
            if (!inRange(o.timestamp || o.createdAt || o.dateStr || o.date)) return;
            const x = orderToCashBank(o);
            drawerSales += x.c;
            bankSales += x.b;
        });

        otherIncomeRows.forEach((row) => {
            if (!row || !inRange(row.timestamp || row.date)) return;
            const a = round2(row.amount);
            if (a <= 0) return;
            if (isSafePm(row.pMethod)) safeOtherIncome += a;
            else if (row.pMethod === 'bank' || isBankPm(row.pMethod)) bankSales += a;
            else drawerSales += a;
        });

        // 2. المشتريات
        let drawerPur = 0;
        let safePur = 0;
        let bankPur = 0;
        let creditPur = 0;

        erpPurchases.forEach((p) => {
            if (!p || !inRange(p.timestamp || p.date)) return;
            const pt = round2(p.total);
            if (pt <= 0) return;
            if (isSafePm(p.payMethod)) safePur += pt;
            else if (p.payMethod === 'cash') drawerPur += pt;
            else if (p.payMethod === 'bank') bankPur += pt;
            else if (p.payMethod === 'credit') creditPur += pt;
        });

        // 3. المصروفات وسندات الموارد البشرية
        let drawerExp = 0;
        let safeExp = 0;
        let bankExp = 0;
        let externalExp = 0;

        erpExpenses.forEach((e) => {
            if (!e || !inRange(e.timestamp || e.date)) return;
            const a = round2(e.amount);
            if (a <= 0) return;
            if (isExtPm(e.pMethod)) externalExp += a;
            else if (isSafePm(e.pMethod)) safeExp += a;
            else if (isBankPm(e.pMethod)) bankExp += a;
            else drawerExp += a;
        });

        hrExps.forEach((h) => {
            if (!h || !hrAffectsLiquidity(h) || !inRange(h.timestamp || h.date)) return;
            const a = round2(h.amount);
            if (a <= 0) return;
            if (isExtPm(h.pMethod)) externalExp += a;
            else if (isSafePm(h.pMethod)) safeExp += a;
            else if (isBankPm(h.pMethod)) bankExp += a;
            else drawerExp += a;
        });

        // 4. المرتجعات المؤثرة على السيولة
        let drawerRet = 0;
        let bankRet = 0;

        returnsRows.forEach((r) => {
            if (!r || !inRange(r.timestamp || r.date)) return;
            if (ps && typeof ps.returnAffectsLiquidity === 'function' && !ps.returnAffectsLiquidity(r, posOrders)) return;
            const x = returnRefundCashBank(r);
            drawerRet += x.c;
            bankRet += x.b;
        });

        // 5. التحويلات البنكية اليدوية السابقة (bankTransfers)
        let manualCashIn = 0;
        let manualCashOut = 0;
        let manualBankIn = 0;
        let manualBankOut = 0;
        let manualCapitalDeposits = 0;

        bankTransfers.forEach((t) => {
            if (!t || !inRange(t.timestamp || t.date)) return;
            const a = round2(t.amount);
            if (a <= 0) return;
            if (t.type === 'deposit_cash') {
                manualCashIn += a;
                manualCapitalDeposits += a;
            } else if (t.type === 'deposit_bank') {
                manualBankIn += a;
                manualCapitalDeposits += a;
            } else if (t.type === 'transfer_to_bank') {
                manualCashOut += a;
                manualBankIn += a;
            } else if (t.type === 'transfer_to_cash') {
                manualBankOut += a;
                manualCashIn += a;
            }
        });

        // 6. حركات الترحيل والخزينة الرئيسية ومسحوبات المالك (drawerTransfers)
        let drawerToSafe = 0;
        let safeToDrawer = 0;
        let safeToBank = 0;
        let bankToSafe = 0;
        let safeDeposits = 0;
        let safeWithdrawals = 0;
        let bankWithdrawals = 0;

        drawerTransfers.forEach((t) => {
            if (!t || !inRange(t.timestamp || t.date)) return;
            const a = round2(t.amount);
            if (a <= 0) return;
            if (t.type === 'drawer_to_safe') drawerToSafe += a;
            else if (t.type === 'safe_to_drawer') safeToDrawer += a;
            else if (t.type === 'safe_to_bank') safeToBank += a;
            else if (t.type === 'bank_to_safe') bankToSafe += a;
            else if (t.type === 'safe_deposit') safeDeposits += a;
            else if (t.type === 'safe_withdraw') safeWithdrawals += a;
            else if (t.type === 'bank_withdraw') bankWithdrawals += a;
        });

        const drawerCashBal = round2(
            drawerSales - drawerPur - drawerExp - drawerRet + manualCashIn - manualCashOut - drawerToSafe + safeToDrawer
        );

        const safeBal = round2(
            drawerToSafe - safeToDrawer - safeToBank + bankToSafe + safeDeposits - safeWithdrawals + safeOtherIncome - safeExp - safePur
        );

        const bankBal = round2(
            bankSales - bankPur - bankExp - bankRet + manualBankIn - manualBankOut + safeToBank - bankToSafe - bankWithdrawals
        );

        const totalCashAll = round2(drawerCashBal + safeBal);
        const totalLiquidity = round2(drawerCashBal + safeBal + bankBal);
        const ownerCapitalIn = round2(manualCapitalDeposits + safeDeposits);
        const ownerWithdrawals = round2(safeWithdrawals + bankWithdrawals);

        return {
            drawerCashBal,
            safeBal,
            bankBal,
            totalCashAll,
            totalLiquidity,
            externalExp: round2(externalExp),
            creditPur: round2(creditPur),
            equity: {
                capitalIn: ownerCapitalIn,
                ownerWithdrawals,
                safeWithdrawals: round2(safeWithdrawals),
                bankWithdrawals: round2(bankWithdrawals),
                externalFunding: round2(externalExp),
                netOwnerCapital: round2(ownerCapitalIn - ownerWithdrawals),
            },
            drawer: {
                sales: round2(drawerSales),
                pur: round2(drawerPur),
                exp: round2(drawerExp),
                ret: round2(drawerRet),
                manualIn: round2(manualCashIn),
                manualOut: round2(manualCashOut),
                toSafe: round2(drawerToSafe),
                fromSafe: round2(safeToDrawer),
                balance: drawerCashBal,
            },
            safe: {
                fromDrawer: round2(drawerToSafe),
                toDrawer: round2(safeToDrawer),
                fromBank: round2(bankToSafe),
                toBank: round2(safeToBank),
                deposits: round2(safeDeposits),
                withdrawals: round2(safeWithdrawals),
                otherIncome: round2(safeOtherIncome),
                exp: round2(safeExp),
                pur: round2(safePur),
                balance: safeBal,
            },
            bank: {
                sales: round2(bankSales),
                pur: round2(bankPur),
                exp: round2(bankExp),
                ret: round2(bankRet),
                manualIn: round2(manualBankIn),
                manualOut: round2(manualBankOut),
                fromSafe: round2(safeToBank),
                toSafe: round2(bankToSafe),
                withdrawals: round2(bankWithdrawals),
                balance: bankBal,
            },
        };
    }

    function computeSafeBalance(db, cutoffTs) {
        return computeLiquiditySummary(db, cutoffTs).safeBal;
    }

    /**
     * التحقق من صحة عملية ترحيل/خزينة قبل الحفظ لمنع الأخطاء البشرية.
     */
    function validateTransferInput(params) {
        const p = params || {};
        const type = String(p.type || '').trim();
        const amount = round2(p.amount);
        if (!TRANSFER_TYPES[type]) {
            return { ok: false, error: 'نوع حركة الخزينة غير صالح.' };
        }
        if (!Number.isFinite(amount) || amount <= 0) {
            return { ok: false, error: 'يرجى إدخال مبلغ صحيح أكبر من صفر.' };
        }
        if (type === 'drawer_to_safe' && p.drawerBalance != null && Number.isFinite(Number(p.drawerBalance))) {
            const avail = round2(p.drawerBalance);
            if (avail <= 0) {
                return { ok: false, error: 'رصيد الدرج الحالي صفر أو بالسالب، لا يوجد مبلغ قابل للترحيل.' };
            }
            if (amount > avail + 0.009) {
                return {
                    ok: false,
                    error: 'لا يمكن ترحيل مبلغ (' + amount.toFixed(2) + ') أكبر من رصيد الدرج المتاح (' + avail.toFixed(2) + ').',
                };
            }
        }
        if (
            (type === 'safe_to_drawer' || type === 'safe_to_bank' || type === 'safe_withdraw') &&
            p.safeBalance != null &&
            Number.isFinite(Number(p.safeBalance))
        ) {
            const availSafe = round2(p.safeBalance);
            if (amount > availSafe + 0.009) {
                return {
                    ok: false,
                    error: 'رصيد الخزينة الرئيسية المتاح (' + availSafe.toFixed(2) + ') أقل من المبلغ المطلوب (' + amount.toFixed(2) + ').',
                };
            }
        }
        if (
            (type === 'bank_to_safe' || type === 'bank_withdraw') &&
            p.bankBalance != null &&
            Number.isFinite(Number(p.bankBalance))
        ) {
            const availBank = round2(p.bankBalance);
            if (amount > availBank + 0.009) {
                return {
                    ok: false,
                    error: 'رصيد البنك المتاح (' + availBank.toFixed(2) + ') أقل من المبلغ المطلوب (' + amount.toFixed(2) + ').',
                };
            }
        }
        return { ok: true, amount };
    }

    /** قراءة إعدادات العملة الفعلية للنظام (الاسم والوحدة الفرعية) للتفقيط الكتابي */
    function resolveCurrencyWordsMeta() {
        let cfg = null;
        try {
            if (root.MisterCasherCurrency && typeof root.MisterCasherCurrency.getConfig === 'function') {
                cfg = root.MisterCasherCurrency.getConfig();
            }
        } catch (_) {}

        if (!cfg) {
            try {
                const raw = root.localStorage && root.localStorage.getItem('restaurant_settings');
                if (raw) {
                    const d = JSON.parse(raw) || {};
                    const preset = String(d.currencyPreset || 'SAR').toUpperCase();
                    const map = {
                        SAR: { code: 'SAR', label: 'ريال سعودي', symbol: 'ر.س' },
                        USD: { code: 'USD', label: 'دولار أمريكي', symbol: '$' },
                        EUR: { code: 'EUR', label: 'يورو', symbol: '€' },
                        YER: { code: 'YER', label: 'ريال يمني', symbol: 'ر.ي' },
                    };
                    if (preset === 'CUSTOM') {
                        const sym = String(d.currencySymbol || '').trim() || 'ر.س';
                        cfg = {
                            code: 'CUSTOM',
                            symbol: sym,
                            label: String(d.currencyLabel || '').trim() || sym,
                        };
                    } else {
                        cfg = map[preset] || map.SAR;
                    }
                }
            } catch (_) {}
        }

        const code = String((cfg && cfg.code) || 'SAR').toUpperCase();
        const curName = String((cfg && (cfg.label || cfg.name || cfg.symbol)) || 'ريال سعودي').trim();
        let subName = cfg && cfg.subunit ? String(cfg.subunit).trim() : '';

        if (!subName) {
            if (code === 'SAR') subName = 'هللة';
            else if (code === 'YER') subName = 'فلس';
            else if (code === 'USD' || code === 'EUR') subName = 'سنت';
            else {
                const lower = curName.toLowerCase();
                if (curName.includes('يمني') || curName.includes('دينار') || curName.includes('درهم')) subName = 'فلس';
                else if (curName.includes('عماني')) subName = 'بيسة';
                else if (curName.includes('قطري')) subName = 'درهم';
                else if (curName.includes('جنيه') || curName.includes('ليرة') || curName.includes('قرش')) subName = 'قرش';
                else if (curName.includes('دولار') || curName.includes('يورو') || lower.includes('usd') || lower.includes('eur')) subName = 'سنت';
                else if (curName.includes('سعودي')) subName = 'هللة';
                else subName = 'جزء';
            }
        }
        return { code, curName, subName };
    }

    /** تفقيط المبلغ بالعربية لسندات التسليم والاستلام حسب عملة النظام */
    function amountToArabicWords(amount) {
        const n = Math.max(0, round2(amount));
        const whole = Math.floor(n);
        const frac = Math.round((n - whole) * 100);
        const { curName, subName } = resolveCurrencyWordsMeta();

        const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];
        const teens = ['عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
        const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
        const hundreds = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

        function below1000(num) {
            if (num === 0) return '';
            const h = Math.floor(num / 100);
            const r = num % 100;
            const parts = [];
            if (h > 0) parts.push(hundreds[h]);
            if (r > 0) {
                if (r < 10) parts.push(ones[r]);
                else if (r < 20) parts.push(teens[r - 10]);
                else {
                    const o = r % 10;
                    const t = Math.floor(r / 10);
                    parts.push(o > 0 ? ones[o] + ' و' + tens[t] : tens[t]);
                }
            }
            return parts.join(' و');
        }

        function intToWords(num) {
            if (num === 0) return 'صفر';
            const parts = [];
            const millions = Math.floor(num / 1000000);
            const thousands = Math.floor((num % 1000000) / 1000);
            const rem = num % 1000;

            if (millions > 0) {
                if (millions === 1) parts.push('مليون');
                else if (millions === 2) parts.push('مليونان');
                else if (millions <= 10) parts.push(below1000(millions) + ' ملايين');
                else parts.push(below1000(millions) + ' مليون');
            }
            if (thousands > 0) {
                if (thousands === 1) parts.push('ألف');
                else if (thousands === 2) parts.push('ألفان');
                else if (thousands <= 10) parts.push(below1000(thousands) + ' آلاف');
                else parts.push(below1000(thousands) + ' ألف');
            }
            if (rem > 0) parts.push(below1000(rem));
            return parts.join(' و');
        }

        let res = 'فقط ' + intToWords(whole) + ' ' + curName;
        if (frac > 0) {
            res += ' و' + intToWords(frac) + ' ' + subName;
        }
        return res + ' لا غير';
    }

    /** قراءة إعدادات الترحيل التلقائي للخزينة من restaurant_settings (معطّلة افتراضياً) */
    function getAutoDropSettings() {
        const defaults = {
            autoDropOnShiftClose: false,
            autoDropOnDayClose: false,
            autoDropKeepFloatEnabled: false,
            autoDropKeepFloat: 0,
        };
        try {
            const raw = root.localStorage && root.localStorage.getItem('restaurant_settings');
            if (!raw) return defaults;
            const d = JSON.parse(raw) || {};
            const keepVal = Number(d.autoDropKeepFloat);
            return {
                autoDropOnShiftClose: d.autoDropOnShiftClose === true,
                autoDropOnDayClose: d.autoDropOnDayClose === true,
                autoDropKeepFloatEnabled: d.autoDropKeepFloatEnabled === true,
                autoDropKeepFloat: Number.isFinite(keepVal) && keepVal > 0 ? round2(keepVal) : 0,
            };
        } catch (_) {
            return defaults;
        }
    }

    /** احتساب مبلغ الترحيل التلقائي والرصيد المتبقي في الدرج بدقة محاسبية */
    function computeAutoDropPlan(drawerBalance, settingsOverride) {
        const cfg = settingsOverride || getAutoDropSettings();
        const bal = round2(drawerBalance);
        const keepTarget = cfg.autoDropKeepFloatEnabled ? Math.max(0, round2(cfg.autoDropKeepFloat)) : 0;
        if (bal <= 0) {
            return { dropAmount: 0, drawerAfter: bal, keepTarget };
        }
        const dropAmount = Math.max(0, round2(bal - keepTarget));
        const drawerAfter = round2(bal - dropAmount);
        return { dropAmount, drawerAfter, keepTarget };
    }

    const SafeCore = {
        DENOMINATIONS,
        TRANSFER_TYPES,
        round2,
        toTimestamp,
        formatLocalYmd,
        generateTransferId,
        getTransferMeta,
        isSafePm,
        isExtPm,
        isBankPm,
        summarizeDrawerTransfers,
        computeLiquiditySummary,
        computeSafeBalance,
        validateTransferInput,
        amountToArabicWords,
        getAutoDropSettings,
        computeAutoDropPlan,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = SafeCore;
    }
    root.SafeCore = SafeCore;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
