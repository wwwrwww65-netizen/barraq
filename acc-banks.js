/**
 * الخزينة الرئيسية والبنوك — السيولة الثلاثية (درج 1110 + خزينة رئيسية 1115 + بنك 1120)
 * يعتمد على SafeCore و PaymentSplit و MisterSmartSafeVoucher مع تطبيق كامل للصلاحيات.
 */
(function () {
    const fmt = (n) =>
        Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const xf = (n) => (window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : fmt(n) + ' ر.س');
    const curSym = () => (window.MisterCasherCurrency ? MisterCasherCurrency.getConfig().symbol : 'ر.س');

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function hasPerm(key) {
        if (typeof window.mcHasPerm === 'function') return window.mcHasPerm(key);
        return true;
    }

    function getCurrentUserName() {
        try {
            const u = JSON.parse(localStorage.getItem('currentUser') || '{}');
            return u.name || u.username || 'المدير';
        } catch (_) {
            return 'المدير';
        }
    }

    function requiredPermForSafeOp(type) {
        if (type === 'drawer_to_safe') return 'drawer_drop';
        if (type === 'safe_withdraw' || type === 'bank_withdraw') return 'safe_withdraw';
        return 'safe_manage';
    }

    let _latestSummary = null;
    let _latestLiveDrawer = 0;
    let _allDrawerTransfers = [];

    function computeLiveShiftDrawer(db) {
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const tomorrowStart = todayStart + 86400000;
        const lastZ = parseInt(localStorage.getItem('last_z_report_time')) || 0;
        const shiftStart = Math.max(todayStart, lastZ);
        const shiftFloat = parseFloat(localStorage.getItem('shift_cash_float')) || 0;
        const parseRecTs = (raw) => {
            if (raw == null || raw === '') return 0;
            if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
            const s = String(raw).trim();
            const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
            if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
            const ms = new Date(s).getTime();
            return Number.isFinite(ms) ? ms : 0;
        };
        const isInShift = (rec) => {
            const ts = parseRecTs(rec && (rec.timestamp || rec.createdAt || rec.date));
            if (!ts || ts < shiftStart || ts >= tomorrowStart) return false;
            if (lastZ > todayStart && !rec.timestamp && !rec.createdAt && typeof rec.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.date.trim())) {
                return false;
            }
            return true;
        };

        const returnedIds = new Set();
        (db.returns || []).forEach((r) => {
            if (r && r.orderId != null && String(r.orderId).trim()) returnedIds.add(String(r.orderId).trim());
        });
        let cashSales = 0;
        (db.orders || []).forEach((o) => {
            if (!o || o.status === 'returned') return;
            if (o.orderId != null && returnedIds.has(String(o.orderId).trim())) return;
            const t = parseRecTs(o.timestamp || o.createdAt || o.dateStr || o.date);
            if (!t || t < shiftStart || t >= tomorrowStart) return;
            const x = window.PaymentSplit ? window.PaymentSplit.orderToCashBank(o) : { c: 0, b: 0 };
            cashSales += Number(x.c) || 0;
        });
        let cashExp = 0;
        ((db.hrExpenses || []).concat(db.expenses || [])).forEach((h) => {
            if (!h || !isInShift(h)) return;
            if (h.type && window.PaymentSplit && typeof window.PaymentSplit.hrAffectsLiquidity === 'function' && !window.PaymentSplit.hrAffectsLiquidity(h)) return;
            const isCash = window.PaymentSplit ? window.PaymentSplit.isCashPaymentMethod(h.pMethod) : h.pMethod === 'cash';
            if (isCash) cashExp += Number(h.amount) || 0;
        });
        let cashPur = 0;
        (db.purchases || []).forEach((p) => {
            if (!p || p.status === 'ملغاة' || p.payMethod !== 'cash' || !isInShift(p)) return;
            cashPur += Number(p.total) || 0;
        });
        let otherCashIn = 0;
        (db.otherIncome || []).forEach((oi) => {
            if (!oi || !isInShift(oi)) return;
            const isCash = window.PaymentSplit ? window.PaymentSplit.isCashPaymentMethod(oi.pMethod) : (!oi.pMethod || oi.pMethod === 'cash');
            if (isCash) otherCashIn += Number(oi.amount) || 0;
        });
        let bankTrxCashNet = 0;
        (db.bankTransfers || []).forEach((bt) => {
            if (!bt || !isInShift(bt)) return;
            const a = Number(bt.amount) || 0;
            if (a <= 0) return;
            if (bt.type === 'deposit_cash' || bt.type === 'transfer_to_cash') bankTrxCashNet += a;
            else if (bt.type === 'transfer_to_bank') bankTrxCashNet -= a;
        });
        const moves = window.SafeCore
            ? window.SafeCore.summarizeDrawerTransfers(db.drawerTransfers || [], shiftStart, tomorrowStart)
            : { drawerToSafe: 0, safeToDrawer: 0 };
        return Math.round((shiftFloat + cashSales + otherCashIn + bankTrxCashNet - cashPur - cashExp - (moves.drawerToSafe || 0) + (moves.safeToDrawer || 0)) * 100) / 100;
    }

    function applySafeButtonsPermissions() {
        const canDrop = hasPerm('drawer_drop');
        const canManage = hasPerm('safe_manage');
        const canWithdraw = hasPerm('safe_withdraw');

        const toggle = (id, show) => {
            const el = document.getElementById(id);
            if (el) el.style.display = show ? '' : 'none';
        };
        toggle('btn-hdr-drawer-drop', canDrop);
        toggle('btn-card-drawer-drop', canDrop);
        toggle('btn-hdr-legacy-transfer', canManage);
        toggle('btn-card-deposit-cash', canManage);
        toggle('btn-safe-to-drawer', canManage);
        toggle('btn-safe-to-bank', canManage);
        toggle('btn-safe-deposit', canManage);
        toggle('btn-bank-to-safe', canManage);
        toggle('btn-deposit-bank', canManage);
        toggle('btn-safe-withdraw', canWithdraw);
        toggle('btn-bank-withdraw', canWithdraw);
    }

    function renderSafeTransfersTable() {
        const tbody = document.getElementById('safe-trx-body');
        if (!tbody) return;

        const q = (document.getElementById('safe-trx-search')?.value || '').trim().toLowerCase();
        const typeFilter = document.getElementById('safe-trx-type-filter')?.value || 'all';
        const periodFilter = document.getElementById('safe-trx-period-filter')?.value || 'all';

        const filtered = (_allDrawerTransfers || [])
            .filter((t) => {
                if (!t || typeof t !== 'object') return false;
                if (typeFilter !== 'all' && t.type !== typeFilter) return false;
                if (periodFilter !== 'all' && typeof window.isDateInPeriod === 'function') {
                    if (!window.isDateInPeriod(t.timestamp || t.date, periodFilter)) return false;
                }
                if (q) {
                    const hay = [t.id, t.handedBy, t.receivedBy, t.note, t.desc, t.createdBy]
                        .map((v) => String(v || '').toLowerCase())
                        .join(' ');
                    if (!hay.includes(q)) return false;
                }
                return true;
            })
            .slice()
            .sort((a, b) => (Number(b.timestamp) || new Date(b.date || 0).getTime() || 0) - (Number(a.timestamp) || new Date(a.date || 0).getTime() || 0));

        const pill = document.getElementById('safe-trx-summary-pill');
        if (pill) {
            const sumAmt = filtered.reduce((s, r) => s + (Number(r.amount) || 0), 0);
            pill.textContent = filtered.length > 0 ? `العدد: ${filtered.length} حركة • الإجمالي: ${xf(sumAmt)}` : '';
        }

        if (filtered.length === 0) {
            tbody.innerHTML =
                '<tr><td colspan="7" style="text-align:center; padding:22px; color:var(--text-muted);">لا توجد حركات ترحيل أو خزينة مطابقة حتى الآن.</td></tr>';
            return;
        }

        const html = filtered
            .map((t) => {
                const meta = window.SafeCore
                    ? window.SafeCore.getTransferMeta(t.type)
                    : { shortLabel: t.type, color: '#10b981', icon: 'ph-vault' };
                const dObj = new Date(t.timestamp || t.date || Date.now());
                const dStr = isNaN(dObj.getTime())
                    ? esc(t.date || '—')
                    : dObj.toLocaleString('ar-u-nu-latn', {
                          year: 'numeric',
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                      });
                const people =
                    t.handedBy || t.receivedBy
                        ? `${esc(t.handedBy || '—')} ← ${esc(t.receivedBy || '—')}`
                        : esc(t.createdBy || '—');
                return `
                <tr>
                    <td dir="ltr" style="text-align:right;"><strong>${esc(t.id || '—')}</strong></td>
                    <td dir="ltr" style="text-align:right; font-size:12.5px;">${dStr}</td>
                    <td>
                        <span class="safe-badge" style="background:${meta.color}22; color:${meta.color}; border:1px solid ${meta.color}55;">
                            <i class="ph-fill ${meta.icon || 'ph-vault'}"></i> ${esc(meta.shortLabel)}
                        </span>
                    </td>
                    <td dir="ltr" style="text-align:right; font-weight:800; font-size:15px;">${fmt(t.amount)}</td>
                    <td style="font-size:12.5px;">${people}</td>
                    <td style="font-size:12.5px; color:var(--text-secondary);">${esc(t.note || t.desc || '—')}</td>
                    <td>
                        <div class="safe-voucher-btns">
                            <button type="button" class="safe-v-btn btn-print-safe" data-sid="${esc(t.id)}" title="طباعة إيصال حراري 80mm">
                                <i class="ph ph-printer"></i> 80mm
                            </button>
                            <button type="button" class="safe-v-btn pdf-btn btn-pdf-safe" data-sid="${esc(t.id)}" title="تصدير سند PDF A4">
                                <i class="ph-fill ph-file-pdf"></i> PDF
                            </button>
                        </div>
                    </td>
                </tr>`;
            })
            .join('');

        tbody.innerHTML = html;
    }

    async function refreshLiquidity() {
        applySafeButtonsPermissions();

        const db =
            (await window.dbReadSlice([
                'orders_all',
                'purchases',
                'expenses',
                'bankTransfers',
                'drawerTransfers',
                'returns',
                'hrExpenses',
                'otherIncome',
            ])) || {};

        const summary = window.SafeCore
            ? window.SafeCore.computeLiquiditySummary(db)
            : {
                  drawerCashBal: 0,
                  safeBal: 0,
                  bankBal: 0,
                  totalCashAll: 0,
                  totalLiquidity: 0,
                  drawer: { sales: 0, pur: 0, exp: 0, ret: 0, toSafe: 0, fromSafe: 0 },
                  safe: { fromDrawer: 0, toDrawer: 0, fromBank: 0, toBank: 0, deposits: 0, withdrawals: 0, otherIncome: 0, exp: 0, pur: 0 },
                  bank: { sales: 0, pur: 0, exp: 0, ret: 0, fromSafe: 0, toSafe: 0, withdrawals: 0 },
              };

        _latestSummary = summary;
        _latestLiveDrawer = computeLiveShiftDrawer(db);
        _allDrawerTransfers = Array.isArray(db.drawerTransfers) ? db.drawerTransfers : [];

        const sym = curSym();
        const setMoney = (id, val, sizePx) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.innerHTML = fmt(val) + ` <span style="font-size:${sizePx}px;">${sym}</span>`;
            if (val < 0) el.style.color = 'var(--accent-red)';
            else if (id === 'safe-balance-box' || id === 'kpi-main-safe') el.style.color = '#34d399';
            else el.style.color = '';
        };

        setMoney('total-liquidity', summary.totalLiquidity, 14);
        setMoney('kpi-main-safe', summary.safeBal, 14);
        setMoney('total-cash-all', summary.totalCashAll, 14);
        setMoney('cash-balance-box', summary.drawerCashBal, 16);
        setMoney('safe-balance-box', summary.safeBal, 16);
        setMoney('bank-balance-box', summary.bankBal, 16);

        const setTxt = (id, v) => {
            const el = document.getElementById(id);
            if (el) el.innerText = v;
        };

        // تفصيل بطاقة الدرج (1110)
        setTxt('cb-sales', xf(summary.drawer.sales));
        setTxt('cb-pur', xf(summary.drawer.pur));
        setTxt('cb-exp', xf(summary.drawer.exp));
        setTxt('cb-ret', xf(summary.drawer.ret));
        setTxt('cb-to-safe', xf(summary.drawer.toSafe));
        setTxt('cb-from-safe', xf(summary.drawer.fromSafe));

        // تفصيل بطاقة الخزينة الرئيسية (1115)
        setTxt('sb-from-drawer', xf(summary.safe.fromDrawer));
        setTxt('sb-other-in', xf(summary.safe.fromBank + summary.safe.deposits + summary.safe.otherIncome));
        setTxt('sb-to-drawer', xf(summary.safe.toDrawer));
        setTxt('sb-to-bank', xf(summary.safe.toBank));
        setTxt('sb-exp-pur', xf(summary.safe.exp + summary.safe.pur));
        setTxt('sb-withdraw', xf(summary.safe.withdrawals));

        // تفصيل بطاقة البنك والشبكة (1120)
        setTxt('bb-sales', xf(summary.bank.sales));
        setTxt('bb-from-safe', xf(summary.bank.fromSafe));
        setTxt('bb-pur', xf(summary.bank.pur));
        setTxt('bb-exp', xf(summary.bank.exp));
        setTxt('bb-ret', xf(summary.bank.ret));
        setTxt('bb-to-safe', xf(summary.bank.toSafe));
        setTxt('bb-withdraw', xf(summary.bank.withdrawals || 0));

        renderSafeTransfersTable();

        // جدول التحويلات البنكية اليدوية القديمة (للتوافق الكامل مع السجلات السابقة)
        const bankTransfers = Array.isArray(db.bankTransfers) ? db.bankTransfers : [];
        const bankTrxBody = document.getElementById('bank-trx-body');
        if (bankTrxBody) {
            if (bankTransfers.length === 0) {
                bankTrxBody.innerHTML =
                    '<tr><td colspan="4" style="text-align:center; padding:20px; color:var(--text-muted);">لا توجد حركات تحويل أو إيداع يدوية سابقة.</td></tr>';
            } else {
                const typeMap = {
                    deposit_cash: { label: 'إيداع نقدي للدرج', color: 'var(--accent-green)' },
                    deposit_bank: { label: 'إيداع لحساب البنك', color: 'var(--accent-blue)' },
                    transfer_to_bank: { label: 'تحويل من الدرج ← إلى البنك', color: 'var(--accent-orange)' },
                    transfer_to_cash: { label: 'تحويل من البنك ← إلى الدرج', color: 'var(--accent-orange)' },
                };
                let html = '';
                [...bankTransfers].reverse().forEach((t) => {
                    const info = typeMap[t.type] || { label: t.type, color: 'white' };
                    const dStr = new Date(t.date).toLocaleString('ar-SA');
                    html += `<tr>
                    <td dir="ltr" style="text-align:right">${dStr}</td>
                    <td style="color:${info.color}; font-weight:700;">${esc(info.label)}</td>
                    <td style="color:white; font-weight:800; font-size:16px;">${fmt(t.amount)}</td>
                    <td>${esc(t.desc || '')}</td>
                </tr>`;
                });
                bankTrxBody.innerHTML = html;
            }
        }

        renderOtherIncomeTable(db.otherIncome || []);
    }

    function renderOtherIncomeTable(rows) {
        const tb = document.getElementById('oi-tbody');
        if (!tb) return;
        const list = (rows || []).slice().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        if (list.length === 0) {
            tb.innerHTML =
                '<tr><td colspan="6" style="text-align:center;padding:16px;color:var(--text-muted);">لا توجد إيرادات يدوية مسجّلة.</td></tr>';
            return;
        }
        tb.innerHTML = '';
        list.forEach((row) => {
            const pm =
                row.pMethod === 'safe'
                    ? 'الخزينة الرئيسية'
                    : row.pMethod === 'bank'
                      ? 'بنك'
                      : 'درج الكاشير';
            const d = row.date || (row.timestamp ? new Date(row.timestamp).toISOString().split('T')[0] : '—');
            tb.insertAdjacentHTML(
                'beforeend',
                `<tr>
                <td><strong>${esc(row.id || '—')}</strong></td>
                <td dir="ltr" style="text-align:right">${esc(d)}</td>
                <td>${esc(row.desc || row.note || '—')}</td>
                <td style="font-weight:800;">${xf(row.amount)}</td>
                <td>${pm}</td>
                <td><button type="button" class="btn-text oi-del" data-oid="${esc(row.id)}" style="color:var(--accent-red)"><i class="ph ph-trash"></i></button></td>
            </tr>`,
            );
        });
        tb.querySelectorAll('.oi-del').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!hasPerm('safe_manage')) {
                    alert('لا تملك صلاحية تعديل أو حذف الإيرادات اليدوية.');
                    return;
                }
                const id = btn.getAttribute('data-oid');
                if (!id || !confirm('حذف هذا الإيراد من السجل؟')) return;
                const db = await window.dbReadSlice(['otherIncome']);
                db.otherIncome = (db.otherIncome || []).filter((r) => String(r.id) !== String(id));
                await window.dbWrite({ otherIncome: db.otherIncome });
                await refreshLiquidity();
            });
        });
    }

    window.openBankModal = function (type) {
        if (!hasPerm('safe_manage')) {
            alert('لا تملك صلاحية إدارة عمليات الخزينة والبنك.');
            return;
        }
        const m = document.getElementById('bank-modal');
        const dGroup = document.getElementById('bm-transfer-dir-group');
        document.getElementById('form-bank-trx').reset();
        document.getElementById('bm-type').value = type;
        const titles = {
            transfer: '<i class="ph ph-arrows-left-right"></i> تحويل بين الدرج والبنك',
            deposit_cash: '<i class="ph ph-money"></i> إيداع نقدي لدرج الكاشير',
            deposit_bank: '<i class="ph ph-bank"></i> إيداع لحساب البنك',
        };
        document.getElementById('bm-title').innerHTML = titles[type] || 'معاملة مالية';
        dGroup.style.display = type === 'transfer' ? 'block' : 'none';
        window.openModalLayer(m);
    };

    function applySafeOpTypeUI(type) {
        document.getElementById('so-type').value = type;
        const errBox = document.getElementById('so-error-box');
        if (errBox) errBox.style.display = 'none';

        const meta = window.SafeCore
            ? window.SafeCore.getTransferMeta(type)
            : { label: 'عملية خزينة رئيسية', icon: 'ph-vault', color: '#10b981' };
        document.getElementById('so-title').innerHTML =
            `<i class="ph-fill ${meta.icon || 'ph-vault'}" style="color:${meta.color || '#10b981'};"></i> ${esc(meta.label)}`;

        const sum = _latestSummary || { drawerCashBal: 0, safeBal: 0, bankBal: 0 };
        const availBanner = document.getElementById('so-avail-banner');
        const availLbl = document.getElementById('so-avail-label');
        const availVal = document.getElementById('so-avail-val');

        if (type === 'drawer_to_safe') {
            const availDrawer = Math.max(Number(sum.drawerCashBal) || 0, Number(_latestLiveDrawer) || 0);
            availBanner.style.display = 'flex';
            availLbl.textContent = 'رصيد درج الكاشير المتاح للترحيل:';
            availVal.textContent = xf(availDrawer);
        } else if (type === 'safe_to_drawer' || type === 'safe_to_bank' || type === 'safe_withdraw') {
            availBanner.style.display = 'flex';
            availLbl.textContent = 'رصيد الخزينة الرئيسية المتاح (1115):';
            availVal.textContent = xf(sum.safeBal);
        } else if (type === 'bank_to_safe' || type === 'bank_withdraw') {
            availBanner.style.display = 'flex';
            availLbl.textContent = 'رصيد البنك المتاح (1120):';
            availVal.textContent = xf(sum.bankBal);
        } else {
            availBanner.style.display = 'flex';
            availLbl.textContent = 'رصيد الخزينة الرئيسية الحالي (1115):';
            availVal.textContent = xf(sum.safeBal);
        }

        const me = getCurrentUserName();
        document.getElementById('so-handed-by').value =
            type === 'bank_to_safe' || type === 'bank_withdraw' ? 'حساب البنك' : me;
        document.getElementById('so-received-by').value =
            type === 'safe_to_bank'
                ? 'حساب البنك'
                : type === 'safe_to_drawer'
                  ? 'درج الكاشير'
                  : type === 'safe_withdraw' || type === 'bank_withdraw'
                    ? 'المالك / الشركاء'
                    : 'أمين الخزينة / الإدارة';
    }

    window.openSafeOpModal = function (type) {
        const needPerm = requiredPermForSafeOp(type);
        if (!hasPerm(needPerm)) {
            alert('لا تملك الصلاحية اللازمة لتنفيذ هذه العملية. يرجى مراجعة المدير العام.');
            return;
        }
        const m = document.getElementById('safe-op-modal');
        const form = document.getElementById('form-safe-op');
        if (!m || !form) return;
        form.reset();

        const isOwnerWithdraw = type === 'safe_withdraw' || type === 'bank_withdraw';
        const srcGroup = document.getElementById('so-withdraw-source-group');
        const srcSel = document.getElementById('so-withdraw-source');
        if (srcGroup) srcGroup.style.display = isOwnerWithdraw ? 'block' : 'none';
        if (srcSel && isOwnerWithdraw) srcSel.value = type;

        applySafeOpTypeUI(type);
        window.openModalLayer(m, '#so-amount');
    };

    document.addEventListener('DOMContentLoaded', async () => {
        await refreshLiquidity();

        // فلاتر جدول الخزينة الرئيسية
        document.getElementById('safe-trx-search')?.addEventListener('input', renderSafeTransfersTable);
        document.getElementById('safe-trx-type-filter')?.addEventListener('change', renderSafeTransfersTable);
        document.getElementById('safe-trx-period-filter')?.addEventListener('change', renderSafeTransfersTable);

        // تبديل مصدر سحب المالك داخل النافذة (الخزينة الرئيسية 1115 ↔ البنك 1120)
        document.getElementById('so-withdraw-source')?.addEventListener('change', (ev) => {
            const nextType = ev.target.value === 'bank_withdraw' ? 'bank_withdraw' : 'safe_withdraw';
            applySafeOpTypeUI(nextType);
        });

        // طباعة وتصدير PDF لسند أي حركة في جدول الخزينة
        document.getElementById('safe-trx-body')?.addEventListener('click', async (ev) => {
            const btnPrint = ev.target.closest('.btn-print-safe');
            const btnPdf = ev.target.closest('.btn-pdf-safe');
            if (!btnPrint && !btnPdf) return;
            const sid = (btnPrint || btnPdf).getAttribute('data-sid');
            const rec = (_allDrawerTransfers || []).find((x) => String(x.id) === String(sid));
            if (!rec || !window.MisterSmartSafeVoucher) return;
            if (btnPrint) {
                await window.MisterSmartSafeVoucher.printSafeVoucherThermal(rec);
            } else if (btnPdf) {
                btnPdf.disabled = true;
                try {
                    await window.MisterSmartSafeVoucher.exportSafeVoucherPDF(rec);
                } finally {
                    btnPdf.disabled = false;
                }
            }
        });

        // حفظ عمليات الخزينة الرئيسية الست
        document.getElementById('form-safe-op')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const type = document.getElementById('so-type').value;
            const needPerm = requiredPermForSafeOp(type);
            if (!hasPerm(needPerm)) {
                alert('لا تملك الصلاحية لتنفيذ هذه العملية.');
                return;
            }

            const errBox = document.getElementById('so-error-box');
            const showErr = (msg) => {
                if (!errBox) return;
                errBox.textContent = msg;
                errBox.style.display = msg ? 'block' : 'none';
            };
            showErr('');

            const amount = Number(document.getElementById('so-amount').value);
            const sum = _latestSummary || { drawerCashBal: 0, safeBal: 0, bankBal: 0 };

            const availDrawer = Math.max(Number(sum.drawerCashBal) || 0, Number(_latestLiveDrawer) || 0);
            const validation = window.SafeCore
                ? window.SafeCore.validateTransferInput({
                      type,
                      amount,
                      drawerBalance: type === 'drawer_to_safe' ? availDrawer : undefined,
                      safeBalance: sum.safeBal,
                      bankBalance: sum.bankBal,
                  })
                : { ok: amount > 0, error: 'أدخل مبلغاً صحيحاً أكبر من صفر.' };

            if (!validation.ok) {
                showErr(validation.error);
                return;
            }

            const submitBtn = document.getElementById('so-submit-btn');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<i class="ph ph-spinner ph-spin"></i> جاري الحفظ...';
            }

            try {
                const nowTs = Date.now();
                const handedBy = (document.getElementById('so-handed-by').value || '').trim() || getCurrentUserName();
                const receivedBy = (document.getElementById('so-received-by').value || '').trim() || 'الإدارة';
                const note = (document.getElementById('so-note').value || '').trim();
                const meta = window.SafeCore ? window.SafeCore.getTransferMeta(type) : { label: type };

                let drawerBefore = sum.drawerCashBal;
                let drawerAfter = sum.drawerCashBal;
                let safeBefore = sum.safeBal;
                let safeAfter = sum.safeBal;
                let bankBefore = sum.bankBal;
                let bankAfter = sum.bankBal;
                if (type === 'drawer_to_safe') {
                    drawerAfter = Math.round((drawerBefore - amount) * 100) / 100;
                    safeAfter = Math.round((safeBefore + amount) * 100) / 100;
                } else if (type === 'safe_to_drawer') {
                    drawerAfter = Math.round((drawerBefore + amount) * 100) / 100;
                    safeAfter = Math.round((safeBefore - amount) * 100) / 100;
                } else if (type === 'safe_to_bank') {
                    safeAfter = Math.round((safeBefore - amount) * 100) / 100;
                    bankAfter = Math.round((bankBefore + amount) * 100) / 100;
                } else if (type === 'bank_to_safe') {
                    safeAfter = Math.round((safeBefore + amount) * 100) / 100;
                    bankAfter = Math.round((bankBefore - amount) * 100) / 100;
                } else if (type === 'safe_withdraw') {
                    safeAfter = Math.round((safeBefore - amount) * 100) / 100;
                } else if (type === 'bank_withdraw') {
                    bankAfter = Math.round((bankBefore - amount) * 100) / 100;
                } else if (type === 'safe_deposit') {
                    safeAfter = Math.round((safeBefore + amount) * 100) / 100;
                }

                const touchesSafe = type !== 'bank_withdraw';
                const touchesBank = type === 'safe_to_bank' || type === 'bank_to_safe' || type === 'bank_withdraw';

                const rec = {
                    id: window.SafeCore ? window.SafeCore.generateTransferId(nowTs) : 'SAFE-' + nowTs,
                    type,
                    amount: Math.round(amount * 100) / 100,
                    timestamp: nowTs,
                    date: window.SafeCore ? window.SafeCore.formatLocalYmd(nowTs) : new Date(nowTs).toISOString().slice(0, 10),
                    handedBy,
                    receivedBy,
                    drawerBefore: type === 'drawer_to_safe' || type === 'safe_to_drawer' ? drawerBefore : undefined,
                    drawerAfter: type === 'drawer_to_safe' || type === 'safe_to_drawer' ? drawerAfter : undefined,
                    safeBefore: touchesSafe ? safeBefore : undefined,
                    safeAfter: touchesSafe ? safeAfter : undefined,
                    bankBefore: touchesBank ? bankBefore : undefined,
                    bankAfter: touchesBank ? bankAfter : undefined,
                    note: note || meta.label,
                    createdBy: getCurrentUserName(),
                };

                const dbSlice = await window.dbReadSlice(['drawerTransfers']);
                if (!Array.isArray(dbSlice.drawerTransfers)) dbSlice.drawerTransfers = [];
                dbSlice.drawerTransfers.push(rec);
                const ok = await window.dbWrite({ drawerTransfers: dbSlice.drawerTransfers });
                if (!ok) throw new Error('تعذر حفظ العملية في قاعدة البيانات.');

                window.closeModalLayer(document.getElementById('safe-op-modal'));

                if (window.MisterSmartSafeVoucher && typeof window.MisterSmartSafeVoucher.notifyAdminSafeTransfer === 'function') {
                    setTimeout(() => window.MisterSmartSafeVoucher.notifyAdminSafeTransfer(rec), 250);
                }

                await refreshLiquidity();

                if (typeof window.mcasherConfirm === 'function') {
                    const wantPrint = await window.mcasherConfirm(
                        `تم اعتماد السند (${rec.id}) بمبلغ ${xf(rec.amount)} بنجاح.\nهل ترغب بطباعة سند التسليم والاستلام الآن (80mm)؟\n(يمكنك أيضاً تصديره كـ PDF من جدول السجل في أي وقت).`,
                        'تم تنفيذ العملية'
                    );
                    if (wantPrint && window.MisterSmartSafeVoucher) {
                        await window.MisterSmartSafeVoucher.printSafeVoucherThermal(rec);
                    }
                }
            } catch (error) {
                console.error('Error saving safe operation:', error);
                showErr(error && error.message ? error.message : 'حدث خطأ أثناء حفظ العملية.');
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = '<i class="ph ph-check-circle"></i> اعتماد العملية وإصدار السند';
                }
            }
        });

        // حفظ التحويلات البنكية اليدوية السابقة (bankTransfers)
        document.getElementById('form-bank-trx')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!hasPerm('safe_manage')) {
                alert('لا تملك صلاحية تنفيذ التحويلات المالية.');
                return;
            }
            const submitBtn = e.target.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<i class="ph ph-spinner ph-spin"></i> جاري الحفظ...';
            }

            try {
                let type = document.getElementById('bm-type').value;
                if (type === 'transfer') type = document.getElementById('bm-transfer-dir').value;

                const trx = {
                    id: 'TRX-' + Math.floor(Math.random() * 90000 + 10000),
                    type,
                    amount: Number(document.getElementById('bm-amount').value),
                    desc: document.getElementById('bm-desc').value,
                    date: new Date().toISOString(),
                };

                const db = await window.dbReadSlice(['bankTransfers']);
                if (!db.bankTransfers) db.bankTransfers = [];
                db.bankTransfers.push(trx);
                await window.dbWrite({ bankTransfers: db.bankTransfers });
                window.closeModalLayer(document.getElementById('bank-modal'));

                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        refreshLiquidity();
                    });
                });
            } catch (error) {
                console.error('Error saving bank transaction:', error);
                alert('حدث خطأ أثناء حفظ العملية');
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = '<i class="ph ph-check-circle"></i> تنفيذ العملية';
                }
            }
        });

        // حفظ الإيراد الإضافي (درج / خزينة رئيسية / بنك)
        document.getElementById('form-other-income')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = e.target.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<i class="ph ph-spinner ph-spin"></i> جاري الحفظ...';
            }

            try {
                const amount = Number(document.getElementById('oi-amount').value);
                const desc = document.getElementById('oi-desc').value.trim();
                const rawPm = document.getElementById('oi-pmethod').value;
                const pMethod = rawPm === 'bank' ? 'bank' : rawPm === 'safe' ? 'safe' : 'cash';
                if (!amount || amount <= 0 || !desc) {
                    alert('أدخل مبلغاً صحيحاً ووصفاً');
                    return;
                }
                const now = new Date();
                const row = {
                    id: 'OI-' + Math.floor(Math.random() * 90000 + 10000),
                    amount,
                    desc,
                    pMethod,
                    date: now.toISOString().split('T')[0],
                    timestamp: now.getTime(),
                };
                const db = await window.dbReadSlice(['otherIncome']);
                if (!db.otherIncome) db.otherIncome = [];
                db.otherIncome.push(row);
                await window.dbWrite({ otherIncome: db.otherIncome });
                window.closeModalLayer(document.getElementById('other-income-modal'));
                e.target.reset();

                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        refreshLiquidity();
                    });
                });
            } catch (error) {
                console.error('Error saving other income:', error);
                alert('حدث خطأ أثناء حفظ الإيراد');
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = '<i class="ph ph-check"></i> حفظ';
                }
            }
        });

        document.getElementById('btn-open-other-income')?.addEventListener('click', () => {
            const oim = document.getElementById('other-income-modal');
            if (oim) window.openModalLayer(oim);
        });
        document.querySelectorAll('.btn-close-oi').forEach((b) =>
            b.addEventListener('click', () => {
                const oim = document.getElementById('other-income-modal');
                if (oim) window.closeModalLayer(oim);
            }),
        );

        if (typeof window.registerPosDatabaseRefresh === 'function') {
            window.registerPosDatabaseRefresh(() => refreshLiquidity());
        }
        window.addEventListener('mc-settings-updated', () => {
            refreshLiquidity().catch((err) => console.error('Safe refresh on settings update failed:', err));
        });
    });
})();
