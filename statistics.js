document.addEventListener('DOMContentLoaded', async () => {
    const SC = window.StatisticsCore;
    if (!SC) {
        console.error('[Statistics] StatisticsCore is not loaded.');
        return;
    }

    const curNum = (n) => (window.MisterCasherCurrency ? MisterCasherCurrency.formatNumber(n) : Number(n || 0).toFixed(2));
    const curSym = () => (window.MisterCasherCurrency ? MisterCasherCurrency.getConfig().symbol : 'ر.س');
    const curFmt = (n) => (window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : Number(n || 0).toFixed(2) + ' ر.س');

    let currentStatsRange = 'today';
    let customFromDate = '';
    let customToDate = '';
    let currentChartType = 'line';
    let _loadSeq = 0;
    let _latestReport = null;
    let _latestSeries = null;

    let mainTrendChart = null;
    let categoryDonutChart = null;

    function getRestaurantName() {
        try {
            const s = JSON.parse(localStorage.getItem('restaurant_settings') || '{}');
            const name = String(s.name || '').trim();
            if (name && name !== 'Mister Casher' && name !== 'مطابخ ومحائذ Mister Casher') return name;
        } catch (_) {}
        return 'Mister Smart';
    }

    function getTaxRate() {
        try {
            if (window.MisterSmartPrint && typeof window.MisterSmartPrint.getEffectiveTaxPercent === 'function') {
                return window.MisterSmartPrint.getEffectiveTaxPercent();
            }
            const s = JSON.parse(localStorage.getItem('restaurant_settings') || '{}');
            const raw = s.taxRate === null || s.taxRate === undefined ? '' : String(s.taxRate).trim();
            if (raw === '') return 0;
            const n = parseFloat(raw);
            if (Number.isFinite(n) && n > 0) return n;
        } catch (_) {}
        return 0;
    }

    function canSeeAllCashiers() {
        if (window.CashierReportCore && typeof window.CashierReportCore.canViewAllCashiers === 'function') {
            return window.CashierReportCore.canViewAllCashiers();
        }
        if (typeof window.mcHasPerm === 'function') {
            return window.mcHasPerm('sales_view_all') || window.mcHasPerm('sys_admin');
        }
        return true;
    }

    function isLightTheme() {
        return document.body.classList.contains('light-theme') || document.documentElement.getAttribute('data-theme') === 'light';
    }

    // --- Chart.js Global Defaults ---
    Chart.defaults.color = isLightTheme() ? '#475569' : 'rgba(255, 255, 255, 0.55)';
    Chart.defaults.font.family = "'Cairo', sans-serif";
    Chart.defaults.font.size = 12.5;

    function renderTrendChart(series, chartType) {
        const canvas = document.getElementById('mainTrendChart');
        if (!canvas || typeof Chart === 'undefined' || !series) return;

        const isLight = isLightTheme();
        const gridColor = isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.06)';
        const tickColor = isLight ? '#475569' : 'rgba(255, 255, 255, 0.58)';
        const ctx = canvas.getContext('2d');

        const isBar = chartType === 'bar';
        let revBg = 'rgba(16, 185, 129, 0.65)';
        let expBg = 'rgba(239, 68, 68, 0.62)';
        if (!isBar) {
            const gRev = ctx.createLinearGradient(0, 0, 0, 320);
            gRev.addColorStop(0, 'rgba(16, 185, 129, 0.42)');
            gRev.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
            const gExp = ctx.createLinearGradient(0, 0, 0, 320);
            gExp.addColorStop(0, 'rgba(239, 68, 68, 0.35)');
            gExp.addColorStop(1, 'rgba(239, 68, 68, 0.0)');
            revBg = gRev;
            expBg = gExp;
        }

        if (mainTrendChart) mainTrendChart.destroy();
        mainTrendChart = new Chart(ctx, {
            type: isBar ? 'bar' : 'line',
            data: {
                labels: series.labels,
                datasets: [
                    {
                        label: `الإيرادات المحققة (${curSym()})`,
                        data: series.revenueData,
                        borderColor: '#10b981',
                        backgroundColor: revBg,
                        borderWidth: isBar ? 1.5 : 3,
                        borderRadius: isBar ? 6 : 0,
                        tension: 0.35,
                        fill: !isBar,
                        pointRadius: series.labels.length > 16 ? 2.5 : 4,
                        pointHoverRadius: 6,
                    },
                    {
                        label: `المصروفات والتكاليف (${curSym()})`,
                        data: series.expenseData,
                        borderColor: '#ef4444',
                        backgroundColor: expBg,
                        borderWidth: isBar ? 1.5 : 3,
                        borderRadius: isBar ? 6 : 0,
                        tension: 0.35,
                        fill: !isBar,
                        pointRadius: series.labels.length > 16 ? 2.5 : 4,
                        pointHoverRadius: 6,
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { position: 'top', labels: { usePointStyle: true, color: tickColor } },
                    tooltip: {
                        rtl: true,
                        callbacks: {
                            label: (item) => ` ${item.dataset.label.split(' (')[0]}: ${curFmt(item.raw)}`,
                        },
                    },
                },
                scales: {
                    y: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: tickColor } },
                    x: { grid: { display: false }, ticks: { color: tickColor } },
                },
            },
        });
    }

    function renderPaymentDonutChart(fin) {
        const canvas = document.getElementById('categoryDonutChart');
        const emptyEl = document.getElementById('donut-empty-state');
        if (!canvas || typeof Chart === 'undefined') return;

        const labels = [];
        const data = [];
        const colors = [];

        if (fin.cashSales > 0) {
            labels.push('مبيعات نقدية (كاش)');
            data.push(fin.cashSales);
            colors.push('#3b82f6');
        }
        if (fin.cardSales > 0) {
            labels.push('مبيعات شبكة');
            data.push(fin.cardSales);
            colors.push('#10b981');
        }
        const delivPalette = ['#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f43f5e'];
        let ci = 0;
        Object.entries(fin.deliveryBreakdown || {}).forEach(([comp, amt]) => {
            if (amt > 0) {
                labels.push(comp);
                data.push(amt);
                colors.push(delivPalette[ci % delivPalette.length]);
                ci++;
            }
        });

        const hasData = data.length > 0;
        if (emptyEl) emptyEl.style.display = hasData ? 'none' : 'flex';

        const tickColor = isLightTheme() ? '#334155' : 'rgba(255, 255, 255, 0.72)';
        if (categoryDonutChart) categoryDonutChart.destroy();
        categoryDonutChart = new Chart(canvas.getContext('2d'), {
            type: 'doughnut',
            data: {
                labels: hasData ? labels : ['لا توجد مبيعات'],
                datasets: [
                    {
                        data: hasData ? data : [1],
                        backgroundColor: hasData ? colors : [isLightTheme() ? '#e2e8f0' : 'rgba(148,163,184,0.14)'],
                        borderWidth: 0,
                        hoverOffset: hasData ? 10 : 0,
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                cutout: '72%',
                plugins: {
                    legend: {
                        display: hasData,
                        position: 'bottom',
                        labels: { usePointStyle: true, padding: 14, color: tickColor },
                    },
                    tooltip: {
                        enabled: hasData,
                        rtl: true,
                        callbacks: {
                            label: (item) => {
                                const total = data.reduce((s, v) => s + v, 0);
                                const pct = total > 0 ? ((item.raw / total) * 100).toFixed(1) : '0.0';
                                return ` ${item.label}: ${curFmt(item.raw)} (${pct}%)`;
                            },
                        },
                    },
                },
            },
        });
    }

    function renderBadge(elemId, badge) {
        const el = document.getElementById(elemId);
        if (!el) return;
        if (!badge || !badge.show) {
            el.style.display = 'none';
            el.innerHTML = '';
            el.title = '';
            return;
        }
        el.style.display = 'inline-flex';
        el.className = badge.className;
        el.title = badge.tooltip || '';
        el.innerHTML = `<i class="ph ${badge.icon}"></i> ${SC.escapeHtml(badge.text)}`;
    }

    function renderTopItems(topAnalytics) {
        const container = document.getElementById('stats-dynamic-top-items');
        if (!container) return;

        const items = topAnalytics.topItems || [];
        if (items.length === 0) {
            container.innerHTML = '<div style="text-align:center; padding:30px; color:var(--text-muted);">لا توجد مبيعات في هذه الفترة</div>';
            return;
        }

        const colors = [
            'linear-gradient(90deg, #3b82f6, #60a5fa)',
            'linear-gradient(90deg, #10b981, #34d399)',
            'linear-gradient(90deg, #f59e0b, #fbbf24)',
            'linear-gradient(90deg, #ec4899, #f472b6)',
            'linear-gradient(90deg, #8b5cf6, #a78bfa)',
            'linear-gradient(90deg, #ef4444, #f87171)',
            'linear-gradient(90deg, #14b8a6, #5eead4)',
        ];

        container.innerHTML = items
            .map((it, i) => {
                const star = i === 0 ? '<i class="ph-fill ph-fire" style="color:#f59e0b; margin-right:4px;"></i>' : '';
                return `
                    <div class="item-progress-row">
                        <div class="item-meta">
                            <span>${SC.escapeHtml(it.name)} ${star}</span>
                            <span>${it.qty} قطعة • ${curFmt(it.revenue)} (${it.pctOfAllQty}%)</span>
                        </div>
                        <div class="prog-bar-bg">
                            <div class="prog-bar-fill" style="width: ${it.barWidthPct}%; background: ${colors[i % colors.length]};"></div>
                        </div>
                    </div>`;
            })
            .join('');
    }

    function renderChannelsBreakdown(channels) {
        const container = document.getElementById('stats-channels-list');
        if (!container) return;

        const list = [
            { key: 'dineIn', label: 'طلبات محلي (داخل المطعم)', icon: 'ph-fork-knife', color: 'linear-gradient(90deg, #3b82f6, #60a5fa)', data: channels.dineIn },
            { key: 'takeaway', label: 'طلبات سفري (استلام)', icon: 'ph-bag', color: 'linear-gradient(90deg, #10b981, #34d399)', data: channels.takeaway },
            { key: 'delivery', label: 'طلبات التوصيل والتطبيقات', icon: 'ph-motorcycle', color: 'linear-gradient(90deg, #f59e0b, #fbbf24)', data: channels.delivery },
        ];
        const totalAmt = list.reduce((s, x) => s + (Number(x.data && x.data.amount) || 0), 0);
        const totalCnt = list.reduce((s, x) => s + (Number(x.data && x.data.count) || 0), 0);

        if (totalCnt === 0) {
            container.innerHTML = '<div style="text-align:center; padding:26px; color:var(--text-muted);">لا توجد طلبات مسجلة في هذه الفترة</div>';
            return;
        }

        container.innerHTML = list
            .map((item) => {
                const cnt = (item.data && item.data.count) || 0;
                const amt = (item.data && item.data.amount) || 0;
                const pct = totalAmt > 0 ? ((amt / totalAmt) * 100).toFixed(1) : '0.0';
                return `
                    <div class="item-progress-row">
                        <div class="item-meta">
                            <span><i class="ph-fill ${item.icon}" style="margin-left:5px; opacity:0.85;"></i>${item.label}</span>
                            <span>${cnt} طلب • ${curFmt(amt)} (${pct}%)</span>
                        </div>
                        <div class="prog-bar-bg">
                            <div class="prog-bar-fill" style="width: ${pct}%; background: ${item.color};"></div>
                        </div>
                    </div>`;
            })
            .join('');
    }

    function renderCashiersLeaderboard(cashierAnalytics, allowed) {
        const card = document.getElementById('stats-cashiers-card');
        const grid = document.getElementById('stats-insights-grid');
        const container = document.getElementById('stats-cashiers-list');
        if (!card || !container) return;

        card.style.display = allowed ? '' : 'none';
        if (grid) grid.style.gridTemplateColumns = allowed ? '' : 'minmax(0, 1fr)';
        if (!allowed) return;

        const rows = (cashierAnalytics && cashierAnalytics.rows) || [];
        if (rows.length === 0) {
            container.innerHTML = '<div style="text-align:center; padding:26px; color:var(--text-muted);">لا توجد مبيعات مسجلة للكواشير في هذه الفترة</div>';
            return;
        }

        container.innerHTML = rows
            .map(
                (c, i) => `
                    <div class="cashier-stat-row">
                        <div class="cashier-rank-wrap">
                            <div class="cashier-rank-num ${i === 0 ? 'top-1' : ''}">${i + 1}</div>
                            <div class="cashier-stat-info">
                                <h4>${SC.escapeHtml(c.name)}</h4>
                                <p>${c.ordersCount} طلب • متوسط الطلب ${curFmt(c.avgOrder)}</p>
                            </div>
                        </div>
                        <div class="cashier-stat-val">
                            <strong>${curFmt(c.revenue)}</strong>
                            <span>${c.sharePct}% من المبيعات</span>
                        </div>
                    </div>`
            )
            .join('');
    }

    function populatePrintTables(report) {
        const f = report.financials;
        const headerTitle = document.getElementById('pt-header-title');
        if (headerTitle) headerTitle.textContent = `أولاً: المؤشرات المالية الرئيسية (${report.periodLabel})`;

        const kpiBody = document.getElementById('pt-kpi-body');
        if (kpiBody) {
            kpiBody.innerHTML = `
                <tr><td>إجمالي الإيرادات الصافية</td><td>${curFmt(f.totalRevenue)}</td><td>مبيعات (${curFmt(f.netSalesRevenue)}) + إيرادات إضافية (${curFmt(f.otherIncomeTotal)})</td></tr>
                <tr><td>إجمالي المصروفات والتكاليف</td><td>${curFmt(f.totalExpenses)}</td><td>تشغيلية (${curFmt(f.opExpenses)}) + رواتب وسلف (${curFmt(f.hrExpenses)}) + مشتريات (${curFmt(f.purchasesTotal)})</td></tr>
                <tr><td>صافي الربح التشغيلي</td><td style="color:${f.netProfit < 0 ? 'red' : 'green'}; direction:ltr; text-align:right;">${curFmt(f.netProfit)}</td><td>الإيرادات الصافية ناقص إجمالي المصروفات</td></tr>
                <tr><td>هامش الربح التشغيلي</td><td style="color:${f.profitMargin < 0 ? 'red' : 'green'};">${f.profitMargin}%</td><td>نسبة الربح إلى الإيرادات</td></tr>
                ${Number(report.taxRate) > 0 ? `<tr><td>ضريبة القيمة المضافة المشمولة</td><td>${curFmt(f.taxAmount)}</td><td>مشمولة في صافي المبيعات (${report.taxRate}%)</td></tr>` : ''}
                <tr><td>عدد الطلبات المكتملة</td><td>${f.ordersCount} طلب</td><td>بعد استبعاد المرتجعات (${f.returnsCount} مرتجع)</td></tr>
                <tr><td>متوسط قيمة الطلب</td><td>${curFmt(f.avgOrderValue)}</td><td>صافي المبيعات ÷ عدد الطلبات</td></tr>
            `;
        }

        const budgetBody = document.getElementById('pt-budget-body');
        if (budgetBody) {
            const delivRows = Object.entries(f.deliveryBreakdown || {})
                .filter(([, amt]) => Number(amt) > 0)
                .map(([comp, amt]) => `<tr><td>توصيل — ${SC.escapeHtml(comp)}</td><td>${curFmt(amt)}</td></tr>`)
                .join('');
            const ch = f.channels || {};
            const channelRows = ['dineIn', 'takeaway', 'delivery']
                .filter((ck) => ch[ck])
                .map((ck) => `<tr><td>قناة البيع: ${SC.escapeHtml(ch[ck].label)} (${ch[ck].count || 0} طلب)</td><td>${curFmt(ch[ck].amount || 0)}</td></tr>`)
                .join('');
            budgetBody.innerHTML = `
                <tr><td>مبيعات نقدية (كاش)</td><td>${curFmt(f.cashSales)}</td></tr>
                <tr><td>مبيعات شبكة / بطاقة</td><td>${curFmt(f.cardSales)}</td></tr>
                ${delivRows}
                <tr><td>إيرادات إضافية</td><td>${curFmt(f.otherIncomeTotal)}</td></tr>
                <tr style="background:#f1f5f9;"><td><strong>إجمالي الإيرادات الصافية</strong></td><td><strong>${curFmt(f.totalRevenue)}</strong></td></tr>
                ${channelRows}
                <tr><td>المصروفات التشغيلية</td><td style="color:red;">-${curFmt(f.opExpenses)}</td></tr>
                <tr><td>رواتب وسلف العمال</td><td style="color:red;">-${curFmt(f.hrExpenses)}</td></tr>
                <tr><td>المشتريات والموردين</td><td style="color:red;">-${curFmt(f.purchasesTotal)}</td></tr>
                <tr><td>إجمالي المرتجعات (مؤشر مستقل)</td><td style="color:#7c3aed;">${curFmt(f.totalReturns)} (${f.returnsCount} عملية)</td></tr>
                <tr style="background:#f1f5f9;"><td><strong>صافي الربح التشغيلي</strong></td><td style="color:${f.netProfit < 0 ? 'red' : 'green'}; direction:ltr; text-align:right;"><strong>${curFmt(f.netProfit)}</strong></td></tr>
            `;
        }

        const itemsBody = document.getElementById('pt-items-body');
        const itemsTotal = document.getElementById('pt-items-total');
        const itemsRevTotal = document.getElementById('pt-items-rev-total');
        if (itemsBody) {
            const allItems = report.allItems || [];
            if (allItems.length === 0) {
                itemsBody.innerHTML = '<tr><td colspan="5" style="text-align:center;">لا توجد مبيعات في هذه الفترة</td></tr>';
                if (itemsTotal) itemsTotal.textContent = '0';
                if (itemsRevTotal) itemsRevTotal.textContent = curFmt(0);
            } else {
                itemsBody.innerHTML = allItems
                    .map(
                        (it, i) => `
                            <tr>
                                <td>${i + 1}</td>
                                <td>${SC.escapeHtml(it.name)}</td>
                                <td>${it.qty}</td>
                                <td>${curFmt(it.revenue)}</td>
                                <td>${it.pctOfAllQty}%</td>
                            </tr>`
                    )
                    .join('');
                if (itemsTotal) itemsTotal.textContent = String(report.grandTotalQty || 0);
                if (itemsRevTotal) itemsRevTotal.textContent = curFmt(report.grandTotalRevenue || 0);
            }
        }

        const cashiersSec = document.getElementById('pt-cashiers-section');
        const cashiersBody = document.getElementById('pt-cashiers-body');
        if (cashiersSec && cashiersBody) {
            if (report.showCashiers && Array.isArray(report.cashiers) && report.cashiers.length > 0) {
                cashiersSec.style.display = 'block';
                cashiersBody.innerHTML = report.cashiers
                    .map(
                        (c, i) => `
                            <tr>
                                <td>${i + 1}</td>
                                <td>${SC.escapeHtml(c.name)}</td>
                                <td>${c.ordersCount}</td>
                                <td>${curFmt(c.revenue)}</td>
                                <td>${curFmt(c.avgOrder)}</td>
                                <td>${c.sharePct}%</td>
                            </tr>`
                    )
                    .join('');
            } else {
                cashiersSec.style.display = 'none';
                cashiersBody.innerHTML = '';
            }
        }
    }

    async function fetchRealDataAndUpdateCharts(range = 'today') {
        const mySeq = ++_loadSeq;
        const db =
            typeof window.dbReadSlice === 'function'
                ? (await window.dbReadSlice(['orders_all', 'returns', 'expenses', 'hrExpenses', 'purchases', 'otherIncome', 'employees'])) || {}
                : (await window.dbReadArchive()) || {};
        if (mySeq !== _loadSeq) return;

        const nowMs = Date.now();
        const taxRate = getTaxRate();
        const bounds = SC.getRangeBounds(range, customFromDate, customToDate, nowMs);

        if (range === 'custom' && bounds.customFrom && bounds.customTo) {
            customFromDate = bounds.customFrom;
            customToDate = bounds.customTo;
            const fi = document.getElementById('stats-from-date');
            const ti = document.getElementById('stats-to-date');
            if (fi && fi.value !== bounds.customFrom) {
                fi.value = bounds.customFrom;
                if (typeof fi.refreshModernDate === 'function') fi.refreshModernDate();
            }
            if (ti && ti.value !== bounds.customTo) {
                ti.value = bounds.customTo;
                if (typeof ti.refreshModernDate === 'function') ti.refreshModernDate();
            }
        }

        const fin = SC.computePeriodFinancials(db, bounds.startMs, bounds.endMs, taxRate);
        const prevFin =
            bounds.prevStartMs != null && bounds.prevEndMs != null
                ? SC.computePeriodFinancials(db, bounds.prevStartMs, bounds.prevEndMs, taxRate)
                : null;

        // تحديث عنوان الفترة النشطة في الهيدر
        const periodLabelEl = document.getElementById('stats-active-period-label');
        if (periodLabelEl) periodLabelEl.textContent = `الأداء المالي والتشغيلي — ${bounds.label}`;

        const el = (id) => document.getElementById(id);
        const sym = curSym();

        if (el('dash-revenue')) el('dash-revenue').innerHTML = `${curNum(fin.totalRevenue)} <small class="js-cur-sym" style="font-size:15px;">${sym}</small>`;
        if (el('dash-expenses')) el('dash-expenses').innerHTML = `${curNum(fin.totalExpenses)} <small class="js-cur-sym" style="font-size:15px;">${sym}</small>`;
        if (el('dash-orders-count')) el('dash-orders-count').innerHTML = `${fin.ordersCount} <small style="font-size:14px;">طلب</small>`;
        if (el('dash-avg-order')) el('dash-avg-order').innerHTML = `${curNum(fin.avgOrderValue)} <small class="js-cur-sym" style="font-size:14px;">${sym}</small>`;

        const profitEl = el('dash-profit');
        if (profitEl) {
            profitEl.innerHTML = `${curNum(fin.netProfit)} <small class="js-cur-sym" style="font-size:15px;">${sym}</small>`;
            profitEl.classList.toggle('is-negative', fin.netProfit < 0);
            profitEl.classList.toggle('is-positive', fin.netProfit > 0);
        }

        const marginEl = el('dash-margin');
        if (marginEl) {
            marginEl.textContent = `${fin.profitMargin}%`;
            marginEl.classList.toggle('is-negative', fin.profitMargin < 0);
            marginEl.classList.toggle('is-positive', fin.profitMargin >= 0);
        }

        // شارات المقارنة بالفترة السابقة
        renderBadge('badge-revenue', prevFin ? SC.computeTrendBadge(fin.totalRevenue, prevFin.totalRevenue, bounds.prevLabel, false) : null);
        renderBadge('badge-expenses', prevFin ? SC.computeTrendBadge(fin.totalExpenses, prevFin.totalExpenses, bounds.prevLabel, true) : null);
        renderBadge('badge-profit', prevFin ? SC.computeTrendBadge(fin.netProfit, prevFin.netProfit, bounds.prevLabel, false) : null);
        renderBadge('badge-margin', prevFin ? SC.computeTrendBadge(fin.profitMargin, prevFin.profitMargin, bounds.prevLabel, false) : null);
        renderBadge('badge-orders', prevFin ? SC.computeTrendBadge(fin.ordersCount, prevFin.ordersCount, bounds.prevLabel, false) : null);
        renderBadge('badge-avg', prevFin ? SC.computeTrendBadge(fin.avgOrderValue, prevFin.avgOrderValue, bounds.prevLabel, false) : null);

        // ملخص الميزانية والتفصيل المالي
        if (el('perf-revenue')) el('perf-revenue').innerHTML = `${curNum(fin.totalRevenue)} <span class="js-cur-sym">${sym}</span>`;
        if (el('perf-revenue-sub')) {
            el('perf-revenue-sub').textContent =
                fin.otherIncomeTotal > 0
                    ? `مبيعات ${curFmt(fin.netSalesRevenue)} + إيرادات إضافية ${curFmt(fin.otherIncomeTotal)}`
                    : `صافي المبيعات الفعلية (${fin.ordersCount} طلب)`;
        }
        if (el('perf-expenses')) el('perf-expenses').innerHTML = `-${curNum(fin.totalExpenses)} <span class="js-cur-sym">${sym}</span>`;
        if (el('perf-expenses-sub')) {
            el('perf-expenses-sub').textContent = `تشغيلية ${curFmt(fin.opExpenses)} • رواتب وسلف ${curFmt(fin.hrExpenses)} • مشتريات ${curFmt(fin.purchasesTotal)}`;
        }
        const balEl = el('perf-balance');
        if (balEl) {
            balEl.innerHTML = `${curNum(fin.netProfit)} <span class="js-cur-sym">${sym}</span>`;
            balEl.classList.toggle('is-negative', fin.netProfit < 0);
        }
        if (el('perf-tax')) el('perf-tax').innerHTML = `${curNum(fin.taxAmount)} <span class="js-cur-sym">${sym}</span>`;
        if (el('perf-tax-sub')) el('perf-tax-sub').textContent = `ضريبة ق.م مشمولة بنسبة ${taxRate}% من صافي المبيعات`;
        if (el('perf-returns')) el('perf-returns').innerHTML = `${curNum(fin.totalReturns)} <span class="js-cur-sym">${sym}</span>`;
        if (el('perf-returns-sub')) {
            el('perf-returns-sub').textContent =
                fin.returnsCount > 0 ? `${fin.returnsCount} عملية مرتجع خلال الفترة (مؤشر مستقل)` : 'لا توجد مرتجعات خلال الفترة';
        }

        // الرسوم البيانية
        _latestSeries = SC.buildTrendSeries(db, bounds, nowMs);
        renderTrendChart(_latestSeries, currentChartType);
        renderPaymentDonutChart(fin);

        // الأصناف الأكثر مبيعاً + القنوات + الكواشير
        const topAnalytics = SC.buildTopItemsAnalytics(fin.activeOrders, 7);
        renderTopItems(topAnalytics);
        renderChannelsBreakdown(fin.channels);

        const allowCashiers = canSeeAllCashiers();
        const cashierAnalytics = allowCashiers
            ? SC.buildCashierAnalytics(fin.activeOrders, db.employees || [], null, null, 6)
            : { rows: [], topRows: [], allRows: [], totalRevenue: 0 };
        renderCashiersLeaderboard(cashierAnalytics, allowCashiers);

        _latestReport = {
            restaurantName: getRestaurantName(),
            periodLabel: bounds.label,
            taxRate,
            currencySymbol: sym,
            generatedAt: new Date(nowMs).toLocaleString('ar-u-nu-latn'),
            financials: fin,
            allItems: topAnalytics.allItems,
            grandTotalQty: topAnalytics.grandTotalQty,
            grandTotalRevenue: topAnalytics.grandTotalRevenue,
            showCashiers: allowCashiers,
            cashiers: cashierAnalytics.allRows || cashierAnalytics.rows || [],
        };

        populatePrintTables(_latestReport);
    }

    // --- Date Filter Buttons ---
    const dateBtns = document.querySelectorAll('.date-btn');
    dateBtns.forEach((btn) => {
        btn.addEventListener('click', async (e) => {
            const clicked = e.currentTarget;
            dateBtns.forEach((b) => b.classList.remove('active'));
            clicked.classList.add('active');
            currentStatsRange = clicked.dataset.range || 'today';
            await fetchRealDataAndUpdateCharts(currentStatsRange);
        });
    });

    // --- Custom Date Range Apply ---
    const fromInput = document.getElementById('stats-from-date');
    const toInput = document.getElementById('stats-to-date');
    const applyCustomBtn = document.getElementById('btn-apply-custom-range');
    if (fromInput && toInput) {
        const todayYmd = SC.formatLocalYmd(Date.now());
        fromInput.value = todayYmd;
        toInput.value = todayYmd;
        if (typeof fromInput.refreshModernDate === 'function') fromInput.refreshModernDate();
        if (typeof toInput.refreshModernDate === 'function') toInput.refreshModernDate();
    }
    if (applyCustomBtn) {
        applyCustomBtn.addEventListener('click', async () => {
            const fVal = fromInput ? fromInput.value : '';
            const tVal = toInput ? toInput.value : '';
            if (!fVal && !tVal) {
                alert('يرجى اختيار تاريخ البداية أو النهاية أولاً.');
                return;
            }
            customFromDate = fVal || tVal;
            customToDate = tVal || fVal;
            dateBtns.forEach((b) => b.classList.remove('active'));
            currentStatsRange = 'custom';
            await fetchRealDataAndUpdateCharts('custom');
        });
    }

    // --- Chart Type Toggle (Line <-> Bar) ---
    const chartToggleBtn = document.getElementById('btn-toggle-chart-type');
    if (chartToggleBtn) {
        chartToggleBtn.addEventListener('click', () => {
            currentChartType = currentChartType === 'line' ? 'bar' : 'line';
            chartToggleBtn.innerHTML =
                currentChartType === 'line'
                    ? '<i class="ph ph-chart-bar"></i><span>عرض أعمدة</span>'
                    : '<i class="ph ph-chart-line"></i><span>عرض خطي</span>';
            if (_latestSeries) renderTrendChart(_latestSeries, currentChartType);
        });
    }

    // --- Theme Change Listener ---
    window.addEventListener('themeChanged', () => {
        Chart.defaults.color = isLightTheme() ? '#475569' : 'rgba(255, 255, 255, 0.55)';
        if (_latestSeries) renderTrendChart(_latestSeries, currentChartType);
        if (_latestReport && _latestReport.financials) renderPaymentDonutChart(_latestReport.financials);
    });

    // --- Full CSV / Excel Export (All Tables!) ---
    window.exportStatisticsCSV = function () {
        if (!_latestReport) {
            alert('يرجى انتظار تحميل البيانات أولاً.');
            return;
        }
        const csvContent = SC.buildFullStatisticsCsv(_latestReport);
        const safeName = String(_latestReport.restaurantName || 'Mister_Smart').replace(/[<>:"/\\|?*\s]+/g, '_');
        const dateSlug = SC.formatLocalYmd(Date.now());
        const filename = `تقرير_الإحصائيات_${safeName}_${dateSlug}.csv`;
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
    };

    // --- Restaurant-Branded PDF Export ---
    let _pdfExporting = false;
    window.exportStatisticsPDF = async function () {
        if (_pdfExporting) return;
        if (!_latestReport) {
            alert('يرجى انتظار تحميل البيانات أولاً.');
            return;
        }
        _pdfExporting = true;
        const pdfBtns = [document.getElementById('btn-export-stats-pdf'), document.getElementById('btn-budget-pdf')].filter(Boolean);
        pdfBtns.forEach((b) => {
            b.disabled = true;
            b.style.opacity = '0.6';
        });
        try {
            const safeName = String(_latestReport.restaurantName || 'Mister_Smart').replace(/[<>:"/\\|?*\s]+/g, '_');
            const dateSlug = SC.formatLocalYmd(Date.now());
            const fileName = `تقرير_الإحصائيات_${safeName}_${dateSlug}.pdf`;
            if (typeof window.exportPageToPDF === 'function') {
                await window.exportPageToPDF(fileName);
            } else {
                window.print();
            }
        } finally {
            _pdfExporting = false;
            pdfBtns.forEach((b) => {
                b.disabled = false;
                b.style.opacity = '';
            });
        }
    };

    // --- Initial Load ---
    const firstRange = document.querySelector('.date-btn.active')?.dataset?.range || 'today';
    currentStatsRange = firstRange;
    try {
        await fetchRealDataAndUpdateCharts(currentStatsRange);
    } catch (err) {
        console.error('[Statistics] initial load failed:', err);
    }

    // --- Live Refresh on DB + Settings / Permissions / Currency Updates ---
    if (typeof window.registerPosDatabaseRefresh === 'function') {
        window.registerPosDatabaseRefresh(() =>
            fetchRealDataAndUpdateCharts(currentStatsRange).catch((err) => console.error('[Statistics] refresh failed:', err))
        );
    }

    let _settingsTimer = null;
    function scheduleSettingsRefresh() {
        clearTimeout(_settingsTimer);
        _settingsTimer = setTimeout(() => {
            if (typeof window.syncGlobalPermissionsUI === 'function') {
                try { window.syncGlobalPermissionsUI(); } catch (_) {}
            }
            fetchRealDataAndUpdateCharts(currentStatsRange).catch((err) => console.error('[Statistics] settings refresh failed:', err));
        }, 120);
    }
    window.addEventListener('mc-settings-updated', scheduleSettingsRefresh);
    window.addEventListener('storage', (ev) => {
        const k = ev && ev.key;
        if (!k || k === 'system_roles' || k === 'restaurant_settings' || k === 'sys_currency') {
            scheduleSettingsRefresh();
        }
    });
});
