const { ipcRenderer } = require('electron');

document.addEventListener('DOMContentLoaded', async () => {
    const core = window.CashierReportCore;
    const xf = (n) => (window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : Number(n).toFixed(2) + ' ر.س');
    const esc = (v) => (core ? core.escapeHtml(v) : String(v == null ? '' : v));

    // Elements
    const grid = document.getElementById('orders-grid');
    const searchInput = document.getElementById('order-search');
    const cashierFilter = document.getElementById('order-cashier-filter');
    const cashierFilterWrap = document.getElementById('order-cashier-filter-wrap');
    const cashierScopedBadge = document.getElementById('order-cashier-scoped-badge');
    const cashierScopedText = document.getElementById('order-cashier-scoped-text');
    const typeFilter = document.getElementById('order-type-filter');
    const periodFilter = document.getElementById('order-period-filter');
    const dateFilter = document.getElementById('order-date-filter');
    const dateFilterWrap = document.getElementById('order-date-filter-wrap');
    const activeFilterBar = document.getElementById('orders-active-filter-bar');
    const afbCashierEl = document.getElementById('orders-afb-cashier');
    const afbMetaEl = document.getElementById('orders-afb-meta');
    const afbClearBtn = document.getElementById('orders-afb-clear');

    // RBAC & Session (evaluated dynamically so live LAN/Cloud permission updates apply immediately)
    const isViewAllAllowed = () => (core ? core.canViewAllCashiers() : true);
    let ownerMeta = core ? core.getOwnerMetaSync() : { username: '', fullName: 'المدير العام' };
    let currentSessionUser = core ? core.getCurrentSessionUser(null, ownerMeta) : { id: '', name: '', role: '', isOwner: true };

    // State
    let allOrders = [];
    let allReturns = [];
    let allEmployees = [];
    let returnedIds = new Set();
    let cashierOptions = [];
    let filteredOrders = [];
    let currentSummary = null;
    let currentModalOrder = null;
    let loadedFullArchive = false;
    let loadSeq = 0;

    // Pagination State
    const PAGE_SIZE = 20;
    let currentPage = 1;

    function getActiveCashierKey() {
        if (!isViewAllAllowed() && core) {
            return core.getCurrentUserFilterKey(currentSessionUser, allEmployees, ownerMeta);
        }
        return cashierFilter ? (cashierFilter.value || 'all') : 'all';
    }

    function getActiveCashierMeta() {
        const key = getActiveCashierKey();
        if (key === 'all') {
            return { key: 'all', name: 'جميع الكواشير', label: 'جميع الكواشير' };
        }
        const hit = cashierOptions.find((opt) => opt.key === key);
        if (hit) return hit;
        if (!isViewAllAllowed()) {
            const myName = currentSessionUser.name || 'الكاشير';
            return { key, name: myName, label: myName };
        }
        return { key, name: key, label: key };
    }

    function setupCashierFilterUI() {
        if (!core) return;
        const canViewAll = isViewAllAllowed();
        cashierOptions = core.buildCashierOptions(allOrders, allEmployees, ownerMeta);

        if (!canViewAll) {
            if (cashierFilterWrap) cashierFilterWrap.style.display = 'none';
            if (cashierScopedBadge) {
                const myName = currentSessionUser.name || 'الكاشير';
                cashierScopedBadge.style.display = 'inline-flex';
                cashierScopedBadge.setAttribute('data-active-cashier-label', myName);
                if (cashierScopedText) cashierScopedText.textContent = `عملياتك فقط: ${myName}`;
            }
            return;
        }

        if (cashierFilterWrap) cashierFilterWrap.style.display = '';
        if (cashierScopedBadge) {
            cashierScopedBadge.style.display = 'none';
            cashierScopedBadge.setAttribute('data-active-cashier-label', '');
        }
        if (!cashierFilter) return;

        const prevVal = cashierFilter.value || 'all';
        cashierFilter.innerHTML = '';
        cashierOptions.forEach((opt) => {
            const el = document.createElement('option');
            el.value = opt.key;
            el.textContent = opt.label;
            cashierFilter.appendChild(el);
        });

        if (cashierOptions.some((o) => o.key === prevVal)) {
            cashierFilter.value = prevVal;
        } else {
            cashierFilter.value = 'all';
        }
        if (typeof cashierFilter.refreshModernSelect === 'function') {
            cashierFilter.refreshModernSelect();
        }
    }

    // Load Data (fast for 'today', complete archive for wider periods, silent on live background sync)
    async function loadData(opts = {}) {
        const forceReload = typeof opts === 'boolean' ? opts : Boolean(opts.forceReload);
        const silent = typeof opts === 'object' && opts !== null && opts.silent === true;
        const period = periodFilter ? periodFilter.value : 'today';
        const needsAll = period !== 'today';
        const mySeq = ++loadSeq;

        if (!silent && grid && (!allOrders.length || forceReload || (needsAll && !loadedFullArchive))) {
            grid.innerHTML = Array(8).fill(`
                <div class="skeleton-card" style="height: 180px;">
                    <div class="skeleton-content">
                        <div class="skeleton-line medium" style="margin-bottom: 12px;"></div>
                        <div class="skeleton-line full" style="margin-bottom: 8px;"></div>
                        <div class="skeleton-line short" style="margin-bottom: 8px;"></div>
                        <div class="skeleton-line full" style="margin-bottom: 16px;"></div>
                        <div class="skeleton-line medium"></div>
                    </div>
                </div>
            `).join('');
        }

        const [ordersRes, sliceDb, fetchedOwner] = await Promise.all([
            ipcRenderer.invoke(needsAll ? 'db-get-orders-all' : 'db-get-orders').catch(() => []),
            window.dbReadSlice(['returns', 'employees']).catch(() => ({})),
            core ? core.fetchOwnerMeta() : Promise.resolve(ownerMeta),
        ]);

        if (mySeq !== loadSeq) return; // Discard stale response from earlier overlapping request

        ownerMeta = fetchedOwner || ownerMeta;
        if (core) currentSessionUser = core.getCurrentSessionUser(null, ownerMeta);

        allOrders = Array.isArray(ordersRes) ? ordersRes : [];
        allOrders.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
        loadedFullArchive = needsAll;

        allReturns = Array.isArray(sliceDb && sliceDb.returns) ? sliceDb.returns : [];
        allEmployees = Array.isArray(sliceDb && sliceDb.employees) ? sliceDb.employees : [];
        returnedIds = core
            ? core.buildReturnedIdsSet(allReturns)
            : new Set(allReturns.flatMap((r) => [r && r.origId, r && r.orderId].filter(Boolean).map(String)));

        setupCashierFilterUI();
        if (!silent) currentPage = 1;
        renderOrders();
    }

    function updateActiveFilterBanner(summary) {
        if (!activeFilterBar) return;
        const canViewAll = isViewAllAllowed();
        const cKey = getActiveCashierKey();
        const cMeta = getActiveCashierMeta();
        const fPeriod = periodFilter ? periodFilter.value : 'all';
        const periodText = core
            ? core.getPeriodLabel(fPeriod, { singleDate: dateFilter ? dateFilter.value : '' })
            : fPeriod;

        if (!canViewAll || cKey !== 'all') {
            activeFilterBar.style.display = 'flex';
            if (afbCashierEl) afbCashierEl.textContent = cMeta.name;
            if (afbMetaEl) {
                afbMetaEl.textContent = `${periodText} • ${filteredOrders.length} طلب (${summary.completedCount} مكتمل / ${summary.returnedCount} مسترجع) • صافي المبيعات: ${xf(summary.grossSales)}`;
            }
            if (afbClearBtn) {
                afbClearBtn.style.display = canViewAll ? 'inline-flex' : 'none';
            }
        } else {
            activeFilterBar.style.display = 'none';
        }
    }

    function renderOrders() {
        if (!grid) return;
        grid.innerHTML = '';

        const sq = searchInput ? searchInput.value.toLowerCase().trim() : '';
        const fType = typeFilter ? typeFilter.value : 'all';
        const fPeriod = periodFilter ? periodFilter.value : 'all';
        const fDate = dateFilter ? dateFilter.value : '';
        const fCashier = getActiveCashierKey();

        const empIdx = core ? core.buildEmployeeIndexes(allEmployees) : null;

        filteredOrders = allOrders.filter((o) => {
            const resolved = core
                ? core.resolveOrderCashier(o, empIdx, ownerMeta)
                : { key: 'all', name: o.cashier || o.emp || 'الكاشير' };

            if (fCashier !== 'all' && resolved.key !== fCashier) {
                return false;
            }

            if (sq) {
                const haystack = [
                    o.orderId,
                    o.customer,
                    o.customerName,
                    o.paymentMethod,
                    o.type,
                    resolved.name,
                    o.cashier,
                    o.emp,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!haystack.includes(sq)) return false;
            }

            const matchType = fType === 'all' || (o.type && String(o.type).includes(fType));
            if (!matchType) return false;

            if (fPeriod !== 'all') {
                if (core) {
                    return core.isTimestampInPeriod(o, fPeriod, { singleDate: fDate });
                }
                if (fPeriod === 'custom' && fDate) {
                    const d = new Date(o.timestamp || o.date);
                    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                    return ds === fDate;
                }
                if (window.isDateInPeriod) {
                    return window.isDateInPeriod(o.timestamp || o.date, fPeriod);
                }
            }
            return true;
        });

        // Filter returns matching the selected period for accurate report summary
        const periodReturns = allReturns.filter((r) => {
            if (fPeriod === 'all') return true;
            if (core) return core.isTimestampInPeriod(r.timestamp || r.date, fPeriod, { singleDate: fDate });
            return true;
        });

        currentSummary = core
            ? core.computeOrdersSummary(filteredOrders, periodReturns, {
                employees: allEmployees,
                ownerMeta,
                returnedIds,
                ordersLookup: allOrders,
                cashierFilterKey: fCashier,
            })
            : {
                totalOrders: filteredOrders.length,
                completedCount: filteredOrders.filter((o) => !returnedIds.has(String(o.orderId))).length,
                returnedCount: filteredOrders.filter((o) => returnedIds.has(String(o.orderId))).length,
                grossSales: filteredOrders.reduce((s, o) => s + (returnedIds.has(String(o.orderId)) ? 0 : (Number(o.total) || 0)), 0),
                cashSales: 0,
                networkSales: 0,
                deliveryUnpaidSales: 0,
                returnsCount: 0,
                returnsTotal: 0,
                perCashier: [],
            };

        // Update Live KPI Strip
        const statCountEl = document.getElementById('orders-stat-count');
        const statTotalEl = document.getElementById('orders-stat-total');
        const statDoneEl = document.getElementById('orders-stat-done');
        const statRetEl = document.getElementById('orders-stat-returned');
        if (statCountEl) statCountEl.textContent = String(currentSummary.totalOrders);
        if (statTotalEl) statTotalEl.textContent = xf(currentSummary.grossSales);
        if (statDoneEl) statDoneEl.textContent = String(currentSummary.completedCount);
        if (statRetEl) statRetEl.textContent = String(currentSummary.returnedCount);

        updateActiveFilterBanner(currentSummary);

        const total = filteredOrders.length;
        const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
        if (currentPage > totalPages) currentPage = totalPages;

        if (total === 0) {
            grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:50px;color:var(--text-muted)">
                <i class="ph ph-receipt" style="font-size:48px;opacity:0.5;margin-bottom:10px"></i>
                <p>لا توجد طلبات مسجلة أو مطابقة لخيارات الفلترة الحالية</p>
            </div>`;
            _renderPagination(0, 0, 0);
            return;
        }

        const start = (currentPage - 1) * PAGE_SIZE;
        const pageItems = filteredOrders.slice(start, start + PAGE_SIZE);

        const fragment = document.createDocumentFragment();
        pageItems.forEach((o) => {
            const isReturned = core ? core.isOrderReturned(o, returnedIds) : returnedIds.has(String(o.orderId));
            const statusClass = isReturned ? 'returned' : 'done';
            const statusText = isReturned ? 'مسترجع' : 'مكتمل';
            const resolved = core
                ? core.resolveOrderCashier(o, empIdx, ownerMeta)
                : { name: o.cashier || o.emp || 'غير محدد' };

            let itemsHtml = '';
            if (o.items && Array.isArray(o.items)) {
                o.items.slice(0, 4).forEach((itm) => {
                    const img = itm.image || itm.imgSrc || 'placeholder.svg';
                    itemsHtml += `<img src="${esc(img)}" title="${esc(itm.name)} (x${Number(itm.qty) || 1})" onerror="this.src='placeholder.svg'">`;
                });
                if (o.items.length > 4) {
                    itemsHtml += `<div class="oc-more-items">+${o.items.length - 4}</div>`;
                }
            }

            const tStr = o.date || new Date(o.timestamp || Date.now()).toLocaleString('ar-SA-u-nu-latn');
            const safeOrderIdAttr = esc(String(o.orderId || '')).replace(/'/g, '&#39;');
            const card = document.createElement('div');
            card.className = 'order-card';
            card.innerHTML = `
                <div class="oc-header">
                    <span class="oc-id">${esc(o.orderId)}</span>
                    <span class="oc-status ${statusClass}">${statusText}</span>
                </div>
                <div class="oc-body" onclick="openOrderDetails('${safeOrderIdAttr}')">
                    <p>المبلغ <span class="price">${xf(o.total)}</span></p>
                    <p>تاريخ ووقت <span style="font-size:12px">${esc(tStr)}</span></p>
                    <p>نوع وحالة <span style="color:var(--accent-blue)">${esc(o.type || 'عام')} - ${esc(o.paymentMethod || 'كاش')}</span></p>
                    <div class="oc-items">${itemsHtml}</div>
                </div>
                <div class="oc-footer">
                    <div style="display:flex;gap:8px;align-items:center;">
                        <button class="btn-card-edit" onclick="editOrder('${safeOrderIdAttr}')">
                            <i class="ph ph-pencil-simple"></i> تعديل
                        </button>
                        <button class="btn-card-return" ${isReturned ? 'disabled' : ''} onclick="gotoReturn('${safeOrderIdAttr}')">
                            <i class="ph ph-arrow-u-down-left"></i> ${isReturned ? 'تم الإرجاع' : 'مرتجع / استرداد'}
                        </button>
                    </div>
                    <span class="oc-cashier-tag" title="الكاشير منفّذ الطلب"><i class="ph-fill ph-user"></i> ${esc(resolved.name)}</span>
                </div>
            `;
            fragment.appendChild(card);
        });
        grid.appendChild(fragment);
        _renderPagination(currentPage, totalPages, total);
    }

    /** يرسم شريط Pagination تحت الشبكة */
    function _renderPagination(page, totalPages, total) {
        let bar = document.getElementById('orders-pagination-bar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'orders-pagination-bar';
            bar.className = 'orders-pg-bar no-print';
            grid.parentElement.appendChild(bar);
        }
        if (totalPages <= 1) { bar.innerHTML = ''; return; }

        const start = (page - 1) * PAGE_SIZE + 1;
        const end = Math.min(page * PAGE_SIZE, total);

        let html = `<span class="orders-pg-info">صفحة ${page}/${totalPages} (عرض ${start}–${end} من ${total})</span>`;
        html += `<button type="button" class="orders-pg-btn" id="pg-first" ${page === 1 ? 'disabled' : ''}>&#171;</button>`;
        html += `<button type="button" class="orders-pg-btn" id="pg-prev"  ${page === 1 ? 'disabled' : ''}>‹</button>`;

        const range = 2;
        for (let i = Math.max(1, page - range); i <= Math.min(totalPages, page + range); i++) {
            html += `<button type="button" class="orders-pg-btn pg-num${i === page ? ' active' : ''}" data-p="${i}">${i}</button>`;
        }

        html += `<button type="button" class="orders-pg-btn" id="pg-next" ${page === totalPages ? 'disabled' : ''}>›</button>`;
        html += `<button type="button" class="orders-pg-btn" id="pg-last" ${page === totalPages ? 'disabled' : ''}>&#187;</button>`;

        bar.innerHTML = html;
        bar.querySelector('#pg-first')?.addEventListener('click', () => { currentPage = 1; renderOrders(); });
        bar.querySelector('#pg-prev')?.addEventListener('click', () => { currentPage--; renderOrders(); });
        bar.querySelector('#pg-next')?.addEventListener('click', () => { currentPage++; renderOrders(); });
        bar.querySelector('#pg-last')?.addEventListener('click', () => { currentPage = totalPages; renderOrders(); });
        bar.querySelectorAll('.pg-num').forEach((b) =>
            b.addEventListener('click', () => { currentPage = Number(b.dataset.p); renderOrders(); })
        );
    }

    // Export Reports (Excel CSV + A4 PDF + Structured Direct Print)
    window.resetOrdersCashierFilter = function () {
        if (!isViewAllAllowed() || !cashierFilter) return;
        cashierFilter.value = 'all';
        if (typeof cashierFilter.refreshModernSelect === 'function') {
            cashierFilter.refreshModernSelect();
        }
        currentPage = 1;
        renderOrders();
    };

    window.exportOrdersExcel = function () {
        if (!filteredOrders.length) {
            alert('لا توجد طلبات مطابقة للتصدير حالياً.');
            return;
        }
        const cMeta = getActiveCashierMeta();
        const fPeriod = periodFilter ? periodFilter.value : 'all';
        const periodLabel = core
            ? core.getPeriodLabel(fPeriod, { singleDate: dateFilter ? dateFilter.value : '' })
            : fPeriod;
        if (core) {
            core.exportOrdersCSV({
                orders: filteredOrders,
                returns: allReturns,
                returnedIds,
                employees: allEmployees,
                ownerMeta,
                reportTitle: 'تقرير سجل الطلبات',
                filenamePrefix: 'سجل_الطلبات',
                cashierName: cMeta.name,
                cashierLabel: cMeta.label,
                periodLabel,
                includeStatus: true,
            });
        }
    };

    window.exportOrdersPDF = async function () {
        if (!filteredOrders.length) {
            alert('لا توجد طلبات مطابقة لتصديرها كـ PDF.');
            return;
        }
        const cMeta = getActiveCashierMeta();
        const fPeriod = periodFilter ? periodFilter.value : 'all';
        const periodLabel = core
            ? core.getPeriodLabel(fPeriod, { singleDate: dateFilter ? dateFilter.value : '' })
            : fPeriod;
        const periodReturns = allReturns.filter((r) =>
            fPeriod === 'all' || !core ? true : core.isTimestampInPeriod(r.timestamp || r.date, fPeriod, { singleDate: dateFilter ? dateFilter.value : '' })
        );
        if (core) {
            await core.exportCashierReportPDF({
                orders: filteredOrders,
                returns: periodReturns,
                returnedIds,
                summary: currentSummary,
                employees: allEmployees,
                ownerMeta,
                reportTitle: cMeta.key === 'all' ? 'تقرير سجل الطلبات — جميع الكواشير' : `تقرير سجل طلبات الكاشير — ${cMeta.name}`,
                filenamePrefix: 'تقرير_سجل_الطلبات',
                cashierKey: cMeta.key,
                cashierName: cMeta.name,
                cashierLabel: cMeta.label,
                periodLabel,
                issuerName: currentSessionUser.name || 'المدير العام',
                includeStatus: true,
            });
        } else {
            window.print();
        }
    };

    // Build complete printable table on beforeprint so direct print includes ALL filtered orders
    window.addEventListener('beforeprint', () => {
        const container = document.getElementById('orders-print-report');
        if (!container) return;
        const empIdx = core ? core.buildEmployeeIndexes(allEmployees) : null;
        const cMeta = getActiveCashierMeta();
        const summary = currentSummary || { completedCount: 0, returnedCount: 0, grossSales: 0, cashSales: 0, networkSales: 0, deliveryUnpaidSales: 0 };

        const rowsHtml = filteredOrders.map((o, idx) => {
            const resolved = core ? core.resolveOrderCashier(o, empIdx, ownerMeta) : { name: o.cashier || o.emp || 'غير محدد' };
            const isRet = core ? core.isOrderReturned(o, returnedIds) : returnedIds.has(String(o.orderId));
            const itemsTxt = core ? core.formatOrderItemsSummary(o) : '—';
            const tStr = o.date || new Date(o.timestamp || Date.now()).toLocaleString('ar-SA-u-nu-latn');
            return `
                <tr>
                    <td>${idx + 1}</td>
                    <td><strong>${esc(o.orderId)}</strong></td>
                    <td>${esc(tStr)}</td>
                    <td><strong>${esc(resolved.name)}</strong></td>
                    <td>${esc(o.type || 'محلي')}</td>
                    <td>${esc(o.paymentMethod || '—')}</td>
                    <td>${isRet ? 'مسترجع' : 'مكتمل'}</td>
                    <td style="font-size:11px;">${esc(itemsTxt)}</td>
                    <td><strong>${xf(o.total)}</strong></td>
                </tr>
            `;
        }).join('');

        container.innerHTML = `
            <div style="margin-bottom:10px; font-weight:800; font-size:13px; text-align:right;">
                الكاشير: ${esc(cMeta.label)} | إجمالي الطلبات: ${filteredOrders.length} (مكتملة: ${summary.completedCount} | مسترجعة: ${summary.returnedCount}) | صافي المبيعات: ${xf(summary.grossSales)}
            </div>
            <table>
                <thead>
                    <tr>
                        <th>#</th>
                        <th>رقم الطلب</th>
                        <th>التاريخ والوقت</th>
                        <th>الكاشير</th>
                        <th>النوع</th>
                        <th>الدفع</th>
                        <th>الحالة</th>
                        <th>الأصناف</th>
                        <th>الإجمالي</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml || '<tr><td colspan="9" style="text-align:center;">لا توجد طلبات</td></tr>'}
                </tbody>
                <tfoot>
                    <tr>
                        <td colspan="5"><strong>الإجمالي الكلي (المكتملة فقط: ${summary.completedCount})</strong></td>
                        <td colspan="3">كاش: ${xf(summary.cashSales)} | شبكة: ${xf(summary.networkSales)}${summary.deliveryUnpaidSales > 0 ? ' | توصيل: ' + xf(summary.deliveryUnpaidSales) : ''}</td>
                        <td><strong>${xf(summary.grossSales)}</strong></td>
                    </tr>
                </tfoot>
            </table>
        `;
    });

    window.addEventListener('afterprint', () => {
        const container = document.getElementById('orders-print-report');
        if (container) container.innerHTML = '';
    });

    // Modal Details Logic
    window.openOrderDetails = function (orderId) {
        const order = allOrders.find((o) => String(o.orderId) === String(orderId));
        if (!order) return;

        currentModalOrder = order;
        const modal = document.getElementById('orderDetailsModal');
        const resolved = core
            ? core.resolveOrderCashier(order, allEmployees, ownerMeta)
            : { name: order.cashier || order.emp || 'غير محدد' };

        document.getElementById('mod-order-id').innerText = order.orderId;
        document.getElementById('mod-date').innerText = order.date || new Date(order.timestamp || Date.now()).toLocaleString('ar-SA-u-nu-latn');
        document.getElementById('mod-method').innerText = order.paymentMethod || 'غير محدد';
        document.getElementById('mod-cashier').innerText = resolved.name;
        document.getElementById('mod-type').innerText = order.type || 'عام';

        const editedWrap = document.getElementById('mod-edited-wrap');
        const editedByEl = document.getElementById('mod-edited-by');
        if (editedWrap && editedByEl) {
            if (order.editedBy) {
                editedWrap.style.display = '';
                editedByEl.innerText = order.editedBy;
            } else {
                editedWrap.style.display = 'none';
            }
        }

        const taxCfg = window.MisterSmartPrint ? window.MisterSmartPrint.getSystemTaxConfig() : (() => {
            try {
                const sSet = JSON.parse(localStorage.getItem('restaurant_settings') || '{}');
                const raw = sSet.taxRate === null || sSet.taxRate === undefined ? '' : String(sSet.taxRate).trim();
                const r = raw === '' ? NaN : parseFloat(raw);
                return { enabled: Number.isFinite(r) && r > 0, ratio: Number.isFinite(r) && r > 0 ? r / 100 : 0, percent: Number.isFinite(r) && r > 0 ? r : 0 };
            } catch (_) { return { enabled: false, ratio: 0, percent: 0 }; }
        })();

        const taxRowEl = document.getElementById('mod-tax-row');
        const taxAmt = taxCfg.enabled ? ((Number(order.total) || 0) - ((Number(order.total) || 0) / (1 + taxCfg.ratio))) : 0;
        if (taxRowEl) taxRowEl.style.display = taxCfg.enabled ? '' : 'none';
        document.getElementById('mod-tax').innerText = xf(taxAmt);
        document.getElementById('mod-total').innerText = xf(order.total);

        const listContainer = document.getElementById('mod-items-list');
        listContainer.innerHTML = '';
        if (order.items && Array.isArray(order.items)) {
            order.items.forEach((itm) => {
                const tr = document.createElement('div');
                tr.className = 'om-item-row';
                const img = itm.image || itm.imgSrc || 'placeholder.svg';
                tr.innerHTML = `
                    <img src="${esc(img)}" class="om-item-img" onerror="this.src='placeholder.svg'">
                    <div class="om-item-info">
                        <h4>${esc(itm.name)}</h4>
                        <p>الكمية: ${Number(itm.qty) || 0} × ${xf(itm.price)}</p>
                    </div>
                    <div class="om-item-price">
                        ${xf((Number(itm.qty) || 0) * (Number(itm.price) || 0))}
                    </div>
                `;
                listContainer.appendChild(tr);
            });
        }

        const btnRet = document.getElementById('btn-return-modal');
        const isRet = core ? core.isOrderReturned(order, returnedIds) : returnedIds.has(String(order.orderId));
        if (isRet) {
            btnRet.style.display = 'none';
        } else {
            btnRet.style.display = 'flex';
            btnRet.onclick = () => { gotoReturn(order.orderId); };
        }

        window.openModalLayer(modal);
    };

    window.closeOrderDetails = function () {
        const modal = document.getElementById('orderDetailsModal');
        window.closeModalLayer(modal);
        currentModalOrder = null;
    };

    window.gotoReturn = function (orderId) {
        window.location.href = 'returns.html?orderId=' + encodeURIComponent(orderId);
    };

    window.editOrder = function (orderId) {
        const order = allOrders.find((o) => String(o.orderId) === String(orderId));
        if (!order) {
            alert('لم يتم العثور على الطلب للتعديل.');
            return;
        }
        try {
            localStorage.setItem('pos_order_edit_draft', JSON.stringify({
                source: 'orders-history',
                orderId: order.orderId,
                type: order.type || 'محلي',
                paymentMethod: order.paymentMethod || 'كاش',
                items: Array.isArray(order.items) ? order.items : [],
                timestamp: order.timestamp || Date.now(),
                date: order.date,
                uuid: order.uuid,
                icv: order.icv,
                pih: order.pih,
                invoiceHash: order.invoiceHash,
                cashier: order.cashier || order.emp || '',
                cashierId: order.cashierId || '',
                cashierUsername: order.cashierUsername || ''
            }));
            window.location.href = 'pos.html?edit=1';
        } catch (e) {
            console.error('Failed to prepare order edit draft', e);
            alert('تعذر فتح الطلب للتعديل.');
        }
    };

    window.printOrder = async function () {
        if (!currentModalOrder) return;

        try {
            const thermalReceipt = window.MisterCasherReceipt;
            if (!thermalReceipt || typeof thermalReceipt.printCustomerReceipt !== 'function') {
                throw new Error('وحدة طباعة الفواتير غير محمّلة.');
            }
            const printCustomerReceipt = thermalReceipt.printCustomerReceipt;

            const items = currentModalOrder.items || [];
            const subtotal = items.reduce((sum, item) => sum + ((item.qty || 0) * (item.price || 0)), 0);
            const discount = Number(currentModalOrder.discount) || 0;

            const taxCfg = window.MisterSmartPrint ? window.MisterSmartPrint.getSystemTaxConfig() : { enabled: false, ratio: 0, percent: 0 };
            const total = Number(currentModalOrder.total) || Math.max(0, subtotal - discount);
            const taxAmount = taxCfg.enabled ? (total - (total / (1 + taxCfg.ratio))) : 0;

            const paymentMethod = currentModalOrder.paymentMethod || 'نقدي';
            const paymentLabel = paymentMethod === 'cash' || paymentMethod === 'نقدي' ? 'نقدي (كاش)' :
                paymentMethod === 'card' || paymentMethod === 'شبكة' ? 'بطاقة (شبكة)' : paymentMethod;

            let itemsHtml = '';
            items.forEach((item) => {
                const itemTotal = (item.qty || 0) * (item.price || 0);
                itemsHtml += `
                    <tr style="border-bottom: 1px dashed #ddd;">
                        <td class="item-name" style="padding: 2mm 0; text-align: right;">${esc(item.name || '')}</td>
                        <td class="item-qty" style="padding: 2mm 0; text-align: center; font-weight: 700;">${item.qty || 0}</td>
                        <td class="item-price" style="padding: 2mm 0; text-align: left; font-weight: 600;">${formatCurrency(itemTotal)}</td>
                    </tr>
                `;
            });

            const cleanOrderId = window.MisterSmartPrint
                ? window.MisterSmartPrint.normalizeOrderIdDisplay(currentModalOrder.orderId)
                : String(currentModalOrder.orderId || '');

            const receiptSnap = {
                orderType: currentModalOrder.type || 'محلي',
                tableText: currentModalOrder.table ? 'لـ: ' + currentModalOrder.table : '',
                orderId: cleanOrderId,
                date: currentModalOrder.date || new Date(currentModalOrder.timestamp || Date.now()).toLocaleString('ar-SA-u-nu-latn'),
                cashierName: currentModalOrder.cashier || currentModalOrder.emp || '',
                itemsHtml: itemsHtml,
                subtotalText: formatCurrency(taxCfg.enabled ? (total - taxAmount + discount) : subtotal),
                totalText: formatCurrency(total),
                discountText: discount > 0 ? formatCurrency(discount) : formatCurrency(0),
                taxEnabled: taxCfg.enabled,
                taxLabel: taxCfg.enabled ? `قيمة الضريبة المضافة ${taxCfg.percent}%:` : '',
                taxText: taxCfg.enabled ? formatCurrency(taxAmount) : '',
                paymentText: paymentLabel,
                qrSrc: '',
                notesText: currentModalOrder.notes || currentModalOrder.orderNotes || ''
            };

            await printCustomerReceipt(receiptSnap, '', { forcePrint: true });
        } catch (e) {
            console.error('❌ Reprint failed:', e);
            alert('حدث خطأ أثناء إعادة الطباعة: ' + e.message);
        }
    };

    window.printOrderWaiterSlips = async function () {
        if (!currentModalOrder || !window.MisterSmartPrint) return;
        try {
            const slice = await window.dbReadSlice(['products', 'categories']);
            const prods = Array.isArray(slice && slice.products) ? slice.products : [];
            const cats = Array.isArray(slice && slice.categories) ? slice.categories : [];
            const results = await window.MisterSmartPrint.printWaiterTickets(currentModalOrder, prods, cats, {
                orderTypeLabel: currentModalOrder.type || 'محلي',
                tableText: currentModalOrder.table ? 'طاولة: ' + currentModalOrder.table : '',
            });
            if (!results || results.length === 0) {
                alert('طباعة فواتير المباشر متوقفة في الإعدادات أو لا توجد أصناف مشمولة في هذا الطلب.');
            }
        } catch (e) {
            console.error('❌ Waiter slips reprint failed:', e);
            alert('تعذرت طباعة فواتير المباشر: ' + e.message);
        }
    };

    function formatCurrency(amount) {
        if (window.MisterCasherCurrency) {
            return MisterCasherCurrency.format(amount || 0);
        }
        return Number(amount || 0).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }) + ' ر.س';
    }

    // Events
    let _ordersSearchTimer;
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            clearTimeout(_ordersSearchTimer);
            _ordersSearchTimer = setTimeout(() => { currentPage = 1; renderOrders(); }, 250);
        });
    }
    if (cashierFilter) {
        cashierFilter.addEventListener('change', () => { currentPage = 1; renderOrders(); });
    }
    if (typeFilter) {
        typeFilter.addEventListener('change', () => { currentPage = 1; renderOrders(); });
    }
    if (periodFilter) {
        periodFilter.addEventListener('change', async (e) => {
            const val = e.target.value;
            const isCustom = val === 'custom';
            if (dateFilterWrap) {
                dateFilterWrap.style.display = isCustom ? 'inline-block' : 'none';
            } else if (dateFilter) {
                dateFilter.style.display = isCustom ? 'inline-block' : 'none';
            }
            if (isCustom && dateFilter && typeof dateFilter.refreshModernDate === 'function') {
                dateFilter.refreshModernDate();
            }
            if (val !== 'today' && !loadedFullArchive) {
                await loadData(false);
            } else {
                currentPage = 1;
                renderOrders();
            }
        });
    }
    if (dateFilter) {
        dateFilter.addEventListener('change', () => { currentPage = 1; renderOrders(); });
    }

    const detailsModalEl = document.getElementById('orderDetailsModal');
    if (detailsModalEl) {
        detailsModalEl.addEventListener('click', (e) => {
            if (e.target === detailsModalEl) window.closeOrderDetails();
        });
    }

    // Initial
    await loadData({ forceReload: true, silent: false });

    if (typeof window.registerPosDatabaseRefresh === 'function') {
        window.registerPosDatabaseRefresh(() => loadData({ forceReload: false, silent: true }));
    }

    // Live LAN / Cloud settings & RBAC permission updates without page reload
    function handleLiveSettingsUpdate(ev) {
        const keys = ev && ev.detail && Array.isArray(ev.detail.keys) ? ev.detail.keys : null;
        if (keys && !keys.some((k) => k === 'system_roles' || k === 'currentUser' || k === 'restaurant_settings')) {
            return;
        }
        if (core) currentSessionUser = core.getCurrentSessionUser(null, ownerMeta);
        setupCashierFilterUI();
        renderOrders();
    }
    window.addEventListener('mc-settings-updated', handleLiveSettingsUpdate);
    window.addEventListener('storage', (ev) => {
        if (!ev || !ev.key || ev.key === 'system_roles' || ev.key === 'currentUser' || ev.key === 'restaurant_settings') {
            handleLiveSettingsUpdate(null);
        }
    });
});
