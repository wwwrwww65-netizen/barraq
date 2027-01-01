document.addEventListener('DOMContentLoaded', async () => {
    const DC = window.DashboardCore;
    if (!DC) {
        console.error('[Dashboard] DashboardCore is not loaded.');
        return;
    }

    function curPlain(n) {
        return window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : Number(n || 0).toFixed(2) + ' ر.س';
    }
    function curNum(n) {
        return window.MisterCasherCurrency ? MisterCasherCurrency.formatNumber(n) : Number(n || 0).toFixed(2);
    }
    function curSym() {
        return window.MisterCasherCurrency ? MisterCasherCurrency.getConfig().symbol : 'ر.س';
    }

    function splitOrderAmountsGlobal(o) {
        const pay = DC.splitOrderPayment(o);
        return {
            cash: pay.cash,
            network: pay.network,
            hungerStation: pay.deliveryUnpaid,
            deliveryBreakdown: pay.deliveryBreakdown || {},
        };
    }

    function isExternalExpenseMethod(pMethod) {
        return DC.isExternalPm(pMethod);
    }

    function isSafeExpenseMethod(pMethod) {
        return DC.isSafePm(pMethod);
    }

    function sumCashDrawerExpenses(expenseList) {
        let total = 0;
        (expenseList || []).forEach((ex) => {
            if (!ex) return;
            if (ex.type && !DC.hrAffectsLiquidity(ex)) return;
            if (isExternalExpenseMethod(ex.pMethod) || isSafeExpenseMethod(ex.pMethod)) return;
            if (!DC.isBankPm(ex.pMethod)) {
                total += Number(ex.amount) || 0;
            }
        });
        return total;
    }

    function summarizeDrawerSafeMoves(transfers, startTs, endTs) {
        if (window.SafeCore && typeof window.SafeCore.summarizeDrawerTransfers === 'function') {
            return window.SafeCore.summarizeDrawerTransfers(transfers, startTs, endTs);
        }
        return { drawerToSafe: 0, safeToDrawer: 0, netOutFromDrawer: 0 };
    }

    function getCurrentUserObj() {
        try {
            return JSON.parse(localStorage.getItem('currentUser') || 'null');
        } catch (_) {
            return null;
        }
    }

    function getUserSnapKey() {
        const u = getCurrentUserObj();
        if (!u) return 'anon';
        return `${String(u.empId || u.username || u.name || 'user').trim()}|${String(u.role || '').trim()}`;
    }

    function getCurrentUserPerms() {
        const u = getCurrentUserObj();
        return DC.computeDashboardPermissions(
            typeof window.mcHasPerm === 'function' ? window.mcHasPerm : () => true,
            u
        );
    }

    async function showPermDenied(msg) {
        if (typeof window.mcasherAlert === 'function') {
            await window.mcasherAlert(msg, 'صلاحية مطلوبة');
        } else {
            alert(msg);
        }
    }

    const { getReceiptFooterLine, escapeHtmlPrint } = window.MisterCasherReceipt;

    const kpiGrid = document.getElementById('dashboard-kpi-grid') || document.querySelector('.kpi-cards');
    if (!kpiGrid) return; // Not on index page

    function setElVisible(el, visible) {
        if (!el) return;
        el.style.display = visible ? '' : 'none';
    }

    function applyDashboardPermissions(perms) {
        if (typeof window.syncGlobalPermissionsUI === 'function') {
            try { window.syncGlobalPermissionsUI(); } catch (_) {}
        }

        const cardVisibility = {
            sales: perms.showSalesKpis,
            orders: perms.showSalesKpis,
            drawer_balance: perms.showDrawerKpi,
            main_safe: perms.showMainSafeKpi,
            bank_balance: perms.showBankKpi,
            cash_income: perms.showSalesKpis,
            network_income: perms.showSalesKpis,
            expenses: perms.showExpensesKpi,
            low_stock: perms.showLowStock,
        };

        kpiGrid.querySelectorAll(':scope > .kpi-card[data-kpi-id]').forEach((card) => {
            const id = card.getAttribute('data-kpi-id') || '';
            if (id.startsWith('delivery:')) {
                setElVisible(card, perms.showSalesKpis);
            } else if (Object.prototype.hasOwnProperty.call(cardVisibility, id)) {
                setElVisible(card, cardVisibility[id]);
            }
        });

        setElVisible(kpiGrid, perms.hasAnyKpi);
        setElVisible(document.getElementById('dashboard-time-filters'), perms.showTimeFilters);
        setElVisible(document.getElementById('btn-hero-new-order'), perms.canPos || perms.isSuperAdmin);
        setElVisible(document.getElementById('dashboard-scope-pill'), perms.scopeOrdersToSelf);

        // أزرار إدارة الدرج والوردية
        setElVisible(document.getElementById('btn-drawer-safe-drop'), perms.canDrawerDrop);
        setElVisible(document.getElementById('btn-shift-quick-drop'), perms.canDrawerDrop);
        setElVisible(document.getElementById('btn-shift-close'), perms.canShiftClose);
        setElVisible(document.getElementById('btn-day-close'), perms.canDayClose);
        setElVisible(document.getElementById('btn-retro-close'), perms.canDayClose);

        // إخفاء حاويات الأوامر إذا فرغت بالكامل
        const navZone = document.getElementById('command-zone-nav');
        if (navZone) {
            const visNav = Array.from(navZone.querySelectorAll('a, button')).filter((el) => el.style.display !== 'none');
            setElVisible(navZone, visNav.length > 0);
        }
        const shiftZone = document.getElementById('command-zone-shift');
        if (shiftZone) {
            const visShift = Array.from(shiftZone.querySelectorAll('a, button')).filter((el) => el.style.display !== 'none');
            setElVisible(shiftZone, visShift.length > 0);
        }
        const dock = document.getElementById('dashboard-command-dock');
        if (dock) {
            const anyZone = (navZone && navZone.style.display !== 'none') || (shiftZone && shiftZone.style.display !== 'none');
            setElVisible(dock, anyZone);
        }

        // القسم الأوسط: الرسم البياني + الأكثر مبيعاً
        const chartCard = document.getElementById('dashboard-chart-card');
        const topCard = document.getElementById('dashboard-top-items-card');
        const midSec = document.getElementById('dashboard-middle-section');
        setElVisible(chartCard, perms.showChart);
        setElVisible(topCard, perms.showTopItems);
        if (midSec) {
            const midCount = (perms.showChart ? 1 : 0) + (perms.showTopItems ? 1 : 0);
            setElVisible(midSec, midCount > 0);
            midSec.style.gridTemplateColumns = midCount === 1 ? 'minmax(0, 1fr)' : '';
        }

        // القسم السفلي: أحدث الطلبات + تنبيهات المخزون
        const recentCard = document.getElementById('dashboard-recent-orders-card');
        const alertsCard = document.getElementById('dashboard-inventory-alerts-card');
        const botSec = document.getElementById('dashboard-bottom-section');
        setElVisible(recentCard, perms.showRecentOrders);
        setElVisible(alertsCard, perms.showInventoryAlerts);
        if (botSec) {
            const botCount = (perms.showRecentOrders ? 1 : 0) + (perms.showInventoryAlerts ? 1 : 0);
            setElVisible(botSec, botCount > 0);
            botSec.style.gridTemplateColumns = botCount === 1 ? 'minmax(0, 1fr)' : '';
        }

        // شريط البحث العلوي: يُخفى إذا لم يملك المستخدم أي صلاحية بحث
        const searchWrap = document.querySelector('.top-header .search-bar');
        const canSearchAny = perms.isSuperAdmin || perms.canSales || perms.canMenu || perms.canPos || perms.canInv;
        setElVisible(searchWrap, canSearchAny);

        // بطاقة مساحة العمل النظيفة للأدوار المحدودة بدون بطاقات مالية
        const emptyWorkspace = document.getElementById('role-workspace-empty');
        const hasAnyWidget =
            perms.hasAnyKpi || perms.showChart || perms.showTopItems || perms.showRecentOrders || perms.showInventoryAlerts;
        if (emptyWorkspace) {
            emptyWorkspace.style.display = hasAnyWidget ? 'none' : 'flex';
            if (!hasAnyWidget) {
                const u = getCurrentUserObj();
                const name = (u && (u.name || u.username)) || 'بك';
                const titleEl = document.getElementById('role-workspace-title');
                if (titleEl) titleEl.textContent = `مرحباً ${name} — مساحة عملك جاهزة`;
            }
        }
    }

    // تطبيق الصلاحيات فوراً قبل جلب البيانات لمنع أي وميض لبطاقات غير مصرّح بها
    applyDashboardPermissions(getCurrentUserPerms());

    // استعادة آخر لقطة للمستخدم الحالي فقط (بالـ data-kpi-id لا بالفهرس!)
    try {
        const snap = JSON.parse(localStorage.getItem('_dashboard_kpi_snap') || 'null');
        if (snap && snap.userKey === getUserSnapKey() && snap.kpiMap && typeof snap.kpiMap === 'object') {
            Object.entries(snap.kpiMap).forEach(([kpiId, html]) => {
                const valEl = document.getElementById('kpi-val-' + kpiId);
                if (valEl && typeof html === 'string') valEl.innerHTML = html;
            });
            if (snap.recentOrdersHtml) {
                const tbody = document.querySelector('.recent-orders tbody');
                if (tbody) tbody.innerHTML = snap.recentOrdersHtml;
            }
            if (snap.topItemsHtml) {
                const itemsContainer = document.querySelector('.items-list');
                if (itemsContainer) itemsContainer.innerHTML = snap.topItemsHtml;
            }
        }
    } catch (_) {}

    let dashboardChart = null;
    let currentDashboardPeriod = 'today';
    let currentChartMode = 'week';
    let _loadSeq = 0;
    let _latestSearchData = { orders: [], products: [], customers: [], inventory: [] };
    let _latestChartSeries = null;
    let _latestFirstShiftOrderTs = 0;
    let _isDraggingKpi = false;

    // مستمع تبديل الثيم للرسم البياني (يُسجّل مرة واحدة فقط — بدون Memory Leak!)
    window.addEventListener('themeChanged', () => {
        if (!dashboardChart) return;
        const isL = document.body.classList.contains('light-theme') || document.documentElement.getAttribute('data-theme') === 'light';
        const gridColor = isL ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)';
        const ticksColor = isL ? 'rgba(15,23,42,0.65)' : 'rgba(255,255,255,0.55)';
        dashboardChart.options.scales.x.ticks.color = ticksColor;
        dashboardChart.options.scales.y.ticks.color = ticksColor;
        dashboardChart.options.scales.y.grid.color = gridColor;
        dashboardChart.update('none');
    });

    function renderSalesChart(series) {
        const ctxCanvas = document.getElementById('salesChart');
        if (!ctxCanvas || typeof Chart === 'undefined' || !series) return;

        const titleEl = document.getElementById('sales-chart-title');
        if (titleEl) titleEl.textContent = series.title;

        const ctx = ctxCanvas.getContext('2d');
        const isLight = document.body.classList.contains('light-theme') || document.documentElement.getAttribute('data-theme') === 'light';
        const gridColor = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)';
        const ticksColor = isLight ? 'rgba(15,23,42,0.65)' : 'rgba(255,255,255,0.55)';

        if (dashboardChart) dashboardChart.destroy();
        dashboardChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: series.labels,
                datasets: [{
                    label: 'إجمالي المبيعات (' + curSym() + ')',
                    data: series.values,
                    borderColor: '#10b981',
                    backgroundColor: 'rgba(16, 185, 129, 0.12)',
                    borderWidth: 3,
                    tension: 0.35,
                    fill: true,
                    pointBackgroundColor: '#10b981',
                    pointBorderColor: isLight ? '#ffffff' : '#0f172a',
                    pointBorderWidth: 2,
                    pointRadius: series.labels.length > 14 ? 3 : 4.5,
                    pointHoverRadius: 6,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        rtl: true,
                        callbacks: {
                            label: (item) => {
                                const v = Number(item.raw) || 0;
                                const cnt = (series.counts && series.counts[item.dataIndex]) || 0;
                                return ` المبيعات: ${curPlain(v)} (${cnt} طلب)`;
                            },
                        },
                    },
                },
                scales: {
                    x: {
                        grid: { display: false, drawBorder: false },
                        ticks: { color: ticksColor, font: { family: 'Cairo', size: 11 } },
                    },
                    y: {
                        beginAtZero: true,
                        grid: { color: gridColor },
                        ticks: { color: ticksColor, font: { family: 'Cairo', size: 11 } },
                    },
                },
            },
        });
    }

    function updateShiftDurationBanner() {
        const el = document.getElementById('shift-duration-text');
        if (!el) return;
        const lastZ = parseInt(localStorage.getItem('last_z_report_time')) || 0;
        el.textContent = DC.formatShiftDuration(lastZ, _latestFirstShiftOrderTs, Date.now());
    }
    updateShiftDurationBanner();
    setInterval(updateShiftDurationBanner, 60000);

    function applyKpiOrderAndDrag() {
        let savedRaw = [];
        try { savedRaw = JSON.parse(localStorage.getItem('dashboard_kpi_order') || '[]'); } catch (_) {}
        const savedOrder = DC.normalizeKpiOrder(savedRaw);
        if (savedOrder.length) {
            const cards = Array.from(kpiGrid.querySelectorAll(':scope > .kpi-card[data-kpi-id]'));
            cards
                .sort((a, b) => {
                    const ai = savedOrder.indexOf(a.getAttribute('data-kpi-id'));
                    const bi = savedOrder.indexOf(b.getAttribute('data-kpi-id'));
                    return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
                })
                .forEach((card) => kpiGrid.appendChild(card));
        }

        if (!kpiGrid.dataset.dragReady) {
            kpiGrid.dataset.dragReady = '1';
            let draggedCard = null;
            kpiGrid.addEventListener('dragstart', (event) => {
                const card = event.target.closest('.kpi-card');
                if (!card || card.parentElement !== kpiGrid) return;
                draggedCard = card;
                _isDraggingKpi = true;
                card.classList.add('kpi-dragging');
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', card.getAttribute('data-kpi-id') || '');
            });
            kpiGrid.addEventListener('dragover', (event) => {
                if (!draggedCard) return;
                const target = event.target.closest('.kpi-card');
                if (!target || target === draggedCard || target.parentElement !== kpiGrid) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
            });
            kpiGrid.addEventListener('drop', (event) => {
                const target = event.target.closest('.kpi-card');
                if (!draggedCard || !target || target === draggedCard || target.parentElement !== kpiGrid) return;
                event.preventDefault();
                const rect = target.getBoundingClientRect();
                // اتجاه RTL: النصف الأيسر يضع الشريحة بعد الهدف
                kpiGrid.insertBefore(draggedCard, event.clientX < rect.left + rect.width / 2 ? target.nextSibling : target);
                const order = Array.from(kpiGrid.querySelectorAll(':scope > .kpi-card[data-kpi-id]'))
                    .map((c) => c.getAttribute('data-kpi-id'))
                    .filter(Boolean);
                try { localStorage.setItem('dashboard_kpi_order', JSON.stringify(order)); } catch (_) {}
            });
            kpiGrid.addEventListener('dragend', () => {
                if (draggedCard) draggedCard.classList.remove('kpi-dragging');
                draggedCard = null;
                setTimeout(() => { _isDraggingKpi = false; }, 120);
            });
            // فتح البطاقات القابلة للنقر (الخزينة الرئيسية، البنك، المخزون)
            kpiGrid.addEventListener('click', (event) => {
                if (_isDraggingKpi) return;
                const card = event.target.closest('.kpi-card.kpi-clickable[data-href]');
                if (!card || card.style.display === 'none') return;
                const href = card.getAttribute('data-href');
                if (href) window.location.href = href;
            });
        }

        kpiGrid.querySelectorAll(':scope > .kpi-card[data-kpi-id]').forEach((card) => {
            card.draggable = true;
            if (!card.classList.contains('kpi-clickable')) {
                card.title = 'اسحب لتحريك الشريحة وتغيير ترتيبها';
            }
        });
    }

    function renderTrendEl(elemId, trend) {
        const el = document.getElementById(elemId);
        if (!el || !trend) return;
        el.className = trend.className;
        const inner = `<i class="ph ${trend.icon}"></i> ${DC.escapeHtml(trend.text)}`;
        el.innerHTML = trend.muted ? `<span style="opacity:0.65">${inner}</span>` : inner;
    }

    function filterOrdersForSelfScope(allOrders, employees) {
        const u = getCurrentUserObj();
        if (!u) return [];
        const crc = window.CashierReportCore;
        if (
            crc &&
            typeof crc.buildEmployeeIndexes === 'function' &&
            typeof crc.getCurrentUserFilterKey === 'function' &&
            typeof crc.matchesCashierFilter === 'function'
        ) {
            const empIndex = crc.buildEmployeeIndexes(Array.isArray(employees) ? employees : []);
            const sessionUser =
                typeof crc.getCurrentSessionUser === 'function' ? crc.getCurrentSessionUser() : u;
            const selfKey = crc.getCurrentUserFilterKey(sessionUser, empIndex);
            if (!selfKey || selfKey === 'unknown') return [];
            return (Array.isArray(allOrders) ? allOrders : []).filter((o) =>
                crc.matchesCashierFilter(o, selfKey, empIndex)
            );
        }
        const idNorm = String(u.empId || u.id || '').trim().toLowerCase();
        const nameNorm = String(u.displayName || u.name || u.username || '').trim().toLowerCase();
        const userNorm = String(u.loginUsername || u.username || '').trim().toLowerCase();
        return (Array.isArray(allOrders) ? allOrders : []).filter((o) => {
            if (!o) return false;
            const oid = String(o.cashierId || '').trim().toLowerCase();
            const oname = String(o.cashierName || o.cashier || '').trim().toLowerCase();
            if (idNorm && oid && oid === idNorm) return true;
            if (nameNorm && oname && oname === nameNorm) return true;
            if (userNorm && oname && oname === userNorm) return true;
            return false;
        });
    }

    function renderInventoryAlertsPanel(inventory) {
        const container = document.getElementById('dashboard-alerts-list') || document.querySelector('.alerts-list');
        if (!container) return;
        const report = DC.buildLowStockAlerts(inventory, 6);
        if (report.totalCount === 0) {
            container.innerHTML = `
                <div style="padding:28px 16px; text-align:center; color:var(--text-muted);">
                    <i class="ph-fill ph-check-circle" style="font-size:32px; color:#10b981; display:block; margin-bottom:8px;"></i>
                    جميع أصناف المخزون ضمن الحدود الآمنة حالياً
                </div>`;
            return;
        }
        const rowsHtml = report.items
            .map((it) => {
                const isCrit = it.severity === 'critical';
                const statusTxt = isCrit ? 'نفد من المخزون' : `الحد الأدنى: ${it.minQty} ${it.unit}`;
                return `
                    <a href="inventory.html" class="inv-alert-row ${isCrit ? 'inv-alert-critical' : 'inv-alert-warning'}">
                        <div class="inv-alert-main">
                            <div class="inv-alert-icon">
                                <i class="ph-fill ${isCrit ? 'ph-warning-octagon' : 'ph-warning-circle'}"></i>
                            </div>
                            <div class="inv-alert-info">
                                <h4>${DC.escapeHtml(it.name)}</h4>
                                <p>${DC.escapeHtml(it.warehouse)} • ${DC.escapeHtml(statusTxt)}</p>
                            </div>
                        </div>
                        <div class="inv-alert-qty">
                            <strong>${it.qty} ${DC.escapeHtml(it.unit)}</strong>
                            <span>المتبقي</span>
                        </div>
                    </a>`;
            })
            .join('');
        const moreNote =
            report.totalCount > report.items.length
                ? `<div style="text-align:center; padding-top:10px;"><a href="inventory.html" style="font-size:12.5px; font-weight:700; color:#60a5fa; text-decoration:none;">عرض جميع النواقص (${report.totalCount} صنف) ←</a></div>`
                : '';
        container.innerHTML = rowsHtml + moreNote;
    }

    // --- محرك البحث الشامل في الهيدر (Command Search المقيّد بالصلاحيات) ---
    let _searchDropdown = document.getElementById('dashboard-search-results');
    if (!_searchDropdown) {
        _searchDropdown = document.createElement('div');
        _searchDropdown.id = 'dashboard-search-results';
        document.body.appendChild(_searchDropdown);
    }

    const globalSearchInput = document.getElementById('dashboard-global-search');
    function hideSearchDropdown() {
        if (_searchDropdown) _searchDropdown.style.display = 'none';
    }

    function renderSearchResults(q) {
        if (!globalSearchInput || !_searchDropdown) return;
        const trimmed = String(q || '').trim();
        if (!trimmed) {
            hideSearchDropdown();
            return;
        }
        const perms = getCurrentUserPerms();
        const res = DC.searchDashboardEntities(trimmed, _latestSearchData, perms);
        const rect = globalSearchInput.closest('.search-bar')?.getBoundingClientRect() || globalSearchInput.getBoundingClientRect();
        const dropW = Math.max(320, Math.min(440, rect.width + 80));
        let left = rect.right - dropW;
        if (left < 10) left = 10;
        if (left + dropW > window.innerWidth - 10) left = window.innerWidth - dropW - 10;
        _searchDropdown.style.width = dropW + 'px';
        _searchDropdown.style.top = rect.bottom + 8 + 'px';
        _searchDropdown.style.left = left + 'px';

        if (res.total === 0) {
            _searchDropdown.innerHTML = `<div class="ds-empty"><i class="ph ph-magnifying-glass" style="font-size:20px; display:block; margin-bottom:6px;"></i>لا توجد نتائج مطابقة لـ «${DC.escapeHtml(trimmed)}» ضمن صلاحياتك</div>`;
            _searchDropdown.style.display = 'block';
            return;
        }

        let html = '';
        if (res.orders.length) {
            html += `<div class="ds-group-title"><i class="ph-fill ph-receipt"></i> الطلبات</div>`;
            html += res.orders
                .map(
                    (o) => `<a class="ds-item" href="${o.href}">
                        <div><strong>#${DC.escapeHtml(o.orderId)}</strong><div class="ds-item-sub">${DC.escapeHtml(o.customerName)} • ${DC.escapeHtml(o.channel)}</div></div>
                        <span class="ds-item-val">${curPlain(o.total)}</span>
                    </a>`
                )
                .join('');
        }
        if (res.products.length) {
            html += `<div class="ds-group-title"><i class="ph-fill ph-hamburger"></i> أصناف المنيو</div>`;
            html += res.products
                .map(
                    (p) => `<a class="ds-item" href="${p.href}">
                        <div><strong>${DC.escapeHtml(p.name)}</strong><div class="ds-item-sub">${DC.escapeHtml(p.category || 'المنيو')}</div></div>
                        <span class="ds-item-val">${curPlain(p.price)}</span>
                    </a>`
                )
                .join('');
        }
        if (res.customers.length) {
            html += `<div class="ds-group-title"><i class="ph-fill ph-users-three"></i> العملاء</div>`;
            html += res.customers
                .map(
                    (c) => `<a class="ds-item" href="${c.href}">
                        <div><strong>${DC.escapeHtml(c.name)}</strong><div class="ds-item-sub" dir="ltr" style="text-align:right;">${DC.escapeHtml(c.phone || '—')}</div></div>
                        <span class="ds-item-val"><i class="ph ph-arrow-left"></i></span>
                    </a>`
                )
                .join('');
        }
        if (res.inventory.length) {
            html += `<div class="ds-group-title"><i class="ph-fill ph-package"></i> المخزون</div>`;
            html += res.inventory
                .map(
                    (inv) => `<a class="ds-item" href="${inv.href}">
                        <div><strong>${DC.escapeHtml(inv.name)}</strong><div class="ds-item-sub">${DC.escapeHtml(inv.warehouse)}</div></div>
                        <span class="ds-item-val" style="${inv.qty <= inv.minQty ? 'color:#f59e0b;' : ''}">${inv.qty} ${DC.escapeHtml(inv.unit)}</span>
                    </a>`
                )
                .join('');
        }
        _searchDropdown.innerHTML = html;
        _searchDropdown.style.display = 'block';
    }

    if (globalSearchInput) {
        let searchTimer = null;
        globalSearchInput.addEventListener('input', (e) => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => renderSearchResults(e.target.value), 120);
        });
        globalSearchInput.addEventListener('focus', () => {
            if (globalSearchInput.value.trim()) renderSearchResults(globalSearchInput.value);
        });
        globalSearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                hideSearchDropdown();
                globalSearchInput.blur();
            }
        });
        document.addEventListener('click', (e) => {
            if (!_searchDropdown.contains(e.target) && !e.target.closest('.search-bar')) {
                hideSearchDropdown();
            }
        });
        window.addEventListener('resize', hideSearchDropdown);
    }

    // ربط قائمة التبديل الزمني للرسم البياني (هذا الأسبوع / هذا الشهر)
    const chartSelect = document.getElementById('sales-chart-period-select');
    if (chartSelect) {
        chartSelect.addEventListener('change', () => {
            currentChartMode = chartSelect.value === 'month' || chartSelect.value === 'هذا الشهر' ? 'month' : 'week';
            if (_latestSearchData && _latestSearchData._chartOrders) {
                _latestChartSeries = DC.computeSalesChartSeries(
                    _latestSearchData._chartOrders,
                    _latestSearchData._chartReturns || [],
                    currentChartMode,
                    Date.now()
                );
                renderSalesChart(_latestChartSeries);
            }
        });
    }

    async function loadDashboardData(period = 'today') {
        const mySeq = ++_loadSeq;
        const perms = getCurrentUserPerms();
        applyDashboardPermissions(perms);

        let db;
        if (typeof window.dbReadSlice === 'function') {
            db = await window.dbReadSlice([
                'orders_all',
                'returns',
                'hrExpenses',
                'expenses',
                'purchases',
                'bankTransfers',
                'otherIncome',
                'deliveryCompanies',
                'inventory',
                'drawerTransfers',
                'products',
                'customers',
                'employees',
            ]);
        } else {
            db = await window.dbReadArchive();
        }
        if (mySeq !== _loadSeq) return; // تجاهل الاستجابات المتأخرة

        const nowMs = Date.now();
        const allOrders = Array.isArray(db.orders) ? db.orders : [];
        const allReturns = Array.isArray(db.returns) ? db.returns : [];
        const allExpenses = (Array.isArray(db.hrExpenses) ? db.hrExpenses : []).concat(
            Array.isArray(db.expenses) ? db.expenses : []
        );
        const returnedIdSet = DC.getReturnedOrderIdSet(allReturns);
        const lastZReport = parseInt(localStorage.getItem('last_z_report_time')) || 0;
        const shiftCashFloat = parseFloat(localStorage.getItem('shift_cash_float')) || 0;

        // نسبة الضريبة (0 عند الفراغ أو الإيقاف)
        let taxRate = 0;
        try {
            if (window.MisterSmartPrint && typeof window.MisterSmartPrint.getEffectiveTaxPercent === 'function') {
                taxRate = window.MisterSmartPrint.getEffectiveTaxPercent();
            } else {
                const s = JSON.parse(localStorage.getItem('restaurant_settings') || '{}');
                const raw = s.taxRate === null || s.taxRate === undefined ? '' : String(s.taxRate).trim();
                const parsed = raw === '' ? NaN : parseFloat(raw);
                if (Number.isFinite(parsed) && parsed > 0) taxRate = parsed;
            }
        } catch (_) {}
        const TAX_RATE = taxRate / 100;

        // تطبيق نطاق الكاشير (sales_view_all) على طلبات العرض في لوحة القيادة بدقة 100% مطابقة لسجل الطلبات والمبيعات
        const visibleOrdersPool = perms.scopeOrdersToSelf
            ? filterOrdersForSelfScope(allOrders, db.employees || [])
            : allOrders;

        // حدود الفترة النشطة والفترة السابقة للمقارنة العادلة
        const bounds = DC.getPeriodBounds(period, nowMs);
        const effectiveTodayStart = period === 'today' ? Math.max(bounds.startMs, lastZReport) : bounds.startMs;

        const periodOrders = visibleOrdersPool.filter((o) => {
            if (DC.isOrderReturned(o, returnedIdSet)) return false;
            const ts = DC.getOrderTs(o);
            return ts >= effectiveTodayStart && ts < bounds.endMs;
        });

        const periodReturns = allReturns.filter((r) => {
            if (!r) return false;
            const ts = DC.toTs(r.timestamp) || DC.toTs(r.date);
            return ts >= effectiveTodayStart && ts < bounds.endMs;
        });

        const periodExpenses = allExpenses.filter((h) => {
            if (!h) return false;
            if (h.type && !DC.hrAffectsLiquidity(h)) return false;
            const ts = DC.getRecordTs(h);
            return ts >= effectiveTodayStart && ts < bounds.endMs;
        });

        // بيانات الفترة السابقة (من القوائم الكاملة غير المفلترة — إصلاح خطأ yExp = 0!)
        let prevSales = 0;
        let prevOrdersCount = 0;
        visibleOrdersPool.forEach((o) => {
            if (DC.isOrderReturned(o, returnedIdSet)) return;
            const ts = DC.getOrderTs(o);
            if (ts >= bounds.prevStartMs && ts < bounds.prevEndMs) {
                prevSales += Number(o.total) || 0;
                prevOrdersCount += 1;
            }
        });
        let prevExpenses = 0;
        allExpenses.forEach((h) => {
            if (!h) return;
            if (h.type && !DC.hrAffectsLiquidity(h)) return;
            const ts = DC.getRecordTs(h);
            if (ts >= bounds.prevStartMs && ts < bounds.prevEndMs) {
                prevExpenses += Number(h.amount) || 0;
            }
        });

        // حساب مؤشرات الفترة النشطة
        let periodSales = 0;
        let periodCashSales = 0;
        let periodNetworkSales = 0;
        let periodTax = 0;
        periodOrders.forEach((o) => {
            const tot = Number(o.total) || 0;
            periodSales += tot;
            if (TAX_RATE > 0) periodTax += tot - tot / (1 + TAX_RATE);
            const pay = DC.splitOrderPayment(o);
            periodCashSales += pay.cash;
            periodNetworkSales += pay.network;
        });
        const periodReturnsAmt = periodReturns.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const periodExpTotal = periodExpenses.reduce((s, h) => s + (Number(h.amount) || 0), 0);

        // حساب السيولة المحاسبية الموحدة عبر SafeCore (الخزينة الرئيسية 1115 + البنك والشبكة 1120)
        const liquidity =
            window.SafeCore && typeof window.SafeCore.computeLiquiditySummary === 'function'
                ? window.SafeCore.computeLiquiditySummary(db)
                : { safeBal: 0, bankBal: 0, drawerCashBal: 0, totalLiquidity: 0 };
        const mainSafeBalance = Number(liquidity.safeBal) || 0;
        const bankBalance = Number(liquidity.bankBal) || 0;

        // حساب درج الكاشير الفعلي للوردية الحالية مرتبطاً بالنظام المحاسبي
        const shiftMetrics = DC.computeShiftDrawerMetrics({
            shiftCashFloat,
            lastZReport,
            nowMs,
            taxRate,
            orders: allOrders,
            returns: allReturns,
            expenses: db.expenses || [],
            hrExpenses: db.hrExpenses || [],
            purchases: db.purchases || [],
            bankTransfers: db.bankTransfers || [],
            otherIncome: db.otherIncome || [],
            drawerTransfers: db.drawerTransfers || [],
        });

        _latestFirstShiftOrderTs = shiftMetrics.firstShiftOrderTs || 0;
        updateShiftDurationBanner();

        window.__dashboardData = {
            // مؤشرات الفترة المعروضة
            dailySales: periodSales,
            cashSales: periodCashSales,
            networkSales: periodNetworkSales,
            totalTax: periodTax,
            totalReturnsAmt: periodReturnsAmt,
            totalExp: periodExpTotal,
            // مؤشرات الوردية الحالية (المصدر الوحيد لتقرير إغلاق الوردية!)
            shiftCashFloat: shiftMetrics.shiftCashFloat,
            drawerBalance: shiftMetrics.drawerBalance,
            shiftSalesTotal: shiftMetrics.shiftSalesTotal,
            shiftCashSales: shiftMetrics.shiftCashSales,
            shiftNetworkSales: shiftMetrics.shiftNetworkSales,
            shiftTax: shiftMetrics.shiftTax,
            shiftReturnsAmt: shiftMetrics.shiftReturnsAmt,
            shiftTotalExp: shiftMetrics.shiftCashExpenses,
            shiftNetworkExp: shiftMetrics.shiftNetworkExpenses,
            shiftCashPurchases: shiftMetrics.shiftCashPurchases,
            shiftOtherCashIncome: shiftMetrics.shiftOtherCashIncome,
            shiftCashDeposits: shiftMetrics.shiftCashDeposits,
            shiftBankToCash: shiftMetrics.shiftBankToCash,
            shiftCashToBank: shiftMetrics.shiftCashToBank,
            shiftSafeDrops: shiftMetrics.shiftSafeDrops,
            shiftSafeTopUps: shiftMetrics.shiftSafeTopUps,
            shiftHungerStationUnpaid: shiftMetrics.shiftDeliveryUnpaid,
            shiftDeliveryBreakdown: shiftMetrics.shiftDeliveryBreakdown,
            // السيولة المحاسبية الموحدة (SafeCore)
            mainSafeBalance,
            bankBalance,
            networkBalance: bankBalance,
        };

        // تحديث عناوين وقيم البطاقات الـ 9 بالمعرف الثابت (آمن 100% مع السحب والإفلات)
        const sym = curSym();
        const setMoneyCard = (kpiId, val, opts) => {
            const el = document.getElementById('kpi-val-' + kpiId);
            if (!el) return;
            el.innerHTML = `${curNum(val)}<span class="currency">${sym}</span>`;
            if (val < 0) {
                el.style.color = 'var(--accent-red)';
                el.style.textShadow = '';
            } else if (opts && opts.positiveColor) {
                el.style.color = opts.positiveColor;
                el.style.textShadow = '';
            } else {
                el.style.color = '';
                el.style.textShadow = '';
            }
        };

        const salesTitleEl = document.getElementById('kpi-title-sales');
        if (salesTitleEl) {
            if (period === 'today') {
                salesTitleEl.textContent = lastZReport > bounds.startMs ? 'مبيعات الوردية' : 'مبيعات اليوم';
            } else {
                salesTitleEl.textContent = bounds.salesTitle;
            }
        }

        setMoneyCard('sales', periodSales);
        const ordersEl = document.getElementById('kpi-val-orders');
        if (ordersEl) ordersEl.innerHTML = `${periodOrders.length} <span class="text-sm">طلب</span>`;

        setMoneyCard('drawer_balance', shiftMetrics.drawerBalance);
        setMoneyCard('main_safe', mainSafeBalance, { positiveColor: '#34d399' });
        setMoneyCard('bank_balance', bankBalance);
        setMoneyCard('cash_income', periodCashSales);
        setMoneyCard('network_income', periodNetworkSales);
        setMoneyCard('expenses', periodExpTotal);

        // بطاقة نواقص المخزون (مع تصفير اللون عند العودة للصفر)
        const lowStockReport = DC.buildLowStockAlerts(db.inventory || [], 6);
        const lowStockEl = document.getElementById('kpi-val-low_stock');
        if (lowStockEl) {
            const unitWord = lowStockReport.totalCount >= 3 && lowStockReport.totalCount <= 10 ? 'أصناف' : 'صنف';
            lowStockEl.innerHTML = `${lowStockReport.totalCount} <span class="text-sm">${unitWord}</span>`;
            if (lowStockReport.totalCount > 0) {
                lowStockEl.style.color = 'var(--accent-orange)';
                lowStockEl.style.textShadow = '0 0 10px rgba(245, 158, 11, 0.45)';
            } else {
                lowStockEl.style.color = '';
                lowStockEl.style.textShadow = '';
            }
        }
        const trendStockEl = document.getElementById('trend-stock');
        if (trendStockEl) {
            if (lowStockReport.totalCount > 0) {
                const critTxt = lowStockReport.outOfStockCount > 0 ? ` (${lowStockReport.outOfStockCount} نافد)` : '';
                trendStockEl.innerHTML = `<i class="ph ph-trend-down"></i> يتطلب إجراء${critTxt}`;
                trendStockEl.className = 'kpi-trend negative';
            } else {
                trendStockEl.innerHTML = `<i class="ph ph-check-circle"></i> المخزون سليم`;
                trendStockEl.className = 'kpi-trend positive';
            }
        }

        // تحديث نسب التغير ديناميكياً لكل الفترات (اليوم / الأمس / 7 أيام) بدون نصوص عالقة
        renderTrendEl('trend-sales', DC.computeTrend(periodSales, prevSales, bounds.prevLabel, false));
        renderTrendEl('trend-orders', DC.computeTrend(periodOrders.length, prevOrdersCount, bounds.prevLabel, false));
        renderTrendEl('trend-expenses', DC.computeTrend(periodExpTotal, prevExpenses, bounds.prevLabel, true));

        // بطاقات شركات التوصيل الديناميكية (محمية بصلاحية showSalesKpis ومعرفات ثابتة)
        const deliveryContainer = document.getElementById('dynamic-delivery-kpi-container');
        if (deliveryContainer) {
            kpiGrid.querySelectorAll(':scope > .kpi-card[data-dynamic-delivery-kpi="1"]').forEach((c) => c.remove());
            deliveryContainer.innerHTML = '';

            if (perms.showSalesKpis) {
                const companies = Array.isArray(db.deliveryCompanies) ? db.deliveryCompanies : [];
                const incomeStats = new Map();
                companies.forEach((company) => {
                    if (!company || !company.name || company.isActive === false) return;
                    const name = String(company.name).trim();
                    if (name && !incomeStats.has(name)) incomeStats.set(name, { amount: 0, count: 0 });
                });

                periodOrders.forEach((order) => {
                    if (!DC.isDeliveryOrder(order)) return;
                    const compName = DC.getDeliveryCompanyName(order);
                    if (!compName || !incomeStats.has(compName)) return;
                    const st = incomeStats.get(compName);
                    st.amount += Number(order.total) || 0;
                    st.count += 1;
                });

                const cardsHtml = Array.from(incomeStats.entries())
                    .map(([companyName, stats]) => {
                        const amountStr = curNum(stats.amount);
                        const glowStyle =
                            stats.amount > 0
                                ? 'style="color: var(--accent-orange); text-shadow: 0 0 10px rgba(245, 158, 11, 0.45);"'
                                : '';
                        const safeName = DC.escapeHtml(companyName);
                        const countWord = stats.count >= 3 && stats.count <= 10 ? 'طلبات' : 'طلب';
                        return `
                            <div class="card kpi-card" data-dynamic-delivery-kpi="1" data-kpi-id="delivery:${safeName}">
                                <div class="kpi-icon orange">
                                    <i class="ph-fill ph-motorcycle"></i>
                                </div>
                                <div class="kpi-details">
                                    <p class="kpi-title">دخل ${safeName}</p>
                                    <h3 class="kpi-value" ${glowStyle}>${amountStr}<span class="currency">${sym}</span></h3>
                                    <div class="kpi-count-sub text-sm" style="color: var(--text-secondary); margin-top: -4px; margin-bottom: 4px; opacity: 0.85;">
                                        <i class="ph ph-list-numbers" style="vertical-align: middle; margin-left: 4px;"></i> ${stats.count} ${countWord}
                                    </div>
                                    <p class="kpi-trend"><i class="ph ph-chart-line-up"></i> إجمالي قيمة الطلبات (${DC.escapeHtml(bounds.periodLabel)})</p>
                                </div>
                            </div>`;
                    })
                    .join('');

                deliveryContainer.innerHTML = cardsHtml;
                Array.from(deliveryContainer.querySelectorAll(':scope > .kpi-card')).forEach((card) => kpiGrid.appendChild(card));
            }
        }

        // إعادة تطبيق الترتيب المخصص + السحب والإفلات + الصلاحيات
        applyKpiOrderAndDrag();
        applyDashboardPermissions(perms);

        // --- 2. جدول أحدث الطلبات (حقيقي: توصيل/سفري/محلي + اسم العميل + فرز زمني صحيح) ---
        const tbody = document.querySelector('.recent-orders tbody');
        if (tbody && perms.showRecentOrders) {
            const recent = DC.buildRecentOrders(periodOrders, allReturns, 5, nowMs);
            if (recent.length === 0) {
                tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:22px; color:var(--text-muted)">لا توجد طلبات حديثة في (${DC.escapeHtml(bounds.periodLabel)})</td></tr>`;
            } else {
                tbody.innerHTML = recent
                    .map((r) => {
                        const subCashier = r.cashierName
                            ? `<div style="font-size:11px; color:var(--text-muted); font-weight:500;">${DC.escapeHtml(r.cashierName)}</div>`
                            : '';
                        return `
                            <tr>
                                <td><strong>${DC.escapeHtml(r.orderId)}</strong></td>
                                <td><span class="order-type ${DC.escapeHtml(r.channel.badgeClass)}">${DC.escapeHtml(r.channel.label)}</span></td>
                                <td>${DC.escapeHtml(r.customerName)}${subCashier}</td>
                                <td style="color:var(--text-secondary)">${DC.escapeHtml(r.relativeTime)}</td>
                                <td style="font-weight:bold; font-variant-numeric:tabular-nums;">${curPlain(r.total)}</td>
                                <td><span class="status completed">مكتمل</span></td>
                                <td><a href="orders.html" class="action-btn" title="عرض في سجل الطلبات" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none;color:inherit;"><i class="ph ph-eye"></i></a></td>
                            </tr>`;
                    })
                    .join('');
            }
        }

        // --- 3. الأصناف الأكثر مبيعاً (حقيقي: التصنيف الفعلي + عدد القطع) ---
        const itemsContainer = document.querySelector('.items-list');
        if (itemsContainer && perms.showTopItems) {
            const topItems = DC.buildTopSellingItems(periodOrders, allReturns, 4);
            if (topItems.length === 0) {
                itemsContainer.innerHTML = `<div style="padding:30px; text-align:center; color:var(--text-muted)">لا توجد مبيعات في (${DC.escapeHtml(bounds.periodLabel)})</div>`;
            } else {
                itemsContainer.innerHTML = topItems
                    .map(
                        (itm) => `
                            <div class="item-row">
                                <div style="width:45px; height:45px; border-radius:8px; display:flex; align-items:center; justify-content:center; overflow:hidden; background:rgba(59, 130, 246, 0.1);">
                                    <img src="${DC.escapeHtml(itm.image)}" alt="${DC.escapeHtml(itm.name)}" style="width:100%; height:100%; object-fit:cover;" onerror="this.src='placeholder.svg'">
                                </div>
                                <div class="item-info">
                                    <h4>${DC.escapeHtml(itm.name)}</h4>
                                    <p>${DC.escapeHtml(itm.category)}</p>
                                </div>
                                <div class="item-sales">
                                    <span class="sales-count">${itm.qty} قطعة</span>
                                    <span class="sales-revenue">${curPlain(itm.revenue)}</span>
                                </div>
                            </div>`
                    )
                    .join('');
            }
        }

        // --- 4. صندوق تنبيهات المخزون والمشتريات (حي وحقيقي!) ---
        if (perms.showInventoryAlerts) {
            renderInventoryAlertsPanel(db.inventory || []);
        }

        // --- 5. تحديث كاش البحث الشامل ---
        _latestSearchData = {
            orders: visibleOrdersPool,
            returns: allReturns,
            products: Array.isArray(db.products) ? db.products : [],
            customers: Array.isArray(db.customers) ? db.customers : [],
            inventory: Array.isArray(db.inventory) ? db.inventory : [],
            _chartOrders: visibleOrdersPool,
            _chartReturns: allReturns,
        };

        // --- 6. حفظ لقطة محمية بهوية المستخدم (بعد تحديث الجدول والأصناف!) ---
        try {
            const kpiMap = {};
            ['sales', 'orders', 'drawer_balance', 'main_safe', 'bank_balance', 'cash_income', 'network_income', 'expenses', 'low_stock'].forEach(
                (id) => {
                    const card = kpiGrid.querySelector(`:scope > .kpi-card[data-kpi-id="${id}"]`);
                    const valEl = document.getElementById('kpi-val-' + id);
                    if (card && card.style.display !== 'none' && valEl) {
                        kpiMap[id] = valEl.innerHTML;
                    }
                }
            );
            const snap = {
                userKey: getUserSnapKey(),
                kpiMap,
                recentOrdersHtml: perms.showRecentOrders && tbody ? tbody.innerHTML : '',
                topItemsHtml: perms.showTopItems && itemsContainer ? itemsContainer.innerHTML : '',
            };
            localStorage.setItem('_dashboard_kpi_snap', JSON.stringify(snap));
        } catch (_) {}

        // --- 7. الرسم البياني الحقيقي للمبيعات ---
        if (perms.showChart) {
            _latestChartSeries = DC.computeSalesChartSeries(visibleOrdersPool, allReturns, currentChartMode, nowMs);
            if (window.MC_PERF && typeof window.MC_PERF.runWhenIdle === 'function') {
                window.MC_PERF.runWhenIdle(() => renderSalesChart(_latestChartSeries), 120);
            } else {
                renderSalesChart(_latestChartSeries);
            }
        }
    }

    // Bind Time Filters
    const timeFilters = document.querySelectorAll('.time-filters .filter-btn');
    timeFilters.forEach((btn) => {
        btn.addEventListener('click', (e) => {
            const clicked = e.currentTarget;
            timeFilters.forEach((b) => b.classList.remove('active'));
            clicked.classList.add('active');

            let p = clicked.dataset.period;
            if (!p) {
                const txt = clicked.innerText || '';
                if (txt.includes('اليوم')) p = 'today';
                else if (txt.includes('الأمس')) p = 'yesterday';
                else if (txt.includes('7 أيام')) p = 'week';
            }
            currentDashboardPeriod = p || 'today';
            loadDashboardData(currentDashboardPeriod).catch((err) => {
                console.error('Dashboard reload failed:', err);
            });
        });
    });

    // Initial Load
    const activeBtn = document.querySelector('.time-filters .filter-btn.active');
    let initPeriod = 'today';
    if (activeBtn) {
        initPeriod =
            activeBtn.dataset.period ||
            (activeBtn.innerText.includes('اليوم') ? 'today' : activeBtn.innerText.includes('الأمس') ? 'yesterday' : 'week');
    }
    currentDashboardPeriod = initPeriod;
    try {
        await loadDashboardData(initPeriod);
    } catch (err) {
        console.error('Initial dashboard load failed:', err);
    }

    // تحديث حي عند تغيّر قاعدة البيانات (محلي / LAN / Cloud)
    if (typeof window.registerPosDatabaseRefresh === 'function') {
        window.registerPosDatabaseRefresh(() =>
            loadDashboardData(currentDashboardPeriod).catch((err) => {
                console.error('Dashboard refresh failed:', err);
            })
        );
    }

    // تحديث حي عند تغيّر الصلاحيات أو الإعدادات أو العملة أو العهدة عبر الشبكة (mc-settings-updated / storage)
    let _settingsRefreshTimer = null;
    function scheduleDashboardSettingsRefresh() {
        clearTimeout(_settingsRefreshTimer);
        _settingsRefreshTimer = setTimeout(() => {
            applyDashboardPermissions(getCurrentUserPerms());
            loadDashboardData(currentDashboardPeriod).catch((err) => {
                console.error('Dashboard settings refresh failed:', err);
            });
        }, 120);
    }
    window.addEventListener('mc-settings-updated', scheduleDashboardSettingsRefresh);
    window.addEventListener('storage', (ev) => {
        const k = ev && ev.key;
        if (
            !k ||
            k === 'system_roles' ||
            k === 'restaurant_settings' ||
            k === 'last_z_report_time' ||
            k === 'shift_cash_float' ||
            k === 'sys_currency'
        ) {
            scheduleDashboardSettingsRefresh();
        }
    });

    // --- 5. SHIFT REPORT MODAL LOGIC (مع حماية صلاحية shift_close واستخدام أرقام الوردية الفعلية) ---
    window.openShiftReport = async function() {
        if (!getCurrentUserPerms().canShiftClose) {
            await showPermDenied('لا تملك صلاحية إغلاق الوردية (Z-Report). يرجى مراجعة الإدارة.');
            return;
        }
        const modal = document.getElementById('shiftReportModal');
        if (!modal) return;

        // جلب أحدث بيانات الوردية الحالية لحظياً لضمان عدم عرض بيانات الأمس أو الأسبوع!
        await loadDashboardData(currentDashboardPeriod);

        const now = new Date();
        document.getElementById('shift-datetime').innerText = now.toLocaleString('ar-u-nu-latn', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

        const currentUserConf = localStorage.getItem('currentUser');
        let cashierName = "المدير";
        if (currentUserConf) {
            try {
                const p = JSON.parse(currentUserConf);
                if (p.username || p.name) cashierName = p.username || p.name;
            } catch (_) {}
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
            } catch (_) {}
        } else {
            const shiftLogoEl = document.getElementById('shift-logo');
            if (shiftLogoEl) shiftLogoEl.src = '2222.png';
        }

        const d = window.__dashboardData || {};
        const sFloat = Number(d.shiftCashFloat) || 0;
        const sCash = Number(d.shiftCashSales) || 0;
        const sNet = Number(d.shiftNetworkSales) || 0;
        const sTax = Number(d.shiftTax) || 0;
        const sRet = Number(d.shiftReturnsAmt) || 0;
        const sSalesTotal = Number(d.shiftSalesTotal) || 0;

        document.getElementById('shift-float-cash').innerText = curPlain(sFloat);
        document.getElementById('shift-cash').innerText = curPlain(sCash);
        document.getElementById('shift-network').innerText = curPlain(sNet);
        // Update delivery breakdown container dynamically
        const shiftDeliveryContainer = document.getElementById('shift-delivery-breakdown-container');
        if (shiftDeliveryContainer) {
            shiftDeliveryContainer.innerHTML = '';
            if (d.shiftDeliveryBreakdown && Object.keys(d.shiftDeliveryBreakdown).length > 0) {
                for (const [comp, amt] of Object.entries(d.shiftDeliveryBreakdown)) {
                    shiftDeliveryContainer.insertAdjacentHTML('beforeend', `
                    <div class="receipt-row">
                        <span>إجمالي ${DC.escapeHtml(comp)}:</span>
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
        document.getElementById('shift-total-income').innerText = curPlain(sCash + sNet);
        document.getElementById('shift-tax').innerText = curPlain(sTax);
        document.getElementById('shift-returns').innerText = curPlain(sRet);
        const shiftReportExpenses = (Number(d.shiftTotalExp) || 0) + (Number(d.shiftNetworkExp) || 0);
        document.getElementById('shift-expenses').innerText = curPlain(shiftReportExpenses);

        const sDrops = Number(d.shiftSafeDrops) || 0;
        const sTopUps = Number(d.shiftSafeTopUps) || 0;
        const sDropRow = document.getElementById('shift-safe-drop-row');
        const sTopRow = document.getElementById('shift-safe-topup-row');
        if (document.getElementById('shift-safe-drops')) document.getElementById('shift-safe-drops').innerText = curPlain(sDrops);
        if (document.getElementById('shift-safe-topups')) document.getElementById('shift-safe-topups').innerText = curPlain(sTopUps);
        if (sDropRow) sDropRow.style.display = sDrops > 0 ? 'flex' : 'none';
        if (sTopRow) sTopRow.style.display = sTopUps > 0 ? 'flex' : 'none';

        document.getElementById('shift-drawer').innerText = curPlain(d.drawerBalance || 0);
        document.getElementById('shift-grand-total').innerText = curPlain(sSalesTotal);

        window.openModalLayer(modal);
    };

    window.closeShiftReport = function() {
        const modal = document.getElementById('shiftReportModal');
        if (modal) window.closeModalLayer(modal);
    };

    let _isClosingShift = false;
    window.confirmCloseShift = async function() {
        if (!getCurrentUserPerms().canShiftClose) {
            await showPermDenied('لا تملك صلاحية إغلاق الوردية (Z-Report). يرجى مراجعة الإدارة.');
            return;
        }
        if (_isClosingShift) return;
        const autoDropCfg =
            window.SafeCore && typeof window.SafeCore.getAutoDropSettings === 'function'
                ? window.SafeCore.getAutoDropSettings()
                : { autoDropOnShiftClose: false, autoDropOnDayClose: false, autoDropKeepFloatEnabled: false, autoDropKeepFloat: 0 };

        let shiftConfirmMsg = 'هل أنت متأكد من إغلاق الوردية وبدء وردية جديدة؟\nملاحظة: رصيد الدرج الحالي سيُرحّل للوردية الجديدة.';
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
            let zTimestamps = [];
            try { zTimestamps = JSON.parse(localStorage.getItem('z_report_timestamps') || '[]'); } catch (_) {}
            const lastZTime = parseInt(localStorage.getItem('last_z_report_time')) || 0;
            const closeTime = Math.max(Date.now(), lastZTime + 2);

            const currentUserConf = localStorage.getItem('currentUser');
            let cashierName = 'موظف';
            if (currentUserConf) { try { const p = JSON.parse(currentUserConf); if (p.username || p.name) cashierName = p.username || p.name; } catch (_) {} }

            if (typeof window._invalidateDbSliceCache === 'function') window._invalidateDbSliceCache();
            const db =
                typeof window.dbReadSlice === 'function'
                    ? await window.dbReadSlice(['orders_all', 'returns', 'hrExpenses', 'expenses', 'purchases', 'bankTransfers', 'otherIncome', 'drawerTransfers', 'shift_history'])
                    : await window.dbReadArchive();

            const currentFloat = parseFloat(localStorage.getItem('shift_cash_float')) || 0;
            let shiftTaxRate = 0;
            try {
                if (window.MisterSmartPrint && typeof window.MisterSmartPrint.getEffectiveTaxPercent === 'function') {
                    shiftTaxRate = window.MisterSmartPrint.getEffectiveTaxPercent();
                } else {
                    const sObj = JSON.parse(localStorage.getItem('restaurant_settings') || '{}');
                    const raw = sObj.taxRate === null || sObj.taxRate === undefined ? '' : String(sObj.taxRate).trim();
                    const parsed = raw === '' ? NaN : parseFloat(raw);
                    if (Number.isFinite(parsed) && parsed > 0) shiftTaxRate = parsed;
                }
            } catch (_) {}
            const sm = DC.computeShiftDrawerMetrics({
                shiftCashFloat: currentFloat,
                lastZReport: lastZTime,
                nowMs: closeTime,
                taxRate: shiftTaxRate,
                orders: db.orders || [],
                returns: db.returns || [],
                expenses: db.expenses || [],
                hrExpenses: db.hrExpenses || [],
                purchases: db.purchases || [],
                bankTransfers: db.bankTransfers || [],
                otherIncome: db.otherIncome || [],
                drawerTransfers: db.drawerTransfers || [],
            });

            const shiftCash = sm.shiftCashSales;
            const shiftNetwork = sm.shiftNetworkSales;
            const shiftTotal = sm.shiftSalesTotal;
            const shiftHSUnpaid = sm.shiftDeliveryUnpaid;
            const shiftDeliveryBreakdown = sm.shiftDeliveryBreakdown;
            const shiftExp = sm.shiftCashExpenses;
            const shiftBankExp = sm.shiftNetworkExpenses;
            let shiftCloseSafeDrops = sm.shiftSafeDrops;
            const shiftCloseSafeTopUps = sm.shiftSafeTopUps;
            let shiftDrawerBalance = sm.drawerBalance;
            const bankBalAfter =
                window.SafeCore && typeof window.SafeCore.computeLiquiditySummary === 'function'
                    ? window.SafeCore.computeLiquiditySummary(db).bankBal
                    : 0;

            // الترحيل التلقائي إلى الخزينة الرئيسية (فقط إذا فعّله المدير في الإعدادات)
            let autoDropRecord = null;
            if (autoDropCfg.autoDropOnShiftClose) {
                const dropPlan = window.SafeCore
                    ? window.SafeCore.computeAutoDropPlan(shiftDrawerBalance, autoDropCfg)
                    : { dropAmount: Math.max(0, Math.round(shiftDrawerBalance * 100) / 100), drawerAfter: 0, keepTarget: 0 };
                if (dropPlan.dropAmount > 0) {
                    const safeBefore = window.SafeCore ? window.SafeCore.computeSafeBalance(db) : 0;
                    const dropTs = closeTime - 1;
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

            if (!Array.isArray(db.shift_history)) db.shift_history = [];
            db.shift_history.push({
                id: 'SHIFT-' + closeTime,
                startTime: lastZTime,
                endTime: closeTime,
                cashierName,
                openingFloat: currentFloat,
                cashSales: shiftCash,
                networkSales: shiftNetwork,
                totalSales: shiftTotal,
                expenses: shiftExp,
                safeDrops: shiftCloseSafeDrops,
                safeTopUps: shiftCloseSafeTopUps,
                autoDropAmount: autoDropRecord ? autoDropRecord.amount : 0,
                autoDropVoucherId: autoDropRecord ? autoDropRecord.id : undefined,
                returns: sm.shiftReturnsAmt,
                hungerStationUnpaid: shiftHSUnpaid,
                deliveryBreakdown: shiftDeliveryBreakdown,
                drawerBalance: shiftDrawerBalance,
                networkBalance: bankBalAfter,
                networkExpenses: shiftBankExp,
                ordersCount: sm.shiftOrdersCount,
                closedAt: closeTime,
            });

            const shiftWritePayload = { shift_history: db.shift_history };
            if (autoDropRecord) shiftWritePayload.drawerTransfers = db.drawerTransfers;
            const shiftSaved = await window.dbWrite(shiftWritePayload);
            if (!shiftSaved) {
                throw new Error('تعذر حفظ سجل إغلاق الوردية في قاعدة البيانات.');
            }

            zTimestamps.push({ startTime: lastZTime || closeTime - 3600000, endTime: closeTime, cashierName });
            localStorage.setItem('z_report_timestamps', JSON.stringify(zTimestamps));
            localStorage.setItem('last_z_report_time', String(closeTime));
            localStorage.setItem('shift_cash_float', String(shiftDrawerBalance));
            try { localStorage.removeItem('_dashboard_kpi_snap'); } catch (_) {}

            if (autoDropRecord && window.MisterSmartSafeVoucher && typeof window.MisterSmartSafeVoucher.notifyAdminSafeTransfer === 'function') {
                try { await window.MisterSmartSafeVoucher.notifyAdminSafeTransfer(autoDropRecord); } catch (_) {}
            }

            const safeAlertLines =
                (shiftCloseSafeDrops > 0 ? `\n- إجمالي المُرحَّل للخزينة الرئيسية: ${curPlain(shiftCloseSafeDrops)}` : '') +
                (autoDropRecord ? `\n  (شاملاً ترحيل تلقائي بسند ${autoDropRecord.id}: ${curPlain(autoDropRecord.amount)})` : '') +
                (shiftCloseSafeTopUps > 0 ? `\n- تغذية الدرج من الخزينة: ${curPlain(shiftCloseSafeTopUps)}` : '');
            const carryNote = autoDropRecord
                ? 'تم ترحيل الرصيد تلقائياً إلى الخزينة الرئيسية بنجاح.'
                : 'تم ترحيل رصيد الدرج للوردية الجديدة.';
            const canSeeBankBal = getCurrentUserPerms().showBankKpi;
            const bankSummaryLine = canSeeBankBal ? `\n- رصيد البنك والشبكة (1120): ${curPlain(bankBalAfter)}` : '';
            alert(`تم إغلاق الوردية بنجاح.\n\nملخص الوردية:\n- المبيعات: ${curPlain(shiftTotal)}\n- تحصيل الكاش: ${curPlain(shiftCash)}\n- تحصيل الشبكة: ${curPlain(shiftNetwork)}\n- مصروفات الكاش: ${curPlain(shiftExp)}\n- مصروفات الشبكة: ${curPlain(shiftBankExp)}${safeAlertLines}\n- رصيد درج الكاشير المرحّل: ${curPlain(shiftDrawerBalance)}${bankSummaryLine}\n\n${carryNote}`);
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

    window.openRetroCloseModal = async function() {
        if (!getCurrentUserPerms().canDayClose) {
            await showPermDenied('لا تملك صلاحية الإقفال المخصص أو إقفال اليوم. يرجى مراجعة الإدارة.');
            return;
        }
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
        if (!getCurrentUserPerms().canDayClose) {
            await showPermDenied('لا تملك صلاحية الإقفال المخصص أو إقفال اليوم. يرجى مراجعة الإدارة.');
            return;
        }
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
        if (!getCurrentUserPerms().canDayClose) {
            await showPermDenied('لا تملك صلاحية إقفال اليوم. يرجى مراجعة الإدارة.');
            return;
        }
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

        // Get tax rate (0 when empty/disabled)
        let taxRate = 0;
        if (window.MisterSmartPrint && typeof window.MisterSmartPrint.getEffectiveTaxPercent === 'function') {
            taxRate = window.MisterSmartPrint.getEffectiveTaxPercent();
        } else if (sysSet) {
            try {
                const s = JSON.parse(sysSet);
                const raw = s.taxRate === null || s.taxRate === undefined ? '' : String(s.taxRate).trim();
                const parsed = raw === '' ? NaN : parseFloat(raw);
                if (Number.isFinite(parsed) && parsed > 0) taxRate = parsed;
            } catch (e) {}
        }
        const TAX_RATE = taxRate / 100;

        // جلب كامل الطلبات والحركات المحاسبية لليوم لضمان مطابقة 100% مع بطاقة درج الكاشير
        let db =
            typeof window.dbReadSlice === 'function'
                ? await window.dbReadSlice(['orders_all', 'returns', 'hrExpenses', 'expenses', 'purchases', 'bankTransfers', 'otherIncome', 'day_closures', 'drawerTransfers'])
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
        const allPurchases = Array.isArray(db?.purchases) ? db.purchases : [];
        const allBankTransfers = Array.isArray(db?.bankTransfers) ? db.bankTransfers : [];
        const allOtherIncome = Array.isArray(db?.otherIncome) ? db.otherIncome : [];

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
                const prevDrawerVal =
                    lastClosure.drawerTotal != null && !isNaN(lastClosure.drawerTotal)
                        ? Number(lastClosure.drawerTotal)
                        : lastClosure.dayDrawerTotal != null && !isNaN(lastClosure.dayDrawerTotal)
                          ? Number(lastClosure.dayDrawerTotal)
                          : 0;
                retroOpeningFloat = prevDrawerVal;
            }
        }

        function isToday(ts) {
            const t = DC.toTs(ts);
            return t >= startOfDay && t < endOfDay;
        }

        const todayOrders   = allOrders.filter(o   => isToday(o.timestamp || o.createdAt || o.dateStr || o.date));
        const todayReturns  = allReturns.filter(r  => isToday(r.timestamp || r.date));
        const todayExpenses = allHrExpenses.filter(e => isToday(e.timestamp || e.createdAt || e.date));
        const todayTransfers = allDrawerTransfers.filter(tr => isToday(tr.timestamp || tr.date));
        const todayPurchases = allPurchases.filter(p => p && p.status !== 'ملغاة' && p.payMethod === 'cash' && isToday(p.timestamp || p.date));
        const todayBankTransfers = allBankTransfers.filter(bt => bt && isToday(bt.timestamp || bt.date));
        const todayOtherIncome = allOtherIncome.filter(oi => oi && isToday(oi.timestamp || oi.date));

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

            const rCashPurchases = todayPurchases
                .filter(p => { const t = DC.toTs(p.timestamp || p.date); return t >= range.startTime && t < range.endTime; })
                .reduce((s, p) => s + (Number(p.total) || 0), 0);
            const rOtherCashIn = todayOtherIncome
                .filter(oi => {
                    if (DC.isSafePm(oi.pMethod) || DC.isBankPm(oi.pMethod) || oi.pMethod === 'bank') return false;
                    const t = DC.toTs(oi.timestamp || oi.date);
                    return t >= range.startTime && t < range.endTime;
                })
                .reduce((s, oi) => s + (Number(oi.amount) || 0), 0);
            let rBankTrxCashNet = 0;
            todayBankTransfers.forEach(bt => {
                const t = DC.toTs(bt.timestamp || bt.date);
                if (t < range.startTime || t >= range.endTime) return;
                const a = Number(bt.amount) || 0;
                if (bt.type === 'deposit_cash' || bt.type === 'transfer_to_cash') rBankTrxCashNet += a;
                else if (bt.type === 'transfer_to_bank') rBankTrxCashNet -= a;
            });
            const rAccountingDrawerAdj = rOtherCashIn + rBankTrxCashNet - rCashPurchases;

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
                // للوردية الحالية فقط: رصيد مرحّل + كاش الوردية + حركات الدرج المحاسبية - مصروفات - المُرحّل للخزينة + تغذية من الخزينة
                drawerBalance: range.isCurrent
                    ? Math.max(0, shiftFloat + cash + rAccountingDrawerAdj - exp - rSafeDrops + rSafeTopUps)
                    : range.isRetro && range.retroFloat != null
                        ? Math.max(0, range.retroFloat + cash + rAccountingDrawerAdj - exp - rSafeDrops + rSafeTopUps)
                        : range.isRetro
                            ? (cash + rAccountingDrawerAdj - exp - rSafeDrops + rSafeTopUps)
                            : Math.max(0, cash + rAccountingDrawerAdj - exp - rSafeDrops + rSafeTopUps)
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
        if (!getCurrentUserPerms().canDayClose) {
            await showPermDenied('لا تملك صلاحية إقفال اليوم. يرجى مراجعة الإدارة.');
            return;
        }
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
                                ? await window.dbReadSlice(['orders_all', 'purchases', 'expenses', 'bankTransfers', 'drawerTransfers', 'returns', 'hrExpenses', 'otherIncome'])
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
        <div class="report-subtitle">تقرير إقفال اليوم الكامل (Z-Report)</div>
        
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

        const dayTaxEnabled = window.MisterSmartPrint ? window.MisterSmartPrint.isTaxEnabled() : true;
        const showDayTaxRow = dayTaxEnabled || (window.MisterSmartPrint ? window.MisterSmartPrint.isNonZeroMoneyDisplay(totalTax) : true);

        if (window.MisterSmartPrint && typeof window.MisterSmartPrint.printReport === 'function') {
            const deliveryRowsModel = [];
            const dayDelivBox = document.getElementById('day-delivery-breakdown-container');
            if (dayDelivBox && dayDelivBox.children.length > 0) {
                for (const child of dayDelivBox.children) {
                    const spans = child.querySelectorAll('span');
                    if (spans.length >= 2) deliveryRowsModel.push({ cells: [spans[0].innerText, spans[1].innerText] });
                }
            }
            const adjRows = [];
            if (showDayTaxRow) adjRows.push({ cells: ['الضريبة', totalTax] });
            adjRows.push({ cells: ['المرتجعات', totalReturns] });
            adjRows.push({ cells: ['المصروفات', totalExpenses] });
            if (dayDropRowVisible) adjRows.push({ cells: ['المُرحَّل للخزينة', totalSafeDropsPrint] });
            if (dayTopRowVisible) adjRows.push({ cells: ['تغذية من الخزينة', totalSafeTopUpsPrint] });

            await window.MisterSmartPrint.printReport('day_closure', {
                logoBase64,
                model: {
                    title: 'تقرير إقفال اليوم الكامل (Z-Report)',
                    subtitle: managerName,
                    meta: [{ label: 'التاريخ والوقت', value: `${date} - ${datetime}` }],
                    tables: [
                        {
                            title: 'ملخص اليوم الكامل',
                            headers: ['البند', 'القيمة'],
                            rows: [
                                { cells: ['عدد الطلبات', String(totalOrders)] },
                                ...deliveryRowsModel,
                                { cells: ['إجمالي الكاش', totalCash] },
                                { cells: ['إجمالي الشبكة', totalNetwork] },
                                { cells: ['إجمالي الدخل', totalIncome] },
                            ],
                        },
                        {
                            title: showDayTaxRow ? 'الضريبة والتعديلات' : 'التعديلات والدرج',
                            headers: ['البند', 'القيمة'],
                            rows: adjRows,
                        },
                    ],
                    totals: [
                        { label: 'إجمالي المبيعات', value: totalSales, highlight: true },
                        { label: totalWithHSLabel, value: totalWithHS },
                        { label: 'رصيد الدرج', value: drawerTotal, highlight: true },
                    ],
                    notes: 'تم إقفال اليوم بالكامل — شكراً لجهود فريق العمل!',
                },
            });
            return;
        }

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

        const shiftTaxEnabled = window.MisterSmartPrint ? window.MisterSmartPrint.isTaxEnabled() : true;
        const showShiftTaxRow = shiftTaxEnabled || (window.MisterSmartPrint ? window.MisterSmartPrint.isNonZeroMoneyDisplay(tax) : true);

        if (window.MisterSmartPrint && typeof window.MisterSmartPrint.printReport === 'function') {
            const delivRows = [];
            if (shiftDeliveryContainer && shiftDeliveryContainer.children.length > 0) {
                for (const child of shiftDeliveryContainer.children) {
                    const spans = child.querySelectorAll('span');
                    if (spans.length >= 2) delivRows.push({ cells: [spans[0].innerText, spans[1].innerText] });
                }
            }
            const shiftTables = [
                {
                    title: 'مبيعات الوردية',
                    headers: ['البند', 'القيمة'],
                    rows: [
                        { cells: ['الرصيد الافتتاحي', floatCash] },
                        { cells: ['إجمالي الكاش', cashSales] },
                        { cells: ['إجمالي الشبكة', networkSales] },
                        ...delivRows,
                        { cells: ['إجمالي الدخل', totalIncome] },
                    ],
                },
            ];
            if (showShiftTaxRow) {
                shiftTables.push({
                    title: 'الضريبة',
                    headers: ['البند', 'القيمة'],
                    rows: [{ cells: ['الضريبة', tax] }],
                });
            }
            const adjShiftRows = [
                { cells: ['المرتجعات', returns] },
                { cells: ['المصروفات', expenses] },
            ];
            if (shiftDropVisible) adjShiftRows.push({ cells: ['المُرحَّل للخزينة', shiftDropsTxt] });
            if (shiftTopVisible) adjShiftRows.push({ cells: ['تغذية من الخزينة', shiftTopUpsTxt] });
            adjShiftRows.push({ cells: ['رصيد الدرج', drawer] });
            shiftTables.push({
                title: 'التعديلات والدرج',
                headers: ['البند', 'القيمة'],
                rows: adjShiftRows,
            });

            await window.MisterSmartPrint.printReport('shift_report', {
                logoBase64,
                model: {
                    title: 'تقرير إغلاق الوردية (Z-Report)',
                    subtitle: cashierName,
                    meta: [{ label: 'التاريخ والوقت', value: datetime }],
                    tables: shiftTables,
                    totals: [
                        { label: 'إجمالي المبيعات', value: grandTotal, highlight: true },
                        { label: 'رصيد الدرج', value: drawer, highlight: true },
                    ],
                    notes: 'تم إغلاق الوردية — شكراً لجهودكم!',
                },
            });
            return;
        }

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
                'orders_all', 'purchases', 'expenses', 'bankTransfers', 'drawerTransfers', 'returns', 'hrExpenses', 'otherIncome'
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
