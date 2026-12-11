document.addEventListener('DOMContentLoaded', async () => {

    function curPlain(n) {
        return window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : Number(n).toFixed(2) + ' ر.س';
    }
    function curNum(n) {
        return window.MisterCasherCurrency ? MisterCasherCurrency.formatNumber(n) : Number(n).toFixed(2);
    }
    function curSym() {
        return window.MisterCasherCurrency ? MisterCasherCurrency.getConfig().symbol : 'ر.س';
    }
    function splitOrderAmountsGlobal(o) {
        const pm = String(o?.paymentMethod || '').trim();
        const total = Number(o?.total) || 0;
        const isHS = o?.hungerStation === true || o?.orderType === 'توصيل';
        const isHSPaid = o?.hsPaymentStatus === 'paid';

        let deliveryCompany = o?.deliveryCompany || 'توصيل';
        if (o?.hungerStation === true && !o?.deliveryCompany) deliveryCompany = 'هنقرستيشن';

        // Delivery unpaid orders should NOT affect drawer balance
        if (isHS && !isHSPaid) {
            let db = {}; db[deliveryCompany] = total;
            return { cash: 0, network: 0, hungerStation: total, deliveryBreakdown: db };
        }
        
        // Delivery paid - check payment method
        if (isHS && isHSPaid) {
            const hsMethod = (o?.hsPaymentMethod || '').trim();
            if (hsMethod.includes('كاش') || hsMethod === 'cash') {
                return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
            } else {
                return { cash: 0, network: total, hungerStation: 0, deliveryBreakdown: {} };
            }
        }
        
        if (pm === 'مجزأ') {
            const c = Number(o?.splitCash) || 0;
            const n = Number(o?.splitNetwork) || 0;
            
            // Validation: if split values are invalid, use total as cash
            if (c < 0 || n < 0) {
                console.warn(`[Dashboard Global] Order ${o?.orderId}: Invalid split values (cash=${c}, net=${n}), using total as cash`);
                return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
            }
            
            if (c || n) return { cash: c, network: n, hungerStation: 0, deliveryBreakdown: {} };
            return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
        }
        if (pm.includes('كاش') || pm === 'cash') return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
        return { cash: 0, network: total, hungerStation: 0, deliveryBreakdown: {} };
    }
    function splitReturnAmountsGlobal(r) {
        const pm = String(r?.method || '').trim();
        const amount = Number(r?.amount) || 0;
        if (pm === 'مجزأ') {
            const c = Number(r?.splitCash) || 0;
            const n = Number(r?.splitNetwork) || 0;
            if (c || n) return { cash: c, network: n };
            return { cash: 0, network: amount };
        }
        if (pm.includes('كاش') || pm === 'cash') return { cash: amount, network: 0 };
        return { cash: 0, network: amount };
    }

    /** هل وسيلة دفع المصروف «حساب خارجي» (لا يُخصم من الدرج أو الشبكة أو البنك)؟ */
    function isExternalExpenseMethod(pMethod) {
        if (window.PaymentSplit && typeof window.PaymentSplit.isExternalPaymentMethod === 'function') {
            return window.PaymentSplit.isExternalPaymentMethod(pMethod);
        }
        const pm = String(pMethod || '').trim().toLowerCase();
        return pm === 'external' || pm === 'حساب خارجي' || pm.includes('خارجي');
    }

    /** هل وسيلة دفع المصروف «الخزينة الرئيسية» (يُخصم من الخزينة 1115 لا من درج الكاشير)؟ */
    function isSafeExpenseMethod(pMethod) {
        if (window.PaymentSplit && typeof window.PaymentSplit.isSafePaymentMethod === 'function') {
            return window.PaymentSplit.isSafePaymentMethod(pMethod);
        }
        const pm = String(pMethod || '').trim().toLowerCase();
        return pm === 'safe' || pm === 'main_safe' || pm === 'vault' || pm.includes('خزينة رئيسية') || pm.includes('الخزينة الرئيسية');
    }

    /** مصروفات الكاش فقط — مصروفات الشبكة/البنك والخزينة الرئيسية والحساب الخارجي لا تُخصم من الدرج */
    function sumCashDrawerExpenses(expenseList) {
        let total = 0;
        (expenseList || []).forEach((ex) => {
            if (isExternalExpenseMethod(ex.pMethod) || isSafeExpenseMethod(ex.pMethod)) return;
            const pm = String(ex.pMethod || 'cash').trim().toLowerCase();
            if (!['bank', 'network', 'شبكة', 'card', 'بطاقة', 'بطاقة الصراف / مدى (شبكة)'].includes(pm)) {
                total += Number(ex.amount) || 0;
            }
        });
        return total;
    }

    function summarizeDrawerSafeMoves(transfers, startTs, endTs) {
        if (window.SafeCore && typeof window.SafeCore.summarizeDrawerTransfers === 'function') {
            return window.SafeCore.summarizeDrawerTransfers(transfers, startTs, endTs);
        }
        let drawerToSafe = 0, safeToDrawer = 0;
        (transfers || []).forEach((tr) => {
            if (!tr || (tr.type !== 'drawer_to_safe' && tr.type !== 'safe_to_drawer')) return;
            const t = Number(tr.timestamp) || new Date(tr.date || 0).getTime() || 0;
            if (startTs != null && t < startTs) return;
            if (endTs != null && t >= endTs) return;
            const amt = Number(tr.amount) || 0;
            if (amt <= 0) return;
            if (tr.type === 'drawer_to_safe') drawerToSafe += amt;
            else if (tr.type === 'safe_to_drawer') safeToDrawer += amt;
        });
        return { drawerToSafe, safeToDrawer, netOutFromDrawer: drawerToSafe - safeToDrawer };
    }

    const { getReceiptFooterLine, escapeHtmlPrint } = window.MisterCasherReceipt;

    const kpiValues = document.querySelectorAll('.kpi-card .kpi-value');
    if(!kpiValues || kpiValues.length < 6) return; // Not on index page

    // ⚡ عرض آخر قيم محفوظة فوراً من localStorage قبل جلب البيانات
    // هذا يمنع ظهور ... ويعرض الأرقام الأخيرة فوراً على الأجهزة الضعيفة
    try {
        const snap = JSON.parse(localStorage.getItem('_dashboard_kpi_snap') || 'null');
        if (snap && Array.isArray(snap.kpis) && snap.kpis.length >= 8) {
            snap.kpis.forEach((html, i) => { if(kpiValues[i]) kpiValues[i].innerHTML = html; });
        }
        // لا تستعد شرائح شركات التوصيل من لقطة قديمة؛
        // تُنشأ فقط بعد قراءة قائمة الشركات المسجلة حالياً من قاعدة البيانات.
        // Restore recent orders and top items
        if (snap && snap.recentOrdersHtml) {
            const tbody = document.querySelector('.recent-orders tbody');
            if(tbody) tbody.innerHTML = snap.recentOrdersHtml;
        }
        if (snap && snap.topItemsHtml) {
            const itemsContainer = document.querySelector('.items-list');
            if(itemsContainer) itemsContainer.innerHTML = snap.topItemsHtml;
        }
    } catch(e) {}

    let dashboardChart = null;
    /** الفترة المعروضة حالياً — تُحدَّث عند تغيير أزرار اليوم/الأسبوع ليعاد التحميل بعد المزامنة */
    let currentDashboardPeriod = 'today';
    async function loadDashboardData(period = 'today') {
        let db;
        if (typeof window.dbReadSlice === 'function') {
            db = await window.dbReadSlice(['orders', 'returns', 'hrExpenses', 'expenses', 'deliveryCompanies', 'inventory', 'drawerTransfers']);
        } else {
            db = await window.dbReadArchive();
        }
        let orders = db.orders || [];
        let returns = db.returns || [];
        
        // Combine all expenses into one central expense array to be subtracted during shift close
        let hrExpenses = (db.hrExpenses || []).concat(db.expenses || []);

        const lastZReport = parseInt(localStorage.getItem('last_z_report_time')) || 0;

        // Apply global date filter and Z-report session cutoff
        if(window.isDateInPeriod) {
            orders = orders.filter(o => {
                const t = o.timestamp || o.createdAt || o.dateStr || o.date || 0;
                return o.status !== 'returned' &&
                       window.isDateInPeriod(t, period) &&
                       (period !== 'today' || t >= lastZReport);
            });
            returns = returns.filter(r => {
                const t = r.timestamp || r.date || 0;
                return window.isDateInPeriod(t, period) &&
                       (period !== 'today' || t >= lastZReport);
            });
            hrExpenses = hrExpenses.filter(h => {
                const t = h.timestamp || h.createdAt || h.date || 0;
                return window.isDateInPeriod(t, period) &&
                       (period !== 'today' || t >= lastZReport);
            });
        }

        // تم إعادة فلتر الوردية لكي تتصفر بيانات لوحة القيادة عند إقفال اليوم/الوردية
        // وتصحيح حساب رصيد الدرج لتجنب التكرار.

        // --- 1. CALCULATE KPIs ---
    let dailySales = 0;
    let cashSales = 0;
    let networkSales = 0;
    let totalTax = 0;
    let totalItemsNum = 0;
    let totalReturnsAmt = 0;

    // الحصول على نسبة الضريبة من الإعدادات
    let taxRateStr = 15;
    const sysSet = localStorage.getItem('restaurant_settings');
    if(sysSet) {
        try {
            const data = JSON.parse(sysSet);
            if(data.taxRate !== undefined) taxRateStr = parseFloat(data.taxRate);
        } catch(e){}
    }
    const TAX_RATE = taxRateStr / 100;

    // Item sales tracking for Top Selling
    let itemSalesMap = {}; 

    function splitOrderAmounts(o) {
        const pm = String(o.paymentMethod || '').trim();
        const total = Number(o.total) || 0;
        const isHS = o.hungerStation === true || o.orderType === 'توصيل';
        const isHSPaid = o.hsPaymentStatus === 'paid';

        let deliveryCompany = o.deliveryCompany || 'توصيل';
        if (o.hungerStation === true && !o.deliveryCompany) deliveryCompany = 'هنقرستيشن';

        // Delivery unpaid orders should NOT affect drawer balance
        if (isHS && !isHSPaid) {
            let db = {}; db[deliveryCompany] = total;
            return { cash: 0, network: 0, hungerStation: total, deliveryBreakdown: db };
        }
        
        // Delivery paid - check payment method
        if (isHS && isHSPaid) {
            const hsMethod = (o.hsPaymentMethod || '').trim();
            if (hsMethod.includes('كاش') || hsMethod === 'cash') {
                return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
            } else {
                return { cash: 0, network: total, hungerStation: 0, deliveryBreakdown: {} };
            }
        }
        
        if (pm === 'مجزأ') {
            const c = Number(o.splitCash) || 0;
            const n = Number(o.splitNetwork) || 0;
            
            // Validation: if split values are invalid, use total as cash
            if (c < 0 || n < 0) {
                console.warn(`[Dashboard] Order ${o.orderId}: Invalid split values (cash=${c}, net=${n}), using total as cash`);
                return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
            }
            
            if (c || n) return { cash: c, network: n, hungerStation: 0, deliveryBreakdown: {} };
            return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
        }
        if (pm.includes('كاش') || pm === 'cash') return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
        return { cash: 0, network: total, hungerStation: 0, deliveryBreakdown: {} };
    }
    function splitReturnAmounts(r) {
        const pm = String(r.method || '').trim();
        const amount = Number(r.amount) || 0;
        if (pm === 'مجزأ') {
            const c = Number(r.splitCash) || 0;
            const n = Number(r.splitNetwork) || 0;
            if (c || n) return { cash: c, network: n };
            return { cash: 0, network: amount };
        }
        if (pm.includes('كاش') || pm === 'cash') return { cash: amount, network: 0 };
        return { cash: 0, network: amount };
    }

    orders.forEach(o => {
        dailySales += o.total;
        
        // حساب الضريبة المشمولة من الإجمالي = الإجمالي - (الإجمالي / (1 + النسبة))
        let orderTax = o.total - (o.total / (1 + TAX_RATE));
        totalTax += orderTax;

        const pay = splitOrderAmounts(o);
        cashSales += pay.cash;
        networkSales += pay.network;

        if(Array.isArray(o.items)) {
            o.items.forEach(itm => {
                totalItemsNum += itm.qty;
                if(!itemSalesMap[itm.name]) {
                    itemSalesMap[itm.name] = { qty: 0, revenue: 0, category: 'موجبات', image: itm.image || itm.imgSrc || 'placeholder.svg' };
                }
                itemSalesMap[itm.name].qty += itm.qty;
                itemSalesMap[itm.name].revenue += (itm.price * itm.qty);
            });
        }
    });

    // Returns are only tracked for reporting (not subtracted since orders are already excluded)
    returns.forEach(r => {
        totalReturnsAmt += r.amount;
    });

    let totalExp = 0;
    hrExpenses.forEach(h => totalExp += Number(h.amount) || 0);

    // حساب إحصائيات التوصيل لليوم كاملاً (لعرضها في البطاقات)
    let dailyDeliveryStats = {}; 
    orders.forEach(o => {
        const pay = splitOrderAmounts(o);
        if (pay.hungerStation > 0 && pay.deliveryBreakdown) {
            for (const [comp, amt] of Object.entries(pay.deliveryBreakdown)) {
                if (!dailyDeliveryStats[comp]) dailyDeliveryStats[comp] = { amount: 0, count: 0 };
                dailyDeliveryStats[comp].amount += amt;
                dailyDeliveryStats[comp].count += 1;
            }
        }
    });

    // الأرصدة التراكمية المحمولة بين الورديات والفترات؛ لا تُصفّر عند الإغلاق.
    // المصروفات وحدها تخصم من وسيلتها، وتُرحّل النتيجة إلى الوردية التالية.
    const shiftCashFloat = parseFloat(localStorage.getItem('shift_cash_float')) || 0;
    const shiftNetworkFloat = parseFloat(localStorage.getItem('shift_network_float')) || 0;
    let shiftOrders;
    let shiftReturns;
    let shiftExpenses;
    if (period === 'today') {
        shiftOrders = orders;
        shiftReturns = returns;
        shiftExpenses = hrExpenses;
    } else {
        shiftOrders = (db.orders || []).filter(o =>
            o.status !== 'returned' &&
            window.isDateInPeriod(o.timestamp || o.dateStr || o.date, 'today') &&
            ((o.timestamp || o.createdAt || 0) >= lastZReport)
        );
        shiftReturns = (db.returns || []).filter(r =>
            window.isDateInPeriod(r.timestamp || r.date, 'today') &&
            ((r.timestamp || 0) >= lastZReport)
        );
        shiftExpenses = ((db.hrExpenses || []).concat(db.expenses || [])).filter(h =>
            window.isDateInPeriod(h.timestamp || h.date, 'today') &&
            ((h.timestamp || new Date(h.date).getTime() || h.createdAt || 0) >= lastZReport)
        );
    }

    let shiftCashSales = 0;
    let shiftNetworkSales = 0;
    let deliveryStats = {}; // { 'HungerStation': { amount: 0, count: 0 } }
    
    shiftOrders.forEach(o => {
        const pay = splitOrderAmounts(o);
        shiftCashSales += pay.cash;
        shiftNetworkSales += pay.network;
        
        if (pay.hungerStation > 0 && pay.deliveryBreakdown) {
            for (const [comp, amt] of Object.entries(pay.deliveryBreakdown)) {
                if (!deliveryStats[comp]) deliveryStats[comp] = { amount: 0, count: 0 };
                deliveryStats[comp].amount += amt;
                deliveryStats[comp].count += 1;
            }
        }
    });
    
    // Compatibility for other parts of the code that might use window.__dashboardData
    let shiftHungerStationUnpaid = 0;
    let shiftDeliveryBreakdown = {};
    for (const [c, s] of Object.entries(deliveryStats)) {
        shiftHungerStationUnpaid += s.amount;
        shiftDeliveryBreakdown[c] = s.amount;
    }
    // NOTE: Returns are NOT subtracted here because returned orders are already excluded from shiftOrders

    let shiftTotalExp = 0;
    let shiftNetworkExp = 0;
    // فصل المصروفات حسب وسيلة الدفع: الكاش لا يؤثر على الشبكة والعكس، والخزينة الرئيسية والحساب الخارجي لا يؤثران على الدرج أو الشبكة.
    shiftExpenses.forEach(h => {
        if (isExternalExpenseMethod(h.pMethod) || isSafeExpenseMethod(h.pMethod)) return;
        const pm = String(h.pMethod || 'cash').trim().toLowerCase();
        const amount = Number(h.amount) || 0;
        if (['bank', 'network', 'شبكة', 'card', 'بطاقة', 'بطاقة الصراف / مدى (شبكة)'].includes(pm)) {
            shiftNetworkExp += amount;
        } else {
            shiftTotalExp += amount;
        }
    });

    // ترحيلات وتغذيات الدرج ↔ الخزينة الرئيسية خلال الوردية الحالية
    const shiftSafeStats = summarizeDrawerSafeMoves(db.drawerTransfers || [], lastZReport, null);
    const shiftSafeDrops = shiftSafeStats.drawerToSafe || 0;
    const shiftSafeTopUps = shiftSafeStats.safeToDrawer || 0;

    // الأرصدة التراكمية: رصيد ما قبل الوردية + تحصيل الوردية - مصروفات الوسيلة - المُرحّل للخزينة + تغذية من الخزينة.
    // لا يعتمد الرصيد على فلتر الفترة المحدد في لوحة القيادة.
    const drawerBalance = shiftCashFloat + shiftCashSales - shiftTotalExp - shiftSafeDrops + shiftSafeTopUps;
    const networkBalance = shiftNetworkFloat + shiftNetworkSales - shiftNetworkExp;

    window.__dashboardData = { dailySales, cashSales, networkSales, totalTax, totalReturnsAmt, totalExp, shiftCashFloat, drawerBalance, networkBalance, shiftCashSales, shiftNetworkSales, shiftTotalExp, shiftNetworkExp, shiftSafeDrops, shiftSafeTopUps, shiftHungerStationUnpaid, shiftDeliveryBreakdown };

    // تطبيق صلاحية ترحيل الدرج على أزرار الواجهة
    try {
        const canDrop = typeof window.mcHasPerm !== 'function' || window.mcHasPerm('drawer_drop');
        const btnDropTop = document.getElementById('btn-drawer-safe-drop');
        const btnDropShift = document.getElementById('btn-shift-quick-drop');
        if (btnDropTop) btnDropTop.style.display = canDrop ? '' : 'none';
        if (btnDropShift) btnDropShift.style.display = canDrop ? '' : 'none';
    } catch (_) {}

    document.querySelectorAll('.kpi-cards .kpi-card').forEach((card, idx) => {
        const titleEl = card.querySelector('.kpi-title');
        if (!titleEl) return;
        const defaults = ['مبيعات اليوم', 'الطلبات المنجزة', 'نواقص المخزن', 'المصروفات (الخوارج)', 'رصيد الكاش', 'دخل الشبكة'];
        if (idx < 6 && defaults[idx]) {
            titleEl.textContent = defaults[idx];
        }
    });

    // Apply to UI
    kpiValues[0].innerHTML = `${curNum(dailySales)}<span class="currency">${curSym()}</span>`;
    kpiValues[1].innerHTML = `${orders.length} <span class="text-sm">طلب</span>`;
    const invList = db.inventory || [];
    const lowStockCount = invList.filter(
        (it) => (Number(it.qty) || 0) <= (Number(it.minQty) || 0)
    ).length;

    kpiValues[2].innerHTML = `${lowStockCount} <span class="text-sm">صنف</span>`; 
    if(lowStockCount > 0) {
        kpiValues[2].style.color = 'var(--accent-orange)';
        kpiValues[2].style.textShadow = '0 0 10px rgba(245, 158, 11, 0.5)';
        const el = document.getElementById('trend-stock');
        if (el) { el.innerHTML = `<i class="ph ph-trend-down"></i> يتطلب إجراء`; el.className = "kpi-trend negative"; }
    } else {
        const el = document.getElementById('trend-stock');
        if (el) { el.innerHTML = `<i class="ph ph-check-circle"></i> المخزون سليم`; el.className = "kpi-trend positive"; }
    }
    
    kpiValues[3].innerHTML = `${curNum(totalExp)}<span class="currency">${curSym()}</span>`;
    
    const dBalEl = kpiValues[4];
    dBalEl.innerHTML = `${curNum(drawerBalance)}<span class="currency">${curSym()}</span>`;
    if(drawerBalance < 0) dBalEl.style.color = 'var(--accent-red)';

    // دخل الشبكة (إجمالي التحصيل قبل المصروفات)
    const networkEl = kpiValues[5];
    networkEl.innerHTML = `${curNum(networkSales)}<span class="currency">${curSym()}</span>`;

    // دخل الكاش (إجمالي التحصيل قبل المصروفات)
    if (kpiValues[6]) {
        kpiValues[6].innerHTML = `${curNum(cashSales)}<span class="currency">${curSym()}</span>`;
    }

    // رصيد الشبكة بعد خصم المصروفات المدفوعة من الشبكة/البنك فقط
    if (kpiValues[7]) {
        kpiValues[7].innerHTML = `${curNum(networkBalance)}<span class="currency">${curSym()}</span>`;
        if (networkBalance < 0) kpiValues[7].style.color = 'var(--accent-red)';
    }

    // --- Dynamic Trend Percentages ---
    if (period === 'today') {
        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const startOfYesterday = startOfToday - 86400000;
        
        let ySales = 0; let yOrders = 0; let yExp = 0;
        (db.orders || []).forEach(o => {
            if (o.status === 'returned') return;
            const t = o.timestamp || o.createdAt || (o.dateStr ? new Date(o.dateStr).getTime() : 0) || 0;
            if (t >= startOfYesterday && t < startOfToday) {
                ySales += Number(o.total) || 0;
                yOrders++;
            }
        });
        (hrExpenses || []).forEach(h => {
            const t = h.timestamp || h.createdAt || h.date || 0;
            if (t >= startOfYesterday && t < startOfToday) {
                yExp += Number(h.amount) || 0;
            }
        });

        function formatTrend(curr, prev, elemId, invLogic = false) {
            const el = document.getElementById(elemId);
            if (!el) return;
            if (prev === 0 && curr === 0) {
                el.innerHTML = `<span style="opacity:0.6"><i class="ph ph-minus"></i> مستقر عن الأمس</span>`;
                el.className = "kpi-trend";
                return;
            }
            if (prev === 0 && curr > 0) {
                el.innerHTML = `<i class="ph ph-trend-up"></i> +100% عن الأمس`;
                el.className = `kpi-trend ${invLogic ? 'negative' : 'positive'}`;
                return;
            }
            let pct = ((curr - prev) / prev) * 100;
            let cls = pct > 0 ? (invLogic ? 'negative' : 'positive') : (pct < 0 ? (invLogic ? 'positive' : 'negative') : '');
            let sign = pct > 0 ? '+' : '';
            if (pct === 0) {
                el.innerHTML = `<span style="opacity:0.6"><i class="ph ph-minus"></i> مطابق للأمس</span>`;
                el.className = "kpi-trend";
            } else {
                el.innerHTML = `<i class="ph ${pct > 0 ? 'ph-trend-up' : 'ph-trend-down'}"></i> ${sign}${pct.toFixed(1)}% عن الأمس`;
                el.className = `kpi-trend ${cls}`;
            }
        }

        formatTrend(dailySales, ySales, 'trend-sales', false);
        formatTrend(orders.length, yOrders, 'trend-orders', false);
        formatTrend(totalExp, yExp, 'trend-expenses', true); // Inverse logic: more expenses = negative color
    }
    
    // 6. Dynamic Delivery Company Income Cards
    // Show every configured company (including zero-income companies) and
    // aggregate each eligible delivery order exactly once for the active period.
    const deliveryContainer = document.getElementById('dynamic-delivery-kpi-container');
    if (deliveryContainer) {
        const companies = Array.isArray(db.deliveryCompanies) ? db.deliveryCompanies : [];
        const incomeStats = new Map();

        // إنشاء الشرائح للشركات المسجلة يدوياً فقط؛ لا ننشئ شركات افتراضية
        // ولا نضيف شركة لمجرد ظهور اسمها داخل طلب قديم.
        companies.forEach(company => {
            if (!company || !company.name || company.isActive === false) return;
            const companyName = String(company.name).trim();
            if (companyName && !incomeStats.has(companyName)) {
                incomeStats.set(companyName, { amount: 0, count: 0 });
            }
        });

        // تجميع الطلبات للشركات المسجلة فقط، مع إبقاء الشريحة بصفر عند عدم وجود طلبات.
        orders.forEach(order => {
            const isDeliveryOrder = order.hungerStation === true ||
                order.orderType === 'توصيل' || !!order.deliveryCompany;
            if (!isDeliveryOrder) return;

            const companyName = String(order.deliveryCompany ||
                (order.hungerStation === true ? 'هنقرستيشن' : '')).trim();
            if (!companyName || !incomeStats.has(companyName)) return;

            const stats = incomeStats.get(companyName);
            stats.amount += Number(order.total) || 0;
            stats.count += 1;
        });

        const escapeCardText = value => String(value).replace(/[&<>"']/g, ch => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[ch]);

        const cardsHtml = Array.from(incomeStats.entries()).map(([companyName, stats]) => {
            const amountStr = curNum(stats.amount);
            const glowStyle = stats.amount > 0
                ? 'style="color: var(--accent-orange); text-shadow: 0 0 10px rgba(245, 158, 11, 0.5);"'
                : '';
            return `
                <div class="card kpi-card" data-dynamic-delivery-kpi="1">
                    <div class="kpi-icon orange">
                        <i class="ph-fill ph-motorcycle"></i>
                    </div>
                    <div class="kpi-details">
                        <p class="kpi-title">دخل ${escapeCardText(companyName)}</p>
                        <h3 class="kpi-value" ${glowStyle}>${amountStr}<span class="currency">${curSym()}</span></h3>
                        <div class="kpi-count-sub text-sm" style="color: var(--text-secondary); margin-top: -4px; margin-bottom: 4px; opacity: 0.8;">
                            <i class="ph ph-list-numbers" style="vertical-align: middle; margin-left: 4px;"></i> ${stats.count} طلبات
                        </div>
                        <p class="kpi-trend"><i class="ph ph-chart-line-up"></i> إجمالي قيمة الطلبات للفترة</p>
                    </div>
                </div>
            `;
        }).join('');
        deliveryContainer.innerHTML = cardsHtml;

        // اجعل جميع شرائح المؤشرات عناصر مباشرة في الشبكة حتى يمكن سحبها
        // وترتيبها معاً، بما فيها شرائح شركات التوصيل المضافة ديناميكياً.
        const kpiGrid = document.querySelector('.kpi-cards');
        if (kpiGrid) {
            // إزالة بطاقات شركات التوصيل السابقة من الشبكة قبل إضافة البطاقات المحدثة لمنع التكرار عند تغيير الفلتر
            kpiGrid.querySelectorAll(':scope > .kpi-card[data-dynamic-delivery-kpi="1"]').forEach(card => card.remove());
            Array.from(deliveryContainer.querySelectorAll(':scope > .kpi-card')).forEach(card => kpiGrid.appendChild(card));
            const getKpiKey = card => {
                const title = card.querySelector('.kpi-title');
                return title ? title.textContent.trim() : '';
            };
            let savedOrder = [];
            try { savedOrder = JSON.parse(localStorage.getItem('dashboard_kpi_order') || '[]'); } catch (_) {}
            if (Array.isArray(savedOrder) && savedOrder.length) {
                const cards = Array.from(kpiGrid.querySelectorAll(':scope > .kpi-card'));
                cards.sort((a, b) => {
                    const ai = savedOrder.indexOf(getKpiKey(a));
                    const bi = savedOrder.indexOf(getKpiKey(b));
                    return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
                }).forEach(card => kpiGrid.appendChild(card));
            }
            if (!kpiGrid.dataset.dragReady) {
                kpiGrid.dataset.dragReady = '1';
                let draggedCard = null;
                kpiGrid.addEventListener('dragstart', event => {
                    const card = event.target.closest('.kpi-card');
                    if (!card || card.parentElement !== kpiGrid) return;
                    draggedCard = card;
                    card.classList.add('kpi-dragging');
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', getKpiKey(card));
                });
                kpiGrid.addEventListener('dragover', event => {
                    if (!draggedCard) return;
                    const target = event.target.closest('.kpi-card');
                    if (!target || target === draggedCard || target.parentElement !== kpiGrid) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                });
                kpiGrid.addEventListener('drop', event => {
                    const target = event.target.closest('.kpi-card');
                    if (!draggedCard || !target || target === draggedCard || target.parentElement !== kpiGrid) return;
                    event.preventDefault();
                    const rect = target.getBoundingClientRect();
                    // اتجاه الصفحة RTL: النصف الأيسر يعني وضع الشريحة بعد الهدف.
                    kpiGrid.insertBefore(draggedCard, event.clientX < rect.left + rect.width / 2 ? target.nextSibling : target);
                    const order = Array.from(kpiGrid.querySelectorAll(':scope > .kpi-card')).map(getKpiKey);
                    try { localStorage.setItem('dashboard_kpi_order', JSON.stringify(order)); } catch (_) {}
                });
                kpiGrid.addEventListener('dragend', () => {
                    if (draggedCard) draggedCard.classList.remove('kpi-dragging');
                    draggedCard = null;
                });
            }
            kpiGrid.querySelectorAll(':scope > .kpi-card').forEach(card => {
                card.draggable = true;
                card.title = 'اسحب لتحريك الشريحة وتغيير ترتيبها';
            });
        }
    }

    // ⚡ حفظ لقطة (Snapshot) للأرقام واللوائح في LocalStorage لعرضها فوراً المرة القادمة
    try {
        const tbody = document.querySelector('.recent-orders tbody');
        const itemsContainer = document.querySelector('.items-list');
        const snap = { 
            kpis: Array.from(kpiValues).slice(0,8).map(el => el.innerHTML),
            deliveryHtml: deliveryContainer ? deliveryContainer.innerHTML : '',
            recentOrdersHtml: tbody ? tbody.innerHTML : '',
            topItemsHtml: itemsContainer ? itemsContainer.innerHTML : ''
        };
        localStorage.setItem('_dashboard_kpi_snap', JSON.stringify(snap));
    } catch(e) {}



    // --- 2. POPULATE RECENT ORDERS TABLE (Latest 5) ---
    const tbody = document.querySelector('.recent-orders tbody');
    if(tbody) {
        tbody.innerHTML = '';
        
        let recent = [...orders].reverse().slice(0, 5); // Last 5
        
        if(recent.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted)">لا توجد طلبات حديثة اليوم</td></tr>`;
        } else {
            const recentRows = recent.map((o) => {
                const oTypeClass = (o.type && o.type.includes('سفري')) ? 'takeaway' : 'dine-in';
                const oTypeNames = (o.type && o.type.includes('سفري')) ? 'سفري' : 'محلي';
                
                // Munge time
                let tStr = "منذ قليل";
                if(o.createdAt) {
                    let diffMs = Date.now() - o.createdAt;
                    let diffMins = Math.floor(diffMs / 60000);
                    if(diffMins > 60) tStr = `منذ ${Math.floor(diffMins/60)} ساعة`;
                    else if(diffMins > 0) tStr = `منذ ${diffMins} دقيقة`;
                }

                return `
                    <tr>
                        <td><strong>${o.orderId}</strong></td>
                        <td><span class="order-type ${oTypeClass}">${oTypeNames}</span></td>
                        <td>عميل عام</td>
                        <td style="color:var(--text-secondary)">${tStr}</td>
                        <td style="font-weight:bold">${curPlain(o.total)}</td>
                        <td><span class="status completed">مكتمل</span></td>
                        <td><a href="orders.html" class="action-btn" title="عرض في سجل الطلبات" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none;color:inherit;"><i class="ph ph-eye"></i></a></td>
                    </tr>
                `;
            });
            tbody.innerHTML = recentRows.join('');
        }
    }
    // --- 3. POPULATE TOP SELLING ITEMS ---
    const itemsContainer = document.querySelector('.items-list');
    if(itemsContainer) {
        // Convert map to array and sort
        const topItems = Object.keys(itemSalesMap).map(k => {
            return {
                name: k,
                qty: itemSalesMap[k].qty,
                revenue: itemSalesMap[k].revenue,
                cat: itemSalesMap[k].category,
                image: itemSalesMap[k].image
            };
        }).sort((a,b) => b.qty - a.qty).slice(0, 4); // Top 4

        itemsContainer.innerHTML = '';

        if(topItems.length === 0) {
            itemsContainer.innerHTML = `<div style="padding:30px; text-align:center; color:var(--text-muted)">لا توجد مبيعات بعد</div>`;
        } else {
            const topItemsRows = topItems.map((itm) => `
                <div class="item-row">
                    <div style="width:45px; height:45px; border-radius:8px; display:flex; align-items:center; justify-content:center; overflow:hidden; background:rgba(59, 130, 246, 0.1);">
                        <img src="${itm.image}" alt="${itm.name}" style="width:100%; height:100%; object-fit:cover;" onerror="this.src='placeholder.svg'">
                    </div>
                    <div class="item-info">
                        <h4>${itm.name}</h4>
                        <p>الصنف المفضل</p>
                    </div>
                    <div class="item-sales">
                        <span class="sales-count">${itm.qty} طلب</span>
                        <span class="sales-revenue">${curPlain(itm.revenue)}</span>
                    </div>
                </div>
                `);
            itemsContainer.innerHTML = topItemsRows.join('');
        }
    }


    // --- 4. RENDER CHART (مؤجّل على الأجهزة الضعيفة — الأرقام تظهر فوراً) ---
    function renderDashboardChart() {
        const ctxCanvas = document.getElementById('salesChart');
        if (!ctxCanvas || typeof Chart === 'undefined') return;
        const ctx = ctxCanvas.getContext('2d');
        const fakeData = [
            dailySales * 0.4, dailySales * 0.7, dailySales * 0.5,
            dailySales * 0.9, dailySales * 0.6, dailySales * 1.1, dailySales,
        ];
        const isLight = document.body.classList.contains('light-theme') || document.documentElement.getAttribute('data-theme') === 'light';
        const gridColor = isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)';
        const ticksColor = isLight ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.5)';

        if (dashboardChart) dashboardChart.destroy();
        dashboardChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'اليوم'],
                datasets: [{
                    label: 'إجمالي المبيعات (' + curSym() + ')',
                    data: fakeData,
                    borderColor: '#10b981',
                    backgroundColor: 'rgba(16, 185, 129, 0.1)',
                    borderWidth: 3,
                    tension: 0.4,
                    fill: true,
                    pointBackgroundColor: '#10b981',
                    pointBorderWidth: 2,
                    pointRadius: 4,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false, // Disabled to prevent the "reloading from scratch" feel
                plugins: { legend: { display: false } },
                scales: {
                    x: {
                        grid: { display: false, drawBorder: false },
                        ticks: { color: ticksColor, font: { family: 'Cairo' } },
                    },
                    y: {
                        grid: { color: gridColor },
                        ticks: { color: ticksColor, font: { family: 'Cairo' } },
                    },
                },
            },
        });
    }

    // Listener for dynamic theme changes — lightweight, only update colors
    window.addEventListener('themeChanged', () => {
        if (dashboardChart) {
            const isL = document.body.classList.contains('light-theme') || document.documentElement.getAttribute('data-theme') === 'light';
            const gridColor = isL ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)';
            const ticksColor = isL ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.5)';
            dashboardChart.options.scales.x.ticks.color = ticksColor;
            dashboardChart.options.scales.y.ticks.color = ticksColor;
            dashboardChart.options.scales.y.grid.color = gridColor;
            dashboardChart.update('none'); // instant, no animation
        }
    });
    if (window.MC_PERF && typeof window.MC_PERF.runWhenIdle === 'function') {
        window.MC_PERF.runWhenIdle(renderDashboardChart, 150);
    } else {
        renderDashboardChart();
    }
    } // End of loadDashboardData

    // Bind Time Filters
    const timeFilters = document.querySelectorAll('.time-filters .filter-btn');
    timeFilters.forEach(btn => {
        btn.addEventListener('click', (e) => {
            timeFilters.forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            
            // map text to period if data-period not set
            let p = e.target.dataset.period;
            if(!p) {
                let txt = e.target.innerText;
                if(txt.includes('اليوم')) p = 'today';
                else if(txt.includes('الأمس')) p = 'yesterday';
                else if(txt.includes('7 أيام')) p = 'week';
                else if(txt.includes('شهر')) p = 'month';
            }
            currentDashboardPeriod = p || 'today';
            loadDashboardData(currentDashboardPeriod).catch((err) => {
                console.error('Dashboard reload failed:', err);
                alert('حدث خطأ أثناء تحديث بيانات اللوحة.');
            });
        });
    });

    // Initial Load
    const activeBtn = document.querySelector('.time-filters .filter-btn.active');
    let initPeriod = 'today';
    if(activeBtn) {
        initPeriod = activeBtn.dataset.period || (activeBtn.innerText.includes('اليوم') ? 'today' : (activeBtn.innerText.includes('الأمس') ? 'yesterday' : 'week'));
    }
    currentDashboardPeriod = initPeriod;
    try {
        await loadDashboardData(initPeriod);
    } catch (err) {
        console.error('Initial dashboard load failed:', err);
    }

    if (typeof window.registerPosDatabaseRefresh === 'function') {
        window.registerPosDatabaseRefresh(() =>
            loadDashboardData(currentDashboardPeriod).catch((err) => {
                console.error('Dashboard refresh failed:', err);
            }),
        );
    }

    // --- 5. SHIFT REPORT MODAL LOGIC ---
    window.__floatModalMode = 'set';

    function setupFloatModalUi(mode) {
        const titleEl = document.getElementById('floatModalTitle');
        const labelEl = document.getElementById('floatModalLabel');
        const saveEl = document.getElementById('floatModalSaveBtn');
        if (mode === 'add') {
            if (titleEl) titleEl.innerHTML = '<i class="ph ph-plus-circle"></i> إضافة رصيد إضافي للدرج';
            if (labelEl) labelEl.textContent = 'أدخل المبلغ الإضافي الذي تريد إضافته للدرج:';
            if (saveEl) saveEl.textContent = 'إضافة الرصيد';
            return;
        }
        if (titleEl) titleEl.innerHTML = '<i class="ph ph-money"></i> رصيد مبدئي للدرج';
        if (labelEl) labelEl.textContent = 'أدخل العهدة المبدئية للدرج:';
        if (saveEl) saveEl.textContent = 'حفظ الرصيد';
    }

    window.openShiftFloatModal = function() {
        window.__floatModalMode = 'set';
        const currentFloat = localStorage.getItem('shift_cash_float') || 0;
        const modal = document.getElementById('floatModal');
        const input = document.getElementById('floatInput');
        if(modal && input) {
            setupFloatModalUi('set');
            input.value = Number(currentFloat) > 0 ? currentFloat : '';
            window.openModalLayer(modal, '#floatInput');
        } else {
            // fallback (if used somewhere else where HTML modal isn't injected)
            const userInput = prompt('أدخل العهدة المبدئية للدرج (الكاش الموجود في الدرج قبل بدء الوردية):', currentFloat);
            if(userInput !== null) {
                const val = parseFloat(userInput) || 0;
                localStorage.setItem('shift_cash_float', val);
                alert('تم تعيين الرصيد الافتتاحي للدرج بنجاح.');
                window.location.reload();
            }
        }
    };

    window.closeShiftFloatModal = function() {
        const modal = document.getElementById('floatModal');
        if(modal) window.closeModalLayer(modal);
    };

    window.saveShiftFloatModal = function() {
        const input = document.getElementById('floatInput');
        if(input) {
            const val = parseFloat(input.value) || 0;
            if (window.__floatModalMode === 'add') {
                if (val <= 0) {
                    alert('يرجى إدخال مبلغ إضافي صحيح أكبر من صفر.');
                    return;
                }
                const currentFloat = parseFloat(localStorage.getItem('shift_cash_float')) || 0;
                const newFloat = currentFloat + val;
                localStorage.setItem('shift_cash_float', newFloat);
                alert(`تمت إضافة ${curPlain(val)} للدرج.\nالرصيد الافتتاحي الجديد: ${curPlain(newFloat)}.`);
            } else {
                localStorage.setItem('shift_cash_float', val);
                alert('تم تعيين الرصيد الافتتاحي للدرج بنجاح.');
            }
            window.location.reload();
        }
    };

    window.addExtraDrawerFloat = function() {
        window.__floatModalMode = 'add';
        const modal = document.getElementById('floatModal');
        const input = document.getElementById('floatInput');
        if (modal && input) {
            setupFloatModalUi('add');
            input.value = '';
            window.openModalLayer(modal, '#floatInput');
            return;
        }
        const userInput = prompt('أدخل المبلغ الإضافي لإيداعه في الدرج:', '0');
        if (userInput === null) return;
        const addVal = parseFloat(userInput);
        if (!Number.isFinite(addVal) || addVal <= 0) {
            alert('يرجى إدخال مبلغ إضافي صحيح أكبر من صفر.');
            return;
        }
        const currentFloat = parseFloat(localStorage.getItem('shift_cash_float')) || 0;
        const newFloat = currentFloat + addVal;
        localStorage.setItem('shift_cash_float', newFloat);
        alert(`تمت إضافة ${curPlain(addVal)} للدرج.\nالرصيد الافتتاحي الجديد: ${curPlain(newFloat)}.`);
        window.location.reload();
    };

    window.openShiftReport = function() {
        const modal = document.getElementById('shiftReportModal');
        if(!modal) return;
        
        const now = new Date();
        document.getElementById('shift-datetime').innerText = now.toLocaleString('ar-u-nu-latn', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

        const currentUserConf = localStorage.getItem('currentUser');
        let cashierName = "المدير";
        if(currentUserConf) {
            try {
                const p = JSON.parse(currentUserConf);
                if(p.username || p.name) cashierName = p.username || p.name;
            } catch(e){}
        }
        document.getElementById('shift-cashier-name').innerText = "الموظف (إغلاق الوردية): " + cashierName;

        // ── تحميل الشعار واسم المطعم من الإعدادات ──
        const sysSet = localStorage.getItem('restaurant_settings');
        if (sysSet) {
            try {
                const s = JSON.parse(sysSet);
                const isDefaultName = !s.name || s.name === 'Mister Smart' || s.name === 'Mister Casher' || s.name === 'مطابخ ومحائذ Mister Casher';
                const displayName = isDefaultName ? 'Mister Smart' : s.name;
                const shiftNameEl = document.getElementById('shift-res-name');
                if (shiftNameEl) shiftNameEl.innerText = displayName;
                const shiftLogoEl = document.getElementById('shift-logo');
                if (shiftLogoEl && s.logo) {
                    shiftLogoEl.src = s.logo;
                } else if (shiftLogoEl) {
                    shiftLogoEl.src = '2222.png';
                }
            } catch(e){}
        } else {
            const shiftLogoEl = document.getElementById('shift-logo');
            if (shiftLogoEl) shiftLogoEl.src = '2222.png';
        }
        
        const d = window.__dashboardData || { dailySales:0, cashSales:0, networkSales:0, totalTax:0, totalReturnsAmt:0, totalExp:0, shiftCashFloat:0, drawerBalance:0 };

        document.getElementById('shift-float-cash').innerText = curPlain(d.shiftCashFloat);
        document.getElementById('shift-cash').innerText = curPlain(d.cashSales);
        document.getElementById('shift-network').innerText = curPlain(d.networkSales);
        // Update delivery breakdown container dynamically
        const shiftDeliveryContainer = document.getElementById('shift-delivery-breakdown-container');
        if (shiftDeliveryContainer) {
            shiftDeliveryContainer.innerHTML = '';
            if (d.shiftDeliveryBreakdown && Object.keys(d.shiftDeliveryBreakdown).length > 0) {
                for (const [comp, amt] of Object.entries(d.shiftDeliveryBreakdown)) {
                    shiftDeliveryContainer.insertAdjacentHTML('beforeend', `
                    <div class="receipt-row">
                        <span>إجمالي ${comp}:</span>
                        <span style="color:#ff6b00;">${curPlain(amt)}</span>
                    </div>`);
                }
            } else {
                shiftDeliveryContainer.insertAdjacentHTML('beforeend', `
                <div class="receipt-row">
                    <span>إجمالي التوصيل:</span>
                    <span style="color:#ff6b00;">${curPlain(d.shiftHungerStationUnpaid || 0)}</span>
                </div>`);
            }
        } else if (document.getElementById('shift-hungerstation')) {
            document.getElementById('shift-hungerstation').innerText = curPlain(d.shiftHungerStationUnpaid || 0);
        }
        document.getElementById('shift-total-income').innerText = curPlain(d.cashSales + d.networkSales);
        
        document.getElementById('shift-tax').innerText = curPlain(d.totalTax);
        document.getElementById('shift-returns').innerText = curPlain(d.totalReturnsAmt);
        const shiftReportExpenses = (d.shiftTotalExp != null || d.shiftNetworkExp != null)
            ? ((Number(d.shiftTotalExp) || 0) + (Number(d.shiftNetworkExp) || 0))
            : (Number(d.totalExp) || 0);
        document.getElementById('shift-expenses').innerText = curPlain(shiftReportExpenses);

        const sDrops = Number(d.shiftSafeDrops) || 0;
        const sTopUps = Number(d.shiftSafeTopUps) || 0;
        const sDropRow = document.getElementById('shift-safe-drop-row');
        const sTopRow = document.getElementById('shift-safe-topup-row');
        if (document.getElementById('shift-safe-drops')) document.getElementById('shift-safe-drops').innerText = curPlain(sDrops);
        if (document.getElementById('shift-safe-topups')) document.getElementById('shift-safe-topups').innerText = curPlain(sTopUps);
        if (sDropRow) sDropRow.style.display = sDrops > 0 ? 'flex' : 'none';
        if (sTopRow) sTopRow.style.display = sTopUps > 0 ? 'flex' : 'none';

        document.getElementById('shift-drawer').innerText = curPlain(d.drawerBalance);
        
        document.getElementById('shift-grand-total').innerText = curPlain(d.dailySales);

        window.openModalLayer(modal);
    };

    window.closeShiftReport = function() {
        const modal = document.getElementById('shiftReportModal');
        if(modal) window.closeModalLayer(modal);
    };

    let _isClosingShift = false;
    window.confirmCloseShift = async function() {
        if (_isClosingShift) return;
        const autoDropCfg =
            window.SafeCore && typeof window.SafeCore.getAutoDropSettings === 'function'
                ? window.SafeCore.getAutoDropSettings()
                : { autoDropOnShiftClose: false, autoDropOnDayClose: false, autoDropKeepFloatEnabled: false, autoDropKeepFloat: 0 };

        let shiftConfirmMsg = 'هل أنت متأكد من إغلاق الوردية وبدء وردية جديدة؟\nملاحظة: رصيد العهدة الافتتاحي للدرج سيبقى كما هو للوردية الجديدة.';
        if (autoDropCfg.autoDropOnShiftClose) {
            const liveDrawerPreview = Number(window.__dashboardData && window.__dashboardData.drawerBalance) || 0;
            const prevPlan = window.SafeCore
                ? window.SafeCore.computeAutoDropPlan(liveDrawerPreview, autoDropCfg)
                : { dropAmount: Math.max(0, liveDrawerPreview), drawerAfter: 0, keepTarget: 0 };
            if (prevPlan.dropAmount > 0) {
                if (autoDropCfg.autoDropKeepFloatEnabled && prevPlan.keepTarget > 0) {
                    shiftConfirmMsg =
                        'هل أنت متأكد من إغلاق الوردية وبدء وردية جديدة؟\n\n' +
                        'الترحيل التلقائي للخزينة مفعّل:\n' +
                        `• سيُرحَّل ${curPlain(prevPlan.dropAmount)} تلقائياً إلى الخزينة الرئيسية.\n` +
                        `• سيبقى ${curPlain(prevPlan.drawerAfter)} كعهدة ثابتة في الدرج للوردية الجديدة.`;
                } else {
                    shiftConfirmMsg =
                        'هل أنت متأكد من إغلاق الوردية وبدء وردية جديدة؟\n\n' +
                        'الترحيل التلقائي للخزينة مفعّل:\n' +
                        `• سيُرحَّل كامل رصيد الدرج (${curPlain(prevPlan.dropAmount)}) تلقائياً إلى الخزينة الرئيسية.\n` +
                        `• سيبدأ الدرج برصيد ${curPlain(0)} للوردية الجديدة.`;
                }
            } else {
                shiftConfirmMsg =
                    'هل أنت متأكد من إغلاق الوردية وبدء وردية جديدة؟\n\n' +
                    'الترحيل التلقائي للخزينة مفعّل (لا يوجد فائض متاح في الدرج فوق العهدة للترحيل حالياً).';
            }
        }

        const shiftOk = await window.mcasherConfirm(shiftConfirmMsg, 'تأكيد إغلاق الوردية');
        if (!shiftOk) return;
        _isClosingShift = true;
        try {

        // ─── حفظ وقت إغلاق الوردية في قائمة التواريخ — لإعادة بناء التقرير لاحقاً ───
        let zTimestamps = [];
        try { zTimestamps = JSON.parse(localStorage.getItem('z_report_timestamps') || '[]'); } catch(e){}
        const lastZTime = parseInt(localStorage.getItem('last_z_report_time')) || 0;
        const closeTime = Math.max(Date.now(), lastZTime + 2);

        // اجمع بيانات الكاشير والمبيعات للوردية الحالية
        const currentUserConf = localStorage.getItem('currentUser');
        let cashierName = 'موظف';
        if (currentUserConf) { try { const p = JSON.parse(currentUserConf); if (p.username || p.name) cashierName = p.username || p.name; } catch(e){} }
        
        // احصل على أحدث بيانات الوردية الحالية من قاعدة البيانات لحفظها في السجل
        if (typeof window._invalidateDbSliceCache === 'function') window._invalidateDbSliceCache();
        const db =
            typeof window.dbReadSlice === 'function'
                ? await window.dbReadSlice(['orders', 'returns', 'hrExpenses', 'expenses', 'drawerTransfers', 'shift_history'])
                : await window.dbReadArchive();
        const allOrders = db.orders || [];
        const allReturns = db.returns || [];
        const allExpenses = (db.hrExpenses || []).concat(db.expenses || []);
        const allDrawerTransfers = Array.isArray(db.drawerTransfers) ? db.drawerTransfers : [];
        
        // Filter out returned orders to avoid double counting (they're handled via returns)
        const shiftOrders = allOrders.filter(o => o.status !== 'returned' && (o.timestamp || o.createdAt || 0) >= lastZTime);
        const shiftReturns = allReturns.filter(r => (r.timestamp || 0) >= lastZTime);
        const shiftExpenses = allExpenses.filter(e => (e.timestamp || 0) >= lastZTime);
        
        // احسب ملخص الوردية للحفظ في السجل التاريخي
        let shiftCash = 0, shiftNetwork = 0, shiftTotal = 0, shiftHSUnpaid = 0, shiftDeliveryBreakdown = {};
        shiftOrders.forEach(o => {
            const pay = splitOrderAmountsGlobal(o);
            shiftCash += pay.cash;
            shiftNetwork += pay.network;
            shiftTotal += o.total || 0;
            shiftHSUnpaid += (pay.hungerStation || 0);
            if (pay.deliveryBreakdown) {
                for (const [comp, amt] of Object.entries(pay.deliveryBreakdown)) {
                    shiftDeliveryBreakdown[comp] = (shiftDeliveryBreakdown[comp] || 0) + amt;
                }
            }
        });
        // NOTE: Returns are NOT subtracted here because returned orders are already excluded from shiftOrders
        // Returns are only tracked for reporting purposes in the returns field below
        let shiftExp = 0;
        let shiftBankExp = 0;
        // Separate cash vs bank expenses — external and main safe expenses affect neither drawer nor network
        shiftExpenses.forEach(e => {
            if (isExternalExpenseMethod(e.pMethod) || isSafeExpenseMethod(e.pMethod)) return;
            const pm = String(e.pMethod || 'cash').trim();
            if (['bank', 'network', 'شبكة', 'card', 'بطاقة', 'بطاقة الصراف / مدى (شبكة)'].includes(pm.toLowerCase())) {
                shiftBankExp += Number(e.amount) || 0;
            } else {
                shiftExp += Number(e.amount) || 0;
            }
        });

        const shiftCloseSafeStats = summarizeDrawerSafeMoves(allDrawerTransfers, lastZTime, null);
        let shiftCloseSafeDrops = shiftCloseSafeStats.drawerToSafe || 0;
        const shiftCloseSafeTopUps = shiftCloseSafeStats.safeToDrawer || 0;

        const currentFloat = parseFloat(localStorage.getItem('shift_cash_float')) || 0;
        const currentNetworkFloat = parseFloat(localStorage.getItem('shift_network_float')) || 0;
        // رصيد الكاش والشبكة قبل الترحيل التلقائي للخزينة
        let shiftDrawerBalance = currentFloat + shiftCash - shiftExp - shiftCloseSafeDrops + shiftCloseSafeTopUps;
        const shiftNetworkBalance = currentNetworkFloat + shiftNetwork - shiftBankExp;

        // الترحيل التلقائي إلى الخزينة الرئيسية (فقط إذا فعّله المدير في الإعدادات)
        let autoDropRecord = null;
        if (autoDropCfg.autoDropOnShiftClose) {
            const dropPlan = window.SafeCore
                ? window.SafeCore.computeAutoDropPlan(shiftDrawerBalance, autoDropCfg)
                : { dropAmount: Math.max(0, Math.round(shiftDrawerBalance * 100) / 100), drawerAfter: 0, keepTarget: 0 };
            if (dropPlan.dropAmount > 0) {
                let safeBefore = 0;
                try {
                    const safeSlice =
                        typeof window.dbReadSlice === 'function'
                            ? await window.dbReadSlice(['orders', 'purchases', 'expenses', 'bankTransfers', 'drawerTransfers', 'returns', 'hrExpenses', 'otherIncome'])
                            : db;
                    safeBefore = window.SafeCore ? window.SafeCore.computeSafeBalance(safeSlice) : 0;
                } catch (_) { safeBefore = 0; }

                const dropTs = closeTime - 1; // يدخل ضمن الوردية المغلقة ولا يُخصم مرة ثانية من الوردية الجديدة
                const safeAfter = Math.round((safeBefore + dropPlan.dropAmount) * 100) / 100;
                autoDropRecord = {
                    id: window.SafeCore ? window.SafeCore.generateTransferId(dropTs) : 'SAFE-' + dropTs,
                    type: 'drawer_to_safe',
                    amount: dropPlan.dropAmount,
                    timestamp: dropTs,
                    date: window.SafeCore ? window.SafeCore.formatLocalYmd(dropTs) : new Date(dropTs).toISOString().slice(0, 10),
                    handedBy: cashierName,
                    receivedBy: 'الخزينة الرئيسية (ترحيل تلقائي — إغلاق وردية)',
                    drawerBefore: Math.round(shiftDrawerBalance * 100) / 100,
                    drawerAfter: dropPlan.drawerAfter,
                    safeBefore,
                    safeAfter,
                    note:
                        autoDropCfg.autoDropKeepFloatEnabled && dropPlan.keepTarget > 0
                            ? 'ترحيل تلقائي عند إغلاق الوردية مع إبقاء عهدة ' + curPlain(dropPlan.keepTarget)
                            : 'ترحيل تلقائي لكامل رصيد الدرج عند إغلاق الوردية',
                    createdBy: cashierName,
                    autoDropped: true,
                    autoDropSource: 'shift_close',
                };
                if (!Array.isArray(db.drawerTransfers)) db.drawerTransfers = [];
                db.drawerTransfers.push(autoDropRecord);
                shiftCloseSafeDrops = Math.round((shiftCloseSafeDrops + dropPlan.dropAmount) * 100) / 100;
                shiftDrawerBalance = dropPlan.drawerAfter;
            }
        }

        // حفظ سجل الوردية في قاعدة البيانات (للتاريخ والتقارير المستقبلية)
        if (!Array.isArray(db.shift_history)) db.shift_history = [];
        db.shift_history.push({
            id: 'SHIFT-' + closeTime,
            startTime: lastZTime,
            endTime: closeTime,
            cashierName: cashierName,
            openingFloat: currentFloat,
            cashSales: shiftCash,
            networkSales: shiftNetwork,
            totalSales: shiftTotal,
            expenses: shiftExp,
            safeDrops: shiftCloseSafeDrops,
            safeTopUps: shiftCloseSafeTopUps,
            autoDropAmount: autoDropRecord ? autoDropRecord.amount : 0,
            autoDropVoucherId: autoDropRecord ? autoDropRecord.id : undefined,
            returns: shiftReturns.reduce((sum, r) => sum + (r.amount || 0), 0),
            hungerStationUnpaid: shiftHSUnpaid,
            deliveryBreakdown: shiftDeliveryBreakdown,
            drawerBalance: shiftDrawerBalance,
            networkBalance: shiftNetworkBalance,
            networkExpenses: shiftBankExp,
            ordersCount: shiftOrders.length,
            closedAt: closeTime
        });

        const shiftWritePayload = { shift_history: db.shift_history };
        if (autoDropRecord) shiftWritePayload.drawerTransfers = db.drawerTransfers;
        const shiftSaved = await window.dbWrite(shiftWritePayload);
        if (!shiftSaved) {
            throw new Error('تعذر حفظ سجل إغلاق الوردية في قاعدة البيانات.');
        }

        zTimestamps.push({ startTime: lastZTime || closeTime - 3600000, endTime: closeTime, cashierName });
        localStorage.setItem('z_report_timestamps', JSON.stringify(zTimestamps));

        // Mark current time as start of new shift - carry remaining drawer balance (or 0/float after auto-drop)
        localStorage.setItem('last_z_report_time', String(closeTime));
        localStorage.setItem('shift_cash_float', String(shiftDrawerBalance));
        localStorage.setItem('shift_network_float', String(shiftNetworkBalance));
        try { localStorage.removeItem('_dashboard_kpi_snap'); } catch (e) {}

        // إرسال صورة سند الترحيل التلقائي عبر واتساب قبل إعادة تحميل الصفحة
        if (autoDropRecord && window.MisterSmartSafeVoucher && typeof window.MisterSmartSafeVoucher.notifyAdminSafeTransfer === 'function') {
            try { await window.MisterSmartSafeVoucher.notifyAdminSafeTransfer(autoDropRecord); } catch (_) {}
        }

        const safeAlertLines =
            (shiftCloseSafeDrops > 0 ? `\n- إجمالي المُرحَّل للخزينة الرئيسية: ${curPlain(shiftCloseSafeDrops)}` : '') +
            (autoDropRecord ? `\n  (شاملاً ترحيل تلقائي بسند ${autoDropRecord.id}: ${curPlain(autoDropRecord.amount)})` : '') +
            (shiftCloseSafeTopUps > 0 ? `\n- تغذية الدرج من الخزينة: ${curPlain(shiftCloseSafeTopUps)}` : '');
        const carryNote = autoDropRecord
            ? 'تم ترحيل الرصيد تلقائياً إلى الخزينة الرئيسية بنجاح.'
            : 'تم الاحتفاظ بالرصيدين للوردية الجديدة.';
        alert(`تم إغلاق الوردية بنجاح.\n\nملخص الوردية:\n- المبيعات: ${curPlain(shiftTotal)}\n- دخل الكاش: ${curPlain(shiftCash)}\n- دخل الشبكة: ${curPlain(shiftNetwork)}\n- مصروفات الكاش: ${curPlain(shiftExp)}\n- مصروفات الشبكة: ${curPlain(shiftBankExp)}${safeAlertLines}\n- رصيد الكاش المرحّل للوردية الجديدة: ${curPlain(shiftDrawerBalance)}\n- رصيد الشبكة المرحّل: ${curPlain(shiftNetworkBalance)}\n\n${carryNote}`);
        window.location.reload();
        } catch (err) {
            console.error('confirmCloseShift error:', err);
            alert('تعذر إغلاق الوردية: ' + (err && err.message ? err.message : String(err)));
        } finally {
            _isClosingShift = false;
        }
    };


    // =============================================
    // DAY CLOSE REPORT LOGIC
    // =============================================

    window.openRetroCloseModal = function() {
        const modal = document.getElementById('retroCloseModal');
        if (modal) window.openModalLayer(modal);
        // Set default date to yesterday
        const dateInput = document.getElementById('retroCloseDate');
        if (dateInput) {
            const yesterday = new Date();
            yesterday.setDate(yesterday.getDate() - 1);
            dateInput.value = yesterday.toISOString().split('T')[0];
            if (typeof dateInput.refreshModernDate === 'function') {
                dateInput.refreshModernDate();
            }
        }
    };

    window.closeRetroCloseModal = function() {
        const modal = document.getElementById('retroCloseModal');
        if (modal) window.closeModalLayer(modal);
    };

    window.submitRetroClose = async function() {
        const dateInput = document.getElementById('retroCloseDate');
        if (!dateInput || !dateInput.value) {
            alert('يرجى اختيار التاريخ أولاً');
            return;
        }
        
        const selectedDate = new Date(dateInput.value);
        // Date formatting based on noon to avoid timezone shifts
        const checkDateStr = new Date(selectedDate.getTime() + 43200000).toLocaleDateString('ar-u-nu-latn', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        
        // التحقق من قاعدة البيانات إذا كان هذا اليوم مقفل مسبقاً
        let db = typeof window.dbReadSlice === 'function' ? await window.dbReadSlice(['day_closures']) : await window.dbReadArchive();
        if (db && Array.isArray(db.day_closures)) {
            const alreadyClosed = db.day_closures.some(c => c.date === checkDateStr);
            if (alreadyClosed) {
                if (typeof window.mcasherAlert === 'function') {
                    window.mcasherAlert(`عفواً، يوم (${checkDateStr}) تم إقفاله مسبقاً.\nيمكنك مراجعة السجل من شاشة "سجلات الإقفال".`, 'تنبيه');
                } else {
                    alert('هذا اليوم مقفل مسبقاً ويوجد له سجل.');
                }
                return;
            }
        }

        // Start of selected day
        const targetTs = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate()).getTime();
        window.closeRetroCloseModal();
        // Add artificial delay before opening the report to allow modal transition
        setTimeout(() => {
            window.openDayCloseReport(targetTs, true);
        }, 100);
    };

    window.openDayCloseReport = async function(targetTs = null, isRetro = false) {
        try {
        const modal = document.getElementById('dayCloseModal');
        if (!modal) return;

        const now = targetTs ? new Date(targetTs + 43200000) : new Date(); // Use noon for stable date string
        const todayStr = now.toLocaleDateString('ar-u-nu-latn', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

        // Fill header
        const timeStr = targetTs ? '(إقفال استدراكي متأخر)' : now.toLocaleString('ar-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
        document.getElementById('day-datetime').innerText = timeStr;
        document.getElementById('day-date').innerText = todayStr;

        const currentUserConf = localStorage.getItem('currentUser');
        let managerName = 'المدير';
        if (currentUserConf) {
            try { const p = JSON.parse(currentUserConf); if (p.username || p.name) managerName = p.username || p.name; } catch(e){}
        }
        document.getElementById('day-cashier-name').innerText = 'المسؤول: ' + managerName;

        // Restore restaurant name AND logo from settings (same as shift modal)
        const sysSet = localStorage.getItem('restaurant_settings');
        if (sysSet) {
            try {
                const s = JSON.parse(sysSet);
                // اسم المطعم
                const isDefaultName = !s.name || s.name === 'Mister Smart' || s.name === 'Mister Casher' || s.name === 'مطابخ ومحائذ Mister Casher';
                const displayName = isDefaultName ? 'Mister Smart' : s.name;
                document.getElementById('day-res-name').innerText = displayName;
                // شعار المطعم
                const dayLogoEl = document.getElementById('day-logo');
                if (dayLogoEl && s.logo && s.logo !== '2222.png' && s.logo !== '1(1).png') {
                    dayLogoEl.src = s.logo;
                }
            } catch(e){}
        }

        // Get tax rate
        let taxRate = 15;
        if (sysSet) { try { const s = JSON.parse(sysSet); if (s.taxRate !== undefined) taxRate = parseFloat(s.taxRate); } catch(e){} }
        const TAX_RATE = taxRate / 100;

        // Read database:
        // - في الإقفال الاستدراكي: نجلب كل الطلبات (orders_all) لأن اليوم المطلوب قد يكون قبل آخر 500 طلب
        // - في الإقفال العادي: نكتفي بآخر 500 طلب (أسرع)
        const ordersKey = isRetro ? 'orders_all' : 'orders';
        let db =
            typeof window.dbReadSlice === 'function'
                ? await window.dbReadSlice([ordersKey, 'returns', 'hrExpenses', 'expenses', 'day_closures', 'drawerTransfers'])
                : await window.dbReadArchive();
        if (!db || typeof db !== 'object') {
            throw new Error('صيغة قاعدة البيانات غير صالحة (dbRead لم يرجع كائن).');
        }
        if (!Array.isArray(db.orders)) console.warn('[DayClose] db.orders is not an array:', db.orders);
        if (!Array.isArray(db.returns)) console.warn('[DayClose] db.returns is not an array:', db.returns);
        if (!Array.isArray(db.hrExpenses)) console.warn('[DayClose] db.hrExpenses is not an array:', db.hrExpenses);
        if (!Array.isArray(db.expenses)) console.warn('[DayClose] db.expenses is not an array:', db.expenses);
        const allOrders = Array.isArray(db?.orders) ? db.orders : [];
        const allReturns = Array.isArray(db?.returns) ? db.returns : [];
        const hrExpenses = Array.isArray(db?.hrExpenses) ? db.hrExpenses : [];
        const extraExpenses = Array.isArray(db?.expenses) ? db.expenses : [];
        const allHrExpenses = hrExpenses.concat(extraExpenses);
        const allDrawerTransfers = Array.isArray(db?.drawerTransfers) ? db.drawerTransfers : [];

        // Filter only TODAY's data (full day, ignore shift boundaries)
        const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const endOfDay = startOfDay + 86400000;

        // --- Auto-calculate float for retro closures ---
        let retroOpeningFloat = 0;
        if (isRetro && Array.isArray(db?.day_closures)) {
            // نبحث عن أرصدة أدراج سابقة لنفس اليوم أو قبله مباشرة
            const pastClosures = db.day_closures.filter(c => c.closedAt < startOfDay);
            if (pastClosures.length > 0) {
                // الأحدث أولاً
                pastClosures.sort((a, b) => b.closedAt - a.closedAt);
                const lastClosure = pastClosures[0];
                retroOpeningFloat = (lastClosure.dayDrawerTotal != null && !isNaN(lastClosure.dayDrawerTotal))
                    ? Number(lastClosure.dayDrawerTotal)
                    : 0;
            }
        }

        function isToday(ts) {
            const t = typeof ts === 'string' ? new Date(ts).getTime() : (ts || 0);
            return t >= startOfDay && t < endOfDay;
        }

        const todayOrders   = allOrders.filter(o   => isToday(o.timestamp || o.createdAt || o.dateStr || o.date));
        const todayReturns  = allReturns.filter(r  => isToday(r.timestamp || r.date));
        const todayExpenses = allHrExpenses.filter(e => isToday(e.timestamp || e.date || (e.createdAt)));
        const todayTransfers = allDrawerTransfers.filter(tr => isToday(tr.timestamp || tr.date));

        // ---- بناء قائمة الفترات الزمنية لكل وردية — من قاعدة البيانات الفعلية ----
        let zTimestamps = [];
        try { zTimestamps = JSON.parse(localStorage.getItem('z_report_timestamps') || '[]'); } catch(e){}

        const lastZTime = parseInt(localStorage.getItem('last_z_report_time')) || startOfDay;
        const shiftFloat = parseFloat(localStorage.getItem('shift_cash_float')) || 0;

        // فلترة اليوم فقط
        const todayZTimestamps = zTimestamps.filter(z => isToday(z.endTime || z.startTime));

        // بناء فترات الورديات: نبدأ من بداية اليوم
        // كل وردية = من startTime إلى endTime
        let shiftRanges = [];

        if (todayZTimestamps.length === 0) {
            // لا توجد سجلات ورديات مغلقة — اعتبر كل شيء قبل lastZTime وردية واحدة مغلقة
            const prevOrders = todayOrders.filter(o => (o.timestamp || o.createdAt || 0) < lastZTime);
            if (prevOrders.length > 0) {
                shiftRanges.push({ startTime: startOfDay, endTime: lastZTime, cashierName: 'وردية سابقة', isClosed: true });
            }
        } else {
            // بناء من z_report_timestamps — كل إدخال فيه startTime و endTime
            todayZTimestamps.forEach(z => {
                shiftRanges.push({ startTime: z.startTime || startOfDay, endTime: z.endTime, cashierName: z.cashierName || 'موظف', isClosed: true });
            });
        }

        // إضافة الوردية الحالية (مفتوحة) إذا لم تكن استدراكية
        if (!isRetro) {
            shiftRanges.push({ startTime: lastZTime, endTime: now.getTime(), cashierName: managerName, isCurrent: true });
        } else {
            shiftRanges = [{ 
                startTime: startOfDay, 
                endTime: endOfDay - 1, 
                cashierName: 'فريق العمل (إقفال استدراكي)', 
                isClosed: true, 
                isRetro: true,
                retroFloat: retroOpeningFloat  // العهدة الافتتاحية المدخلة يدوياً
            }];
        }

        // ---- احتساب بيانات كل وردية من قاعدة البيانات الفعلية ----
        // مساعد: تحويل أي قيمة (رقم أو نص) إلى timestamp رقمي لضمان المقارنة الصحيحة
        function toTs(v) {
            if (!v) return 0;
            if (typeof v === 'number') return v;
            const n = Number(v);
            if (!isNaN(n) && n > 1000000000) return n;
            return new Date(v).getTime() || 0;
        }

        const allDayShifts = shiftRanges.map(range => {
            const rOrders   = todayOrders.filter(o   => { const t = toTs(o.timestamp || o.createdAt || o.dateStr || o.date); return t >= range.startTime && t < range.endTime; });
            const rReturns  = todayReturns.filter(r  => { const t = toTs(r.timestamp || r.date); return t >= range.startTime && t < range.endTime; });
            const rExpenses = todayExpenses.filter(e => { const t = toTs(e.timestamp || e.createdAt || e.date); return t >= range.startTime && t < range.endTime; });

            let cash = 0, net = 0, tax = 0, ret = 0, exp = 0, hsUnpaid = 0;
            let sDeliveryBreakdown = {};

            // Only include non-returned orders in totals
            rOrders.forEach(o => {
                // Skip returned orders - they're tracked via returns instead
                if (o.status === 'returned') return;
                
                tax += o.total - (o.total / (1 + TAX_RATE));
                const pay = splitOrderAmountsGlobal(o);
                cash += pay.cash;
                net += pay.network;
                hsUnpaid += (pay.hungerStation || 0);
                if (pay.deliveryBreakdown) {
                    for (const [comp, amt] of Object.entries(pay.deliveryBreakdown)) {
                        sDeliveryBreakdown[comp] = (sDeliveryBreakdown[comp] || 0) + amt;
                    }
                }
            });
            
            // Returns are only tracked for reporting (not subtracted since orders are already excluded)
            rReturns.forEach(r => {
                ret += r.amount;
            });
            exp = sumCashDrawerExpenses(rExpenses);

            const rSafeStats = summarizeDrawerSafeMoves(todayTransfers, range.startTime, range.endTime);
            const rSafeDrops = rSafeStats.drawerToSafe || 0;
            const rSafeTopUps = rSafeStats.safeToDrawer || 0;

            const floatAmt = range.isCurrent ? shiftFloat : 0;
            const activeOrders = rOrders.filter(o => o.status !== 'returned');

            return {
                ...range,
                ordersCount: activeOrders.length,
                cashSales: cash,
                networkSales: net,
                totalTax: tax,
                totalReturns: ret,
                totalExpenses: exp,
                safeDrops: rSafeDrops,
                safeTopUps: rSafeTopUps,
                hungerStationUnpaid: hsUnpaid,
                deliveryBreakdown: sDeliveryBreakdown,
                // للوردية الحالية فقط: عهدة + كاش الوردية الحالية - مصروفات - المُرحّل للخزينة + تغذية من الخزينة
                drawerBalance: range.isCurrent
                    ? Math.max(0, shiftFloat + cash - exp - rSafeDrops + rSafeTopUps)
                    : range.isRetro && range.retroFloat != null
                        ? Math.max(0, range.retroFloat + cash - exp - rSafeDrops + rSafeTopUps)  // عهدة مدخلة يدوياً
                        : range.isRetro
                            ? (cash - exp - rSafeDrops + rSafeTopUps)  // عهدة غير معروفة — صافي الكاش
                            : Math.max(0, cash - exp - rSafeDrops + rSafeTopUps)  // وردية مغلقة عادية
            };
        });

        // ---- Grand Day Totals ----
        let dayTotalCash = 0, dayTotalNet = 0, dayTotalTax = 0, dayTotalRet = 0, dayTotalExp = 0, dayTotalOrders = 0, dayTotalHSUnpaid = 0, dayTotalSafeDrops = 0, dayTotalSafeTopUps = 0;
        let dayDeliveryBreakdown = {};
        allDayShifts.forEach(s => {
            dayTotalCash    += s.cashSales    || 0;
            dayTotalNet     += s.networkSales || 0;
            dayTotalTax     += s.totalTax     || 0;
            dayTotalRet     += s.totalReturns || 0;
            dayTotalExp     += s.totalExpenses|| 0;
            dayTotalSafeDrops += s.safeDrops  || 0;
            dayTotalSafeTopUps += s.safeTopUps|| 0;
            dayTotalOrders  += s.ordersCount  || 0;
            dayTotalHSUnpaid += s.hungerStationUnpaid || 0;
            if (s.deliveryBreakdown) {
                for (const [comp, amt] of Object.entries(s.deliveryBreakdown)) {
                    dayDeliveryBreakdown[comp] = (dayDeliveryBreakdown[comp] || 0) + amt;
                }
            }
        });
        const dayTotalIncome = dayTotalCash + dayTotalNet;
        const dayNetTotal    = dayTotalIncome - dayTotalRet - dayTotalExp;
        const dayAllSafeFallback = summarizeDrawerSafeMoves(todayTransfers, null, null);
        // رصيد الدرج = الوردية الحالية (عهدة + كاش الوردية − مصروفات كاش الوردية − المُرحّل للخزينة + تغذية من الخزينة)
        const dayDrawerTotal = allDayShifts.length > 0
            ? (allDayShifts[allDayShifts.length - 1].drawerBalance || 0)
            : (shiftFloat + dayTotalCash - sumCashDrawerExpenses(todayExpenses) - (dayAllSafeFallback.drawerToSafe || 0) + (dayAllSafeFallback.safeToDrawer || 0));

        // Populate summary
        document.getElementById('day-shifts-count').innerText  = allDayShifts.length + ' وردية';
        document.getElementById('day-orders-count').innerText  = dayTotalOrders + ' طلب';
        document.getElementById('day-total-cash').innerText    = curPlain(dayTotalCash);
        document.getElementById('day-total-network').innerText = curPlain(dayTotalNet);
        document.getElementById('day-total-income').innerText  = curPlain(dayTotalIncome);
        document.getElementById('day-total-tax').innerText     = curPlain(dayTotalTax);
        document.getElementById('day-total-returns').innerText = curPlain(dayTotalRet);
        document.getElementById('day-total-expenses').innerText= curPlain(dayTotalExp);
        if (document.getElementById('day-total-safe-drops')) document.getElementById('day-total-safe-drops').innerText = curPlain(dayTotalSafeDrops);
        if (document.getElementById('day-total-safe-topups')) document.getElementById('day-total-safe-topups').innerText = curPlain(dayTotalSafeTopUps);
        if (document.getElementById('day-safe-drop-row')) document.getElementById('day-safe-drop-row').style.display = dayTotalSafeDrops > 0 ? 'flex' : 'none';
        if (document.getElementById('day-safe-topup-row')) document.getElementById('day-safe-topup-row').style.display = dayTotalSafeTopUps > 0 ? 'flex' : 'none';
        document.getElementById('day-total-sales').innerText   = curPlain(dayTotalIncome);
        const hsUnpaidEl = document.getElementById('day-total-hs-unpaid');
        if (hsUnpaidEl) hsUnpaidEl.innerText = curPlain(dayTotalHSUnpaid);
        // Update delivery breakdown container
        const dayDeliveryContainer = document.getElementById('day-delivery-breakdown-container');
        if (dayDeliveryContainer) {
            dayDeliveryContainer.innerHTML = '';
            if (dayDeliveryBreakdown && Object.keys(dayDeliveryBreakdown).length > 0) {
                for (const [comp, amt] of Object.entries(dayDeliveryBreakdown)) {
                    dayDeliveryContainer.insertAdjacentHTML('beforeend', `
                    <div class="receipt-row">
                        <span>إجمالي ${comp}:</span>
                        <span style="color:#ff6b00;">${curPlain(amt)}</span>
                    </div>`);
                }
            } else {
                dayDeliveryContainer.insertAdjacentHTML('beforeend', `
                <div class="receipt-row">
                    <span>إجمالي التوصيل:</span>
                    <span style="color:#ff6b00;">${curPlain(dayTotalHSUnpaid)}</span>
                </div>`);
            }
        }
        document.getElementById('day-total-with-hs').innerText = curPlain(dayTotalIncome + dayTotalHSUnpaid);
        document.getElementById('day-drawer-total').innerText  = curPlain(dayDrawerTotal);
        
        // Remove HS unpaid warning
        const existing = document.getElementById('day-hs-warning');
        if (existing) existing.remove();

        // ---- Render Per-Shift Breakdown ----
        const breakdownEl = document.getElementById('day-shifts-breakdown');
        breakdownEl.innerHTML = '';

        allDayShifts.forEach((s, idx) => {
            const sStart = new Date(s.startTime).toLocaleTimeString('ar-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
            const sEnd   = s.isCurrent ? 'الآن' : new Date(s.endTime).toLocaleTimeString('ar-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
            const badge  = s.isCurrent ? '<span style="color:#059669; font-size:10px;">(مفتوحة الآن)</span>' : '<span style="color:#7c3aed; font-size:10px;">(مغلقة)</span>';
            const sIncome = ((s.cashSales||0) + (s.networkSales||0)).toFixed(2);

            breakdownEl.insertAdjacentHTML('beforeend', `
                <div class="day-shift-block">
                    <div class="shift-block-header">
                        <span>الوردية ${idx + 1} — ${s.cashierName || 'موظف'} ${badge}</span>
                        <span>${sStart} ← ${sEnd}</span>
                    </div>
                    <div class="receipt-row"><span>عدد الطلبات:</span><span>${s.ordersCount || 0} طلب</span></div>
                    <div class="receipt-row"><span>مبيعات كاش:</span><span>${curPlain(s.cashSales||0)}</span></div>
                    <div class="receipt-row"><span>مبيعات شبكة:</span><span>${curPlain(s.networkSales||0)}</span></div>
                    ${(function(){
                        let sDeliveryHtml = '';
                        if (s.deliveryBreakdown && Object.keys(s.deliveryBreakdown).length > 0) {
                            for (const [comp, amt] of Object.entries(s.deliveryBreakdown)) {
                                sDeliveryHtml += `<div class="receipt-row"><span>توصيل ${comp}:</span><span style="color:#ff6b00;">${curPlain(amt)}</span></div>`;
                            }
                        } else if (s.hungerStationUnpaid > 0) {
                            sDeliveryHtml = `<div class="receipt-row"><span>توصيل غير مدفوع:</span><span style="color:#ff6b00;">${curPlain(s.hungerStationUnpaid||0)}</span></div>`;
                        }
                        return sDeliveryHtml;
                    })()}
                    <div class="receipt-row"><span>إجمالي الدخل:</span><span style="font-weight:800;">${curPlain(parseFloat(sIncome)||0)}</span></div>
                    <div class="receipt-row"><span>المرتجعات:</span><span style="color:#c00;">${curPlain(s.totalReturns||0)}</span></div>
                    <div class="receipt-row"><span>المصروفات:</span><span style="color:#c00;">${curPlain(s.totalExpenses||0)}</span></div>
                    ${(s.safeDrops > 0) ? `<div class="receipt-row"><span>المُرحَّل للخزينة:</span><span style="color:#059669; font-weight:700;">${curPlain(s.safeDrops)}</span></div>` : ''}
                    ${(s.safeTopUps > 0) ? `<div class="receipt-row"><span>تغذية من الخزينة:</span><span style="color:#2563eb; font-weight:700;">${curPlain(s.safeTopUps)}</span></div>` : ''}
                    <div class="receipt-row"><span>رصيد الدرج:</span><span style="font-weight:800; color:#047857;">${curPlain(s.drawerBalance||0)}</span></div>
                </div>
            `);
        });

        // Store snapshot for confirmCloseDay and PDF export
        window.__dayCloseSnapshot = { allDayShifts, dayTotalCash, dayTotalNet, dayTotalTax, dayTotalRet, dayTotalExp, dayTotalSafeDrops, dayTotalSafeTopUps, dayTotalIncome, dayNetTotal, dayDrawerTotal, dayTotalOrders, dayDate: todayStr, closedAt: now.getTime(), dayTotalHSUnpaid, dayDeliveryBreakdown, shiftCashFloat: shiftFloat, isRetro, managerName, timeStr };

        window.openModalLayer(modal);
        } catch (error) {
            const errMsg = (error && error.message) ? error.message : String(error);
            console.error('openDayCloseReport error:', error);
            alert(`تعذر فتح تقرير إقفال اليوم.\nالسبب: ${errMsg}`);
        }
    };

    window.closeDayCloseReport = function() {
        const modal = document.getElementById('dayCloseModal');
        if (modal) window.closeModalLayer(modal);
    };

    window.exportDayClosePDF = async function() {
        const snap = window.__dayCloseSnapshot;
        if (!snap || !snap.dayDate) {
            if (typeof window.mcasherAlert === 'function') {
                await window.mcasherAlert('افتح تقرير إقفال اليوم أولاً ثم اضغط على تصدير PDF.', 'تنبيه');
            } else {
                alert('افتح تقرير إقفال اليوم أولاً ثم أعد المحاولة.');
            }
            return;
        }
        if (!window.MisterSmartDayClosePDF || typeof window.MisterSmartDayClosePDF.exportSingleDayClosurePDF !== 'function') {
            alert('وحدة تصدير PDF غير محمّلة. يرجى إعادة تحميل الصفحة.');
            return;
        }

        const pdfBtn = document.getElementById('btn-export-day-close-pdf');
        if (pdfBtn) pdfBtn.disabled = true;

        try {
            await window.MisterSmartDayClosePDF.exportSingleDayClosurePDF({
                id: snap.isRetro ? 'إقفال استدراكي' : 'معاينة الإقفال',
                dayDate: snap.dayDate,
                closedAt: snap.closedAt,
                timeStr: snap.timeStr,
                managerName: snap.managerName || 'المدير',
                shifts: snap.allDayShifts || [],
                shiftsCount: Array.isArray(snap.allDayShifts) ? snap.allDayShifts.length : 0,
                ordersCount: snap.dayTotalOrders || 0,
                totalCash: snap.dayTotalCash || 0,
                totalNetwork: snap.dayTotalNet || 0,
                totalIncome: snap.dayTotalIncome || 0,
                totalTax: snap.dayTotalTax || 0,
                totalReturns: snap.dayTotalRet || 0,
                totalExpenses: snap.dayTotalExp || 0,
                totalSafeDrops: snap.dayTotalSafeDrops || 0,
                totalSafeTopUps: snap.dayTotalSafeTopUps || 0,
                totalDelivery: snap.dayTotalHSUnpaid || 0,
                deliveryBreakdown: snap.dayDeliveryBreakdown || {},
                drawerTotal: snap.dayDrawerTotal || 0,
                isRetro: snap.isRetro === true,
                isHistorical: false,
            });
        } catch (err) {
            console.error('exportDayClosePDF error:', err);
            alert('تعذر تصدير التقرير كـ PDF: ' + (err && err.message ? err.message : String(err)));
        } finally {
            if (pdfBtn) pdfBtn.disabled = false;
        }
    };

    window.confirmCloseDay = async function() {
        const snap = window.__dayCloseSnapshot || {};
        const isRetro = snap.isRetro === true;
        const autoDropCfg =
            window.SafeCore && typeof window.SafeCore.getAutoDropSettings === 'function'
                ? window.SafeCore.getAutoDropSettings()
                : { autoDropOnShiftClose: false, autoDropOnDayClose: false, autoDropKeepFloatEnabled: false, autoDropKeepFloat: 0 };

        const rawDrawerBeforeDayClose = (snap.dayDrawerTotal != null && !isNaN(snap.dayDrawerTotal))
            ? Number(snap.dayDrawerTotal)
            : (() => {
                const shifts = snap.allDayShifts || [];
                if (shifts.length) return Number(shifts[shifts.length - 1].drawerBalance) || 0;
                return parseFloat(localStorage.getItem('shift_cash_float')) || 0;
            })();

        let confirmMsg;
        if (isRetro) {
            confirmMsg = 'هل أنت متأكد من أداء "إقفال استدراكي" لهذا اليوم السابق؟\nسيتم حفظ السجل ولن يؤثر على عهدة اليوم الحالي.';
        } else if (autoDropCfg.autoDropOnDayClose) {
            const previewDayPlan = window.SafeCore
                ? window.SafeCore.computeAutoDropPlan(rawDrawerBeforeDayClose, autoDropCfg)
                : { dropAmount: Math.max(0, rawDrawerBeforeDayClose), drawerAfter: 0, keepTarget: 0 };
            if (previewDayPlan.dropAmount > 0) {
                if (autoDropCfg.autoDropKeepFloatEnabled && previewDayPlan.keepTarget > 0) {
                    confirmMsg =
                        'هل أنت متأكد من إقفال اليوم بالكامل؟\nسيتم حفظ السجل، طباعة التقرير، والانتقال لليوم الجديد.\n\n' +
                        'الترحيل التلقائي للخزينة مفعّل:\n' +
                        `• سيُرحَّل ${curPlain(previewDayPlan.dropAmount)} تلقائياً إلى الخزينة الرئيسية.\n` +
                        `• سيبقى ${curPlain(previewDayPlan.drawerAfter)} كعهدة ثابتة في الدرج لليوم الجديد.`;
                } else {
                    confirmMsg =
                        'هل أنت متأكد من إقفال اليوم بالكامل؟\nسيتم حفظ السجل، طباعة التقرير، والانتقال لليوم الجديد.\n\n' +
                        'الترحيل التلقائي للخزينة مفعّل:\n' +
                        `• سيُرحَّل كامل رصيد الدرج (${curPlain(previewDayPlan.dropAmount)}) تلقائياً إلى الخزينة الرئيسية.\n` +
                        `• سيبدأ اليوم الجديد برصيد درج ${curPlain(0)}.`;
                }
            } else {
                confirmMsg =
                    'هل أنت متأكد من إقفال اليوم بالكامل؟\nسيتم حفظ السجل، طباعة التقرير، والانتقال لليوم الجديد.\n\n' +
                    'الترحيل التلقائي للخزينة مفعّل (لا يوجد فائض متبقٍ في الدرج للترحيل حالياً).';
            }
        } else {
            confirmMsg = 'هل أنت متأكد من إقفال اليوم بالكامل؟\nسيتم حفظ السجل، طباعة التقرير، والانتقال لليوم الجديد.\nملاحظة: رصيد العهدة الافتتاحي للدرج سيبقى كما هو.';
        }
            
        const dayOk = await window.mcasherConfirm(confirmMsg, 'تأكيد إقفال اليوم');
        if (!dayOk) return;

        if (!snap || !snap.dayDate) {
            if (typeof window.mcasherAlert === 'function') {
                await window.mcasherAlert('افتح تقرير إقفال اليوم أولاً (زر «اقفال اليوم») ثم اضغط تأكيد الإقفال.', 'تنبيه');
            } else {
                alert('افتح تقرير إقفال اليوم أولاً ثم أعد المحاولة.');
            }
            return;
        }

        const confirmBtn = document.querySelector('#dayCloseModal button[onclick*="confirmCloseDay"]');
        if (confirmBtn) {
            confirmBtn.disabled = true;
            confirmBtn.style.opacity = '0.6';
        }

        try {
            const currentUserConf = localStorage.getItem('currentUser');
            let managerName = 'المدير';
            if (currentUserConf) {
                try { const p = JSON.parse(currentUserConf); if (p.username || p.name) managerName = p.username || p.name; } catch (e) {}
            }

            const lastZForDay = parseInt(localStorage.getItem('last_z_report_time')) || 0;
            const closedAt = isRetro
                ? (snap.closedAt || Date.now())
                : Math.max(snap.closedAt || Date.now(), lastZForDay + 2);
            const closureId = 'DAY-' + closedAt;
            const shiftDetails = Array.isArray(snap.allDayShifts)
                ? snap.allDayShifts.map((s) => ({ ...s }))
                : [];

            let finalTotalSafeDrops = Number(snap.dayTotalSafeDrops) || 0;
            let finalDrawerTotal = (snap.dayDrawerTotal != null && !isNaN(snap.dayDrawerTotal))
                ? Number(snap.dayDrawerTotal)
                : 0;
            let dayAutoDropRecord = null;

            // الترحيل التلقائي للخزينة الرئيسية عند إقفال اليوم العادي (غير الاستدراكي) إذا كان مفعّلاً في الإعدادات
            if (!isRetro && autoDropCfg.autoDropOnDayClose) {
                const dayDropPlan = window.SafeCore
                    ? window.SafeCore.computeAutoDropPlan(rawDrawerBeforeDayClose, autoDropCfg)
                    : { dropAmount: Math.max(0, Math.round(rawDrawerBeforeDayClose * 100) / 100), drawerAfter: 0, keepTarget: 0 };
                if (dayDropPlan.dropAmount > 0) {
                    if (typeof window._invalidateDbSliceCache === 'function') window._invalidateDbSliceCache();
                    let safeBefore = 0;
                    let existingTransfers = [];
                    try {
                        const safeSlice =
                            typeof window.dbReadSlice === 'function'
                                ? await window.dbReadSlice(['orders', 'purchases', 'expenses', 'bankTransfers', 'drawerTransfers', 'returns', 'hrExpenses', 'otherIncome'])
                                : await window.dbReadArchive();
                        existingTransfers = Array.isArray(safeSlice.drawerTransfers) ? safeSlice.drawerTransfers : [];
                        safeBefore = window.SafeCore ? window.SafeCore.computeSafeBalance(safeSlice) : 0;
                    } catch (_) {
                        safeBefore = 0;
                        existingTransfers = [];
                    }

                    const dropTs = closedAt - 1; // يدخل ضمن اليوم المقفل ولا يُخصم مرة ثانية من اليوم الجديد
                    const safeAfter = Math.round((safeBefore + dayDropPlan.dropAmount) * 100) / 100;
                    dayAutoDropRecord = {
                        id: window.SafeCore ? window.SafeCore.generateTransferId(dropTs) : 'SAFE-' + dropTs,
                        type: 'drawer_to_safe',
                        amount: dayDropPlan.dropAmount,
                        timestamp: dropTs,
                        date: window.SafeCore ? window.SafeCore.formatLocalYmd(dropTs) : new Date(dropTs).toISOString().slice(0, 10),
                        handedBy: managerName,
                        receivedBy: 'الخزينة الرئيسية (ترحيل تلقائي — إقفال يوم)',
                        drawerBefore: Math.round(rawDrawerBeforeDayClose * 100) / 100,
                        drawerAfter: dayDropPlan.drawerAfter,
                        safeBefore,
                        safeAfter,
                        note:
                            autoDropCfg.autoDropKeepFloatEnabled && dayDropPlan.keepTarget > 0
                                ? 'ترحيل تلقائي عند إقفال اليوم مع إبقاء عهدة ' + curPlain(dayDropPlan.keepTarget)
                                : 'ترحيل تلقائي لكامل رصيد الدرج عند إقفال اليوم',
                        createdBy: managerName,
                        autoDropped: true,
                        autoDropSource: 'day_close',
                    };
                    existingTransfers.push(dayAutoDropRecord);
                    const dropSaved = await window.dbWrite({ drawerTransfers: existingTransfers });
                    if (!dropSaved) {
                        throw new Error('تعذر حفظ سند الترحيل التلقائي للخزينة في قاعدة البيانات.');
                    }

                    finalTotalSafeDrops = Math.round((finalTotalSafeDrops + dayDropPlan.dropAmount) * 100) / 100;
                    finalDrawerTotal = dayDropPlan.drawerAfter;
                    if (shiftDetails.length > 0) {
                        const lastSh = shiftDetails[shiftDetails.length - 1];
                        lastSh.safeDrops = Math.round(((Number(lastSh.safeDrops) || 0) + dayDropPlan.dropAmount) * 100) / 100;
                        lastSh.drawerBalance = dayDropPlan.drawerAfter;
                    }

                    // تحديث أرقام نافذة الإقفال قبل الطباعة الحرارية لتتطابق مع الترحيل التلقائي
                    if (document.getElementById('day-total-safe-drops')) {
                        document.getElementById('day-total-safe-drops').innerText = curPlain(finalTotalSafeDrops);
                    }
                    if (document.getElementById('day-safe-drop-row')) {
                        document.getElementById('day-safe-drop-row').style.display = finalTotalSafeDrops > 0 ? 'flex' : 'none';
                    }
                    if (document.getElementById('day-drawer-total')) {
                        document.getElementById('day-drawer-total').innerText = curPlain(finalDrawerTotal);
                    }
                }
            }

            const closureRecord = {
                id: closureId,
                date: snap.dayDate,
                closedAt,
                closedBy: managerName,
                shiftsCount: shiftDetails.length,
                ordersCount: snap.dayTotalOrders || 0,
                totalCash: snap.dayTotalCash || 0,
                totalNetwork: snap.dayTotalNet || 0,
                totalIncome: snap.dayTotalIncome || 0,
                totalTax: snap.dayTotalTax || 0,
                totalReturns: snap.dayTotalRet || 0,
                totalExpenses: snap.dayTotalExp || 0,
                totalSafeDrops: finalTotalSafeDrops,
                totalSafeTopUps: snap.dayTotalSafeTopUps || 0,
                autoDropAmount: dayAutoDropRecord ? dayAutoDropRecord.amount : 0,
                autoDropVoucherId: dayAutoDropRecord ? dayAutoDropRecord.id : undefined,
                netTotal: snap.dayNetTotal || 0,
                hungerStationUnpaid: snap.dayTotalHSUnpaid || 0,
                deliveryBreakdown: snap.dayDeliveryBreakdown || {},
                drawerTotal: finalDrawerTotal
            };

            let dayHistory = [];
            try { dayHistory = JSON.parse(localStorage.getItem('day_history') || '[]'); } catch (e) {}
            dayHistory.push(closureRecord);
            localStorage.setItem('day_history', JSON.stringify(dayHistory));

            let saved = false;
            if (typeof window.dbAppendDayClosure === 'function') {
                const r = await window.dbAppendDayClosure(closureRecord, shiftDetails);
                saved = r && r.success;
            }
            if (!saved) {
                const db = typeof window.dbReadSlice === 'function' 
                    ? await window.dbReadSlice(['day_closures', 'day_closure_details']) 
                    : await window.dbReadArchive();
                const mergeClosures = typeof window.mergeDayClosureRecords === 'function'
                    ? window.mergeDayClosureRecords
                    : (dbList, hist) => (dbList || []).concat(hist || []);
                db.day_closures = mergeClosures(db.day_closures || [], dayHistory);
                const dupKey = closureRecord.id || ('DAY-' + closedAt);
                const alreadySaved = db.day_closures.some((c) => (c.id || ('DAY-' + (c.closedAt || ''))) === dupKey);
                if (!alreadySaved) db.day_closures.push(closureRecord);
                if (!db.day_closure_details || typeof db.day_closure_details !== 'object') {
                    db.day_closure_details = {};
                }
                db.day_closure_details[closureId] = { shifts: shiftDetails };
                saved = await window.dbWrite(db);
            }
            if (!saved) {
                throw new Error('تعذر حفظ سجل الإقفال في قاعدة البيانات.');
            }

            // If it is a retroactive close, DO NOT mess with the current live float or Z-report time
            if (!isRetro) {
                // حفظ رصيد الدرج الحقيقي في نهاية اليوم (أو الرصيد المتبقي بعد الترحيل التلقائي للخزينة)
                const drawerToKeep = Math.max(0, Number(finalDrawerTotal) || 0);

                localStorage.setItem('shift_cash_float', String(drawerToKeep));
                localStorage.setItem('last_z_report_time', String(closedAt));
                localStorage.setItem('z_report_timestamps', '[]');
                try {
                    localStorage.setItem('last_day_close_at', String(closedAt));
                    localStorage.setItem('last_day_close_drawer', String(drawerToKeep));
                    localStorage.removeItem('_dashboard_kpi_snap');
                } catch (e) {}
            }

            window.closeDayCloseReport();

            if (typeof window.printDayReport === 'function') {
                await window.printDayReport();
            }

            // إرسال صورة سند الترحيل التلقائي عبر واتساب قبل إعادة تحميل الصفحة
            if (dayAutoDropRecord && window.MisterSmartSafeVoucher && typeof window.MisterSmartSafeVoucher.notifyAdminSafeTransfer === 'function') {
                try { await window.MisterSmartSafeVoucher.notifyAdminSafeTransfer(dayAutoDropRecord); } catch (_) {}
            }

            const dayDropSummaryLine = dayAutoDropRecord
                ? `\n- ترحيل تلقائي للخزينة (${dayAutoDropRecord.id}): ${curPlain(dayAutoDropRecord.amount)}\n- رصيد الدرج لليوم الجديد: ${curPlain(finalDrawerTotal)}`
                : '';
            const dayCarryNote = dayAutoDropRecord
                ? 'تم ترحيل الرصيد تلقائياً إلى الخزينة الرئيسية بنجاح.'
                : 'سيتم الاحتفاظ بالعهدة الأصلية للوردية/اليوم الجديد.';

            const successMsg = isRetro 
                ? `تم الإقفال الاستدراكي لليوم السابق (${snap.dayDate}) بنجاح.\n\nلم يتم تغيير عهدة أو حسابات اليوم الحالي.`
                : `تم إقفال اليوم بالكامل بنجاح.\n\nملخص اليوم:\n- الطلبات: ${snap.dayTotalOrders || 0}\n- المبيعات: ${curPlain(snap.dayTotalIncome || 0)}\n- المصروفات: ${curPlain(snap.dayTotalExp || 0)}${dayDropSummaryLine}\n\n${dayCarryNote}`;
            
            if (typeof window.mcasherAlert === 'function') {
                await window.mcasherAlert(successMsg, 'تم إقفال اليوم');
            } else {
                alert(successMsg);
            }

            window.__dayCloseSnapshot = null;
            window.location.reload();
        } catch (error) {
            console.error('confirmCloseDay error:', error);
            const errMsg = (error && error.message) ? error.message : String(error);
            if (typeof window.mcasherAlert === 'function') {
                await window.mcasherAlert('تعذر إقفال اليوم: ' + errMsg, 'خطأ');
            } else {
                alert('تعذر إقفال اليوم: ' + errMsg);
            }
        } finally {
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.style.opacity = '';
            }
        }
    };

    window.printDayReport = async function() {
        const { ipcRenderer } = require('electron');
        
        // Get restaurant settings
        const sysSet = localStorage.getItem('restaurant_settings');
        let restName = 'Mister Smart';
        let logoBase64 = '';
        
        if (sysSet) {
            try {
                const s = JSON.parse(sysSet);
                if (s.name && s.name !== 'Mister Casher' && s.name !== 'مطابخ ومحائذ Mister Casher') restName = s.name;
                
                // Convert logo to base64
                if (s.logo && s.logo.startsWith('data:')) {
                    logoBase64 = s.logo;
                } else if (s.logo) {
                    try {
                        const logoData = await window.api.readLocalImage(s.logo);
                        if (logoData) logoBase64 = logoData;
                    } catch(e) {
                        console.error('Day report logo error:', e);
                    }
                }
            } catch(e){}
        }
        
        // If no logo, use default
        if (!logoBase64) {
            try {
                const defaultLogo = await window.api.readLocalImage('2222.png');
                if (defaultLogo) logoBase64 = defaultLogo;
            } catch(e) {}
        }

        // Get data from the modal
        const managerName = document.getElementById('day-cashier-name')?.innerText || 'المدير';
        const datetime = document.getElementById('day-datetime')?.innerText || '';
        const date = document.getElementById('day-date')?.innerText || '';
        const totalHS = document.getElementById('day-total-hs-unpaid')?.innerText || curPlain(0);
        
        // Collect all rows from day report
        const totalOrders = document.getElementById('day-orders-count')?.innerText || '0';
        const totalCash = document.getElementById('day-total-cash')?.innerText || curPlain(0);
        const totalNetwork = document.getElementById('day-total-network')?.innerText || curPlain(0);
        const totalIncome = document.getElementById('day-total-income')?.innerText || curPlain(0);
        const totalTax = document.getElementById('day-total-tax')?.innerText || curPlain(0);
        const totalReturns = document.getElementById('day-total-returns')?.innerText || curPlain(0);
        const totalExpenses = document.getElementById('day-total-expenses')?.innerText || curPlain(0);
        const dayDropRowVisible = document.getElementById('day-safe-drop-row')?.style.display !== 'none';
        const dayTopRowVisible = document.getElementById('day-safe-topup-row')?.style.display !== 'none';
        const totalSafeDropsPrint = document.getElementById('day-total-safe-drops')?.innerText || '';
        const totalSafeTopUpsPrint = document.getElementById('day-total-safe-topups')?.innerText || '';
        const totalSales = document.getElementById('day-total-sales')?.innerText || curPlain(0);
        
        // Read delivery breakdown from container
        let deliveryPrintRowsDay = '';
        const dayDeliveryContainer = document.getElementById('day-delivery-breakdown-container');
        if (dayDeliveryContainer && dayDeliveryContainer.children.length > 0) {
            for (let child of dayDeliveryContainer.children) {
                const spans = child.querySelectorAll('span');
                if (spans.length >= 2) {
                    deliveryPrintRowsDay += `<tr class="row-light"><td>${spans[0].innerText}</td><td>${spans[1].innerText}</td></tr>`;
                }
            }
        } else {
            const hsVal = document.getElementById('day-total-hs-unpaid') ? document.getElementById('day-total-hs-unpaid').innerText : '0';
            deliveryPrintRowsDay = `<tr class="row-light"><td style="color:#ff6b00;">إجمالي التوصيل</td><td style="color:#ff6b00;">${hsVal}</td></tr>`;
        }
        
        const totalWithHS = document.getElementById('day-total-with-hs')?.innerText || curPlain(0);
        const totalWithHSLabel = document.getElementById('day-total-with-delivery-label') ? document.getElementById('day-total-with-delivery-label').innerText.replace(':', '') : 'الإجمالي مع التوصيل';
        const drawerTotal = document.getElementById('day-drawer-total')?.innerText || curPlain(0);

        console.log('🖨️  Printing day closure report...');
        console.log('   Logo:', logoBase64 ? '✓ Base64 (' + logoBase64.length + ' bytes)' : '✗ No logo');
        console.log('   Restaurant:', restName);

        const dayPrintFooter = escapeHtmlPrint(getReceiptFooterLine(sysSet, restName, 'تقرير إقفال يوم'));

        // Build HTML with same standards as customer receipt (80mm)
        const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        /* === Report CSS — Arabic RTL 80mm — Modern 2024 Standards ===
           ESC/POS printable area: 72-76mm | Safe content zone: 70mm
        */
        *, *::before, *::after {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        
        @page {
            size: 80mm auto;
            margin: 0;
        }
        
        html {
            -webkit-text-size-adjust: none;
            text-size-adjust: none;
            overflow: visible;
        }

        body {
            width: 100%;
            max-width: 80mm;
            margin: 0 auto;
            padding: 0;
            background: #ffffff;
            color: #000000;
            direction: rtl;
            unicode-bidi: embed;
            font-family: 'Cairo', 'Segoe UI', 'Arial', 'Tahoma', sans-serif;
            text-align: center;
            line-height: 1.4;
            font-size: 10pt;
            -webkit-font-smoothing: antialiased;
            overflow: visible;
            word-break: break-word;
            overflow-wrap: anywhere;
        }
        
        .receipt-wrapper {
            width: 100%;
            padding-top: 3mm;
            padding-bottom: 3mm;
            padding-left: 4mm;
            padding-right: 6mm;
            margin: 0 auto;
            box-sizing: border-box;
        }
        
        .store-logo {
            width: 25mm;
            height: 25mm;
            max-width: 25mm;
            max-height: 25mm;
            object-fit: contain;
            display: block;
            margin-left: auto;
            margin-right: auto;
            margin-bottom: 2mm;
            filter: grayscale(100%);
            image-rendering: -webkit-optimize-contrast;
            image-rendering: crisp-edges;
        }
        
        .report-title {
            font-size: 13pt;
            font-weight: 900;
            margin-top: 2mm;
            margin-bottom: 1mm;
            overflow-wrap: anywhere;
            word-break: break-word;
            padding-left: 1mm;
            padding-right: 1mm;
        }
        
        .report-subtitle {
            font-size: 9.5pt;
            font-weight: 700;
            margin-top: 1mm;
            margin-bottom: 1mm;
        }
        
        .manager-info {
            font-size: 9pt;
            font-weight: 700;
            margin-top: 1.5mm;
            margin-bottom: 1.5mm;
            overflow-wrap: anywhere;
            word-break: break-word;
            padding-left: 1mm;
            padding-right: 1mm;
        }
        
        .cashier-info {
            font-size: 9pt;
            font-weight: 700;
            margin-top: 1.5mm;
            margin-bottom: 1.5mm;
            overflow-wrap: anywhere;
            word-break: break-word;
            padding-left: 1mm;
            padding-right: 1mm;
        }
        
        .datetime {
            font-size: 8pt;
            color: #555555;
            margin-top: 1mm;
            margin-bottom: 1mm;
            overflow-wrap: anywhere;
            word-break: break-word;
            padding-left: 1mm;
            padding-right: 1mm;
        }
        
        .divider {
            border-top: 1.5px dashed #000000;
            margin-top: 3mm;
            margin-bottom: 3mm;
            width: 100%;
        }
        
        .divider-thick {
            border-top: 2px solid #000000;
            margin-top: 3mm;
            margin-bottom: 3mm;
            width: 100%;
        }
        
        .report-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
            margin-top: 2mm;
            margin-bottom: 2mm;
            font-size: 9pt;
            border: 1.5px solid #000000;
            break-inside: avoid;
        }
        
        .report-table thead th {
            padding-top: 1.5mm;
            padding-bottom: 1.5mm;
            padding-left: 1.5mm;
            padding-right: 1.5mm;
            border: 1px solid #000000;
            background: #e0e0e0;
            font-weight: 800;
            font-size: 9pt;
            text-align: center;
        }
        
        .report-table tbody td {
            padding-top: 1.5mm;
            padding-bottom: 1.5mm;
            padding-left: 2mm;
            padding-right: 2mm;
            border: 1px solid #cccccc;
            vertical-align: middle;
            overflow-wrap: anywhere;
            word-break: break-word;
            break-inside: avoid;
        }
        
        /* Logical Properties للطاول: start = يمين في RTL */
        .report-table tbody td:first-child {
            width: 56%;
            text-align: start;
            font-weight: 600;
        }
        
        .report-table tbody td:last-child {
            width: 44%;
            text-align: end;
            font-weight: 700;
            font-variant-numeric: tabular-nums;
        }
        
        .report-table tbody tr.row-strong td {
            background: #f0f0f0;
            font-weight: 800;
            font-size: 9.5pt;
        }
        
        .report-table tbody tr.grand-total td {
            font-size: 11pt;
            font-weight: 900;
            background: #000000;
            color: #ffffff;
            border-color: #000000;
            padding-top: 2.5mm;
            padding-bottom: 2.5mm;
            padding-left: 2mm;
            padding-right: 2mm;
        }
        
        .footer-message {
            font-size: 9.5pt;
            font-weight: 700;
            margin-top: 3mm;
            margin-bottom: 1mm;
            text-align: center;
            padding-left: 1mm;
            padding-right: 1mm;
            overflow-wrap: anywhere;
            line-height: 1.5;
        }
        
        .powered-by {
            font-size: 7.5pt;
            color: #555555;
            margin-top: 2mm;
            text-align: center;
            padding-left: 1mm;
            padding-right: 1mm;
            overflow-wrap: anywhere;
        }
    </style>
</head>
<body>
    <div class="receipt-wrapper">
        ${logoBase64 ? `<img src="${logoBase64}" alt="Logo" class="store-logo">` : ''}
        
        <div class="report-title">${restName}</div>
        <div class="report-subtitle">تقرير إقفال اليوم الكامل (X-Report)</div>
        
        <div class="manager-info">${managerName}</div>
        <div class="datetime">${date} - ${datetime}</div>
        
        <div class="divider"></div>
        
        <table class="report-table">
            <thead>
                <tr><th colspan="2">ملخص اليوم الكامل</th></tr>
            </thead>
            <tbody>
                <tr><td>عدد الطلبات</td><td>${totalOrders}</td></tr>
                ${deliveryPrintRowsDay}
                <tr><td>إجمالي الكاش</td><td>${totalCash}</td></tr>
                <tr><td>إجمالي الشبكة</td><td>${totalNetwork}</td></tr>
                <tr class="row-strong"><td>إجمالي الدخل</td><td>${totalIncome}</td></tr>
            </tbody>
        </table>
        
        <table class="report-table">
            <thead>
                <tr><th colspan="2">الضريبة والتعديلات</th></tr>
            </thead>
            <tbody>
                <tr><td>الضريبة</td><td>${totalTax}</td></tr>
                <tr><td>المرتجعات</td><td style="color:#c00;">${totalReturns}</td></tr>
                <tr><td>المصروفات</td><td style="color:#c00;">${totalExpenses}</td></tr>
                ${dayDropRowVisible ? `<tr><td>المُرحَّل للخزينة</td><td>${totalSafeDropsPrint}</td></tr>` : ''}
                ${dayTopRowVisible ? `<tr><td>تغذية من الخزينة</td><td>${totalSafeTopUpsPrint}</td></tr>` : ''}
            </tbody>
        </table>
        
        <div class="divider-thick"></div>
        
        <table class="report-table">
            <tbody>
                <tr class="grand-total"><td>إجمالي المبيعات</td><td>${totalSales}</td></tr>
                <tr class="row-strong"><td>${totalWithHSLabel}</td><td>${totalWithHS}</td></tr>
                <tr class="row-strong"><td>رصيد الدرج</td><td>${drawerTotal}</td></tr>
            </tbody>
        </table>
        
        <div class="footer-message">
            تم إقفال اليوم بالكامل<br>
            شكراً لجهود فريق العمل!
        </div>
        <div class="powered-by">${dayPrintFooter}</div>
    </div>
</body>
</html>`;

        try {
            const cashierPrinter = localStorage.getItem('cashier_printer') || '';
            console.log('📤 Sending to printer:', cashierPrinter || 'Default');
            
            const pr = await ipcRenderer.invoke('print-to-device', { html: html, printerName: cashierPrinter });
            if (pr && pr.debug) console.log('[طباعة إقفال يوم — تشخيص]', pr.debug);
            if (!pr || !pr.success) console.warn('[طباعة إقفال يوم]', pr);
            else console.log('✅ Day report printed successfully');
        } catch(e) { 
            console.error('❌ Day Report print failed:', e); 
            alert('حدث خطأ في طباعة التقرير: ' + e.message);
        }
    };

    // ─── تحديث confirmCloseShift النسخة القديمة (legacy override — للتوافق) ───
    // النسخة الجديدة معرفة أعلى وتحفظ z_report_timestamps
    // لا نحتاج لأي override إضافي هنا

    window.printShiftReport = async function() {
        const { ipcRenderer } = require('electron');
        
        // Get restaurant settings
        const sysSet = localStorage.getItem('restaurant_settings');
        let restName = 'Mister Smart';
        let logoBase64 = '';
        
        if (sysSet) {
            try {
                const s = JSON.parse(sysSet);
                if (s.name && s.name !== 'Mister Casher' && s.name !== 'مطابخ ومحائذ Mister Casher') restName = s.name;
                
                // Convert logo to base64
                if (s.logo && s.logo.startsWith('data:')) {
                    logoBase64 = s.logo;
                } else if (s.logo) {
                    try {
                        const logoData = await window.api.readLocalImage(s.logo);
                        if (logoData) logoBase64 = logoData;
                    } catch(e) {
                        console.error('Shift report logo error:', e);
                    }
                }
            } catch(e){}
        }
        
        // If no logo, use default
        if (!logoBase64) {
            try {
                const defaultLogo = await window.api.readLocalImage('2222.png');
                if (defaultLogo) logoBase64 = defaultLogo;
            } catch(e) {}
        }

        // Get data from the modal
        const cashierName = document.getElementById('shift-cashier-name').innerText;
        const datetime = document.getElementById('shift-datetime').innerText;
        const floatCash = document.getElementById('shift-float-cash').innerText;
        const cashSales = document.getElementById('shift-cash').innerText;
        const networkSales = document.getElementById('shift-network').innerText;
        
        // Read delivery breakdown from container
        let deliveryPrintRows = '';
        const shiftDeliveryContainer = document.getElementById('shift-delivery-breakdown-container');
        if (shiftDeliveryContainer && shiftDeliveryContainer.children.length > 0) {
            for (let child of shiftDeliveryContainer.children) {
                const spans = child.querySelectorAll('span');
                if (spans.length >= 2) {
                    deliveryPrintRows += `<tr class="row-light"><td>${spans[0].innerText}</td><td>${spans[1].innerText}</td></tr>`;
                }
            }
        } else {
            const hsVal = document.getElementById('shift-hungerstation') ? document.getElementById('shift-hungerstation').innerText : '0';
            deliveryPrintRows = `<tr><td style="color:#ff6b00;">إجمالي التوصيل</td><td style="color:#ff6b00;">${hsVal}</td></tr>`;
        }
        
        const totalIncome = document.getElementById('shift-total-income')?.innerText || curPlain(0);
        const tax = document.getElementById('shift-tax')?.innerText || curPlain(0);
        const returns = document.getElementById('shift-returns')?.innerText || curPlain(0);
        const expenses = document.getElementById('shift-expenses')?.innerText || curPlain(0);
        const shiftDropVisible = document.getElementById('shift-safe-drop-row')?.style.display !== 'none';
        const shiftTopVisible = document.getElementById('shift-safe-topup-row')?.style.display !== 'none';
        const shiftDropsTxt = document.getElementById('shift-safe-drops')?.innerText || '';
        const shiftTopUpsTxt = document.getElementById('shift-safe-topups')?.innerText || '';
        const drawer = document.getElementById('shift-drawer')?.innerText || curPlain(0);
        const grandTotal = document.getElementById('shift-grand-total')?.innerText || curPlain(0);

        console.log('🖨️  Printing shift closure report...');
        console.log('   Logo:', logoBase64 ? '✓ Base64 (' + logoBase64.length + ' bytes)' : '✗ No logo');
        console.log('   Restaurant:', restName);

        const shiftPrintFooter = escapeHtmlPrint(getReceiptFooterLine(sysSet, restName, 'تقرير وردية'));

        // Build HTML with same standards as customer receipt (80mm)
        const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        /* === Shift Report CSS — Arabic RTL 80mm — Modern 2024 Standards ===
           ESC/POS printable area: 72-76mm | Safe content zone: 70mm
        */
        *, *::before, *::after {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        
        @page {
            size: 80mm auto;
            margin: 0;
        }
        
        html {
            -webkit-text-size-adjust: none;
            text-size-adjust: none;
            overflow: visible;
        }

        body {
            width: 100%;
            max-width: 80mm;
            margin: 0 auto;
            padding: 0;
            background: #ffffff;
            color: #000000;
            direction: rtl;
            unicode-bidi: embed;
            font-family: 'Cairo', 'Segoe UI', 'Arial', 'Tahoma', sans-serif;
            text-align: center;
            line-height: 1.4;
            font-size: 10pt;
            -webkit-font-smoothing: antialiased;
            overflow: visible;
            word-break: break-word;
            overflow-wrap: anywhere;
        }
        
        .receipt-wrapper {
            width: 100%;
            padding-top: 3mm;
            padding-bottom: 3mm;
            padding-left: 4mm;
            padding-right: 6mm;
            margin: 0 auto;
            box-sizing: border-box;
        }
        
        .store-logo {
            width: 29mm;
            height: 29mm;
            max-width: 29mm;
            max-height: 29mm;
            object-fit: contain;
            display: block;
            margin-left: auto;
            margin-right: auto;
            margin-bottom: 2mm;
            filter: grayscale(100%);
            image-rendering: -webkit-optimize-contrast;
            image-rendering: crisp-edges;
        }
        
        .report-title {
            font-size: 13pt;
            font-weight: 900;
            margin-top: 2mm;
            margin-bottom: 1mm;
            overflow-wrap: anywhere;
            word-break: break-word;
            padding-left: 1mm;
            padding-right: 1mm;
        }
        
        .report-subtitle {
            font-size: 9.5pt;
            font-weight: 700;
            margin-top: 1mm;
            margin-bottom: 1mm;
        }
        
        .cashier-info {
            font-size: 9pt;
            font-weight: 700;
            margin-top: 1.5mm;
            margin-bottom: 1.5mm;
            overflow-wrap: anywhere;
            word-break: break-word;
            padding-left: 1mm;
            padding-right: 1mm;
        }
        
        .datetime {
            font-size: 8pt;
            color: #555555;
            margin-top: 1mm;
            margin-bottom: 1mm;
            overflow-wrap: anywhere;
            word-break: break-word;
            padding-left: 1mm;
            padding-right: 1mm;
        }
        
        .divider {
            border-top: 1.5px dashed #000000;
            margin-top: 3mm;
            margin-bottom: 3mm;
            width: 100%;
        }
        
        .divider-thick {
            border-top: 2px solid #000000;
            margin-top: 3mm;
            margin-bottom: 3mm;
            width: 100%;
        }
        
        .report-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
            margin-top: 2mm;
            margin-bottom: 2mm;
            font-size: 9pt;
            border: 1.5px solid #000000;
            break-inside: avoid;
        }
        
        .report-table thead th {
            padding-top: 1.5mm;
            padding-bottom: 1.5mm;
            padding-left: 1.5mm;
            padding-right: 1.5mm;
            border: 1px solid #000000;
            background: #e0e0e0;
            font-weight: 800;
            font-size: 9pt;
            text-align: center;
        }
        
        .report-table tbody td {
            padding-top: 1.5mm;
            padding-bottom: 1.5mm;
            padding-left: 2mm;
            padding-right: 2mm;
            border: 1px solid #cccccc;
            vertical-align: middle;
            overflow-wrap: anywhere;
            word-break: break-word;
            break-inside: avoid;
        }
        
        .report-table tbody td:first-child {
            width: 56%;
            text-align: start;
            font-weight: 600;
        }
        
        .report-table tbody td:last-child {
            width: 44%;
            text-align: end;
            font-weight: 700;
            font-variant-numeric: tabular-nums;
        }
        
        .report-table tbody tr.row-strong td {
            background: #f0f0f0;
            font-weight: 800;
            font-size: 9.5pt;
        }
        
        .report-table tbody tr.grand-total td {
            font-size: 11pt;
            font-weight: 900;
            background: #000000;
            color: #ffffff;
            border-color: #000000;
            padding-top: 2.5mm;
            padding-bottom: 2.5mm;
            padding-left: 2mm;
            padding-right: 2mm;
        }
        
        .footer-message {
            font-size: 9.5pt;
            font-weight: 700;
            margin-top: 3mm;
            margin-bottom: 1mm;
            text-align: center;
            padding-left: 1mm;
            padding-right: 1mm;
            overflow-wrap: anywhere;
            line-height: 1.5;
        }
        
        .powered-by {
            font-size: 7.5pt;
            color: #555555;
            margin-top: 2mm;
            text-align: center;
            padding-left: 1mm;
            padding-right: 1mm;
            overflow-wrap: anywhere;
        }
    </style>
</head>
<body>
    <div class="receipt-wrapper">
        ${logoBase64 ? `<img src="${logoBase64}" alt="Logo" class="store-logo">` : ''}
        
        <div class="report-title">${restName}</div>
        <div class="report-subtitle">تقرير إغلاق الوردية (Z-Report)</div>
        
        <div class="cashier-info">${cashierName}</div>
        <div class="datetime">${datetime}</div>
        
        <div class="divider"></div>
        
        <table class="report-table">
            <thead>
                <tr><th colspan="2">مبيعات الوردية</th></tr>
            </thead>
            <tbody>
                <tr><td>الرصيد الافتتاحي</td><td>${floatCash}</td></tr>
                <tr><td>إجمالي الكاش</td><td>${cashSales}</td></tr>
                <tr><td>إجمالي الشبكة</td><td>${networkSales}</td></tr>
${deliveryPrintRows}
                <tr class="row-strong"><td>إجمالي الدخل</td><td>${totalIncome}</td></tr>
            </tbody>
        </table>
        
        <table class="report-table">
            <thead>
                <tr><th colspan="2">الضريبة</th></tr>
            </thead>
            <tbody>
                <tr><td>الضريبة</td><td>${tax}</td></tr>
            </tbody>
        </table>
        
        <table class="report-table">
            <thead>
                <tr><th colspan="2">التعديلات والدرج</th></tr>
            </thead>
            <tbody>
                <tr><td>المرتجعات</td><td style="color:#c00;">${returns}</td></tr>
                <tr><td>المصروفات</td><td style="color:#c00;">${expenses}</td></tr>
                ${shiftDropVisible ? `<tr><td>المُرحَّل للخزينة</td><td>${shiftDropsTxt}</td></tr>` : ''}
                ${shiftTopVisible ? `<tr><td>تغذية من الخزينة</td><td>${shiftTopUpsTxt}</td></tr>` : ''}
                <tr class="row-strong"><td>رصيد الدرج</td><td>${drawer}</td></tr>
            </tbody>
        </table>
        
        <div class="divider-thick"></div>
        
        <table class="report-table">
            <tbody>
                <tr class="grand-total"><td>إجمالي المبيعات</td><td>${grandTotal}</td></tr>
            </tbody>
        </table>
        
        <div class="footer-message">
            تم إغلاق الوردية<br>
            شكراً لجهودكم!
        </div>
        <div class="powered-by">${shiftPrintFooter}</div>
    </div>
</body>
</html>`;

        try {
            const cashierPrinter = localStorage.getItem('cashier_printer') || '';
            console.log('📤 Sending to printer:', cashierPrinter || 'Default');
            
            const pr2 = await ipcRenderer.invoke('print-to-device', { html: html, printerName: cashierPrinter });
            if (pr2 && pr2.debug) console.log('[طباعة وردية — تشخيص]', pr2.debug);
            if (!pr2 || !pr2.success) console.warn('[طباعة وردية]', pr2);
            else console.log('✅ Shift report printed successfully');
        } catch(e) { 
            console.error('❌ Z-Report print failed:', e); 
            alert('حدث خطأ في طباعة التقرير: ' + e.message);
        }
    };

    // =============================================
    // SAFE DROP MODAL (ترحيل أموال الدرج إلى الخزينة الرئيسية)
    // =============================================
    const _sdState = {
        mode: 'amount', // 'amount' | 'keep_float'
        drawerNow: 0,
        safeNow: 0,
        canViewSafe: true,
        saving: false,
        lastRecord: null,
        openedFromShift: false,
    };

    function _sdShowError(msg) {
        const el = document.getElementById('sd-error-msg');
        if (!el) return;
        if (!msg) {
            el.style.display = 'none';
            el.textContent = '';
        } else {
            el.textContent = msg;
            el.style.display = 'block';
        }
    }

    function _sdReadDenominations() {
        const map = {};
        let total = 0;
        let hasAny = false;
        document.querySelectorAll('#safeDropModal .sd-denom-in').forEach((inp) => {
            const denom = Number(inp.dataset.denom) || 0;
            const qty = Math.max(0, Math.floor(Number(inp.value) || 0));
            if (denom > 0 && qty > 0) {
                map[denom] = qty;
                total += denom * qty;
                hasAny = true;
            }
        });
        return { map: hasAny ? map : null, total };
    }

    function _sdComputeDropAmount() {
        const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
        if (_sdState.mode === 'keep_float') {
            const keepVal = Math.max(0, Number(document.getElementById('sd-keep-input')?.value) || 0);
            return Math.max(0, round2(_sdState.drawerNow - keepVal));
        }
        return Math.max(0, round2(Number(document.getElementById('sd-amount-input')?.value) || 0));
    }

    window.recalcSafeDropPreview = function () {
        const dropAmt = _sdComputeDropAmount();
        const drawerAfter = Math.round((_sdState.drawerNow - dropAmt) * 100) / 100;
        const safeAfter = Math.round((_sdState.safeNow + dropAmt) * 100) / 100;

        const elDrop = document.getElementById('sd-prev-drop');
        const elDrawerAfter = document.getElementById('sd-prev-drawer-after');
        const elSafeAfter = document.getElementById('sd-prev-safe-after');
        if (elDrop) elDrop.textContent = curPlain(dropAmt);
        if (elDrawerAfter) {
            elDrawerAfter.textContent = curPlain(drawerAfter);
            elDrawerAfter.style.color = drawerAfter < 0 ? '#ef4444' : '';
        }
        if (elSafeAfter) elSafeAfter.textContent = curPlain(safeAfter);

        _sdShowError('');
        if (dropAmt > _sdState.drawerNow + 0.009) {
            _sdShowError('المبلغ المدخل أكبر من رصيد الدرج المتاح حالياً (' + curPlain(_sdState.drawerNow) + ').');
        }
    };

    window.setSafeDropMode = function (mode) {
        _sdState.mode = mode === 'keep_float' ? 'keep_float' : 'amount';
        document.getElementById('sd-tab-amount')?.classList.toggle('active', _sdState.mode === 'amount');
        document.getElementById('sd-tab-keep')?.classList.toggle('active', _sdState.mode === 'keep_float');
        const boxAmt = document.getElementById('sd-box-amount');
        const boxKeep = document.getElementById('sd-box-keep');
        if (boxAmt) boxAmt.style.display = _sdState.mode === 'amount' ? 'block' : 'none';
        if (boxKeep) boxKeep.style.display = _sdState.mode === 'keep_float' ? 'block' : 'none';
        window.recalcSafeDropPreview();
    };

    window.fillSafeDropFraction = function (ratio) {
        window.setSafeDropMode('amount');
        const val = Math.max(0, Math.floor((_sdState.drawerNow * ratio) * 100) / 100);
        const inp = document.getElementById('sd-amount-input');
        if (inp) inp.value = val > 0 ? val.toFixed(2) : '';
        window.recalcSafeDropPreview();
    };

    window.setSafeKeepFloat = function (keepAmt) {
        window.setSafeDropMode('keep_float');
        const inp = document.getElementById('sd-keep-input');
        if (inp) inp.value = String(keepAmt);
        window.recalcSafeDropPreview();
    };

    window.toggleSafeDenomBox = function () {
        const body = document.getElementById('sd-denom-body');
        const caret = document.getElementById('sd-denom-caret');
        if (!body) return;
        const open = body.style.display === 'none';
        body.style.display = open ? 'block' : 'none';
        if (caret) caret.style.transform = open ? 'rotate(180deg)' : '';
    };

    window.recalcSafeDenom = function () {
        const { total } = _sdReadDenominations();
        const totEl = document.getElementById('sd-denom-total');
        const varEl = document.getElementById('sd-denom-variance');
        if (totEl) totEl.textContent = curPlain(total);
        if (varEl) {
            if (total <= 0) {
                varEl.style.display = 'none';
            } else {
                const diff = Math.round((total - _sdState.drawerNow) * 100) / 100;
                varEl.style.display = 'inline-block';
                if (Math.abs(diff) < 0.01) {
                    varEl.className = 'sd-variance-badge sd-variance-ok';
                    varEl.textContent = 'متطابق مع الدرج ✓';
                } else if (diff < 0) {
                    varEl.className = 'sd-variance-badge sd-variance-short';
                    varEl.textContent = 'أقل من الدرج بـ ' + curPlain(Math.abs(diff));
                } else {
                    varEl.className = 'sd-variance-badge sd-variance-over';
                    varEl.textContent = 'زيادة عن الدرج بـ ' + curPlain(diff);
                }
            }
        }
    };

    window.resetSafeDenom = function () {
        document.querySelectorAll('#safeDropModal .sd-denom-in').forEach((inp) => { inp.value = ''; });
        window.recalcSafeDenom();
    };

    window.applySafeDenomToAmount = function () {
        const { total } = _sdReadDenominations();
        if (total <= 0) {
            _sdShowError('أدخل عدد الأوراق النقدية أولاً في حاسبة الجرد.');
            return;
        }
        window.setSafeDropMode('amount');
        const inp = document.getElementById('sd-amount-input');
        if (inp) inp.value = total.toFixed(2);
        window.recalcSafeDropPreview();
    };

    window.openSafeDropModal = async function (fromShift = false) {
        if (typeof window.mcHasPerm === 'function' && !window.mcHasPerm('drawer_drop')) {
            if (typeof window.mcasherAlert === 'function') {
                await window.mcasherAlert('لا تملك صلاحية ترحيل أموال الدرج إلى الخزينة. يرجى مراجعة المدير.', 'صلاحية مطلوبة');
            } else {
                alert('لا تملك صلاحية ترحيل أموال الدرج إلى الخزينة.');
            }
            return;
        }
        const modal = document.getElementById('safeDropModal');
        if (!modal) return;

        _sdState.openedFromShift = !!fromShift;
        _sdState.lastRecord = null;
        _sdState.saving = false;
        _sdState.canViewSafe = typeof window.mcHasPerm !== 'function' || window.mcHasPerm('safe_view');

        // جلب أحدث رصيد درج وخزينة لحظياً من قاعدة البيانات
        await loadDashboardData(currentDashboardPeriod);
        _sdState.drawerNow = Math.round(((window.__dashboardData && window.__dashboardData.drawerBalance) || 0) * 100) / 100;

        try {
            const fullSlice = await window.dbReadSlice([
                'orders', 'purchases', 'expenses', 'bankTransfers', 'drawerTransfers', 'returns', 'hrExpenses', 'otherIncome'
            ]);
            _sdState.safeNow = window.SafeCore ? window.SafeCore.computeSafeBalance(fullSlice) : 0;
        } catch (_) {
            _sdState.safeNow = 0;
        }

        const drawerEl = document.getElementById('sd-drawer-now');
        const safeEl = document.getElementById('sd-safe-now');
        const safeStatWrap = document.getElementById('sd-safe-stat-wrap');
        const prevSafeWrap = document.getElementById('sd-prev-safe-wrap');
        if (drawerEl) drawerEl.textContent = curPlain(_sdState.drawerNow);
        if (safeEl) safeEl.textContent = curPlain(_sdState.safeNow);
        if (safeStatWrap) safeStatWrap.style.display = _sdState.canViewSafe ? '' : 'none';
        if (prevSafeWrap) prevSafeWrap.style.display = _sdState.canViewSafe ? '' : 'none';

        // تعبئة المسلّم والمستلم افتراضياً
        let currentName = 'الكاشير';
        try {
            const u = JSON.parse(localStorage.getItem('currentUser') || '{}');
            currentName = u.name || u.username || 'الكاشير';
        } catch (_) {}
        const handedEl = document.getElementById('sd-handed-by');
        const recvEl = document.getElementById('sd-received-by');
        const noteEl = document.getElementById('sd-note');
        const amtEl = document.getElementById('sd-amount-input');
        if (handedEl) handedEl.value = currentName;
        if (recvEl) recvEl.value = 'المدير / أمين الخزينة';
        if (noteEl) noteEl.value = '';
        if (amtEl) amtEl.value = '';
        window.resetSafeDenom();
        const denomBody = document.getElementById('sd-denom-body');
        if (denomBody) denomBody.style.display = 'none';

        // إظهار شاشة النموذج وإخفاء شاشة النجاح
        document.getElementById('safe-drop-form-view').style.display = 'block';
        document.getElementById('safe-drop-success-view').style.display = 'none';
        document.getElementById('sd-actions-form').style.display = 'flex';
        document.getElementById('sd-actions-success').style.display = 'none';
        _sdShowError('');

        window.setSafeDropMode('amount');
        window.openModalLayer(modal, '#sd-amount-input');
    };

    window.openSafeDropFromShift = function () {
        window.closeShiftReport();
        setTimeout(() => { window.openSafeDropModal(true); }, 80);
    };

    window.closeSafeDropModal = function (reopenShiftIfNeeded = false) {
        const modal = document.getElementById('safeDropModal');
        if (modal) window.closeModalLayer(modal);
        if (reopenShiftIfNeeded && _sdState.openedFromShift) {
            setTimeout(() => { window.openShiftReport(); }, 120);
        }
    };

    window.submitSafeDrop = async function () {
        if (_sdState.saving) return;
        if (typeof window.mcHasPerm === 'function' && !window.mcHasPerm('drawer_drop')) {
            _sdShowError('لا تملك صلاحية ترحيل أموال الدرج.');
            return;
        }
        const dropAmt = _sdComputeDropAmount();
        const validation = window.SafeCore
            ? window.SafeCore.validateTransferInput({
                  type: 'drawer_to_safe',
                  amount: dropAmt,
                  drawerBalance: _sdState.drawerNow,
              })
            : { ok: dropAmt > 0 && dropAmt <= _sdState.drawerNow + 0.009, error: 'يرجى التحقق من المبلغ المدخل.' };

        if (!validation.ok) {
            _sdShowError(validation.error || 'المبلغ غير صالح.');
            return;
        }

        const handedBy = (document.getElementById('sd-handed-by')?.value || '').trim() || 'الكاشير';
        const receivedBy = (document.getElementById('sd-received-by')?.value || '').trim() || 'الإدارة / الخزينة الرئيسية';
        let note = (document.getElementById('sd-note')?.value || '').trim();
        if (!note && _sdState.mode === 'keep_float') {
            const keepVal = Math.max(0, Number(document.getElementById('sd-keep-input')?.value) || 0);
            note = 'ترحيل فائض الدرج للخزينة مع إبقاء عهدة ' + curPlain(keepVal);
        }
        if (!note) note = 'توريد نقدي من درج الكاشير إلى الخزينة الرئيسية';

        const btn = document.getElementById('sd-submit-btn');
        _sdState.saving = true;
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="ph ph-spinner ph-spin"></i> جاري اعتماد الترحيل...';
        }

        try {
            const nowTs = Date.now();
            const { map: denomMap } = _sdReadDenominations();
            let createdBy = handedBy;
            try {
                const u = JSON.parse(localStorage.getItem('currentUser') || '{}');
                createdBy = u.name || u.username || handedBy;
            } catch (_) {}

            const drawerAfter = Math.round((_sdState.drawerNow - dropAmt) * 100) / 100;
            const safeAfter = Math.round((_sdState.safeNow + dropAmt) * 100) / 100;

            const record = {
                id: window.SafeCore ? window.SafeCore.generateTransferId(nowTs) : 'SAFE-' + nowTs,
                type: 'drawer_to_safe',
                amount: dropAmt,
                timestamp: nowTs,
                date: window.SafeCore ? window.SafeCore.formatLocalYmd(nowTs) : new Date(nowTs).toISOString().slice(0, 10),
                handedBy,
                receivedBy,
                drawerBefore: _sdState.drawerNow,
                drawerAfter,
                safeBefore: _sdState.safeNow,
                safeAfter,
                denominations: denomMap || undefined,
                note,
                createdBy,
            };

            const dbSlice = await window.dbReadSlice(['drawerTransfers']);
            if (!Array.isArray(dbSlice.drawerTransfers)) dbSlice.drawerTransfers = [];
            dbSlice.drawerTransfers.push(record);
            const ok = await window.dbWrite({ drawerTransfers: dbSlice.drawerTransfers });
            if (!ok) throw new Error('تعذر حفظ سند الترحيل في قاعدة البيانات.');

            _sdState.lastRecord = record;

            // إرسال إشعار واتساب اختياري للإدارة (غير معطّل)
            if (window.MisterSmartSafeVoucher && typeof window.MisterSmartSafeVoucher.notifyAdminSafeTransfer === 'function') {
                setTimeout(() => window.MisterSmartSafeVoucher.notifyAdminSafeTransfer(record), 250);
            }

            // تحديث بيانات لوحة القيادة فوراً
            await loadDashboardData(currentDashboardPeriod);

            // عرض شاشة النجاح وطباعة السند
            document.getElementById('sd-success-id').textContent = record.id;
            document.getElementById('sd-success-amt').textContent = curPlain(record.amount);
            document.getElementById('sd-success-drawer').textContent = curPlain(record.drawerAfter);
            document.getElementById('sd-success-meta').textContent = `المسلّم: ${record.handedBy}  ←  المستلم: ${record.receivedBy}`;

            document.getElementById('safe-drop-form-view').style.display = 'none';
            document.getElementById('safe-drop-success-view').style.display = 'block';
            document.getElementById('sd-actions-form').style.display = 'none';
            document.getElementById('sd-actions-success').style.display = 'flex';
        } catch (err) {
            console.error('[SafeDrop] submit error:', err);
            _sdShowError(err && err.message ? err.message : 'حدث خطأ أثناء حفظ عملية الترحيل.');
        } finally {
            _sdState.saving = false;
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="ph-fill ph-vault"></i> اعتماد الترحيل وحفظ السند';
            }
        }
    };

    window.printLastSafeVoucher = async function () {
        if (!_sdState.lastRecord || !window.MisterSmartSafeVoucher) return;
        await window.MisterSmartSafeVoucher.printSafeVoucherThermal(_sdState.lastRecord);
    };

    window.exportLastSafeVoucherPdf = async function () {
        if (!_sdState.lastRecord || !window.MisterSmartSafeVoucher) return;
        await window.MisterSmartSafeVoucher.exportSafeVoucherPDF(_sdState.lastRecord);
    };

});
