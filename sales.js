const { ipcRenderer } = require('electron');

let allSalesOrders = [];
let salesRawOrders = [];
let filteredSalesOrders = [];
let salesEmployees = [];
let salesDeliveryCompanies = [];
let salesReturns = [];
let salesReturnedIds = new Set();
let salesOwnerMeta = { username: '', fullName: 'المدير العام' };
let salesCashierOptions = [];
let salesCurrentSummary = null;
let salesLoadSeq = 0;

const SALES_PAGE_SIZE = 25;
let salesCurrentPage = 1;
let _salesSearchTimer;

function getSalesCore() {
    return window.CashierReportCore || null;
}

function salesEsc(v) {
    const core = getSalesCore();
    return core ? core.escapeHtml(v) : String(v == null ? '' : v);
}

function getSalesCanViewAll() {
    const core = getSalesCore();
    return core ? core.canViewAllCashiers() : true;
}

function getSalesCurrentUser() {
    const core = getSalesCore();
    return core ? core.getCurrentSessionUser(null, salesOwnerMeta) : { id: '', name: '', role: '', isOwner: true };
}

function getActiveSalesCashierKey() {
    const core = getSalesCore();
    if (!getSalesCanViewAll() && core) {
        return core.getCurrentUserFilterKey(getSalesCurrentUser(), salesEmployees, salesOwnerMeta);
    }
    const sel = document.getElementById('sales-cashier-filter');
    return sel ? (sel.value || 'all') : 'all';
}

function getActiveSalesCashierMeta() {
    const key = getActiveSalesCashierKey();
    if (key === 'all') {
        return { key: 'all', name: 'جميع الكواشير', label: 'جميع الكواشير' };
    }
    const found = salesCashierOptions.find((opt) => opt.key === key);
    if (found) return found;
    if (!getSalesCanViewAll()) {
        const me = getSalesCurrentUser().name || 'الكاشير';
        return { key, name: me, label: me };
    }
    return { key, name: key, label: key };
}

function getSalesPeriodCustomRange() {
    return {
        from: document.getElementById('sales-date-from')?.value || '',
        to: document.getElementById('sales-date-to')?.value || '',
    };
}

function setupSalesCashierFilterUI(sourceOrders) {
    const core = getSalesCore();
    if (!core) return;
    const canViewAll = getSalesCanViewAll();
    const wrap = document.getElementById('sales-cashier-filter-wrap');
    const sel = document.getElementById('sales-cashier-filter');
    const badge = document.getElementById('sales-cashier-scoped-badge');
    const badgeText = document.getElementById('sales-cashier-scoped-text');

    salesCashierOptions = core.buildCashierOptions(sourceOrders || allSalesOrders, salesEmployees, salesOwnerMeta);

    if (!canViewAll) {
        if (wrap) wrap.style.display = 'none';
        if (badge) {
            const myName = getSalesCurrentUser().name || 'الكاشير';
            badge.style.display = 'inline-flex';
            badge.setAttribute('data-active-cashier-label', myName);
            if (badgeText) badgeText.textContent = `عملياتك فقط: ${myName}`;
        }
        return;
    }

    if (wrap) wrap.style.display = '';
    if (badge) {
        badge.style.display = 'none';
        badge.setAttribute('data-active-cashier-label', '');
    }
    if (!sel) return;

    const prevVal = sel.value || 'all';
    sel.innerHTML = '';
    salesCashierOptions.forEach((opt) => {
        const el = document.createElement('option');
        el.value = opt.key;
        el.textContent = opt.label;
        sel.appendChild(el);
    });

    if (salesCashierOptions.some((o) => o.key === prevVal)) {
        sel.value = prevVal;
    } else {
        sel.value = 'all';
    }
    if (typeof sel.refreshModernSelect === 'function') {
        sel.refreshModernSelect();
    }
}

// Auto-fix negative split values in database
async function autoFixNegativeSplitValues() {
    try {
        const db = await window.dbReadSlice(['orders']);
        const orders = db.orders || [];

        let fixedCount = 0;
        orders.forEach((order) => {
            const total = Number(order.total) || 0;
            const splitCash = Number(order.splitCash) || 0;
            const splitNetwork = Number(order.splitNetwork) || 0;
            const pm = (order.paymentMethod || '').trim();

            if (pm === 'مجزأ') {
                let needsFix = false;
                let newCash = splitCash;
                let newNetwork = splitNetwork;

                if (splitNetwork < 0) {
                    newNetwork = 0;
                    newCash = total;
                    needsFix = true;
                }
                if (splitCash < 0) {
                    newCash = 0;
                    newNetwork = total;
                    needsFix = true;
                }
                if (Math.abs((newCash + newNetwork) - total) > 0.01) {
                    newNetwork = total - newCash;
                    if (newNetwork < 0) {
                        newNetwork = 0;
                        newCash = total;
                    }
                    needsFix = true;
                }
                if (splitCash === 0 && splitNetwork === 0 && total > 0) {
                    newCash = total;
                    newNetwork = 0;
                    needsFix = true;
                }

                if (needsFix) {
                    order.splitCash = Math.round(newCash * 100) / 100;
                    order.splitNetwork = Math.round(newNetwork * 100) / 100;
                    fixedCount++;
                }
            }
        });

        if (fixedCount > 0) {
            await window.dbWrite(db);
        }
    } catch (error) {
        console.error('[Auto-Fix] Error:', error);
    }
}

function syncClearSalesButtonVisibility() {
    const core = getSalesCore();
    const clearBtn = document.getElementById('btn-clear-sales');
    if (clearBtn && core) {
        clearBtn.style.display = core.canClearSales() ? '' : 'none';
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    syncClearSalesButtonVisibility();

    await loadSales({ silent: false });

    if (typeof window.registerPosDatabaseRefresh === 'function') {
        window.registerPosDatabaseRefresh(() => loadSales({ silent: true }));
    }

    // Live LAN / Cloud settings & RBAC permission updates without page reload
    function handleSalesLiveSettingsUpdate(ev) {
        const keys = ev && ev.detail && Array.isArray(ev.detail.keys) ? ev.detail.keys : null;
        if (keys && !keys.some((k) => k === 'system_roles' || k === 'currentUser' || k === 'restaurant_settings')) {
            return;
        }
        syncClearSalesButtonVisibility();
        setupSalesCashierFilterUI(salesRawOrders.length ? salesRawOrders : allSalesOrders);
        const searchStr = document.getElementById('sales-search')?.value.toLowerCase().trim() || '';
        renderSalesTable(searchStr);
    }
    window.addEventListener('mc-settings-updated', handleSalesLiveSettingsUpdate);
    window.addEventListener('storage', (ev) => {
        if (!ev || !ev.key || ev.key === 'system_roles' || ev.key === 'currentUser' || ev.key === 'restaurant_settings') {
            handleSalesLiveSettingsUpdate(null);
        }
    });

    const searchInput = document.getElementById('sales-search');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            clearTimeout(_salesSearchTimer);
            _salesSearchTimer = setTimeout(() => {
                salesCurrentPage = 1;
                renderSalesTable(e.target.value.toLowerCase().trim());
            }, 250);
        });
    }

    const itemsSearchInput = document.getElementById('sales-items-search');
    if (itemsSearchInput) {
        itemsSearchInput.addEventListener('input', () => {
            renderSalesItemsReport();
        });
    }

    const cashierFilter = document.getElementById('sales-cashier-filter');
    if (cashierFilter) {
        cashierFilter.addEventListener('change', () => {
            salesCurrentPage = 1;
            const searchStr = document.getElementById('sales-search')?.value.toLowerCase().trim() || '';
            renderSalesTable(searchStr);
        });
    }

    const periodFilter = document.getElementById('sales-period-filter');
    const customWrap = document.getElementById('sales-custom-date-wrap');
    const dateFromEl = document.getElementById('sales-date-from');
    const dateToEl = document.getElementById('sales-date-to');

    if (dateFromEl) {
        dateFromEl.addEventListener('change', () => {
            if (periodFilter && periodFilter.value === 'custom') loadSales({ silent: false });
        });
    }
    if (dateToEl) {
        dateToEl.addEventListener('change', () => {
            if (periodFilter && periodFilter.value === 'custom') loadSales({ silent: false });
        });
    }

    if (periodFilter) {
        periodFilter.addEventListener('change', (e) => {
            if (e.target.value === 'custom') {
                if (customWrap) customWrap.style.display = 'flex';
                if (dateFromEl && typeof dateFromEl.refreshModernDate === 'function') dateFromEl.refreshModernDate();
                if (dateToEl && typeof dateToEl.refreshModernDate === 'function') dateToEl.refreshModernDate();
                loadSales({ silent: false });
            } else {
                if (customWrap) customWrap.style.display = 'none';
                salesCurrentPage = 1;
                loadSales({ silent: false });
            }
        });
    }
});

async function loadSales(opts = {}) {
    const silent = Boolean(opts && opts.silent === true);
    const core = getSalesCore();
    const tbody = document.getElementById('sales-tbody');
    const tbl = document.querySelector('.sales-table');
    const emptyState = document.getElementById('empty-state');
    const mySeq = ++salesLoadSeq;

    if (!silent && tbody) {
        if (emptyState) emptyState.style.display = 'none';
        if (tbl) tbl.style.display = 'table';
        tbody.innerHTML = Array(8).fill(`
            <tr class="skeleton-row">
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line full"></div></td>
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line short"></div></td>
            </tr>
        `).join('');
    }

    if (!silent) salesCurrentPage = 1;

    const shouldFix =
        !window.MC_PERF ||
        typeof window.MC_PERF.shouldRunSalesAutoFixThisSession !== 'function' ||
        window.MC_PERF.shouldRunSalesAutoFixThisSession();
    if (shouldFix) {
        await autoFixNegativeSplitValues();
        if (window.MC_PERF && typeof window.MC_PERF.markSalesAutoFixDone === 'function') {
            window.MC_PERF.markSalesAutoFixDone();
        }
    }

    const period = document.getElementById('sales-period-filter')?.value || 'today';
    const [rawOrdersRes, sliceData, fetchedOwner] = await Promise.all([
        ipcRenderer.invoke(period === 'today' ? 'db-get-orders' : 'db-get-orders-all').catch(() => []),
        window.dbReadSlice(['deliveryCompanies', 'employees', 'returns']).catch(() => ({})),
        core ? core.fetchOwnerMeta() : Promise.resolve(salesOwnerMeta),
    ]);

    if (mySeq !== salesLoadSeq) return; // Discard stale response

    salesOwnerMeta = fetchedOwner || salesOwnerMeta;
    salesDeliveryCompanies = Array.isArray(sliceData && sliceData.deliveryCompanies) ? sliceData.deliveryCompanies : [];
    salesEmployees = Array.isArray(sliceData && sliceData.employees) ? sliceData.employees : [];
    salesReturns = Array.isArray(sliceData && sliceData.returns) ? sliceData.returns : [];
    salesReturnedIds = core
        ? core.buildReturnedIdsSet(salesReturns)
        : new Set(salesReturns.flatMap((r) => [r && r.orderId, r && r.origId].filter(Boolean).map(String)));

    const rawOrders = Array.isArray(rawOrdersRes) ? rawOrdersRes : [];
    salesRawOrders = rawOrders;

    // Populate cashier selector from all loaded orders + employees + owner
    syncClearSalesButtonVisibility();
    setupSalesCashierFilterUI(rawOrders);

    // Exclude returned orders consistently
    const completedOrders = rawOrders.filter((o) =>
        core ? !core.isOrderReturned(o, salesReturnedIds) : o.status !== 'returned'
    );

    const customRange = getSalesPeriodCustomRange();
    let periodFiltered = completedOrders;
    if (period !== 'all') {
        if (core) {
            periodFiltered = completedOrders.filter((o) => core.isTimestampInPeriod(o, period, customRange));
        } else if (period !== 'custom' && typeof window.isDateInPeriod === 'function') {
            periodFiltered = completedOrders.filter((o) => window.isDateInPeriod(o.timestamp || o.dateStr || o.date, period));
        }
    }

    allSalesOrders = periodFiltered.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));

    const searchStr = document.getElementById('sales-search')?.value.toLowerCase().trim() || '';
    renderSalesTable(searchStr);
}

function updateSalesActiveFilterBanner(summary) {
    const core = getSalesCore();
    const bar = document.getElementById('sales-active-filter-bar');
    if (!bar) return;
    const canViewAll = getSalesCanViewAll();
    const cKey = getActiveSalesCashierKey();
    const cMeta = getActiveSalesCashierMeta();
    const period = document.getElementById('sales-period-filter')?.value || 'today';
    const periodLabel = core ? core.getPeriodLabel(period, getSalesPeriodCustomRange()) : period;
    const xf = (n) => (window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : Number(n).toFixed(2) + ' ر.س');

    if (!canViewAll || cKey !== 'all') {
        bar.style.display = 'flex';
        const cEl = document.getElementById('sales-afb-cashier');
        const mEl = document.getElementById('sales-afb-meta');
        const clearBtn = document.getElementById('sales-afb-clear');
        if (cEl) cEl.textContent = cMeta.name;
        if (mEl) {
            mEl.textContent = `${periodLabel} • ${summary.completedCount} فاتورة • الإجمالي: ${xf(summary.grossSales)} (كاش: ${xf(summary.cashSales)} | شبكة: ${xf(summary.networkSales)})`;
        }
        if (clearBtn) clearBtn.style.display = canViewAll ? 'inline-flex' : 'none';
    } else {
        bar.style.display = 'none';
    }
}

function renderSalesTable(query = '') {
    const core = getSalesCore();
    const tbody = document.getElementById('sales-tbody');
    const emptyState = document.getElementById('empty-state');
    const tbl = document.querySelector('.sales-table');
    if (!tbody) return;

    const cashierKey = getActiveSalesCashierKey();
    const empIdx = core ? core.buildEmployeeIndexes(salesEmployees) : null;

    filteredSalesOrders = allSalesOrders.filter((o) => {
        const resolved = core
            ? core.resolveOrderCashier(o, empIdx, salesOwnerMeta)
            : { key: 'all', name: o.cashier || o.emp || '-' };

        if (cashierKey !== 'all' && resolved.key !== cashierKey) {
            return false;
        }
        if (!query) return true;

        const itemsText = core ? core.formatOrderItemsSummary(o) : '';
        const haystack = [
            o.orderId,
            o.date,
            o.dateStr,
            o.type,
            o.paymentMethod,
            resolved.name,
            o.cashier,
            o.emp,
            itemsText,
        ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
        return haystack.includes(query);
    });

    // Always recalculate KPIs & footer to reflect active cashier + search filter
    updateKPIs(filteredSalesOrders, salesDeliveryCompanies);
    renderSalesItemsReport();

    if (filteredSalesOrders.length === 0) {
        tbody.innerHTML = '';
        if (emptyState) emptyState.style.display = 'block';
        if (tbl) tbl.style.display = 'none';
        _renderSalesPagination(0, 0, 0, tbody);
        return;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (tbl) tbl.style.display = 'table';

    const total = filteredSalesOrders.length;
    const totalPages = Math.max(1, Math.ceil(total / SALES_PAGE_SIZE));
    if (salesCurrentPage > totalPages) salesCurrentPage = totalPages;

    const start = (salesCurrentPage - 1) * SALES_PAGE_SIZE;
    const pageItems = filteredSalesOrders.slice(start, start + SALES_PAGE_SIZE);

    const xf = (n) => (window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : Number(n).toFixed(2) + ' ر.س');
    const fragment = document.createDocumentFragment();

    pageItems.forEach((order) => {
        const typeClass = (order.type || '').includes('محلي') ? 'badge-dinein' : 'badge-takeout';
        const methodClass = (order.paymentMethod || '').includes('كاش') ? 'badge-cash' : 'badge-card';
        const itemsCount = Array.isArray(order.items) ? order.items.length : (order.itemsCount || 0);
        const itemsDetails = core ? core.formatOrderItemsSummary(order) : '-';
        const resolved = core
            ? core.resolveOrderCashier(order, empIdx, salesOwnerMeta)
            : { name: order.cashier || order.emp || '-' };
        const safeIdAttr = salesEsc(String(order.orderId || '')).replace(/'/g, '&#39;');

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>${salesEsc(order.orderId)}</strong></td>
            <td style="color:var(--text-secondary); font-size:12px;">${salesEsc(order.date || order.dateStr || '')}</td>
            <td><span class="sales-badge ${typeClass}">${salesEsc(order.type || '')}</span></td>
            <td><span class="sales-badge ${methodClass}"><i class="ph ph-${(order.paymentMethod || '').includes('كاش') ? 'money' : 'credit-card'}"></i> ${salesEsc(order.paymentMethod || '')}</span></td>
            <td>${itemsCount} أصناف</td>
            <td style="font-size: 12px; color: var(--text-secondary); max-width: 150px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${salesEsc(itemsDetails)}">${salesEsc(itemsDetails)}</td>
            <td><span class="sales-cashier-pill"><i class="ph-fill ph-user"></i> ${salesEsc(resolved.name)}</span></td>
            <td style="color:var(--accent-green); font-weight:800;">${xf(order.total)}</td>
            <td style="text-align:center;" class="no-print">
                <button class="sales-action-btn" title="طباعة الفاتورة مرة أخرى" onclick="reprintOrder('${safeIdAttr}')"><i class="ph ph-printer"></i></button>
                <button class="sales-action-btn" title="تفاصيل الطلب" style="color:var(--accent-blue)" onclick="viewOrderDetails('${safeIdAttr}')"><i class="ph ph-eye"></i></button>
            </td>
        `;
        fragment.appendChild(tr);
    });

    tbody.innerHTML = '';
    tbody.appendChild(fragment);

    _renderSalesPagination(salesCurrentPage, totalPages, total, tbody);
}

function _renderSalesPagination(page, totalPages, total) {
    let bar = document.getElementById('sales-pagination-bar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'sales-pagination-bar';
        bar.className = 'no-print';
        bar.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;padding:16px 0;flex-wrap:wrap;';
        const tbl = document.querySelector('.sales-table');
        if (tbl) tbl.parentNode.insertBefore(bar, tbl.nextSibling);
    }

    if (totalPages <= 1) { bar.innerHTML = ''; return; }

    const start = (page - 1) * SALES_PAGE_SIZE + 1;
    const end = Math.min(page * SALES_PAGE_SIZE, total);
    const bs = (active) => `background:${active ? 'var(--accent-blue)' : 'var(--bg-card)'};color:${active ? '#fff' : 'var(--text-secondary)'};border:1px solid ${active ? 'var(--accent-blue)' : 'var(--border-color)'};border-radius:8px;padding:6px 14px;cursor:pointer;font-family:inherit;font-weight:700;font-size:13px;transition:background-color 0.15s ease;`;

    let html = `<span style="color:var(--text-muted);font-size:13px">صفحة ${page}/${totalPages} (مبيعة ${start}–${end} من ${total})</span>`;
    html += `<button style="${bs(false)}" id="sp-first" ${page === 1 ? 'disabled' : ''}>«</button>`;
    html += `<button style="${bs(false)}" id="sp-prev"  ${page === 1 ? 'disabled' : ''}>‹</button>`;
    for (let i = Math.max(1, page - 2); i <= Math.min(totalPages, page + 2); i++) {
        html += `<button style="${bs(i === page)}" class="sp-num" data-p="${i}">${i}</button>`;
    }
    html += `<button style="${bs(false)}" id="sp-next" ${page === totalPages ? 'disabled' : ''}>›</button>`;
    html += `<button style="${bs(false)}" id="sp-last" ${page === totalPages ? 'disabled' : ''}>»</button>`;

    bar.innerHTML = html;
    bar.querySelector('#sp-first')?.addEventListener('click', () => { salesCurrentPage = 1; renderSalesTable(document.getElementById('sales-search')?.value.toLowerCase().trim() || ''); });
    bar.querySelector('#sp-prev')?.addEventListener('click', () => { salesCurrentPage--; renderSalesTable(document.getElementById('sales-search')?.value.toLowerCase().trim() || ''); });
    bar.querySelector('#sp-next')?.addEventListener('click', () => { salesCurrentPage++; renderSalesTable(document.getElementById('sales-search')?.value.toLowerCase().trim() || ''); });
    bar.querySelector('#sp-last')?.addEventListener('click', () => { salesCurrentPage = totalPages; renderSalesTable(document.getElementById('sales-search')?.value.toLowerCase().trim() || ''); });
    bar.querySelectorAll('.sp-num').forEach((b) =>
        b.addEventListener('click', () => { salesCurrentPage = Number(b.dataset.p); renderSalesTable(document.getElementById('sales-search')?.value.toLowerCase().trim() || ''); })
    );
}

function updateKPIs(orders, delComps = []) {
    const core = getSalesCore();
    const xf = (n) => (window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : Number(n).toFixed(2) + ' ر.س');
    const cashierKey = getActiveSalesCashierKey();

    const summary = core
        ? core.computeOrdersSummary(orders, [], {
            employees: salesEmployees,
            ownerMeta: salesOwnerMeta,
            returnedIds: salesReturnedIds,
            cashierFilterKey: cashierKey,
        })
        : {
            completedCount: orders.length,
            grossSales: orders.reduce((s, o) => s + (Number(o.total) || 0), 0),
            cashSales: 0,
            networkSales: 0,
            deliveryUnpaidSales: 0,
            deliveryTotals: {},
        };

    salesCurrentSummary = summary;
    updateSalesActiveFilterBanner(summary);

    const el = (id) => document.getElementById(id);
    if (el('kpi-total-revenue')) el('kpi-total-revenue').innerText = xf(summary.grossSales);
    if (el('kpi-total-orders')) el('kpi-total-orders').innerText = summary.completedCount;
    if (el('kpi-cash-revenue')) el('kpi-cash-revenue').innerText = xf(summary.cashSales);
    if (el('kpi-card-revenue')) el('kpi-card-revenue').innerText = xf(summary.networkSales);

    const kpiGrid = document.querySelector('.sales-kpi-grid');
    if (kpiGrid) {
        document.querySelectorAll('.dynamic-del-kpi').forEach((c) => c.remove());
        const colors = ['green', 'blue', 'orange', 'purple', 'teal', 'pink'];
        delComps.forEach((comp, idx) => {
            if (!comp.name) return;
            const sum = (summary.deliveryTotals && summary.deliveryTotals[comp.name]) || 0;
            const cStr = colors[(idx + 4) % colors.length];
            const rawLogo = comp.logo || '';
            const logoHtml = rawLogo && rawLogo.length > 10
                ? `<img src="${salesEsc(rawLogo)}" style="width:28px; height:28px; object-fit:contain; border-radius:4px;">`
                : `<i class="ph ph-motorcycle"></i>`;

            const cardHtml = `
            <div class="sales-kpi-card ${cStr} dynamic-del-kpi">
                <div class="sk-icon ${cStr}">${logoHtml}</div>
                <p class="sk-title">مبيعات ${salesEsc(comp.name)}</p>
                <h3 class="sk-value">${xf(sum)}</h3>
            </div>`;
            kpiGrid.insertAdjacentHTML('beforeend', cardHtml);
        });
    }

    const tfoot = document.getElementById('sales-tfoot');
    const cMeta = getActiveSalesCashierMeta();
    if (tfoot) {
        if (orders.length > 0) {
            tfoot.style.display = 'table-footer-group';
            tfoot.innerHTML = `
                <tr class="sales-total-row">
                    <td colspan="3" class="total-label" style="text-align:right; font-weight:800; font-size:15px;">الإجمالي الكلي (${salesEsc(cMeta.name)})</td>
                    <td colspan="4" class="total-orders" style="text-align:right; font-weight:700;">عدد الطلبات: ${summary.completedCount}</td>
                    <td class="total-val" style="font-weight:900; font-size:16px;">${xf(summary.grossSales)}</td>
                    <td class="no-print"></td>
                </tr>
                <tr class="sales-split-row">
                    <td colspan="8" style="text-align:center; padding: 12px; font-weight:700;">
                        <span class="split-cash-val">كاش: ${xf(summary.cashSales)}</span>
                        <span class="split-net-val">شبكة/بطاقة: ${xf(summary.networkSales)}</span>
                        ${summary.deliveryUnpaidSales > 0 ? `<span style="color:#f59e0b; margin-right:20px;">توصيل: ${xf(summary.deliveryUnpaidSales)}</span>` : ''}
                    </td>
                    <td class="no-print"></td>
                </tr>
            `;
        } else {
            tfoot.style.display = 'none';
        }
    }
}

window.resetSalesCashierFilter = function () {
    if (!getSalesCanViewAll()) return;
    const sel = document.getElementById('sales-cashier-filter');
    if (sel) {
        sel.value = 'all';
        if (typeof sel.refreshModernSelect === 'function') sel.refreshModernSelect();
    }
    salesCurrentPage = 1;
    renderSalesTable(document.getElementById('sales-search')?.value.toLowerCase().trim() || '');
};

// Direct Print: render ALL filtered sales rows cleanly
window.addEventListener('beforeprint', () => {
    const core = getSalesCore();
    const tbody = document.getElementById('sales-tbody');
    if (!tbody || !filteredSalesOrders) return;

    const bar = document.getElementById('sales-pagination-bar');
    if (bar) bar.style.display = 'none';

    const xf = (n) => (window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : Number(n).toFixed(2) + ' ر.س');
    const empIdx = core ? core.buildEmployeeIndexes(salesEmployees) : null;
    const fragment = document.createDocumentFragment();

    filteredSalesOrders.forEach((order) => {
        const itemsCount = Array.isArray(order.items) ? order.items.length : (order.itemsCount || 0);
        const itemsDetails = core ? core.formatOrderItemsSummary(order) : '-';
        const resolved = core
            ? core.resolveOrderCashier(order, empIdx, salesOwnerMeta)
            : { name: order.cashier || order.emp || '-' };

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>${salesEsc(order.orderId)}</strong></td>
            <td style="font-size:12px;">${salesEsc(order.date || order.dateStr || '')}</td>
            <td>${salesEsc(order.type || '')}</td>
            <td>${salesEsc(order.paymentMethod || '')}</td>
            <td>${itemsCount} أصناف</td>
            <td style="font-size: 11px;">${salesEsc(itemsDetails)}</td>
            <td style="font-size: 11px; font-weight:700;">${salesEsc(resolved.name)}</td>
            <td style="font-weight:800;">${xf(order.total)}</td>
            <td class="no-print"></td>
        `;
        fragment.appendChild(tr);
    });

    tbody.innerHTML = '';
    tbody.appendChild(fragment);
});

window.addEventListener('afterprint', () => {
    const bar = document.getElementById('sales-pagination-bar');
    if (bar) bar.style.display = 'flex';
    renderSalesTable(document.getElementById('sales-search')?.value.toLowerCase().trim() || '');
});

async function clearSales() {
    const core = getSalesCore();
    if (core && !core.canClearSales()) {
        alert('📛 تنبيه أمني: مسح سجل المبيعات متاح للمدير العام فقط.');
        return;
    }
    if (confirm('هل أنت متأكد من مسح جميع سجلات المبيعات الحالية؟ لا يمكن التراجع!')) {
        try {
            const db = await window.dbReadSlice(['orders']);
            db.orders = [];
            await window.dbWrite(db);
        } catch (e) { console.error(e); }
        await loadSales();
    }
}

async function fixNegativeBalances() {
    alert('جاري فحص البيانات...');

    try {
        const db = await window.dbReadSlice(['orders']);
        const allOrders = (db && db.orders) ? db.orders : [];

        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);

        const todayOrders = [];
        const otherOrders = [];

        allOrders.forEach((o) => {
            const ts = o.timestamp || 0;
            const date = new Date(ts);
            let info = `${o.orderId} | ${o.paymentMethod} | ${(Number(o.total) || 0).toFixed(2)} ر.س | ${date.toLocaleString('ar-SA')}`;

            if (o.paymentMethod === 'مجزأ') {
                info += ` [كاش: ${(o.splitCash || 0).toFixed(2)} | شبكة: ${(o.splitNetwork || 0).toFixed(2)}]`;
            }
            if (o.paymentMethod === 'توصيل') {
                info += ` [الحالة: ${o.hsPaymentStatus || 'unknown'} | الطريقة: ${o.hsPaymentMethod || 'not set'}]`;
            }

            if (ts >= todayStart.getTime()) todayOrders.push(info);
            else otherOrders.push(info);
        });

        let msg = `📊 إجمالي الطلبات: ${allOrders.length}\n━━━━━━━━━━━━━━━\n\n✅ طلبات اليوم (${todayOrders.length}):\n${todayOrders.join('\n')}`;
        if (otherOrders.length > 0) {
            msg += `\n\n📅 طلبات أخرى (${otherOrders.length}):\n${otherOrders.slice(0, 5).join('\n')}`;
            if (otherOrders.length > 5) msg += `\n... و ${otherOrders.length - 5} طلب آخر`;
        }
        alert(msg);
    } catch (error) {
        console.error('Error:', error);
        alert('❌ حدث خطأ: ' + error.message);
    }
}

function openInvoicesFolder() {
    const path = require('path');
    const invoicesDir = path.join(__dirname, 'invoices');
    const fs = require('fs');
    if (!fs.existsSync(invoicesDir)) {
        alert('لا توجد فواتير محفوظة بعد. قم بإتمام عملية بيع أولاً.');
        return;
    }
    ipcRenderer.invoke('open-folder', invoicesDir).catch((err) => {
        console.error('Failed to open folder:', err);
        alert(`مجلد الفواتير موجود في:\n${invoicesDir}`);
    });
}

async function viewOrderDetails(orderId) {
    try {
        const core = getSalesCore();
        let order = filteredSalesOrders.find((o) => String(o.orderId) === String(orderId))
            || allSalesOrders.find((o) => String(o.orderId) === String(orderId));
        if (!order) {
            const orders = await ipcRenderer.invoke('db-get-orders-all');
            order = (orders || []).find((o) => String(o.orderId) === String(orderId));
        }

        if (!order) {
            alert('لم يتم العثور على الطلب!');
            return;
        }

        const resolved = core
            ? core.resolveOrderCashier(order, salesEmployees, salesOwnerMeta)
            : { name: order.cashier || order.emp || 'غير محدد' };

        const items = order.items || [];
        let itemsHtml = '';
        if (items.length === 0) {
            itemsHtml = '<tr><td colspan="4" style="padding: 20px; text-align: center; color: #9ca3af;">لا توجد أصناف</td></tr>';
        } else {
            items.forEach((item) => {
                const itemName = item.name || item.productName || item.itemName || '-';
                const itemQty = item.qty || item.quantity || 0;
                const itemPrice = item.price || item.unitPrice || 0;
                const itemTotal = itemQty * itemPrice;

                itemsHtml += `
                    <tr>
                        <td style="padding: 12px 8px; border-bottom: 1px solid var(--border-color, #e5e7eb);">${salesEsc(itemName)}</td>
                        <td style="padding: 12px 8px; border-bottom: 1px solid var(--border-color, #e5e7eb); text-align: center; font-weight: 600;">${itemQty}</td>
                        <td style="padding: 12px 8px; border-bottom: 1px solid var(--border-color, #e5e7eb); text-align: left;">${formatCurrency(itemPrice)}</td>
                        <td style="padding: 12px 8px; border-bottom: 1px solid var(--border-color, #e5e7eb); text-align: left; font-weight: 600; color: var(--accent-green, #10b981);">${formatCurrency(itemTotal)}</td>
                    </tr>
                `;
            });
        }

        const subtotal = items.reduce((sum, item) => sum + ((item.qty || 0) * (item.price || 0)), 0);
        const discount = order.discount || 0;
        const total = order.total || subtotal;
        const isDark = document.body.classList.contains('dark-theme');
        const safeIdAttr = salesEsc(String(order.orderId || '')).replace(/'/g, '&#39;');

        const modalHtml = `
            <div id="order-details-modal" style="position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.7); z-index: 10000; display: flex; align-items: center; justify-content: center; padding: 20px;">
                <div style="background: ${isDark ? '#1f2937' : 'white'}; border-radius: 16px; max-width: 720px; width: 100%; max-height: 85vh; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,0.5); display: flex; flex-direction: column;">
                    <div style="padding: 24px; border-bottom: 2px solid ${isDark ? '#374151' : '#f3f4f6'}; display: flex; justify-content: space-between; align-items: center;">
                        <h2 style="margin: 0; color: ${isDark ? '#f9fafb' : '#111827'}; font-size: 24px; font-weight: 700;">تفاصيل الطلب</h2>
                        <button onclick="closeOrderDetailsModal()" style="background: ${isDark ? '#374151' : '#f3f4f6'}; border: none; width: 36px; height: 36px; border-radius: 50%; cursor: pointer; color: ${isDark ? '#d1d5db' : '#6b7280'}; font-size: 20px; display: flex; align-items: center; justify-content: center;">&times;</button>
                    </div>
                    <div style="padding: 24px; overflow-y: auto; flex: 1;">
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; margin-bottom: 24px;">
                            <div style="background: ${isDark ? '#111827' : '#f9fafb'}; padding: 14px; border-radius: 12px; border: 1px solid ${isDark ? '#374151' : '#e5e7eb'};">
                                <div style="font-size: 12px; color: ${isDark ? '#9ca3af' : '#6b7280'}; margin-bottom: 6px; font-weight: 500;">رقم الطلب</div>
                                <div style="font-weight: 700; color: ${isDark ? '#f9fafb' : '#111827'}; font-size: 16px;">${salesEsc(order.orderId || '-')}</div>
                            </div>
                            <div style="background: ${isDark ? '#111827' : '#f9fafb'}; padding: 14px; border-radius: 12px; border: 1px solid ${isDark ? '#374151' : '#e5e7eb'};">
                                <div style="font-size: 12px; color: ${isDark ? '#9ca3af' : '#6b7280'}; margin-bottom: 6px; font-weight: 500;">الكاشير</div>
                                <div style="font-weight: 700; color: #38bdf8; font-size: 15px;">${salesEsc(resolved.name)}</div>
                            </div>
                            ${order.editedBy ? `
                            <div style="background: ${isDark ? '#111827' : '#f9fafb'}; padding: 14px; border-radius: 12px; border: 1px solid ${isDark ? '#374151' : '#e5e7eb'};">
                                <div style="font-size: 12px; color: ${isDark ? '#9ca3af' : '#6b7280'}; margin-bottom: 6px; font-weight: 500;">آخر تعديل بواسطة</div>
                                <div style="font-weight: 600; color: #f59e0b; font-size: 14px;">${salesEsc(order.editedBy)}</div>
                            </div>` : ''}
                            <div style="background: ${isDark ? '#111827' : '#f9fafb'}; padding: 14px; border-radius: 12px; border: 1px solid ${isDark ? '#374151' : '#e5e7eb'};">
                                <div style="font-size: 12px; color: ${isDark ? '#9ca3af' : '#6b7280'}; margin-bottom: 6px; font-weight: 500;">التاريخ والوقت</div>
                                <div style="font-weight: 600; color: ${isDark ? '#e5e7eb' : '#374151'}; font-size: 14px;">${salesEsc(order.date || new Date(order.timestamp || Date.now()).toLocaleString('ar-SA'))}</div>
                            </div>
                            <div style="background: ${isDark ? '#111827' : '#f9fafb'}; padding: 14px; border-radius: 12px; border: 1px solid ${isDark ? '#374151' : '#e5e7eb'};">
                                <div style="font-size: 12px; color: ${isDark ? '#9ca3af' : '#6b7280'}; margin-bottom: 6px; font-weight: 500;">نوع الطلب</div>
                                <div style="font-weight: 600; color: ${isDark ? '#e5e7eb' : '#374151'}; font-size: 14px;">${salesEsc(order.type || 'محلي')}</div>
                            </div>
                            <div style="background: ${isDark ? '#111827' : '#f9fafb'}; padding: 14px; border-radius: 12px; border: 1px solid ${isDark ? '#374151' : '#e5e7eb'};">
                                <div style="font-size: 12px; color: ${isDark ? '#9ca3af' : '#6b7280'}; margin-bottom: 6px; font-weight: 500;">طريقة الدفع</div>
                                <div style="font-weight: 600; color: ${isDark ? '#e5e7eb' : '#374151'}; font-size: 14px;">${salesEsc(order.paymentMethod || 'نقدي')}</div>
                            </div>
                        </div>

                        <h3 style="margin: 0 0 16px 0; color: ${isDark ? '#f9fafb' : '#111827'}; font-size: 18px; font-weight: 700;">الأصناف (${items.length})</h3>
                        <div style="background: ${isDark ? '#111827' : '#ffffff'}; border-radius: 12px; border: 1px solid ${isDark ? '#374151' : '#e5e7eb'}; overflow: hidden; margin-bottom: 24px;">
                            <table style="width: 100%; border-collapse: collapse;">
                                <thead>
                                    <tr style="background: ${isDark ? '#1f2937' : '#f9fafb'}; border-bottom: 2px solid ${isDark ? '#374151' : '#e5e7eb'};">
                                        <th style="padding: 14px 12px; text-align: right; font-size: 13px; color: ${isDark ? '#9ca3af' : '#6b7280'}; font-weight: 600;">الصنف</th>
                                        <th style="padding: 14px 12px; text-align: center; font-size: 13px; color: ${isDark ? '#9ca3af' : '#6b7280'}; font-weight: 600; width: 80px;">الكمية</th>
                                        <th style="padding: 14px 12px; text-align: left; font-size: 13px; color: ${isDark ? '#9ca3af' : '#6b7280'}; font-weight: 600; width: 120px;">السعر</th>
                                        <th style="padding: 14px 12px; text-align: left; font-size: 13px; color: ${isDark ? '#9ca3af' : '#6b7280'}; font-weight: 600; width: 120px;">الإجمالي</th>
                                    </tr>
                                </thead>
                                <tbody>${itemsHtml}</tbody>
                            </table>
                        </div>

                        <div style="background: ${isDark ? '#111827' : '#f9fafb'}; border-radius: 12px; border: 1px solid ${isDark ? '#374151' : '#e5e7eb'}; padding: 20px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; padding-bottom: 12px; border-bottom: 1px solid ${isDark ? '#374151' : '#e5e7eb'};">
                                <span style="color: ${isDark ? '#9ca3af' : '#6b7280'}; font-weight: 500;">المجموع الفرعي:</span>
                                <span style="font-weight: 600; color: ${isDark ? '#e5e7eb' : '#374151'}; font-size: 16px;">${formatCurrency(subtotal)}</span>
                            </div>
                            ${discount > 0 ? `
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; padding-bottom: 12px; border-bottom: 1px solid ${isDark ? '#374151' : '#e5e7eb'};">
                                <span style="color: #ef4444; font-weight: 500;">الخصم:</span>
                                <span style="font-weight: 600; color: #ef4444; font-size: 16px;">- ${formatCurrency(discount)}</span>
                            </div>` : ''}
                            <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 12px; border-top: 2px solid ${isDark ? '#374151' : '#e5e7eb'};">
                                <span style="color: ${isDark ? '#f9fafb' : '#111827'}; font-size: 18px; font-weight: 700;">الإجمالي النهائي:</span>
                                <span style="color: #10b981; font-size: 24px; font-weight: 800;">${formatCurrency(total)}</span>
                            </div>
                        </div>

                        ${(order.notes || order.orderNotes) ? `
                        <div style="margin-top: 20px; padding: 16px; background: ${isDark ? '#422006' : '#fef3c7'}; border-radius: 12px; border-right: 4px solid #f59e0b;">
                            <div style="font-size: 12px; color: ${isDark ? '#fbbf24' : '#92400e'}; margin-bottom: 6px; font-weight: 600;">ملاحظات:</div>
                            <div style="color: ${isDark ? '#fef3c7' : '#78350f'}; font-weight: 500; line-height: 1.6;">${salesEsc(order.notes || order.orderNotes)}</div>
                        </div>` : ''}
                    </div>
                    <div style="padding: 20px 24px; border-top: 2px solid ${isDark ? '#374151' : '#f3f4f6'}; display: flex; gap: 12px; justify-content: flex-end; background: ${isDark ? '#111827' : '#ffffff'};">
                        <button onclick="closeOrderDetailsModal()" style="padding: 12px 24px; background: ${isDark ? '#374151' : '#f3f4f6'}; border: none; border-radius: 8px; cursor: pointer; font-weight: 600; color: ${isDark ? '#e5e7eb' : '#374151'}; font-size: 14px;">إغلاق</button>
                        <button onclick="reprintOrder('${safeIdAttr}'); closeOrderDetailsModal();" style="padding: 12px 24px; background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%); border: none; border-radius: 8px; cursor: pointer; font-weight: 600; color: white; font-size: 14px; display: flex; align-items: center; gap: 8px;"><i class="ph ph-printer"></i> طباعة الفاتورة</button>
                    </div>
                </div>
            </div>
        `;

        const modalContainer = document.createElement('div');
        modalContainer.innerHTML = modalHtml;
        document.body.appendChild(modalContainer);
        if (typeof window.syncModalBodyScroll === 'function') window.syncModalBodyScroll();

        modalContainer.querySelector('#order-details-modal').addEventListener('click', (e) => {
            if (e.target.id === 'order-details-modal') closeOrderDetailsModal();
        });

        const escHandler = (e) => {
            if (e.key === 'Escape') {
                closeOrderDetailsModal();
                document.removeEventListener('keydown', escHandler);
            }
        };
        document.addEventListener('keydown', escHandler);
    } catch (e) {
        console.error('Failed to view order details:', e);
        alert('حدث خطأ أثناء عرض تفاصيل الطلب: ' + e.message);
    }
}

function closeOrderDetailsModal() {
    const modal = document.getElementById('order-details-modal');
    if (modal) {
        modal.parentElement.remove();
        if (typeof window.syncModalBodyScroll === 'function') window.syncModalBodyScroll();
    }
}

async function reprintOrder(orderId) {
    try {
        const thermalReceipt = window.MisterCasherReceipt;
        if (!thermalReceipt || typeof thermalReceipt.printCustomerReceipt !== 'function') {
            throw new Error('وحدة طباعة الفواتير غير محمّلة.');
        }
        const printCustomerReceipt = thermalReceipt.printCustomerReceipt;

        let order = filteredSalesOrders.find((o) => String(o.orderId) === String(orderId))
            || allSalesOrders.find((o) => String(o.orderId) === String(orderId));
        if (!order) {
            const orders = await ipcRenderer.invoke('db-get-orders-all');
            order = (orders || []).find((o) => String(o.orderId) === String(orderId));
        }

        if (!order) {
            alert('لم يتم العثور على الطلب!');
            return;
        }
        if (!confirm(`هل تريد إعادة طباعة فاتورة ${orderId}؟`)) {
            return;
        }

        const items = order.items || [];
        const subtotal = items.reduce((sum, item) => sum + ((item.qty || 0) * (item.price || 0)), 0);
        const discount = Number(order.discount) || 0;

        const taxCfg = window.MisterSmartPrint ? window.MisterSmartPrint.getSystemTaxConfig() : { enabled: false, ratio: 0, percent: 0 };
        const total = Number(order.total) || Math.max(0, subtotal - discount);
        const taxAmount = taxCfg.enabled ? (total - (total / (1 + taxCfg.ratio))) : 0;

        const paymentMethod = order.paymentMethod || 'نقدي';
        const paymentLabel = paymentMethod === 'cash' || paymentMethod === 'نقدي' ? 'نقدي (كاش)' :
            paymentMethod === 'card' || paymentMethod === 'شبكة' ? 'بطاقة (شبكة)' : paymentMethod;

        let itemsHtml = '';
        items.forEach((item) => {
            const itemTotal = (item.qty || 0) * (item.price || 0);
            itemsHtml += `
                <tr style="border-bottom: 1px dashed #ddd;">
                    <td class="item-name" style="padding: 2mm 0; text-align: right;">${item.name || ''}</td>
                    <td class="item-qty" style="padding: 2mm 0; text-align: center; font-weight: 700;">${item.qty || 0}</td>
                    <td class="item-price" style="padding: 2mm 0; text-align: left; font-weight: 600;">${formatCurrency(itemTotal)}</td>
                </tr>
            `;
        });

        const cleanOrderId = window.MisterSmartPrint
            ? window.MisterSmartPrint.normalizeOrderIdDisplay(order.orderId)
            : String(order.orderId || '');

        const receiptSnap = {
            orderType: order.type || 'محلي',
            tableText: order.table ? 'لـ: ' + order.table : '',
            orderId: cleanOrderId,
            date: order.date || new Date(order.timestamp || Date.now()).toLocaleString('ar-SA'),
            cashierName: order.cashier || order.emp || '',
            itemsHtml: itemsHtml,
            subtotalText: formatCurrency(taxCfg.enabled ? (total - taxAmount + discount) : subtotal),
            totalText: formatCurrency(total),
            discountText: discount > 0 ? formatCurrency(discount) : formatCurrency(0),
            taxEnabled: taxCfg.enabled,
            taxLabel: taxCfg.enabled ? `قيمة الضريبة المضافة ${taxCfg.percent}%:` : '',
            taxText: taxCfg.enabled ? formatCurrency(taxAmount) : '',
            paymentText: paymentLabel,
            qrSrc: '',
            notesText: order.notes || order.orderNotes || ''
        };

        await printCustomerReceipt(receiptSnap, '', { forcePrint: true });
    } catch (e) {
        console.error('❌ Reprint failed:', e);
        alert('حدث خطأ أثناء إعادة الطباعة: ' + e.message);
    }
}

function formatCurrency(amount) {
    if (window.MisterCasherCurrency) {
        return MisterCasherCurrency.format(amount || 0);
    }
    return Number(amount || 0).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }) + ' ر.س';
}

function exportSalesExcel() {
    const core = getSalesCore();
    if (!filteredSalesOrders.length) {
        alert('لا توجد مبيعات مطابقة للتصدير حالياً.');
        return;
    }
    const cMeta = getActiveSalesCashierMeta();
    const period = document.getElementById('sales-period-filter')?.value || 'today';
    const periodLabel = core ? core.getPeriodLabel(period, getSalesPeriodCustomRange()) : period;
    if (core) {
        core.exportOrdersCSV({
            orders: filteredSalesOrders,
            returns: [],
            returnedIds: salesReturnedIds,
            employees: salesEmployees,
            ownerMeta: salesOwnerMeta,
            reportTitle: 'تقرير المبيعات',
            filenamePrefix: 'تقرير_المبيعات',
            cashierName: cMeta.name,
            cashierLabel: cMeta.label,
            periodLabel,
            includeStatus: false,
        });
    } else if (typeof window.exportTableToCSV === 'function') {
        window.exportTableToCSV('sales.csv');
    }
}

async function exportSalesPDF() {
    const core = getSalesCore();
    if (!filteredSalesOrders.length) {
        alert('لا توجد مبيعات مطابقة لتصديرها كـ PDF.');
        return;
    }
    const cMeta = getActiveSalesCashierMeta();
    const period = document.getElementById('sales-period-filter')?.value || 'today';
    const periodLabel = core ? core.getPeriodLabel(period, getSalesPeriodCustomRange()) : period;
    const issuer = getSalesCurrentUser().name || 'المدير العام';

    if (core) {
        await core.exportCashierReportPDF({
            orders: filteredSalesOrders,
            returns: [],
            returnedIds: salesReturnedIds,
            summary: salesCurrentSummary,
            employees: salesEmployees,
            ownerMeta: salesOwnerMeta,
            reportTitle: cMeta.key === 'all' ? 'تقرير المبيعات — جميع الكواشير' : `تقرير مبيعات الكاشير — ${cMeta.name}`,
            filenamePrefix: 'تقرير_المبيعات',
            cashierKey: cMeta.key,
            cashierName: cMeta.name,
            cashierLabel: cMeta.label,
            periodLabel,
            issuerName: issuer,
            includeStatus: false,
        });
        return;
    }
    window.print();
}

// =========================================================================
// Item Sales Summary Report (تقرير مبيعات الأصناف / نهاية اليوم)
// =========================================================================

let salesActiveViewTab = 'orders';

function switchSalesViewTab(tabName) {
    salesActiveViewTab = tabName === 'items' ? 'items' : 'orders';
    const ordersSec = document.getElementById('sales-orders-section');
    const itemsSec = document.getElementById('sales-items-section');
    const btnOrders = document.getElementById('tab-btn-sales-orders');
    const btnItems = document.getElementById('tab-btn-sales-items');

    if (ordersSec) ordersSec.style.display = salesActiveViewTab === 'orders' ? '' : 'none';
    if (itemsSec) itemsSec.style.display = salesActiveViewTab === 'items' ? '' : 'none';

    if (btnOrders) {
        btnOrders.className = salesActiveViewTab === 'orders' ? 'btn btn-primary' : 'btn btn-outline';
    }
    if (btnItems) {
        btnItems.className = salesActiveViewTab === 'items' ? 'btn btn-primary' : 'btn btn-outline';
    }

    if (salesActiveViewTab === 'items') {
        renderSalesItemsReport();
    }
}

function formatSalesItemNum(val, forceDecimals = false) {
    const num = Number(val);
    const safe = Number.isFinite(num) ? num : 0;
    const hasFraction = Math.abs(safe - Math.round(safe)) > 0.001;
    return safe.toLocaleString('en-US', {
        minimumFractionDigits: forceDecimals || hasFraction ? 2 : 0,
        maximumFractionDigits: 2,
    });
}

function computeSalesItemsReport(orders, itemQuery = '') {
    const list = Array.isArray(orders) ? orders : [];
    const map = new Map();
    const q = String(itemQuery || '').toLowerCase().trim();

    list.forEach((order) => {
        if (!order || !Array.isArray(order.items)) return;
        order.items.forEach((item) => {
            if (!item) return;
            const rawName = String(item.name || item.title || item.productName || 'صنف غير مسمى').trim();
            if (!rawName) return;

            const qty = Number(item.qty != null ? item.qty : (item.quantity != null ? item.quantity : 1));
            if (!Number.isFinite(qty) || qty <= 0) return;

            let unitPrice = Number(item.price != null ? item.price : item.unitPrice);
            if (!Number.isFinite(unitPrice) || unitPrice < 0) {
                const lineVal = Number(item.total);
                unitPrice = Number.isFinite(lineVal) && qty > 0 ? lineVal / qty : 0;
            }
            const normalizedPrice = Math.round(unitPrice * 100) / 100;
            const key = `${rawName.toLowerCase()}__${normalizedPrice.toFixed(2)}`;

            if (!map.has(key)) {
                map.set(key, {
                    name: rawName,
                    price: normalizedPrice,
                    qty: 0,
                    total: 0,
                });
            }
            const entry = map.get(key);
            entry.qty = Math.round((entry.qty + qty) * 1000) / 1000;
            entry.total = Math.round(entry.qty * entry.price * 100) / 100;
        });
    });

    let rows = Array.from(map.values());
    if (q) {
        rows = rows.filter((r) => r.name.toLowerCase().includes(q));
    }
    rows.sort((a, b) => b.total - a.total || b.qty - a.qty || a.name.localeCompare(b.name, 'ar'));

    const totalQty = Math.round(rows.reduce((s, r) => s + r.qty, 0) * 1000) / 1000;
    const grandTotal = Math.round(rows.reduce((s, r) => s + r.total, 0) * 100) / 100;

    return {
        rows,
        itemsCount: rows.length,
        totalQty,
        grandTotal,
        ordersCount: list.length,
    };
}

function renderSalesItemsReport() {
    const tbody = document.getElementById('sales-items-tbody');
    const tfoot = document.getElementById('sales-items-tfoot');
    const tbl = document.getElementById('sales-items-table');
    const emptyEl = document.getElementById('sales-items-empty');
    if (!tbody) return;

    const itemQuery = document.getElementById('sales-items-search')?.value || '';
    const report = computeSalesItemsReport(filteredSalesOrders, itemQuery);
    const xf = (n) => (window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : formatSalesItemNum(n, true) + ' ر.س');

    const countEl = document.getElementById('sales-items-count');
    const qtyEl = document.getElementById('sales-items-total-qty');
    const totalEl = document.getElementById('sales-items-grand-total');
    const metaEl = document.getElementById('sales-items-meta');

    if (countEl) countEl.textContent = String(report.itemsCount);
    if (qtyEl) qtyEl.textContent = formatSalesItemNum(report.totalQty, false);
    if (totalEl) totalEl.textContent = xf(report.grandTotal);

    if (metaEl) {
        const core = getSalesCore();
        const period = document.getElementById('sales-period-filter')?.value || 'today';
        const periodLabel = core ? core.getPeriodLabel(period, getSalesPeriodCustomRange()) : period;
        const cMeta = getActiveSalesCashierMeta();
        metaEl.textContent = `${periodLabel} • الكاشير: ${cMeta.name} • عدد الفواتير: ${report.ordersCount}`;
    }

    if (report.rows.length === 0) {
        tbody.innerHTML = '';
        if (tfoot) {
            tfoot.innerHTML = '';
            tfoot.style.display = 'none';
        }
        if (tbl) tbl.style.display = 'none';
        if (emptyEl) emptyEl.style.display = 'block';
        return;
    }

    if (emptyEl) emptyEl.style.display = 'none';
    if (tbl) tbl.style.display = 'table';

    const frag = document.createDocumentFragment();
    report.rows.forEach((row) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>${salesEsc(row.name)}</strong></td>
            <td style="text-align:center; font-variant-numeric:tabular-nums;">${formatSalesItemNum(row.price, false)}</td>
            <td style="text-align:center; font-weight:700; font-variant-numeric:tabular-nums;">${formatSalesItemNum(row.qty, false)}</td>
            <td style="text-align:left; font-weight:800; color:var(--accent-green); font-variant-numeric:tabular-nums;">${xf(row.total)}</td>
        `;
        frag.appendChild(tr);
    });
    tbody.innerHTML = '';
    tbody.appendChild(frag);

    if (tfoot) {
        tfoot.style.display = 'table-footer-group';
        tfoot.innerHTML = `
            <tr style="background:rgba(59,130,246,0.08); font-weight:800;">
                <td colspan="2" style="text-align:right;">الإجمالي الكلي (${report.itemsCount} صنف)</td>
                <td style="text-align:center; color:#fbbf24; font-variant-numeric:tabular-nums;">${formatSalesItemNum(report.totalQty, false)}</td>
                <td style="text-align:left; color:#34d399; font-size:15px; font-variant-numeric:tabular-nums;">${xf(report.grandTotal)}</td>
            </tr>
        `;
    }
}

function buildSalesItemsPrintHTML(report, opts = {}) {
    const mp = window.MisterSmartPrint;
    const esc = mp && typeof mp.escapeHtml === 'function' ? mp.escapeHtml : salesEsc;
    const paperSize = opts.paperSize || '80mm';
    const orientation = opts.orientation || 'portrait';
    const isThermal = mp && typeof mp.isThermalPaperSize === 'function'
        ? mp.isThermalPaperSize(paperSize)
        : (paperSize === '80mm' || paperSize === '58mm');
    const is58 = String(paperSize).toLowerCase() === '58mm';

    const branding = mp && typeof mp.getRestaurantBranding === 'function'
        ? mp.getRestaurantBranding()
        : { name: 'Mister Smart', branch: '', phone: '' };

    const restaurantName = branding.name || 'Mister Smart';
    const dateLabel = opts.dateLabel || new Date().toLocaleDateString('en-GB');
    const periodLabel = opts.periodLabel || 'اليوم';
    const cashierName = opts.cashierName || 'جميع الكواشير';
    const printedAt = new Date().toLocaleString('ar-SA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
    });

    const rowsHtml = report.rows.map((r) => `
        <tr>
            <td class="col-name">${esc(r.name)}</td>
            <td class="col-num">${formatSalesItemNum(r.price, false)}</td>
            <td class="col-num col-qty">${formatSalesItemNum(r.qty, false)}</td>
            <td class="col-num col-total">${formatSalesItemNum(r.total, false)}</td>
        </tr>
    `).join('');

    const pageCss = isThermal
        ? `@page { size: ${is58 ? '58mm' : '80mm'} auto; margin: 0; }`
        : `@page { size: ${paperSize === 'printer-default' ? 'A4' : paperSize} ${orientation}; margin: 12mm; }`;

    const bodyStyle = isThermal
        ? `
            body {
                font-family: 'Cairo', 'Tahoma', 'Arial', sans-serif;
                width: ${is58 ? '54mm' : '74mm'};
                margin: 0 auto;
                padding: ${is58 ? '2mm 1mm' : '3mm 2mm'};
                color: #000;
                background: #fff;
                direction: rtl;
                font-size: ${is58 ? '10px' : '11.5px'};
                line-height: 1.35;
            }
            .hdr-box {
                text-align: center;
                border: 1.5px solid #000;
                padding: 4px 6px;
                margin-bottom: 4px;
            }
            .hdr-box h1 {
                margin: 0;
                font-size: ${is58 ? '13px' : '15px'};
                font-weight: 800;
            }
            .hdr-sub {
                font-size: ${is58 ? '9px' : '10px'};
                margin-top: 2px;
            }
            .title-bar {
                display: flex;
                justify-content: space-between;
                align-items: center;
                border: 1.5px solid #000;
                margin-bottom: 6px;
                font-weight: 800;
                font-size: ${is58 ? '10px' : '11.5px'};
            }
            .title-bar span {
                padding: 4px 5px;
                flex: 1;
                text-align: center;
            }
            .title-bar span:first-child {
                border-left: 1.5px solid #000;
            }
            table.items-tbl {
                width: 100%;
                border-collapse: collapse;
                table-layout: fixed;
            }
            table.items-tbl th, table.items-tbl td {
                border: 1px solid #000;
                padding: ${is58 ? '3px 2px' : '4px 3px'};
                word-wrap: break-word;
                overflow-wrap: break-word;
            }
            table.items-tbl th {
                background: #e5e7eb;
                font-weight: 800;
                text-align: center;
                font-size: ${is58 ? '9.5px' : '11px'};
            }
            .col-name { width: 38%; text-align: right; font-weight: 700; }
            .col-num { width: 20%; text-align: center; font-variant-numeric: tabular-nums; }
            .col-qty { width: 16%; font-weight: 700; }
            .col-total { width: 26%; font-weight: 800; }
            .summary-qty {
                text-align: center;
                font-weight: 800;
                font-size: ${is58 ? '11px' : '12.5px'};
                padding: 5px 0 3px;
                font-variant-numeric: tabular-nums;
            }
            .summary-box {
                border: 1.5px solid #000;
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 5px 8px;
                margin-top: 4px;
                font-weight: 800;
                font-size: ${is58 ? '11.5px' : '13px'};
                background: #f3f4f6;
            }
            .meta-foot {
                margin-top: 6px;
                padding-top: 4px;
                border-top: 1px dashed #000;
                font-size: ${is58 ? '9px' : '10px'};
                display: flex;
                justify-content: space-between;
                flex-wrap: wrap;
                gap: 4px;
            }
        `
        : `
            body {
                font-family: 'Cairo', 'Tahoma', 'Arial', sans-serif;
                color: #0f172a;
                background: #fff;
                direction: rtl;
                margin: 0;
                padding: 0;
                font-size: 13px;
                line-height: 1.5;
            }
            .hdr-box {
                text-align: center;
                border: 2px solid #0f172a;
                border-radius: 10px;
                padding: 12px 16px;
                margin-bottom: 12px;
                background: #f8fafc;
            }
            .hdr-box h1 {
                margin: 0;
                font-size: 22px;
                font-weight: 800;
            }
            .hdr-sub {
                font-size: 12.5px;
                color: #475569;
                margin-top: 4px;
            }
            .title-bar {
                display: flex;
                justify-content: space-between;
                align-items: center;
                border: 1.5px solid #0f172a;
                border-radius: 8px;
                margin-bottom: 14px;
                font-weight: 800;
                font-size: 15px;
                background: #eff6ff;
            }
            .title-bar span {
                padding: 8px 14px;
                flex: 1;
                text-align: center;
            }
            .title-bar span:first-child {
                border-left: 1.5px solid #0f172a;
            }
            table.items-tbl {
                width: 100%;
                border-collapse: collapse;
            }
            table.items-tbl thead { display: table-header-group; }
            table.items-tbl tr { break-inside: avoid; }
            table.items-tbl th, table.items-tbl td {
                border: 1px solid #334155;
                padding: 8px 12px;
            }
            table.items-tbl th {
                background: #e2e8f0;
                font-weight: 800;
                text-align: center;
                font-size: 13.5px;
            }
            .col-name { text-align: right; font-weight: 700; }
            .col-num { text-align: center; font-variant-numeric: tabular-nums; }
            .col-qty { font-weight: 700; }
            .col-total { font-weight: 800; }
            .summary-qty {
                text-align: center;
                font-weight: 800;
                font-size: 15px;
                padding: 10px 0 6px;
                font-variant-numeric: tabular-nums;
            }
            .summary-box {
                border: 2px solid #0f172a;
                border-radius: 8px;
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 10px 18px;
                margin-top: 6px;
                font-weight: 800;
                font-size: 16px;
                background: #f1f5f9;
            }
            .meta-foot {
                margin-top: 14px;
                padding-top: 8px;
                border-top: 1px dashed #64748b;
                font-size: 12px;
                color: #475569;
                display: flex;
                justify-content: space-between;
            }
        `;

    return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>تقرير مبيعات الأصناف</title>
<style>
${pageCss}
* { box-sizing: border-box; }
${bodyStyle}
</style>
</head>
<body>
    <div class="hdr-box">
        <h1>${esc(restaurantName)}</h1>
        ${branding.branch || branding.phone ? `<div class="hdr-sub">${esc([branding.branch, branding.phone].filter(Boolean).join(' • '))}</div>` : ''}
    </div>

    <div class="title-bar">
        <span>تقرير مبيعات نهاية اليوم</span>
        <span>${esc(dateLabel)}</span>
    </div>

    <table class="items-tbl">
        <thead>
            <tr>
                <th class="col-name">اسم الصنف</th>
                <th class="col-num">السعر</th>
                <th class="col-num col-qty">الكمية</th>
                <th class="col-num col-total">الإجمالي</th>
            </tr>
        </thead>
        <tbody>
            ${rowsHtml}
        </tbody>
    </table>

    <div class="summary-qty">إجمالي الكميات: ${formatSalesItemNum(report.totalQty, false)}</div>

    <div class="summary-box">
        <span>إجمالي الكل</span>
        <span style="font-variant-numeric:tabular-nums;">${formatSalesItemNum(report.grandTotal, true)}</span>
    </div>

    <div class="meta-foot">
        <span>الفترة: ${esc(periodLabel)} | الكاشير: ${esc(cashierName)}</span>
        <span>الفواتير: ${report.ordersCount} | ${esc(printedAt)}</span>
    </div>
</body>
</html>`;
}

async function printSalesItemsReport(opts = {}) {
    const itemQuery = document.getElementById('sales-items-search')?.value || '';
    const report = computeSalesItemsReport(filteredSalesOrders, itemQuery);
    if (!report.rows.length) {
        alert('لا توجد أصناف مباعة لطباعتها حالياً.');
        return;
    }

    const core = getSalesCore();
    const period = document.getElementById('sales-period-filter')?.value || 'today';
    const customRange = getSalesPeriodCustomRange();
    const periodLabel = core ? core.getPeriodLabel(period, customRange) : period;
    const cMeta = getActiveSalesCashierMeta();
    const dateLabel = period === 'custom' && customRange.from
        ? `${customRange.from}${customRange.to ? ' - ' + customRange.to : ''}`
        : new Date().toLocaleDateString('en-GB');

    const mp = window.MisterSmartPrint;
    if (!mp) {
        window.print();
        return;
    }

    const cfg = mp.resolveReportPrintConfig('sales_items_summary');
    const paperSize = cfg.paperSize || '80mm';
    const orientation = cfg.orientation || 'portrait';
    const printerName = cfg.printerName || '';
    const copies = cfg.copies || 1;
    const printMode = opts.forcePreview ? 'preview' : (cfg.printMode || 'silent');

    const buildFor = (ps, ori) => buildSalesItemsPrintHTML(report, {
        paperSize: ps,
        orientation: ori,
        dateLabel,
        periodLabel,
        cashierName: cMeta.name,
    });

    const html = buildFor(paperSize, orientation);

    if (printMode === 'preview' && typeof mp.openPrintPreviewModal === 'function') {
        return mp.openPrintPreviewModal({
            title: 'تقرير مبيعات الأصناف (نهاية اليوم)',
            html,
            paperSize,
            orientation,
            printerName,
            copies,
            jobLabel: 'report:sales_items_summary',
            rebuildHtml: buildFor,
        });
    }

    const res = await mp.sendToElectronPrint({
        html,
        printerName,
        paperSize,
        orientation,
        copies,
        silent: printMode !== 'dialog',
        jobLabel: 'report:sales_items_summary',
    });

    if (res && res.success) {
        if (typeof window.showToast === 'function') {
            window.showToast(`تمت طباعة تقرير مبيعات الأصناف (${paperSize}) بنجاح ✓`);
        }
    } else {
        alert('تعذرت الطباعة: ' + ((res && (res.error || res.reason)) || 'تحقق من الطابعة'));
    }
    return res;
}
