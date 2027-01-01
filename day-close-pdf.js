/**
 * Mister Smart POS — Executive A4 PDF Export Engine for Day Closures
 * Shared between index.html (Day Close Modal) and day-closures.html (Historical Records)
 * Standards: A4 print-grade RTL typography, tabular numerals, multi-page safe pagination,
 *            zero Tax Number display per restaurant owner preference.
 */
(function (global) {
  'use strict';

  const DEFAULT_NAMES = new Set([
    'Mister Smart',
    'Mister Casher',
    'مطابخ ومحائذ Mister Casher',
  ]);

  let isPdfExportBusy = false;

  function toNum(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function curFormat(n) {
    const val = toNum(n);
    if (global.MisterCasherCurrency && typeof global.MisterCasherCurrency.format === 'function') {
      return global.MisterCasherCurrency.format(val);
    }
    return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ر.س';
  }

  function curNumber(n) {
    const val = toNum(n);
    if (global.MisterCasherCurrency && typeof global.MisterCasherCurrency.formatNumber === 'function') {
      return global.MisterCasherCurrency.formatNumber(val);
    }
    return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function curSymbol() {
    if (global.MisterCasherCurrency && typeof global.MisterCasherCurrency.getConfig === 'function') {
      return global.MisterCasherCurrency.getConfig().symbol || 'ر.س';
    }
    return 'ر.س';
  }

  function formatLocalIsoDate(ts) {
    const d = ts ? new Date(ts) : new Date();
    if (Number.isNaN(d.getTime())) {
      const now = new Date();
      return (
        now.getFullYear() +
        '-' +
        String(now.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(now.getDate()).padStart(2, '0')
      );
    }
    return (
      d.getFullYear() +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    );
  }

  function formatArabicDateTime(ts) {
    const d = ts ? new Date(ts) : new Date();
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('ar-u-nu-latn', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatArabicTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('ar-u-nu-latn', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  /**
   * Read restaurant branding from localStorage WITHOUT Tax Number.
   */
  async function loadRestaurantBranding() {
    let raw = null;
    let s = {};
    try {
      raw = global.localStorage ? global.localStorage.getItem('restaurant_settings') : null;
      if (raw) s = JSON.parse(raw) || {};
    } catch (_) {
      s = {};
    }

    const rawName = String(s.name || '').trim();
    const restName = !rawName || DEFAULT_NAMES.has(rawName) ? 'Mister Smart' : rawName;
    const branch = String(s.branch || '').trim();
    const phone = String(s.phone || '').trim();
    const whatsapp = String(s.whatsapp || '').trim();

    let logoBase64 = '';
    if (typeof s.logo === 'string' && s.logo.startsWith('data:')) {
      logoBase64 = s.logo;
    } else if (typeof s.logo === 'string' && s.logo.trim()) {
      try {
        if (global.api && typeof global.api.readLocalImage === 'function') {
          logoBase64 = (await global.api.readLocalImage(s.logo.trim())) || '';
        }
      } catch (_) {
        logoBase64 = '';
      }
    }

    if (!logoBase64) {
      try {
        if (global.api && typeof global.api.readLocalImage === 'function') {
          logoBase64 = (await global.api.readLocalImage('2222.png')) || '';
        }
      } catch (_) {
        logoBase64 = '';
      }
    }

    let footerLine = `${restName} — تقرير إقفال اليوم`;
    try {
      if (
        global.MisterCasherReceipt &&
        typeof global.MisterCasherReceipt.getReceiptFooterLine === 'function'
      ) {
        footerLine = global.MisterCasherReceipt.getReceiptFooterLine(raw, restName, 'تقرير إقفال اليوم');
      }
    } catch (_) {}

    return {
      restName,
      branch,
      phone,
      whatsapp: whatsapp && whatsapp !== phone ? whatsapp : '',
      logoBase64,
      footerLine,
    };
  }

  function getDeliveryEntries(breakdownObj) {
    if (!breakdownObj || typeof breakdownObj !== 'object') return [];
    return Object.entries(breakdownObj)
      .map(([name, amount]) => ({
        name: String(name || '').trim(),
        amount: toNum(amount),
      }))
      .filter((item) => item.name.length > 0);
  }

  function computeDeliveryTotal(breakdownObj, fallbackVal) {
    const entries = getDeliveryEntries(breakdownObj);
    const sum = entries.reduce((acc, item) => acc + item.amount, 0);
    if (sum > 0) return sum;
    return toNum(fallbackVal);
  }

  function showPdfLoader(message) {
    let loader = document.getElementById('day-close-pdf-loader');
    if (!loader) {
      loader = document.createElement('div');
      loader.id = 'day-close-pdf-loader';
      loader.style.cssText =
        'position:fixed;inset:0;background:rgba(2,6,23,0.82);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);z-index:9999999;display:flex;align-items:center;justify-content:center;font-family:"Cairo",sans-serif;direction:rtl;';
      loader.innerHTML = `
        <div style="background:rgba(15,23,42,0.96);border:1px solid rgba(255,255,255,0.1);border-radius:22px;padding:34px 48px;box-shadow:0 24px 60px rgba(0,0,0,0.55);display:flex;flex-direction:column;align-items:center;gap:14px;min-width:300px;text-align:center;">
          <div style="width:66px;height:66px;border-radius:18px;background:linear-gradient(135deg,rgba(225,29,72,0.2),rgba(190,18,60,0.3));border:1px solid rgba(244,63,94,0.4);display:flex;align-items:center;justify-content:center;position:relative;">
            <i class="ph-fill ph-file-pdf" style="font-size:32px;color:#fb7185;"></i>
          </div>
          <div id="day-close-pdf-loader-title" style="color:#f8fafc;font-size:18px;font-weight:800;">جاري تجهيز ملف الـ PDF...</div>
          <div style="color:#94a3b8;font-size:13px;font-weight:600;">يرجى اختيار مكان الحفظ والانتظار لحظات</div>
        </div>
      `;
      document.body.appendChild(loader);
    }
    const titleEl = document.getElementById('day-close-pdf-loader-title');
    if (titleEl && message) titleEl.textContent = message;
    loader.style.display = 'flex';
  }

  function hidePdfLoader() {
    const loader = document.getElementById('day-close-pdf-loader');
    if (loader) loader.style.display = 'none';
  }

  function getSharedBaseCss(isLandscape) {
    return `
      *, *::before, *::after {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }

      @page {
        size: A4 ${isLandscape ? 'landscape' : 'portrait'};
      }

      html, body {
        width: 100%;
        background: #ffffff;
        color: #0f172a;
        direction: rtl;
        font-family: 'Cairo', 'Segoe UI', 'Tahoma', 'Arial', sans-serif;
        font-size: 11px;
        line-height: 1.5;
        -webkit-font-smoothing: antialiased;
        overflow: visible;
      }

      .pdf-page {
        width: 100%;
        background: #ffffff;
      }

      /* Executive Top Accent Ribbon */
      .accent-ribbon {
        width: 100%;
        height: 5px;
        border-radius: 4px;
        background: linear-gradient(90deg, #059669 0%, #1d4ed8 52%, #0f172a 100%);
        margin-bottom: 14px;
      }

      /* Official Document Header */
      .doc-header {
        display: flex;
        justify-content: space-between;
        align-items: stretch;
        gap: 16px;
        padding-bottom: 14px;
        border-bottom: 1.5px solid #e2e8f0;
        margin-bottom: 14px;
        break-inside: avoid;
        page-break-inside: avoid;
      }

      .brand-box {
        display: flex;
        align-items: center;
        gap: 13px;
        flex: 1 1 auto;
        min-width: 0;
      }

      .brand-logo-wrap {
        width: 66px;
        height: 66px;
        border-radius: 12px;
        border: 1px solid #e2e8f0;
        background: #f8fafc;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 5px;
        flex-shrink: 0;
        overflow: hidden;
      }

      .brand-logo-wrap img {
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
        display: block;
      }

      .brand-text {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
      }

      .brand-name {
        font-size: 19px;
        font-weight: 800;
        color: #0f172a;
        line-height: 1.25;
        letter-spacing: -0.01em;
      }

      .brand-sub {
        font-size: 11px;
        font-weight: 600;
        color: #475569;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
      }

      .brand-contact-item {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        color: #475569;
      }

      .brand-dot {
        color: #cbd5e1;
      }

      .doc-meta-card {
        flex: 0 0 265px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 10px 13px;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 5px;
      }

      .doc-badge-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 3px;
      }

      .doc-badge {
        display: inline-block;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 800;
        background: #0f172a;
        color: #ffffff;
        letter-spacing: 0.01em;
      }

      .doc-badge.badge-retro {
        background: #4f46e5;
      }

      .doc-badge.badge-archive {
        background: #0f766e;
      }

      .doc-ref {
        font-size: 9.5px;
        font-weight: 700;
        color: #64748b;
        unicode-bidi: plaintext;
      }

      .meta-row {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 8px;
        font-size: 10px;
        line-height: 1.35;
      }

      .meta-label {
        color: #64748b;
        font-weight: 600;
        flex-shrink: 0;
      }

      .meta-val {
        color: #0f172a;
        font-weight: 700;
        text-align: left;
      }

      /* KPI Cards Strip */
      .kpi-strip {
        display: grid;
        gap: 9px;
        margin-bottom: 14px;
        break-inside: avoid;
        page-break-inside: avoid;
      }

      .kpi-strip-5 {
        grid-template-columns: repeat(5, 1fr);
      }

      .kpi-strip-4 {
        grid-template-columns: repeat(4, 1fr);
      }

      .kpi-box {
        border-radius: 11px;
        padding: 9px 9px;
        border: 1px solid #e2e8f0;
        background: #ffffff;
        position: relative;
        overflow: hidden;
      }

      .kpi-box::before {
        content: "";
        position: absolute;
        top: 0;
        right: 0;
        left: 0;
        height: 3px;
        background: #cbd5e1;
      }

      .kpi-box.kpi-primary {
        background: #0f172a;
        border-color: #0f172a;
        color: #ffffff;
      }
      .kpi-box.kpi-primary::before { background: #38bdf8; }
      .kpi-box.kpi-primary .kpi-title { color: #cbd5e1; }
      .kpi-box.kpi-primary .kpi-value { color: #ffffff; }
      .kpi-box.kpi-primary .kpi-cur { color: #94a3b8; }
      .kpi-box.kpi-primary .kpi-sub { color: #94a3b8; }

      .kpi-box.kpi-emerald { background: #f0fdf4; border-color: #bbf7d0; }
      .kpi-box.kpi-emerald::before { background: #059669; }
      .kpi-box.kpi-emerald .kpi-value { color: #047857; }

      .kpi-box.kpi-blue { background: #eff6ff; border-color: #bfdbfe; }
      .kpi-box.kpi-blue::before { background: #2563eb; }
      .kpi-box.kpi-blue .kpi-value { color: #1d4ed8; }

      .kpi-box.kpi-amber { background: #fffbeb; border-color: #fde68a; }
      .kpi-box.kpi-amber::before { background: #d97706; }
      .kpi-box.kpi-amber .kpi-value { color: #b45309; }

      .kpi-box.kpi-drawer { background: #ecfdf5; border-color: #6ee7b7; }
      .kpi-box.kpi-drawer::before { background: #047857; }
      .kpi-box.kpi-drawer .kpi-value { color: #065f46; }

      .kpi-box.kpi-purple { background: #f5f3ff; border-color: #ddd6fe; }
      .kpi-box.kpi-purple::before { background: #7c3aed; }
      .kpi-box.kpi-purple .kpi-value { color: #6d28d9; }

      .kpi-title {
        font-size: 9.5px;
        font-weight: 700;
        color: #475569;
        margin-bottom: 4px;
      }

      .kpi-value {
        font-size: 13.5px;
        font-weight: 800;
        color: #0f172a;
        font-variant-numeric: tabular-nums;
        line-height: 1.25;
        white-space: nowrap;
      }

      .kpi-strip-4 .kpi-value {
        font-size: 16px;
      }

      .kpi-cur {
        font-size: 9px;
        font-weight: 700;
        color: #64748b;
        margin-right: 3px;
      }

      .kpi-sub {
        font-size: 8.8px;
        font-weight: 600;
        color: #64748b;
        margin-top: 3px;
      }

      /* Section Title */
      .section-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 7px;
        break-after: avoid;
        page-break-after: avoid;
      }

      .section-title {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-size: 12px;
        font-weight: 800;
        color: #0f172a;
      }

      .section-title-bar {
        display: inline-block;
        width: 4px;
        height: 15px;
        border-radius: 3px;
        background: #1d4ed8;
      }

      .section-title-bar.bar-emerald { background: #059669; }
      .section-title-bar.bar-slate { background: #0f172a; }

      .section-meta {
        font-size: 9.5px;
        font-weight: 700;
        color: #64748b;
      }

      /* Side-by-Side Financial Summary Grid */
      .summary-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-bottom: 16px;
        break-inside: avoid;
        page-break-inside: avoid;
      }

      .panel-card {
        border: 1px solid #e2e8f0;
        border-radius: 11px;
        overflow: hidden;
        background: #ffffff;
      }

      .panel-header {
        background: #f8fafc;
        border-bottom: 1px solid #e2e8f0;
        padding: 8px 12px;
        font-size: 11px;
        font-weight: 800;
        color: #1e293b;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .panel-header-tag {
        font-size: 9px;
        font-weight: 700;
        color: #64748b;
        background: #e2e8f0;
        padding: 1px 7px;
        border-radius: 999px;
      }

      /* Key-Value Financial Table */
      .kv-table {
        width: 100%;
        border-collapse: collapse;
      }

      .kv-table tr {
        border-bottom: 1px solid #f1f5f9;
      }

      .kv-table tr:last-child {
        border-bottom: none;
      }

      .kv-table td {
        padding: 6.5px 12px;
        font-size: 10.5px;
        vertical-align: middle;
      }

      .kv-table td.kv-k {
        color: #334155;
        font-weight: 600;
        text-align: right;
      }

      .kv-table td.kv-v {
        color: #0f172a;
        font-weight: 700;
        text-align: left;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .kv-table tr.row-muted td {
        background: #f8fafc;
        font-weight: 800;
      }

      .kv-table tr.row-accent-blue td {
        background: #eff6ff;
        color: #1e3a8a;
        font-weight: 800;
        border-top: 1px solid #bfdbfe;
      }

      .kv-table tr.row-accent-dark td {
        background: #0f172a;
        color: #ffffff;
        font-weight: 800;
        font-size: 11px;
        padding-top: 8px;
        padding-bottom: 8px;
      }

      .kv-table tr.row-accent-emerald td {
        background: #ecfdf5;
        color: #065f46;
        font-weight: 800;
        font-size: 11px;
        border-top: 1px solid #a7f3d0;
        padding-top: 8px;
        padding-bottom: 8px;
      }

      .val-cash { color: #047857 !important; }
      .val-net { color: #1d4ed8 !important; }
      .val-delivery { color: #b45309 !important; }
      .val-negative { color: #b91c1c !important; }
      .val-strong { font-weight: 800 !important; color: #0f172a !important; }

      /* Full Data Tables (Shifts / Ledger) */
      .data-table-wrap {
        border: 1px solid #cbd5e1;
        border-radius: 11px;
        overflow: hidden;
        margin-bottom: 16px;
      }

      .data-table {
        width: 100%;
        border-collapse: collapse;
      }

      .data-table thead {
        display: table-header-group;
      }

      .data-table tfoot {
        display: table-row-group;
      }

      .data-table tr {
        break-inside: avoid;
        page-break-inside: avoid;
      }

      .data-table thead th {
        background: #0f172a;
        color: #ffffff;
        font-size: 9px;
        font-weight: 700;
        padding: 7.5px 5px;
        text-align: center;
        border-left: 1px solid rgba(255, 255, 255, 0.12);
        white-space: nowrap;
      }

      .data-table thead th:last-child {
        border-left: none;
      }

      .data-table thead th.col-right {
        text-align: right;
      }

      .data-table tbody td {
        padding: 6.5px 5px;
        font-size: 9.2px;
        color: #1e293b;
        border-bottom: 1px solid #e2e8f0;
        border-left: 1px solid #f1f5f9;
        vertical-align: middle;
        text-align: center;
      }

      .data-table tbody td:last-child {
        border-left: none;
      }

      .data-table tbody tr:nth-child(even) td {
        background: #f8fafc;
      }

      .data-table tbody tr:last-child td {
        border-bottom: none;
      }

      .data-table tbody td.col-right {
        text-align: right;
      }

      .data-table tbody td.col-num {
        font-variant-numeric: tabular-nums;
        font-weight: 700;
        white-space: nowrap;
      }

      .data-table tfoot td {
        background: #f1f5f9;
        border-top: 1.5px solid #94a3b8;
        padding: 7.5px 5px;
        font-size: 9.4px;
        font-weight: 800;
        color: #0f172a;
        text-align: center;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .data-table tfoot td.col-right {
        text-align: right;
      }

      .shift-name-line {
        font-weight: 800;
        color: #0f172a;
        font-size: 10px;
        display: flex;
        align-items: center;
        gap: 5px;
        flex-wrap: wrap;
      }

      .shift-time-line {
        font-size: 8.8px;
        color: #64748b;
        font-weight: 600;
        margin-top: 1px;
      }

      .status-pill {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 8.2px;
        font-weight: 700;
      }

      .status-open { background: #dcfce7; color: #166534; }
      .status-closed { background: #ede9fe; color: #5b21b6; }
      .status-retro { background: #e0e7ff; color: #3730a3; }

      .delivery-sub {
        font-size: 8.2px;
        color: #92400e;
        font-weight: 600;
        margin-top: 2px;
        white-space: normal;
        line-height: 1.3;
      }

      .empty-notice {
        padding: 16px;
        text-align: center;
        font-size: 10.5px;
        font-weight: 600;
        color: #64748b;
        background: #f8fafc;
        border: 1px dashed #cbd5e1;
        border-radius: 10px;
        margin-bottom: 16px;
      }

      /* Official Signatures & Verification Section */
      .signatures-section {
        margin-top: 14px;
        padding-top: 12px;
        border-top: 1.5px solid #e2e8f0;
        break-inside: avoid;
        page-break-inside: avoid;
      }

      .signatures-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 16px;
        margin-bottom: 10px;
      }

      .sig-card {
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        padding: 11px 14px;
      }

      .sig-role {
        font-size: 10px;
        font-weight: 800;
        color: #0f172a;
        margin-bottom: 3px;
      }

      .sig-person {
        font-size: 9.5px;
        font-weight: 600;
        color: #64748b;
        margin-bottom: 22px;
      }

      .sig-line {
        border-bottom: 1px dashed #94a3b8;
        margin-bottom: 4px;
      }

      .sig-caption {
        display: flex;
        justify-content: space-between;
        font-size: 8.5px;
        color: #64748b;
        font-weight: 600;
      }

      .doc-footnote {
        text-align: center;
        font-size: 9px;
        font-weight: 600;
        color: #64748b;
        padding-top: 4px;
      }
    `;
  }

  /**
   * Build the A4 Portrait HTML document for a Single Day Closure Report.
   */
  function buildSingleDayClosureHtml(data, branding) {
    const isRetro = Boolean(data.isRetro);
    const isHistorical = Boolean(data.isHistorical);
    const badgeLabel = isRetro
      ? 'إقفال يوم استدراكي'
      : isHistorical
        ? 'سجل إقفال يومي مقفل'
        : 'تقرير إقفال اليوم الكامل';
    const badgeClass = isRetro
      ? 'doc-badge badge-retro'
      : isHistorical
        ? 'doc-badge badge-archive'
        : 'doc-badge';

    const closedAt = data.closedAt || Date.now();
    const dayDate =
      data.dayDate ||
      data.date ||
      new Date(closedAt).toLocaleDateString('ar-u-nu-latn', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    const managerName = String(data.managerName || data.closedBy || 'المدير').trim();
    const recordId = String(data.id || (isHistorical ? 'DAY-' + closedAt : 'معاينة التقرير'));
    const issuedStr = formatArabicDateTime(Date.now());
    const closedTimeStr = data.timeStr || formatArabicTime(closedAt);

    const rawShifts = Array.isArray(data.shifts)
      ? data.shifts
      : Array.isArray(data.allDayShifts)
        ? data.allDayShifts
        : [];
    const shiftsCount = toNum(data.shiftsCount) || rawShifts.length;
    const totalOrders = toNum(data.ordersCount ?? data.dayTotalOrders);
    const totalCash = toNum(data.totalCash ?? data.dayTotalCash);
    const totalNetwork = toNum(data.totalNetwork ?? data.dayTotalNet);
    const totalIncome = toNum(data.totalIncome ?? data.dayTotalIncome ?? (totalCash + totalNetwork));
    const totalTax = toNum(data.totalTax ?? data.dayTotalTax);
    const totalReturns = toNum(data.totalReturns ?? data.dayTotalRet);
    const totalExpenses = toNum(data.totalExpenses ?? data.dayTotalExp);
    const totalSafeDrops = toNum(data.totalSafeDrops ?? data.dayTotalSafeDrops);
    const totalSafeTopUps = toNum(data.totalSafeTopUps ?? data.dayTotalSafeTopUps);
    const drawerTotal = toNum(data.drawerTotal ?? data.dayDrawerTotal);

    const deliveryBreakdown = data.deliveryBreakdown || data.dayDeliveryBreakdown || {};
    const deliveryEntries = getDeliveryEntries(deliveryBreakdown);
    const totalDelivery = computeDeliveryTotal(
      deliveryBreakdown,
      data.totalDelivery ?? data.dayTotalHSUnpaid ?? data.hungerStationUnpaid
    );
    const totalWithDelivery = totalIncome + totalDelivery;

    // Build restaurant contact line WITHOUT Tax Number
    const contactParts = [];
    if (branding.branch) {
      contactParts.push(`<span class="brand-contact-item">${escapeHtml(branding.branch)}</span>`);
    }
    if (branding.phone) {
      contactParts.push(
        `<span class="brand-contact-item">هاتف: <span dir="ltr">${escapeHtml(branding.phone)}</span></span>`
      );
    }
    if (branding.whatsapp) {
      contactParts.push(
        `<span class="brand-contact-item">واتساب: <span dir="ltr">${escapeHtml(branding.whatsapp)}</span></span>`
      );
    }
    const contactLineHtml = contactParts.join('<span class="brand-dot">•</span>');

    // Delivery breakdown rows for right summary table
    let deliveryRowsHtml = '';
    if (deliveryEntries.length > 0) {
      deliveryRowsHtml = deliveryEntries
        .map(
          (item) => `
          <tr>
            <td class="kv-k">توصيل — ${escapeHtml(item.name)}</td>
            <td class="kv-v val-delivery">${escapeHtml(curFormat(item.amount))}</td>
          </tr>
        `
        )
        .join('');
    } else {
      deliveryRowsHtml = `
        <tr>
          <td class="kv-k">إجمالي التوصيل</td>
          <td class="kv-v val-delivery">${escapeHtml(curFormat(totalDelivery))}</td>
        </tr>
      `;
    }

    // Build Per-Shift Table Section
    let shiftsSectionHtml = '';
    if (rawShifts.length === 0) {
      shiftsSectionHtml = `
        <div class="empty-notice">
          لا توجد تفاصيل فردية محفوظة للورديات في هذا السجل — الإجماليات اليومية الكاملة موضحة في الملخص أعلاه.
        </div>
      `;
    } else {
      let sumOrders = 0;
      let sumCash = 0;
      let sumNet = 0;
      let sumDeliv = 0;
      let sumInc = 0;
      let sumRet = 0;
      let sumExp = 0;

      const shiftRowsHtml = rawShifts
        .map((s, idx) => {
          const sCashier = String(s.cashierName || 'موظف').trim();
          const sStart = formatArabicTime(s.startTime);
          const sEnd = s.isCurrent ? 'الآن' : formatArabicTime(s.endTime);
          const pillHtml = s.isCurrent
            ? '<span class="status-pill status-open">مفتوحة الآن</span>'
            : s.isRetro
              ? '<span class="status-pill status-retro">استدراكي</span>'
              : '<span class="status-pill status-closed">مغلقة</span>';

          const sOrders = toNum(s.ordersCount ?? s.totalOrders ?? s.orders_count);
          const sCash = toNum(s.cashSales);
          const sNet = toNum(s.networkSales);
          const sDelivEntries = getDeliveryEntries(s.deliveryBreakdown);
          const sDeliv = computeDeliveryTotal(s.deliveryBreakdown, s.hungerStationUnpaid);
          const sInc = sCash + sNet;
          const sRet = toNum(s.totalReturns);
          const sExp = toNum(s.totalExpenses);
          const sSafeDrop = toNum(s.safeDrops);
          const sSafeTopUp = toNum(s.safeTopUps);
          const sDrawer = toNum(s.drawerBalance);

          sumOrders += sOrders;
          sumCash += sCash;
          sumNet += sNet;
          sumDeliv += sDeliv;
          sumInc += sInc;
          sumRet += sRet;
          sumExp += sExp;

          const sDelivSubHtml =
            sDelivEntries.filter((x) => x.amount > 0).length > 0
              ? `<div class="delivery-sub">${sDelivEntries
                  .filter((x) => x.amount > 0)
                  .map((x) => `${escapeHtml(x.name)}: ${escapeHtml(curNumber(x.amount))}`)
                  .join(' · ')}</div>`
              : '';

          return `
            <tr>
              <td class="col-right">
                <div class="shift-name-line">
                  <span>الوردية ${idx + 1} — ${escapeHtml(sCashier)}</span>
                  ${pillHtml}
                </div>
                <div class="shift-time-line">${escapeHtml(sStart)} ← ${escapeHtml(sEnd)}</div>
              </td>
              <td class="col-num">${sOrders}</td>
              <td class="col-num val-cash">${escapeHtml(curNumber(sCash))}</td>
              <td class="col-num val-net">${escapeHtml(curNumber(sNet))}</td>
              <td class="col-num val-delivery">
                ${escapeHtml(curNumber(sDeliv))}
                ${sDelivSubHtml}
              </td>
              <td class="col-num val-strong">${escapeHtml(curNumber(sInc))}</td>
              <td class="col-num val-negative">${escapeHtml(curNumber(sRet))}</td>
              <td class="col-num val-negative">${escapeHtml(curNumber(sExp))}</td>
              <td class="col-num val-cash">
                ${escapeHtml(curNumber(sDrawer))}
                ${sSafeDrop > 0 ? `<div class="delivery-sub" style="color:#047857;">مُرحّل للخزينة: ${escapeHtml(curNumber(sSafeDrop))}</div>` : ''}
                ${sSafeTopUp > 0 ? `<div class="delivery-sub" style="color:#1d4ed8;">تغذية: +${escapeHtml(curNumber(sSafeTopUp))}</div>` : ''}
              </td>
            </tr>
          `;
        })
        .join('');

      const symLabel = escapeHtml(curSymbol());

      shiftsSectionHtml = `
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="col-right" style="width:27%;">الوردية / الموظف والفترة</th>
                <th style="width:7%;">الطلبات</th>
                <th style="width:9.5%;">كاش (${symLabel})</th>
                <th style="width:9.5%;">شبكة (${symLabel})</th>
                <th style="width:11%;">توصيل (${symLabel})</th>
                <th style="width:10%;">الدخل (${symLabel})</th>
                <th style="width:8.5%;">مرتجعات</th>
                <th style="width:8.5%;">مصروفات</th>
                <th style="width:9%;">رصيد الدرج</th>
              </tr>
            </thead>
            <tbody>
              ${shiftRowsHtml}
            </tbody>
            <tfoot>
              <tr>
                <td class="col-right">إجمالي الورديات (${rawShifts.length})</td>
                <td>${sumOrders}</td>
                <td class="val-cash">${escapeHtml(curNumber(sumCash))}</td>
                <td class="val-net">${escapeHtml(curNumber(sumNet))}</td>
                <td class="val-delivery">${escapeHtml(curNumber(sumDeliv))}</td>
                <td>${escapeHtml(curNumber(sumInc))}</td>
                <td class="val-negative">${escapeHtml(curNumber(sumRet))}</td>
                <td class="val-negative">${escapeHtml(curNumber(sumExp))}</td>
                <td class="val-cash">${escapeHtml(curNumber(drawerTotal))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    }

    const sym = escapeHtml(curSymbol());

    return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <title>تقرير إقفال اليوم — ${escapeHtml(branding.restName)}</title>
  <style>${getSharedBaseCss(false)}</style>
</head>
<body>
  <div class="pdf-page">
    <div class="accent-ribbon"></div>

    <!-- Header -->
    <header class="doc-header">
      <div class="brand-box">
        ${
          branding.logoBase64
            ? `<div class="brand-logo-wrap"><img src="${branding.logoBase64}" alt="شعار المنشأة"></div>`
            : ''
        }
        <div class="brand-text">
          <div class="brand-name">${escapeHtml(branding.restName)}</div>
          ${contactLineHtml ? `<div class="brand-sub">${contactLineHtml}</div>` : ''}
        </div>
      </div>

      <div class="doc-meta-card">
        <div class="doc-badge-row">
          <span class="${badgeClass}">${escapeHtml(badgeLabel)}</span>
          <span class="doc-ref">${escapeHtml(recordId)}</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">تاريخ اليوم:</span>
          <span class="meta-val">${escapeHtml(dayDate)}</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">المسؤول:</span>
          <span class="meta-val">${escapeHtml(managerName)}</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">وقت الإقفال:</span>
          <span class="meta-val">${escapeHtml(closedTimeStr)}</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">تاريخ التصدير:</span>
          <span class="meta-val">${escapeHtml(issuedStr)}</span>
        </div>
      </div>
    </header>

    <!-- Executive KPI Strip -->
    <section class="kpi-strip kpi-strip-5">
      <div class="kpi-box kpi-primary">
        <div class="kpi-title">إجمالي الدخل (المبيعات)</div>
        <div class="kpi-value">${escapeHtml(curNumber(totalIncome))}<span class="kpi-cur">${sym}</span></div>
        <div class="kpi-sub">${totalOrders} طلب · ${shiftsCount} وردية</div>
      </div>
      <div class="kpi-box kpi-emerald">
        <div class="kpi-title">إجمالي الكاش</div>
        <div class="kpi-value">${escapeHtml(curNumber(totalCash))}<span class="kpi-cur">${sym}</span></div>
        <div class="kpi-sub">التحصيل النقدي</div>
      </div>
      <div class="kpi-box kpi-blue">
        <div class="kpi-title">إجمالي الشبكة</div>
        <div class="kpi-value">${escapeHtml(curNumber(totalNetwork))}<span class="kpi-cur">${sym}</span></div>
        <div class="kpi-sub">التحصيل الإلكتروني</div>
      </div>
      <div class="kpi-box kpi-amber">
        <div class="kpi-title">إجمالي التوصيل</div>
        <div class="kpi-value">${escapeHtml(curNumber(totalDelivery))}<span class="kpi-cur">${sym}</span></div>
        <div class="kpi-sub">${
          deliveryEntries.length === 1
            ? escapeHtml(deliveryEntries[0].name)
            : deliveryEntries.length === 2
              ? 'شركتا توصيل'
              : deliveryEntries.length > 2
                ? `${deliveryEntries.length} ${deliveryEntries.length <= 10 ? 'شركات توصيل' : 'شركة توصيل'}`
                : 'طلبات التوصيل'
        }</div>
      </div>
      <div class="kpi-box kpi-drawer">
        <div class="kpi-title">رصيد الدرج النهائي</div>
        <div class="kpi-value">${escapeHtml(curNumber(drawerTotal))}<span class="kpi-cur">${sym}</span></div>
        <div class="kpi-sub">الرصيد النقدي المرحّل</div>
      </div>
    </section>

    <!-- Financial Summary (2-Column Executive Layout) -->
    <div class="section-heading">
      <div class="section-title">
        <span class="section-title-bar"></span>
        <span>الملخص المالي لليوم الكامل</span>
      </div>
      <div class="section-meta">جميع المبالغ بالعملة المعتمدة (${sym})</div>
    </div>

    <section class="summary-grid">
      <!-- Right Card: Income & Payment Channels -->
      <div class="panel-card">
        <div class="panel-header">
          <span>الإيرادات وقنوات التحصيل</span>
          <span class="panel-header-tag">${shiftsCount} وردية · ${totalOrders} طلب</span>
        </div>
        <table class="kv-table">
          <tbody>
            <tr>
              <td class="kv-k">عدد الورديات</td>
              <td class="kv-v">${shiftsCount} وردية</td>
            </tr>
            <tr>
              <td class="kv-k">إجمالي الطلبات المنجزة</td>
              <td class="kv-v">${totalOrders} طلب</td>
            </tr>
            <tr>
              <td class="kv-k">إجمالي مبيعات الكاش</td>
              <td class="kv-v val-cash">${escapeHtml(curFormat(totalCash))}</td>
            </tr>
            <tr>
              <td class="kv-k">إجمالي مبيعات الشبكة</td>
              <td class="kv-v val-net">${escapeHtml(curFormat(totalNetwork))}</td>
            </tr>
            ${deliveryRowsHtml}
            <tr class="row-accent-blue">
              <td class="kv-k">إجمالي الدخل (كاش + شبكة)</td>
              <td class="kv-v">${escapeHtml(curFormat(totalIncome))}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Left Card: Adjustments & Grand Totals -->
      <div class="panel-card">
        <div class="panel-header">
          <span>التسويات والإجماليات الختامية</span>
          <span class="panel-header-tag">X-Report</span>
        </div>
        <table class="kv-table">
          <tbody>
            ${Number(totalTax || 0) > 0 ? `<tr>
              <td class="kv-k">إجمالي الضريبة (مشمولة)</td>
              <td class="kv-v">${escapeHtml(curFormat(totalTax))}</td>
            </tr>` : ''}
            <tr>
              <td class="kv-k">إجمالي المرتجعات</td>
              <td class="kv-v val-negative">${escapeHtml(curFormat(totalReturns))}</td>
            </tr>
            <tr>
              <td class="kv-k">إجمالي المصروفات</td>
              <td class="kv-v val-negative">${escapeHtml(curFormat(totalExpenses))}</td>
            </tr>
            ${
              totalSafeDrops > 0
                ? `<tr>
              <td class="kv-k">المُرحَّل إلى الخزينة الرئيسية</td>
              <td class="kv-v val-cash">${escapeHtml(curFormat(totalSafeDrops))}</td>
            </tr>`
                : ''
            }
            ${
              totalSafeTopUps > 0
                ? `<tr>
              <td class="kv-k">تغذية الدرج من الخزينة</td>
              <td class="kv-v val-net">${escapeHtml(curFormat(totalSafeTopUps))}</td>
            </tr>`
                : ''
            }
            <tr class="row-accent-dark">
              <td class="kv-k">إجمالي المبيعات (الدخل)</td>
              <td class="kv-v">${escapeHtml(curFormat(totalIncome))}</td>
            </tr>
            <tr class="row-muted">
              <td class="kv-k">الإجمالي الشامل مع التوصيل</td>
              <td class="kv-v val-strong">${escapeHtml(curFormat(totalWithDelivery))}</td>
            </tr>
            <tr class="row-accent-emerald">
              <td class="kv-k">رصيد الدرج النهائي</td>
              <td class="kv-v">${escapeHtml(curFormat(drawerTotal))}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Per-Shift Breakdown -->
    <div class="section-heading">
      <div class="section-title">
        <span class="section-title-bar bar-emerald"></span>
        <span>تفاصيل الورديات خلال اليوم</span>
      </div>
      <div class="section-meta">${rawShifts.length} وردية مسجّلة</div>
    </div>

    ${shiftsSectionHtml}

    <!-- Signatures & Verification -->
    <section class="signatures-section">
      <div class="signatures-grid">
        <div class="sig-card">
          <div class="sig-role">اعتماد المسؤول / مدير الوردية</div>
          <div class="sig-person">الاسم: ${escapeHtml(managerName)}</div>
          <div class="sig-line"></div>
          <div class="sig-caption">
            <span>التوقيع</span>
            <span>التاريخ: ____ / ____ / ______</span>
          </div>
        </div>
        <div class="sig-card">
          <div class="sig-role">مراجعة المحاسب / الإدارة المالية</div>
          <div class="sig-person">الاسم: ___________________________</div>
          <div class="sig-line"></div>
          <div class="sig-caption">
            <span>التوقيع والختم</span>
            <span>التاريخ: ____ / ____ / ______</span>
          </div>
        </div>
      </div>
      <div class="doc-footnote">
        ${escapeHtml(isHistorical ? 'سجل تاريخي مقفل ومؤرشف' : 'تم إعداد هذا التقرير لمطابقة الإقفال اليومي')} — ${escapeHtml(branding.footerLine)}
      </div>
    </section>
  </div>
</body>
</html>`;
  }

  /**
   * Build the A4 Landscape HTML document for the Filtered Day Closures Ledger (day-closures.html).
   */
  function buildDayClosuresListHtml(payload, branding) {
    const records = Array.isArray(payload.records) ? payload.records : [];
    const periodLabel = String(payload.periodLabel || 'جميع السجلات').trim();
    const searchQuery = String(payload.searchQuery || '').trim();
    const issuedStr = formatArabicDateTime(Date.now());
    const sym = escapeHtml(curSymbol());

    // Totals across all filtered records
    let grandShifts = 0;
    let grandOrders = 0;
    let grandCash = 0;
    let grandNetwork = 0;
    let grandDelivery = 0;
    let grandExpenses = 0;
    let grandIncome = 0;
    let grandDrawer = 0;

    const rowsHtml = records
      .map((c, idx) => {
        const closedAt = toNum(c.closedAt);
        const dObj = closedAt ? new Date(closedAt) : null;
        const shortDate =
          dObj && !Number.isNaN(dObj.getTime())
            ? dObj.toLocaleDateString('ar-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' })
            : String(c.date || '—');
        const timeStr =
          dObj && !Number.isNaN(dObj.getTime())
            ? dObj.toLocaleTimeString('ar-u-nu-latn', { hour: '2-digit', minute: '2-digit' })
            : '';

        const shortId = String(c.id || ('DAY-' + (closedAt || idx + 1))).slice(0, 18);
        const cashier = String(
          c.closedBy ||
            (Array.isArray(c.shifts) && c.shifts.length > 0
              ? c.shifts[c.shifts.length - 1].cashierName
              : '') ||
            'المدير'
        ).trim();

        const shiftsCnt = toNum(c.shiftsCount || (Array.isArray(c.shifts) ? c.shifts.length : 0));
        const ordersCnt = toNum(c.ordersCount);
        const cash = toNum(c.totalCash);
        const net = toNum(c.totalNetwork);
        const deliv = computeDeliveryTotal(c.deliveryBreakdown, c.hungerStationUnpaid);
        const exp = toNum(c.totalExpenses);
        const income = toNum(c.totalIncome || cash + net);
        const drawer = toNum(c.drawerTotal);

        grandShifts += shiftsCnt;
        grandOrders += ordersCnt;
        grandCash += cash;
        grandNetwork += net;
        grandDelivery += deliv;
        grandExpenses += exp;
        grandIncome += income;
        grandDrawer += drawer;

        return `
          <tr>
            <td class="col-num" style="color:#64748b;">${idx + 1}</td>
            <td class="col-num" style="direction:ltr;unicode-bidi:embed;font-size:8.8px;color:#475569;">${escapeHtml(shortId)}</td>
            <td class="col-right">
              <div style="font-weight:800;color:#0f172a;">${escapeHtml(shortDate)}</div>
              ${timeStr ? `<div style="font-size:8.5px;color:#64748b;">${escapeHtml(timeStr)}</div>` : ''}
            </td>
            <td class="col-right" style="font-weight:700;">${escapeHtml(cashier)}</td>
            <td class="col-num">${shiftsCnt}</td>
            <td class="col-num">${ordersCnt}</td>
            <td class="col-num val-cash">${escapeHtml(curNumber(cash))}</td>
            <td class="col-num val-net">${escapeHtml(curNumber(net))}</td>
            <td class="col-num val-delivery">${escapeHtml(curNumber(deliv))}</td>
            <td class="col-num val-negative">${escapeHtml(curNumber(exp))}</td>
            <td class="col-num val-strong">${escapeHtml(curNumber(income))}</td>
            <td class="col-num val-cash">${escapeHtml(curNumber(drawer))}</td>
          </tr>
        `;
      })
      .join('');

    const contactParts = [];
    if (branding.branch) {
      contactParts.push(`<span class="brand-contact-item">${escapeHtml(branding.branch)}</span>`);
    }
    if (branding.phone) {
      contactParts.push(
        `<span class="brand-contact-item">هاتف: <span dir="ltr">${escapeHtml(branding.phone)}</span></span>`
      );
    }
    if (branding.whatsapp) {
      contactParts.push(
        `<span class="brand-contact-item">واتساب: <span dir="ltr">${escapeHtml(branding.whatsapp)}</span></span>`
      );
    }
    const contactLineHtml = contactParts.join('<span class="brand-dot">•</span>');

    return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <title>سجل الإقفالات اليومية — ${escapeHtml(branding.restName)}</title>
  <style>${getSharedBaseCss(true)}</style>
</head>
<body>
  <div class="pdf-page">
    <div class="accent-ribbon"></div>

    <!-- Header -->
    <header class="doc-header">
      <div class="brand-box">
        ${
          branding.logoBase64
            ? `<div class="brand-logo-wrap"><img src="${branding.logoBase64}" alt="شعار المنشأة"></div>`
            : ''
        }
        <div class="brand-text">
          <div class="brand-name">${escapeHtml(branding.restName)}</div>
          ${contactLineHtml ? `<div class="brand-sub">${contactLineHtml}</div>` : ''}
        </div>
      </div>

      <div class="doc-meta-card" style="flex:0 0 320px;">
        <div class="doc-badge-row">
          <span class="doc-badge badge-archive">سجل تقارير الإقفال اليومي</span>
          <span class="doc-ref">${records.length} سجل</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">نطاق الفترة:</span>
          <span class="meta-val">${escapeHtml(periodLabel)}</span>
        </div>
        ${
          searchQuery
            ? `<div class="meta-row"><span class="meta-label">تصفية البحث:</span><span class="meta-val">${escapeHtml(searchQuery)}</span></div>`
            : ''
        }
        <div class="meta-row">
          <span class="meta-label">تاريخ التصدير:</span>
          <span class="meta-val">${escapeHtml(issuedStr)}</span>
        </div>
      </div>
    </header>

    <!-- 4 KPI Cards -->
    <section class="kpi-strip kpi-strip-4">
      <div class="kpi-box kpi-primary">
        <div class="kpi-title">إجمالي دخل المبيعات</div>
        <div class="kpi-value">${escapeHtml(curNumber(grandIncome))}<span class="kpi-cur">${sym}</span></div>
        <div class="kpi-sub">كاش: ${escapeHtml(curNumber(grandCash))} · شبكة: ${escapeHtml(curNumber(grandNetwork))}</div>
      </div>
      <div class="kpi-box kpi-emerald">
        <div class="kpi-title">عدد أيام الإقفال</div>
        <div class="kpi-value">${records.length}<span class="kpi-cur">سجل</span></div>
        <div class="kpi-sub">الفترة: ${escapeHtml(periodLabel)}</div>
      </div>
      <div class="kpi-box kpi-purple">
        <div class="kpi-title">مجموع الورديات والطلبات</div>
        <div class="kpi-value">${grandShifts}<span class="kpi-cur">وردية</span></div>
        <div class="kpi-sub">إجمالي الطلبات: ${grandOrders} طلب</div>
      </div>
      <div class="kpi-box kpi-drawer">
        <div class="kpi-title">إجمالي رصيد الدرج</div>
        <div class="kpi-value">${escapeHtml(curNumber(grandDrawer))}<span class="kpi-cur">${sym}</span></div>
        <div class="kpi-sub">المصروفات: ${escapeHtml(curNumber(grandExpenses))} ${sym}</div>
      </div>
    </section>

    <!-- Ledger Table -->
    <div class="section-heading">
      <div class="section-title">
        <span class="section-title-bar bar-slate"></span>
        <span>جدول سجلات الإقفال اليومي</span>
      </div>
      <div class="section-meta">جميع المبالغ بالعملة المعتمدة (${sym})</div>
    </div>

    ${
      records.length === 0
        ? '<div class="empty-notice">لا توجد سجلات إقفال متطابقة مع الفلتر المحدد.</div>'
        : `
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:4%;">#</th>
              <th style="width:12%;">رقم السجل</th>
              <th class="col-right" style="width:13%;">تاريخ الإقفال</th>
              <th class="col-right" style="width:11%;">المسؤول</th>
              <th style="width:6%;">الورديات</th>
              <th style="width:6%;">الطلبات</th>
              <th style="width:8%;">الكاش</th>
              <th style="width:8%;">الشبكة</th>
              <th style="width:8%;">التوصيل</th>
              <th style="width:8%;">المصروفات</th>
              <th style="width:8%;">إجمالي الدخل</th>
              <th style="width:8%;">رصيد الدرج</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="4" class="col-right">الإجمالي الكلي (${records.length} سجل)</td>
              <td>${grandShifts}</td>
              <td>${grandOrders}</td>
              <td class="val-cash">${escapeHtml(curNumber(grandCash))}</td>
              <td class="val-net">${escapeHtml(curNumber(grandNetwork))}</td>
              <td class="val-delivery">${escapeHtml(curNumber(grandDelivery))}</td>
              <td class="val-negative">${escapeHtml(curNumber(grandExpenses))}</td>
              <td>${escapeHtml(curNumber(grandIncome))}</td>
              <td class="val-cash">${escapeHtml(curNumber(grandDrawer))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      `
    }

    <!-- Compact Signature Footer -->
    <section class="signatures-section">
      <div class="signatures-grid">
        <div class="sig-card">
          <div class="sig-role">إعداد ومراجعة الإدارة</div>
          <div class="sig-person">الاسم: ___________________________</div>
          <div class="sig-line"></div>
          <div class="sig-caption">
            <span>التوقيع</span>
            <span>التاريخ: ____ / ____ / ______</span>
          </div>
        </div>
        <div class="sig-card">
          <div class="sig-role">اعتماد الحسابات</div>
          <div class="sig-person">الاسم: ___________________________</div>
          <div class="sig-line"></div>
          <div class="sig-caption">
            <span>التوقيع والختم</span>
            <span>التاريخ: ____ / ____ / ______</span>
          </div>
        </div>
      </div>
      <div class="doc-footnote">
        سجل رسمي صادر من نظام الإدارة — ${escapeHtml(branding.footerLine)}
      </div>
    </section>
  </div>
</body>
</html>`;
  }

  async function notifySuccessWithOpenOption(filePath) {
    const plainMsg = `تم تصدير وحفظ التقرير كـ PDF بنجاح.\n\nمسار الملف:\n${filePath}`;
    const safeMsg = `تم تصدير وحفظ التقرير كـ PDF بنجاح.\n\nمسار الملف:\n${escapeHtml(filePath)}`;
    if (global.ModernDialog && typeof global.ModernDialog.show === 'function') {
      const openNow = await global.ModernDialog.show({
        title: 'تم تصدير الـ PDF بنجاح',
        message: safeMsg,
        type: 'success',
        confirm: true,
        okText: 'فتح الملف',
        cancelText: 'إغلاق',
      });
      if (openNow) {
        try {
          if (typeof global.require === 'function') {
            const { ipcRenderer } = global.require('electron');
            if (ipcRenderer && typeof ipcRenderer.invoke === 'function') {
              await ipcRenderer.invoke('open-folder', filePath);
            }
          }
        } catch (err) {
          console.warn('[DayClosePDF] Could not open exported PDF:', err);
        }
      }
      return;
    }
    if (typeof global.alert === 'function') {
      global.alert(plainMsg);
    }
  }

  async function notifyError(message) {
    if (global.ModernDialog && typeof global.ModernDialog.error === 'function') {
      await global.ModernDialog.error(escapeHtml(message), 'تعذر تصدير PDF');
    } else if (typeof global.alert === 'function') {
      global.alert('تعذر تصدير PDF: ' + message);
    }
  }

  async function runHtmlPdfExport({ html, filename, landscape, footerLeftText, loaderText }) {
    if (isPdfExportBusy) return { success: false, busy: true };
    isPdfExportBusy = true;
    showPdfLoader(loaderText || 'جاري تجهيز ملف الـ PDF...');

    try {
      await new Promise((r) => setTimeout(r, 60));

      let exporter = null;
      if (global.api && typeof global.api.exportHtmlToPdf === 'function') {
        exporter = global.api.exportHtmlToPdf;
      } else if (typeof global.require === 'function') {
        try {
          const { ipcRenderer } = global.require('electron');
          if (ipcRenderer && typeof ipcRenderer.invoke === 'function') {
            exporter = (p) => ipcRenderer.invoke('export-html-pdf', p);
          }
        } catch (_) {}
      }

      if (exporter) {
        const res = await exporter({
          html,
          filename,
          landscape: Boolean(landscape),
          footerLeftText: footerLeftText || '',
        });
        hidePdfLoader();

        if (res && res.success && res.path) {
          await notifySuccessWithOpenOption(res.path);
          return res;
        }
        if (res && res.cancel) {
          return res;
        }
        const errText = (res && res.error) || 'حدث خطأ غير متوقع أثناء حفظ الملف.';
        await notifyError(errText);
        return { success: false, error: errText };
      }

      // Non-Electron browser fallback: open dedicated print window with exact A4 HTML
      hidePdfLoader();
      const win = global.open('', '_blank', 'width=960,height=800');
      if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
        setTimeout(() => {
          try {
            win.print();
          } catch (_) {}
        }, 350);
        return { success: true, fallbackPrint: true };
      }
      await notifyError('لم يتم العثور على محرك تصدير PDF في هذه البيئة.');
      return { success: false, error: 'no-pdf-engine' };
    } catch (err) {
      hidePdfLoader();
      console.error('[DayClosePDF] Export failed:', err);
      await notifyError(err && err.message ? err.message : String(err));
      return { success: false, error: err && err.message ? err.message : String(err) };
    } finally {
      hidePdfLoader();
      isPdfExportBusy = false;
    }
  }

  /**
   * Public API: Export a single Day Closure report as an A4 Portrait PDF.
   */
  async function exportSingleDayClosurePDF(reportData) {
    if (!reportData || typeof reportData !== 'object') {
      await notifyError('لا توجد بيانات تقرير إقفال يوم متاحة للتصدير.');
      return { success: false, error: 'missing-data' };
    }

    const branding = await loadRestaurantBranding();
    const html = buildSingleDayClosureHtml(reportData, branding);
    const isoDate = formatLocalIsoDate(reportData.closedAt || Date.now());
    const safeRest = branding.restName.replace(/\s+/g, '_');
    const filename = `اقفال_اليوم_${safeRest}_${isoDate}.pdf`;

    return runHtmlPdfExport({
      html,
      filename,
      landscape: false,
      footerLeftText: branding.footerLine,
      loaderText: 'جاري تجهيز تقرير إقفال اليوم (PDF)...',
    });
  }

  /**
   * Public API: Export filtered Day Closures list as an A4 Landscape PDF.
   */
  async function exportDayClosuresListPDF(listPayload) {
    const records = listPayload && Array.isArray(listPayload.records) ? listPayload.records : [];
    if (records.length === 0) {
      if (global.ModernDialog && typeof global.ModernDialog.warning === 'function') {
        await global.ModernDialog.warning('لا توجد سجلات إقفال معروضة حالياً لتصديرها.', 'تنبيه');
      } else if (typeof global.alert === 'function') {
        global.alert('لا توجد سجلات إقفال معروضة حالياً لتصديرها.');
      }
      return { success: false, empty: true };
    }

    const branding = await loadRestaurantBranding();
    const html = buildDayClosuresListHtml(listPayload, branding);
    const isoDate = formatLocalIsoDate(Date.now());
    const safeRest = branding.restName.replace(/\s+/g, '_');
    const filename = `سجلات_الاقفال_اليومي_${safeRest}_${isoDate}.pdf`;

    return runHtmlPdfExport({
      html,
      filename,
      landscape: true,
      footerLeftText: `${branding.restName} — سجل الإقفالات اليومية`,
      loaderText: 'جاري تجهيز سجل الإقفالات اليومية (PDF)...',
    });
  }

  global.MisterSmartDayClosePDF = {
    exportSingleDayClosurePDF,
    exportDayClosuresListPDF,
  };
})(typeof window !== 'undefined' ? window : globalThis);
