/**
 * تعبئة شجرة الحسابات من القاعدة (بدون أرقام وهمية)
 */
(function () {
    const PS = () => window.PaymentSplit;

    function hrAffectsLiquidity(h) {
        if (PS()) return PS().hrAffectsLiquidity(h);
        const t = String(h.type || '');
        if (t.includes('سلفة')) return true;
        return !t.includes('خصم / جزاء') && !t.includes('جزاء');
    }

    function orderToCashBank(o) {
        if (PS()) return PS().orderToCashBank(o);
        const t = Number(o.total) || 0;
        const pm = String(o.paymentMethod || '').trim();
        if (pm === 'cash' || pm === 'كاش' || pm === 'نقد') return { c: t, b: 0 };
        if (['card', 'bank', 'شبكة / بطاقة', 'شبكة', 'مدى', 'فيزا'].includes(pm)) return { c: 0, b: t };
        if (pm === 'مجزأ') return { c: Number(o.splitCash) || 0, b: Number(o.splitNetwork) || 0 };
        return { c: 0, b: t };
    }

    function returnRefundCashBank(r) {
        if (PS()) return PS().returnRefundCashBank(r);
        const amt = Number(r.amount) || 0;
        const pm = String(r.method || '').trim();
        if (pm === 'cash' || pm === 'كاش' || pm === 'نقد') return { c: amt, b: 0 };
        if (['card', 'bank', 'شبكة / بطاقة', 'شبكة', 'مدى', 'فيزا'].includes(pm)) return { c: 0, b: amt };
        if (pm === 'مجزأ') {
            const c = Number(r.splitCash) || 0;
            const b = Number(r.splitNetwork) || 0;
            return c || b ? { c, b } : { c: 0, b: amt };
        }
        return { c: 0, b: amt };
    }

    async function paintAccTree() {
        const db = (await window.dbReadSlice(['orders', 'purchases', 'expenses', 'bankTransfers', 'drawerTransfers', 'returns', 'hrExpenses', 'otherIncome'])) || {};
        const posOrders = db.orders || [];
        const erpPurchases = db.purchases || [];
        const erpExpenses = db.expenses || [];
        const bankTransfers = db.bankTransfers || [];
        const drawerTransfers = db.drawerTransfers || [];
        const returnsRows = db.returns || [];
        const hrExps = db.hrExpenses || [];
        const otherIncomeRows = db.otherIncome || [];

        let totalRev = 0;
        let cashRev = 0;
        let bankRev = 0;
        posOrders.forEach((o) => {
            if (o.status === 'returned') return;
            const t = Number(o.total) || 0;
            totalRev += t;
            const x = orderToCashBank(o);
            cashRev += x.c;
            bankRev += x.b;
        });
        let totalReturns = 0;
        returnsRows.forEach((r) => {
            if (PS() && !PS().returnAffectsLiquidity(r, posOrders)) return;
            totalReturns += Number(r.amount) || 0;
        });
        let totalOtherIncome = 0;
        otherIncomeRows.forEach((row) => {
            const a = Number(row.amount) || 0;
            totalOtherIncome += a;
            if (row.pMethod === 'bank') bankRev += a;
            else cashRev += a;
        });
        const totalRevNet = totalRev + totalOtherIncome;

        let cashPur = 0;
        let bankPur = 0;
        let creditPur = 0;
        erpPurchases.forEach((p) => {
            const pt = Number(p.total) || 0;
            if (p.payMethod === 'cash') cashPur += pt;
            else if (p.payMethod === 'bank') bankPur += pt;
            else if (p.payMethod === 'credit') creditPur += pt;
        });

        const isExtPm = (pm) => {
            if (PS() && typeof PS().isExternalPaymentMethod === 'function') return PS().isExternalPaymentMethod(pm);
            const s = String(pm || '').trim().toLowerCase();
            return s === 'external' || s === 'حساب خارجي' || s.includes('خارجي');
        };
        const isSafePm = (pm) => {
            if (PS() && typeof PS().isSafePaymentMethod === 'function') return PS().isSafePaymentMethod(pm);
            const s = String(pm || '').trim().toLowerCase();
            return s === 'safe' || s === 'main_safe' || s.includes('الخزينة الرئيسية');
        };
        let cashExp = 0;
        let bankExp = 0;
        let externalExp = 0;
        let opex = 0;
        let salaries = 0;
        let rent = 0;
        let staffLiab = 0;
        erpExpenses.forEach((e) => {
            const a = Number(e.amount) || 0;
            if (isExtPm(e.pMethod)) {
                externalExp += a;
            } else if (!isSafePm(e.pMethod)) {
                if (e.pMethod === 'bank') bankExp += a;
                else cashExp += a;
            }
            if (e.cat && e.cat.includes('رواتب')) salaries += a;
            else if (e.cat && e.cat.includes('إيجار')) rent += a;
            else opex += a;
        });
        hrExps.forEach((h) => {
            const a = Number(h.amount) || 0;
            if (!hrAffectsLiquidity(h)) {
                staffLiab += a;
                return;
            }
            salaries += a;
            if (isExtPm(h.pMethod)) {
                externalExp += a;
            } else if (!isSafePm(h.pMethod)) {
                if (h.pMethod === 'bank') bankExp += a;
                else cashExp += a;
            }
        });

        let cashRetOut = 0;
        let bankRetOut = 0;
        returnsRows.forEach((r) => {
            if (PS() && !PS().returnAffectsLiquidity(r, posOrders)) return;
            const x = returnRefundCashBank(r);
            cashRetOut += x.c;
            bankRetOut += x.b;
        });

        let manualCashIn = 0;
        let manualCashOut = 0;
        let manualBankIn = 0;
        let manualBankOut = 0;
        let manualCapDeposits = 0;
        bankTransfers.forEach((t) => {
            const a = Number(t.amount) || 0;
            if (t.type === 'deposit_cash') {
                manualCashIn += a;
                manualCapDeposits += a;
            }
            if (t.type === 'deposit_bank') {
                manualBankIn += a;
                manualCapDeposits += a;
            }
            if (t.type === 'transfer_to_bank') {
                manualCashOut += a;
                manualBankIn += a;
            }
            if (t.type === 'transfer_to_cash') {
                manualBankOut += a;
                manualCashIn += a;
            }
        });

        let fallbackSafeDep = 0;
        let fallbackOwnerWithdraw = 0;
        let fallbackBankWithdraw = 0;
        drawerTransfers.forEach((t) => {
            const a = Number(t.amount) || 0;
            if (a <= 0) return;
            if (t.type === 'safe_deposit') fallbackSafeDep += a;
            else if (t.type === 'safe_withdraw') fallbackOwnerWithdraw += a;
            else if (t.type === 'bank_withdraw') {
                fallbackOwnerWithdraw += a;
                fallbackBankWithdraw += a;
            }
        });

        const liq = window.SafeCore ? window.SafeCore.computeLiquiditySummary(db) : null;
        const cashBal = liq ? liq.drawerCashBal : cashRev - cashPur - cashExp - cashRetOut + manualCashIn - manualCashOut;
        const safeBal = liq ? liq.safeBal : 0;
        const bankBal = liq ? liq.bankBal : bankRev - bankPur - bankExp - bankRetOut + manualBankIn - manualBankOut - fallbackBankWithdraw;

        const capitalIn = liq && liq.equity ? liq.equity.capitalIn : manualCapDeposits + fallbackSafeDep;
        const ownerWithdrawals = liq && liq.equity ? liq.equity.ownerWithdrawals : fallbackOwnerWithdraw;
        const externalFunding = liq && liq.equity ? liq.equity.externalFunding : externalExp;

        const fmt = (n) =>
            window.MisterCasherCurrency
                ? MisterCasherCurrency.format(n)
                : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ر.س';

        const set = (id, text) => {
            const el = document.getElementById(id);
            if (el) el.innerText = text;
        };

        // 1. الأصول
        set('tree-cash', fmt(cashBal));
        set('tree-safe', fmt(safeBal));
        set('tree-bank', fmt(bankBal));

        // 2. الخصوم والالتزامات
        set('tree-suppliers', fmt(creditPur));
        set('tree-staff-liab', fmt(staffLiab));

        // 3. حقوق الملكية
        set('tree-capital', fmt(capitalIn));
        set('tree-owner-withdraw', ownerWithdrawals > 0 ? '(' + fmt(ownerWithdrawals) + ')' : fmt(0));
        set('tree-external', fmt(externalFunding));

        // 4. الإيرادات
        set('tree-rev', fmt(totalRev));
        set('tree-returns', totalReturns > 0 ? '(' + fmt(totalReturns) + ')' : fmt(0));
        set('tree-other-inc', fmt(totalOtherIncome));

        // 5. المصروفات والتكاليف
        set('tree-pur', fmt(erpPurchases.reduce((s, p) => s + (Number(p.total) || 0), 0)));
        set('tree-opex', fmt(opex));
        set('tree-sal', fmt(salaries));
        set('tree-rent', fmt(rent));
    }

    document.addEventListener('DOMContentLoaded', async () => {
        await paintAccTree();
        if (typeof window.registerPosDatabaseRefresh === 'function') {
            window.registerPosDatabaseRefresh(() => paintAccTree());
        }
    });
})();
