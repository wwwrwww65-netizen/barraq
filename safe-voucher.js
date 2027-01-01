/**
 * safe-voucher.js — محرك سندات التسليم والاستلام للخزينة الرئيسية وترحيل الدرج
 * يدعم:
 *   1. طباعة حرارية 80mm عبر قناة print-to-device القائمة.
 *   2. تصدير PDF احترافي بتنسيق A4 عبر قناة export-html-pdf القائمة (بدون الرقم الضريبي).
 *   3. إشعار واتساب إداري اختياري عند تفعيل إعدادات الواتساب.
 */
(function (global) {
    'use strict';

    const DEFAULT_NAMES = new Set([
        'Mister Smart',
        'Mister Casher',
        'مطابخ ومحائذ Mister Casher',
    ]);

    let isPdfBusy = false;

    function toNum(v) {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
    }

    function esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function fmtNum(n) {
        return toNum(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function fmtCur(n) {
        if (global.MisterCasherCurrency && typeof global.MisterCasherCurrency.format === 'function') {
            return global.MisterCasherCurrency.format(toNum(n));
        }
        return fmtNum(n) + ' ر.س';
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

    async function loadBranding() {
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

        let footerLine = restName + ' — سند حركة خزينة معتمد';
        try {
            if (global.MisterCasherReceipt && typeof global.MisterCasherReceipt.getReceiptFooterLine === 'function') {
                footerLine = global.MisterCasherReceipt.getReceiptFooterLine(raw, restName, 'سند حركة خزينة');
            }
        } catch (_) {}

        return { restName, branch, phone, logoBase64, footerLine };
    }

    function getMeta(type) {
        if (global.SafeCore && typeof global.SafeCore.getTransferMeta === 'function') {
            return global.SafeCore.getTransferMeta(type);
        }
        return {
            code: String(type || ''),
            label: 'حركة خزينة رئيسية',
            shortLabel: 'حركة خزينة',
            voucherTitle: 'سند حركة خزينة رئيسية',
            color: '#10b981',
        };
    }

    function getWords(amount) {
        if (global.SafeCore && typeof global.SafeCore.amountToArabicWords === 'function') {
            return global.SafeCore.amountToArabicWords(amount);
        }
        return fmtCur(amount);
    }

    function buildDenominationsRowsHtml(denominations, isThermal) {
        if (!denominations || typeof denominations !== 'object') return '';
        const entries = Object.entries(denominations)
            .map(([denom, qty]) => ({ denom: Number(denom), qty: Math.floor(Number(qty) || 0) }))
            .filter((x) => Number.isFinite(x.denom) && x.denom > 0 && x.qty > 0)
            .sort((a, b) => b.denom - a.denom);
        if (!entries.length) return '';

        const totalCounted = entries.reduce((s, x) => s + x.denom * x.qty, 0);
        if (isThermal) {
            const rows = entries
                .map(
                    (x) =>
                        `<tr><td>فئة ${esc(x.denom)} × ${esc(x.qty)}</td><td>${esc(fmtNum(x.denom * x.qty))}</td></tr>`
                )
                .join('');
            return `
            <table class="report-table">
                <thead><tr><th colspan="2">تفصيل جرد الفئات النقدية</th></tr></thead>
                <tbody>
                    ${rows}
                    <tr class="row-strong"><td>إجمالي الجرد الفعلي</td><td>${esc(fmtCur(totalCounted))}</td></tr>
                </tbody>
            </table>`;
        }

        const rows = entries
            .map(
                (x) => `
            <tr>
                <td><strong>فئة ${esc(x.denom)}</strong></td>
                <td class="num">${esc(x.qty)}</td>
                <td class="num"><strong>${esc(fmtCur(x.denom * x.qty))}</strong></td>
            </tr>`
            )
            .join('');
        return `
        <div class="section-block">
            <div class="section-title">تفصيل جرد الفئات النقدية المسلّمة</div>
            <table class="data-tbl">
                <thead>
                    <tr>
                        <th>الفئة النقدية</th>
                        <th class="num">العدد</th>
                        <th class="num">الإجمالي</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows}
                    <tr class="total-row">
                        <td colspan="2">إجمالي المبلغ المعدود</td>
                        <td class="num">${esc(fmtCur(totalCounted))}</td>
                    </tr>
                </tbody>
            </table>
        </div>`;
    }

    /**
     * 1) طباعة سند توريد / تسليم واستلام على الطابعة الحرارية (80mm)
     */
    async function printSafeVoucherThermal(record) {
        if (!record) return { success: false, error: 'لا توجد بيانات للسند' };
        try {
            const { ipcRenderer } = require('electron');
            const branding = await loadBranding();
            const meta = getMeta(record.type);
            const dateTimeStr = formatArabicDateTime(record.timestamp || record.date);
            const words = getWords(record.amount);
            const denomHtml = buildDenominationsRowsHtml(record.denominations, true);
            const showSafeBal =
                typeof global.mcHasPerm !== 'function' || global.mcHasPerm('safe_view');

            let auditRows = '';
            if (record.drawerBefore != null && record.drawerAfter != null) {
                auditRows += `<tr><td>رصيد الدرج قبل</td><td>${esc(fmtCur(record.drawerBefore))}</td></tr>`;
                auditRows += `<tr class="row-strong"><td>رصيد الدرج بعد</td><td>${esc(fmtCur(record.drawerAfter))}</td></tr>`;
            }
            if (showSafeBal && record.safeBefore != null && record.safeAfter != null) {
                auditRows += `<tr><td>رصيد الخزينة قبل</td><td>${esc(fmtCur(record.safeBefore))}</td></tr>`;
                auditRows += `<tr class="row-strong"><td>رصيد الخزينة بعد</td><td>${esc(fmtCur(record.safeAfter))}</td></tr>`;
            }
            if (showSafeBal && record.bankBefore != null && record.bankAfter != null) {
                auditRows += `<tr><td>رصيد البنك قبل</td><td>${esc(fmtCur(record.bankBefore))}</td></tr>`;
                auditRows += `<tr class="row-strong"><td>رصيد البنك بعد</td><td>${esc(fmtCur(record.bankAfter))}</td></tr>`;
            }

            const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<style>
*, *::before, *::after { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
@page { size: 80mm auto; margin: 0; }
body { width:100%; max-width:80mm; margin:0 auto; background:#fff; color:#000; direction:rtl; font-family:'Cairo','Segoe UI','Arial','Tahoma',sans-serif; text-align:center; font-size:9.5pt; line-height:1.4; }
.wrap { width:100%; padding:3mm 6mm 3mm 4mm; }
.logo { width:24mm; height:24mm; object-fit:contain; display:block; margin:0 auto 2mm; filter:grayscale(100%); }
.title { font-size:12.5pt; font-weight:900; margin-bottom:1mm; }
.subtitle { font-size:9.5pt; font-weight:800; padding:1.5mm; background:#e5e7eb; border:1px solid #000; margin:2mm 0; }
.meta { font-size:8.5pt; color:#222; margin-bottom:1mm; }
.divider { border-top:1.5px dashed #000; margin:2.5mm 0; }
.amount-box { border:2px solid #000; background:#000; color:#fff; padding:2.5mm; margin:2mm 0; }
.amount-val { font-size:14pt; font-weight:900; font-variant-numeric:tabular-nums; }
.amount-words { font-size:8pt; font-weight:700; margin-top:1mm; color:#f1f5f9; }
.report-table { width:100%; border-collapse:collapse; table-layout:fixed; margin:2mm 0; font-size:8.8pt; border:1.5px solid #000; }
.report-table th { padding:1.5mm; border:1px solid #000; background:#e0e0e0; font-weight:800; text-align:center; }
.report-table td { padding:1.5mm 2mm; border:1px solid #bbb; vertical-align:middle; word-break:break-word; }
.report-table td:first-child { width:52%; text-align:start; font-weight:600; }
.report-table td:last-child { width:48%; text-align:end; font-weight:700; font-variant-numeric:tabular-nums; }
.report-table tr.row-strong td { background:#f0f0f0; font-weight:800; }
.sigs { display:flex; justify-content:space-between; gap:3mm; margin-top:5mm; text-align:center; font-size:8.5pt; font-weight:700; }
.sig-box { flex:1; border-top:1px dashed #000; padding-top:1.5mm; margin-top:6mm; }
.foot { font-size:7.5pt; color:#444; margin-top:3mm; }
</style>
</head>
<body>
<div class="wrap">
    ${branding.logoBase64 ? `<img src="${branding.logoBase64}" class="logo" alt="">` : ''}
    <div class="title">${esc(branding.restName)}</div>
    ${branding.branch ? `<div class="meta">${esc(branding.branch)}</div>` : ''}
    <div class="subtitle">${esc(meta.voucherTitle)}</div>
    <div class="meta">رقم السند: <strong>${esc(record.id || '—')}</strong></div>
    <div class="meta">${esc(dateTimeStr)}</div>

    <div class="amount-box">
        <div class="amount-val">${esc(fmtCur(record.amount))}</div>
        <div class="amount-words">${esc(words)}</div>
    </div>

    <table class="report-table">
        <thead><tr><th colspan="2">بيانات التسليم والاستلام</th></tr></thead>
        <tbody>
            <tr><td>نوع الحركة</td><td>${esc(meta.shortLabel)}</td></tr>
            <tr><td>المسلّم</td><td>${esc(record.handedBy || record.createdBy || '—')}</td></tr>
            <tr><td>المستلم</td><td>${esc(record.receivedBy || 'الإدارة / الخزينة')}</td></tr>
            ${record.note ? `<tr><td>البيان</td><td>${esc(record.note)}</td></tr>` : ''}
        </tbody>
    </table>

    ${auditRows ? `<table class="report-table"><thead><tr><th colspan="2">ملخص الأرصدة</th></tr></thead><tbody>${auditRows}</tbody></table>` : ''}
    ${denomHtml}

    <div class="sigs">
        <div class="sig-box">توقيع المسلّم<br>${esc(record.handedBy || '')}</div>
        <div class="sig-box">توقيع المستلم<br>${esc(record.receivedBy || '')}</div>
    </div>
    <div class="divider"></div>
    <div class="foot">${esc(branding.footerLine)}</div>
</div>
</body>
</html>`;

            if (typeof window !== 'undefined' && window.MisterSmartPrint && typeof window.MisterSmartPrint.resolveReportPrintConfig === 'function') {
                const svCfg = window.MisterSmartPrint.resolveReportPrintConfig('safe_voucher');
                if (!svCfg.isThermal) {
                    const dataRows = [
                        { cells: ['نوع الحركة', meta.shortLabel] },
                        { cells: ['رقم السند', String(record.id || '—')] },
                        { cells: ['المبلغ', `${fmtCur(record.amount)} (${words})`] },
                        { cells: ['المسلّم', record.handedBy || record.createdBy || '—'] },
                        { cells: ['المستلم', record.receivedBy || 'الإدارة / الخزينة'] },
                    ];
                    if (record.note) dataRows.push({ cells: ['البيان', record.note] });
                    return await window.MisterSmartPrint.printReport('safe_voucher', {
                        logoBase64: branding.logoBase64 || '',
                        model: {
                            title: meta.voucherTitle,
                            meta: [{ label: 'التاريخ والوقت', value: dateTimeStr }],
                            tables: [{ title: 'بيانات التسليم والاستلام', headers: ['البند', 'التفاصيل'], rows: dataRows }],
                            totals: [{ label: 'المبلغ المعتمد', value: fmtCur(record.amount), highlight: true }],
                            signatures: [`توقيع المسلّم (${record.handedBy || ''})`, `توقيع المستلم (${record.receivedBy || ''})`],
                        },
                    });
                }
                const res = await ipcRenderer.invoke('print-to-device', {
                    html,
                    printerName: svCfg.printerName,
                    paperSize: svCfg.paperSize,
                    orientation: svCfg.orientation,
                    copies: svCfg.copies,
                    silent: svCfg.printMode !== 'dialog',
                    jobLabel: 'safe-voucher',
                });
                if (!res || !res.success) {
                    console.warn('[SafeVoucher] Thermal print result:', res);
                }
                return res || { success: true };
            }

            const cashierPrinter = localStorage.getItem('cashier_printer') || '';
            const res = await ipcRenderer.invoke('print-to-device', { html, printerName: cashierPrinter });
            if (!res || !res.success) {
                console.warn('[SafeVoucher] Thermal print result:', res);
            }
            return res || { success: true };
        } catch (err) {
            console.error('[SafeVoucher] Thermal print error:', err);
            alert('تعذر طباعة سند التوريد: ' + (err && err.message ? err.message : String(err)));
            return { success: false, error: err && err.message };
        }
    }

    /**
     * 2) تصدير سند تسليم واستلام احترافي A4 PDF (بدون الرقم الضريبي)
     */
    async function exportSafeVoucherPDF(record) {
        if (!record) return { success: false, error: 'لا توجد بيانات للسند' };
        if (isPdfBusy) return { success: false, busy: true };
        isPdfBusy = true;

        try {
            const branding = await loadBranding();
            const meta = getMeta(record.type);
            const dateTimeStr = formatArabicDateTime(record.timestamp || record.date);
            const words = getWords(record.amount);
            const denomHtml = buildDenominationsRowsHtml(record.denominations, false);
            const showSafeBal =
                typeof global.mcHasPerm !== 'function' || global.mcHasPerm('safe_view');

            let auditRows = '';
            if (record.drawerBefore != null && record.drawerAfter != null) {
                auditRows += `
                <tr>
                    <td>درج الكاشير (1110)</td>
                    <td class="num">${esc(fmtCur(record.drawerBefore))}</td>
                    <td class="num"><strong>${esc(fmtCur(record.drawerAfter))}</strong></td>
                </tr>`;
            }
            if (showSafeBal && record.safeBefore != null && record.safeAfter != null) {
                auditRows += `
                <tr>
                    <td>الخزينة الرئيسية — صندوق الإدارة (1115)</td>
                    <td class="num">${esc(fmtCur(record.safeBefore))}</td>
                    <td class="num"><strong>${esc(fmtCur(record.safeAfter))}</strong></td>
                </tr>`;
            }
            if (showSafeBal && record.bankBefore != null && record.bankAfter != null) {
                auditRows += `
                <tr>
                    <td>الحساب البنكي / الشبكة (1120)</td>
                    <td class="num">${esc(fmtCur(record.bankBefore))}</td>
                    <td class="num"><strong>${esc(fmtCur(record.bankAfter))}</strong></td>
                </tr>`;
            }

            const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>${esc(meta.voucherTitle)} — ${esc(record.id || '')}</title>
<style>
*, *::before, *::after { box-sizing:border-box; margin:0; padding:0; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
@page { size: A4 portrait; }
html, body { width:100%; background:#ffffff; color:#0f172a; direction:rtl; font-family:'Cairo','Segoe UI','Tahoma','Arial',sans-serif; font-size:12px; line-height:1.55; }
.page { width:100%; padding:4px 2px; }
.ribbon { width:100%; height:6px; border-radius:4px; background:linear-gradient(90deg, ${esc(meta.color || '#10b981')} 0%, #1d4ed8 55%, #0f172a 100%); margin-bottom:18px; }
.header { display:flex; justify-content:space-between; align-items:center; gap:16px; border-bottom:2px solid #e2e8f0; padding-bottom:16px; margin-bottom:20px; }
.brand { display:flex; align-items:center; gap:14px; }
.brand img { width:64px; height:64px; object-fit:contain; border-radius:12px; border:1px solid #e2e8f0; padding:4px; background:#fff; }
.brand h1 { font-size:20px; font-weight:900; color:#0f172a; margin-bottom:3px; }
.brand p { font-size:11.5px; color:#475569; font-weight:600; }
.voucher-badge { text-align:left; background:#f8fafc; border:1.5px solid #cbd5e1; border-radius:12px; padding:12px 16px; min-width:220px; }
.voucher-badge .v-code { font-size:15px; font-weight:900; color:#0f172a; direction:ltr; text-align:left; }
.voucher-badge .v-type { display:inline-block; margin-top:4px; font-size:11px; font-weight:800; color:#fff; background:${esc(meta.color || '#10b981')}; padding:3px 10px; border-radius:999px; }
.voucher-badge .v-date { margin-top:6px; font-size:11px; color:#475569; font-weight:600; }
.hero-title { text-align:center; font-size:18px; font-weight:900; color:#0f172a; margin-bottom:16px; }
.amount-banner { background:linear-gradient(135deg, #0f172a 0%, #1e293b 100%); color:#ffffff; border-radius:14px; padding:20px 24px; margin-bottom:20px; display:flex; justify-content:space-between; align-items:center; gap:16px; }
.amount-banner .lbl { font-size:12px; color:#cbd5e1; font-weight:700; margin-bottom:4px; }
.amount-banner .val { font-size:28px; font-weight:900; color:#34d399; font-variant-numeric:tabular-nums; }
.amount-banner .words { font-size:13px; font-weight:700; color:#f8fafc; text-align:left; max-width:55%; }
.info-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:20px; }
.info-card { background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px 14px; }
.info-card .k { font-size:11px; color:#64748b; font-weight:700; margin-bottom:3px; }
.info-card .v { font-size:13.5px; color:#0f172a; font-weight:800; }
.info-card.full { grid-column:1 / -1; }
.section-block { margin-bottom:20px; break-inside:avoid; }
.section-title { font-size:13px; font-weight:800; color:#0f172a; margin-bottom:8px; padding-right:10px; border-right:4px solid ${esc(meta.color || '#10b981')}; }
.data-tbl { width:100%; border-collapse:collapse; border:1px solid #cbd5e1; border-radius:8px; overflow:hidden; }
.data-tbl th { background:#f1f5f9; color:#334155; font-weight:800; padding:9px 12px; text-align:right; border-bottom:1.5px solid #cbd5e1; font-size:11.5px; }
.data-tbl td { padding:9px 12px; border-bottom:1px solid #e2e8f0; font-size:12px; }
.data-tbl th.num, .data-tbl td.num { text-align:left; direction:ltr; font-variant-numeric:tabular-nums; }
.data-tbl tr.total-row td { background:#f8fafc; font-weight:900; border-top:1.5px solid #94a3b8; color:#0f172a; }
.sig-grid { display:grid; grid-template-columns:1fr 1fr; gap:24px; margin-top:34px; break-inside:avoid; }
.sig-card { border:1.5px dashed #94a3b8; border-radius:12px; padding:16px; text-align:center; background:#fcfcfd; }
.sig-card .role { font-size:12px; font-weight:800; color:#334155; margin-bottom:4px; }
.sig-card .person { font-size:13.5px; font-weight:900; color:#0f172a; margin-bottom:36px; }
.sig-card .line { border-top:1px solid #64748b; width:75%; margin:0 auto; padding-top:6px; font-size:11px; color:#64748b; font-weight:700; }
.doc-foot { margin-top:26px; padding-top:10px; border-top:1px solid #e2e8f0; display:flex; justify-content:space-between; font-size:10.5px; color:#64748b; font-weight:600; }
</style>
</head>
<body>
<div class="page">
    <div class="ribbon"></div>
    <div class="header">
        <div class="brand">
            ${branding.logoBase64 ? `<img src="${branding.logoBase64}" alt="">` : ''}
            <div>
                <h1>${esc(branding.restName)}</h1>
                ${branding.branch ? `<p>الفرع: ${esc(branding.branch)}</p>` : ''}
                ${branding.phone ? `<p dir="ltr" style="text-align:right;">هاتف: ${esc(branding.phone)}</p>` : ''}
            </div>
        </div>
        <div class="voucher-badge">
            <div class="v-code">${esc(record.id || 'SAFE')}</div>
            <div class="v-type">${esc(meta.shortLabel)}</div>
            <div class="v-date">${esc(dateTimeStr)}</div>
        </div>
    </div>

    <div class="hero-title">${esc(meta.voucherTitle)}</div>

    <div class="amount-banner">
        <div>
            <div class="lbl">المبلغ المعتمد</div>
            <div class="val">${esc(fmtCur(record.amount))}</div>
        </div>
        <div class="words">${esc(words)}</div>
    </div>

    <div class="info-grid">
        <div class="info-card">
            <div class="k">المسلّم (جهة الصرف / التسليم)</div>
            <div class="v">${esc(record.handedBy || record.createdBy || '—')}</div>
        </div>
        <div class="info-card">
            <div class="k">المستلم (جهة الاستلام / الاعتماد)</div>
            <div class="v">${esc(record.receivedBy || 'الإدارة / الخزينة الرئيسية')}</div>
        </div>
        <div class="info-card">
            <div class="k">نوع العملية المحاسبية</div>
            <div class="v">${esc(meta.label)}</div>
        </div>
        <div class="info-card">
            <div class="k">المستخدم المسجّل بالنظام</div>
            <div class="v">${esc(record.createdBy || '—')}</div>
        </div>
        <div class="info-card full">
            <div class="k">البيان والملاحظات</div>
            <div class="v">${esc(record.note || 'سند حركة خزينة معتمد إلكترونياً من النظام.')}</div>
        </div>
    </div>

    ${
        auditRows
            ? `<div class="section-block">
            <div class="section-title">مطابقة الأرصدة (قبل وبعد العملية)</div>
            <table class="data-tbl">
                <thead>
                    <tr>
                        <th>الحساب</th>
                        <th class="num">الرصيد قبل</th>
                        <th class="num">الرصيد بعد</th>
                    </tr>
                </thead>
                <tbody>${auditRows}</tbody>
            </table>
        </div>`
            : ''
    }

    ${denomHtml}

    <div class="sig-grid">
        <div class="sig-card">
            <div class="role">توقيع المسلّم</div>
            <div class="person">${esc(record.handedBy || '—')}</div>
            <div class="line">التوقيع والاعتماد</div>
        </div>
        <div class="sig-card">
            <div class="role">${record.type === 'safe_withdraw' || record.type === 'bank_withdraw' ? 'توقيع المستلم (المالك / الشركاء)' : 'توقيع المستلم (أمين الخزينة / المدير)'}</div>
            <div class="person">${esc(record.receivedBy || '—')}</div>
            <div class="line">التوقيع والاعتماد</div>
        </div>
    </div>

    <div class="doc-foot">
        <span>${esc(branding.footerLine)}</span>
        <span>تاريخ التصدير: ${esc(formatArabicDateTime(Date.now()))}</span>
    </div>
</div>
</body>
</html>`;

            const safeId = String(record.id || 'SAFE').replace(/[^a-zA-Z0-9_-]/g, '_');
            const defaultFileName = 'سند_خزينة_' + safeId + '.pdf';

            const pdfPayload = {
                html,
                filename: defaultFileName,
                landscape: false,
                footerLeftText: branding.footerLine,
            };

            let res;
            if (global.api && typeof global.api.exportHtmlToPdf === 'function') {
                res = await global.api.exportHtmlToPdf(pdfPayload);
            } else {
                const { ipcRenderer } = require('electron');
                res = await ipcRenderer.invoke('export-html-pdf', pdfPayload);
            }

            if (res && (res.cancel || res.canceled)) return res;
            if (!res || !res.success) {
                throw new Error((res && res.error) || 'فشل تصدير ملف PDF');
            }
            if (res.path && global.ModernDialog && typeof global.ModernDialog.show === 'function') {
                const openNow = await global.ModernDialog.show({
                    title: 'تم تصدير سند الخزينة (PDF)',
                    message: 'تم حفظ السند بنجاح في:\n' + esc(res.path),
                    type: 'success',
                    confirm: true,
                    okText: 'فتح الملف',
                    cancelText: 'إغلاق',
                });
                if (openNow) {
                    try {
                        const { ipcRenderer } = require('electron');
                        await ipcRenderer.invoke('open-folder', res.path);
                    } catch (_) {}
                }
            }
            return res;
        } catch (err) {
            console.error('[SafeVoucher] PDF export error:', err);
            alert('تعذر تصدير سند الخزينة كـ PDF: ' + (err && err.message ? err.message : String(err)));
            return { success: false, error: err && err.message };
        } finally {
            isPdfBusy = false;
        }
    }

    /**
     * بناء صورة سند الخزينة (JPEG 1600×1132 بدون الرقم الضريبي) لإرسالها مع النص عبر نظام واتساب المشروع
     */
    async function renderSafeVoucherImageDataUrl(record, branding, meta) {
        if (typeof global.html2canvas !== 'function' || typeof document === 'undefined' || !document.body) {
            return null;
        }
        const accent = (meta && meta.color) || '#059669';
        const dObj = record.timestamp ? new Date(record.timestamp) : new Date(record.date || Date.now());
        const validDate = !Number.isNaN(dObj.getTime()) ? dObj : new Date();
        const dateStr =
            validDate.getFullYear() +
            '/' +
            String(validDate.getMonth() + 1).padStart(2, '0') +
            '/' +
            String(validDate.getDate()).padStart(2, '0');
        const timeStr = validDate.toLocaleTimeString('ar-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
        const words = getWords(record.amount);

        let denomLineHtml = '';
        if (record.denominations && typeof record.denominations === 'object') {
            const parts = Object.entries(record.denominations)
                .map(([d, q]) => ({ d: Number(d), q: Math.floor(Number(q) || 0) }))
                .filter((x) => Number.isFinite(x.d) && x.d > 0 && x.q > 0)
                .sort((a, b) => b.d - a.d)
                .map((x) => `${x.d}×${x.q}`);
            if (parts.length) {
                denomLineHtml = `<div style="font-size:14px; line-height:1.6; margin-top:8px; color:#334155; font-weight:700;">
                    <span style="color:#64748b; margin-left:6px;">جرد الفئات :</span>
                    <span dir="ltr" style="unicode-bidi:embed;">${esc(parts.join('  •  '))}</span>
                </div>`;
            }
        }

        let balancesHtml = '';
        const balBadges = [];
        if (record.drawerAfter != null) {
            balBadges.push(
                `<div style="flex:1; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:8px 12px; display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size:13px; color:#475569; font-weight:700;">رصيد الدرج بعد الحركة</span>
                    <strong style="font-size:15px; color:#0f172a; font-weight:800;">${esc(fmtCur(record.drawerAfter))}</strong>
                </div>`
            );
        }
        if (record.safeAfter != null) {
            balBadges.push(
                `<div style="flex:1; background:#ecfdf5; border:1px solid #6ee7b7; border-radius:10px; padding:8px 12px; display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size:13px; color:#065f46; font-weight:700;">رصيد الخزينة الرئيسية</span>
                    <strong style="font-size:15px; color:#047857; font-weight:800;">${esc(fmtCur(record.safeAfter))}</strong>
                </div>`
            );
        }
        if (record.bankAfter != null) {
            balBadges.push(
                `<div style="flex:1; background:#eff6ff; border:1px solid #93c5fd; border-radius:10px; padding:8px 12px; display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size:13px; color:#1e40af; font-weight:700;">رصيد الحساب البنكي</span>
                    <strong style="font-size:15px; color:#1d4ed8; font-weight:800;">${esc(fmtCur(record.bankAfter))}</strong>
                </div>`
            );
        }
        if (balBadges.length) {
            balancesHtml = `<div style="display:flex; gap:10px; margin-top:12px;">${balBadges.join('')}</div>`;
        }

        const host = document.createElement('div');
        host.style.position = 'fixed';
        host.style.top = '-9999px';
        host.style.left = '0';
        host.style.width = '840px';
        host.style.pointerEvents = 'none';
        host.style.zIndex = '-100';
        host.style.direction = 'rtl';

        const card = document.createElement('div');
        card.style.cssText =
            "width:800px; min-height:566px; background:#ffffff; color:#0f172a; direction:rtl; " +
            "font-family:'Cairo','Segoe UI',Arial,sans-serif; box-sizing:border-box; padding:28px 34px 22px; " +
            "display:flex; flex-direction:column; position:relative; border-top:6px solid " + accent + ";";

        card.innerHTML = `
            <div style="display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:start; gap:12px 18px; margin-bottom:16px;">
                <div style="text-align:right; padding-top:4px;">
                    <h2 style="margin:0 0 6px 0; font-size:19px; font-weight:800; color:#0f766e; line-height:1.35;">${esc(branding.restName)}</h2>
                    ${branding.branch ? `<p style="margin:3px 0; font-size:13.5px; font-weight:600; color:#0f766e;">${esc(branding.branch)}</p>` : ''}
                    ${branding.phone ? `<p style="margin:3px 0; font-size:13.5px; font-weight:600; color:#0f766e;" dir="ltr">${esc(branding.phone)}</p>` : ''}
                </div>
                <div style="display:flex; flex-direction:column; align-items:center; gap:6px; text-align:center;">
                    ${branding.logoBase64 ? `<img id="mc-sv-wa-logo" src="${branding.logoBase64}" alt="" onerror="this.style.display='none'" style="max-width:160px; max-height:74px; width:auto; height:auto; object-fit:contain; display:block;">` : ''}
                    <h1 style="margin:2px 0 0; font-size:21px; font-weight:800; color:${esc(accent)}; line-height:1.3;">${esc(meta.voucherTitle || 'سند حركة خزينة رئيسية')}</h1>
                </div>
                <div style="display:flex; flex-direction:column; gap:8px; width:215px; justify-self:end;">
                    <div style="background:#f3f4f6; border:1px solid #d1d5db; border-radius:11px; padding:10px 14px;">
                        <div style="display:flex; justify-content:space-between; gap:8px; font-size:13px; color:#64748b; margin-bottom:5px;">
                            <span>التاريخ :</span>
                            <strong style="color:#1e293b; font-weight:800;" dir="ltr">${esc(dateStr)}</strong>
                        </div>
                        <div style="display:flex; justify-content:space-between; gap:8px; font-size:13px; color:#64748b; margin-bottom:5px;">
                            <span>الوقت :</span>
                            <strong style="color:#1e293b; font-weight:800;">${esc(timeStr)}</strong>
                        </div>
                        <div style="display:flex; justify-content:space-between; gap:8px; font-size:13px; color:#64748b;">
                            <span>رقم السند :</span>
                            <strong style="color:#1e293b; font-weight:800; font-size:12.5px;" dir="ltr">${esc(record.id || '—')}</strong>
                        </div>
                    </div>
                    <div style="background:${esc(accent)}; color:#ffffff; padding:8px 12px; border-radius:999px; font-size:14px; font-weight:800; text-align:center; box-shadow:0 2px 8px rgba(0,0,0,0.12);">
                        <span>المبلغ : </span>
                        <strong>${esc(fmtCur(record.amount))}</strong>
                    </div>
                </div>
            </div>

            <div style="border:1.5px solid #0f172a; border-radius:14px; overflow:hidden; background:#ffffff; margin-bottom:14px;">
                <div style="padding:18px 22px 16px;">
                    <div style="font-size:16px; line-height:1.7; margin-bottom:10px; color:#1e3a8a; font-weight:700;">
                        <span style="margin-left:6px; color:#475569;">نوع العملية :</span>
                        <strong style="font-size:17px; color:${esc(accent)}; font-weight:800;">${esc(meta.label)}</strong>
                    </div>
                    <div style="font-size:16px; line-height:1.7; margin-bottom:10px; color:#1e3a8a; font-weight:700;">
                        <span style="margin-left:6px; color:#475569;">مبلغ وقدره :</span>
                        <strong style="font-size:18px; color:#0f172a; font-weight:900;">${esc(fmtCur(record.amount))}</strong>
                        <span style="font-size:14px; color:#1d4ed8; font-weight:600; margin-right:6px;">(${esc(words)})</span>
                    </div>
                    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; font-size:15.5px; line-height:1.65; color:#1e3a8a; font-weight:700;">
                        <div>
                            <span style="margin-left:6px; color:#475569;">المسلّم :</span>
                            <strong style="color:#0f172a; font-weight:800;">${esc(record.handedBy || '—')}</strong>
                        </div>
                        <div>
                            <span style="margin-left:6px; color:#475569;">المستلم :</span>
                            <strong style="color:#0f172a; font-weight:800;">${esc(record.receivedBy || '—')}</strong>
                        </div>
                    </div>
                    ${denomLineHtml}
                    ${balancesHtml}
                </div>
                <div style="display:flex; align-items:flex-start; gap:10px; background:${esc(accent)}; color:#ffffff; padding:11px 18px; min-height:42px; font-size:14.5px; font-weight:700;">
                    <span style="white-space:nowrap; flex-shrink:0;">البيان والملاحظات :</span>
                    <span style="flex:1; font-weight:600; line-height:1.5; word-break:break-word;">${esc(record.note || 'سند حركة خزينة معتمد من النظام')}</span>
                </div>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; padding-top:8px; margin-top:auto; font-size:12.5px; color:#64748b; font-weight:700;">
                <span>By Mister Smart — سند حركة خزينة رئيسية</span>
                <span dir="ltr">${esc(dateStr)}</span>
            </div>
        `;

        host.appendChild(card);
        document.body.appendChild(host);

        try {
            const logoImg = card.querySelector('#mc-sv-wa-logo');
            if (logoImg && !logoImg.complete) {
                await new Promise((resolve) => {
                    logoImg.onload = resolve;
                    logoImg.onerror = resolve;
                    setTimeout(resolve, 400);
                });
            }
            await new Promise((r) => setTimeout(r, 150));

            const captureScale = global.MC_PERF && global.MC_PERF.isWeak ? 1.5 : 2;
            const canvas = await global.html2canvas(card, {
                scale: captureScale,
                useCORS: true,
                backgroundColor: '#ffffff',
                width: 800,
                windowWidth: 1200,
                logging: false,
            });

            const targetW = 1600;
            const drawH = Math.max(1, Math.round((canvas.height / Math.max(1, canvas.width)) * targetW));
            const targetH = Math.max(1132, drawH);
            const fc = document.createElement('canvas');
            fc.width = targetW;
            fc.height = targetH;
            const ctx = fc.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.drawImage(canvas, 0, 0, targetW, drawH);
            return fc.toDataURL('image/jpeg', 0.95);
        } finally {
            try { host.remove(); } catch (_) {}
            try {
                document.querySelectorAll('iframe.html2canvas-container').forEach((f) => {
                    try { f.remove(); } catch (_) {}
                });
            } catch (_) {}
        }
    }

    /**
     * 3) إشعار واتساب تلقائي للإدارة (صورة السند + النص) عبر نظام واتساب المشروع (النافذة المخفية 'bot')
     */
    async function notifyAdminSafeTransfer(record) {
        if (!record) return;
        try {
            const waRaw = global.localStorage ? global.localStorage.getItem('wa_settings') : null;
            if (!waRaw) return;
            const waSettings = JSON.parse(waRaw);
            if (!waSettings || typeof waSettings !== 'object') return;
            // احترام مفتاح التفعيل في صفحة الإعدادات (ربط واتساب)
            if (waSettings.safeTransfers === false) return;
            const rawAdmin = String(waSettings.admin || '').trim();
            if (!rawAdmin) return;
            const adminPhone = rawAdmin.replace(/^0/, '+966');

            const meta = getMeta(record.type);
            const lines = [
                '🔐 إشعار إداري — سند حركة خزينة رئيسية',
                '───────────────────',
                'رقم السند: ' + (record.id || '—'),
                'العملية: ' + meta.label,
                '💰 المبلغ: ' + fmtCur(record.amount),
                '👤 المسلّم: ' + (record.handedBy || '—'),
                '👔 المستلم: ' + (record.receivedBy || '—'),
            ];
            if (record.drawerAfter != null) {
                lines.push('🗄️ رصيد الدرج بعد الحركة: ' + fmtCur(record.drawerAfter));
            }
            if (record.safeAfter != null) {
                lines.push('🏦 رصيد الخزينة الرئيسية: ' + fmtCur(record.safeAfter));
            }
            if (record.bankAfter != null) {
                lines.push('🏛️ رصيد الحساب البنكي: ' + fmtCur(record.bankAfter));
            }
            if (record.note) {
                lines.push('📝 البيان: ' + record.note);
            }

            let imgData = null;
            try {
                const branding = await loadBranding();
                imgData = await renderSafeVoucherImageDataUrl(record, branding, meta);
            } catch (imgErr) {
                console.warn('[SafeVoucher] Could not render WA voucher image, sending text:', imgErr && imgErr.message);
            }

            const { ipcRenderer } = require('electron');
            const hubIp =
                typeof global.resolveWaHubIp === 'function'
                    ? global.resolveWaHubIp(waSettings)
                    : (waSettings.hubIp && String(waSettings.hubIp).trim()) || '';

            const payload = {
                number: adminPhone,
                text: lines.join('\n'),
                waHubIp: hubIp,
                // استخدام وضع النافذة الداخلية المخفية الرسمي للمشروع دائماً (عدم فتح المتصفح الخارجي أبداً)
                wa_mode: 'bot',
            };
            if (imgData && typeof imgData === 'string' && imgData.startsWith('data:image/')) {
                payload.image = imgData;
            }
            ipcRenderer.send('wa-send-message', payload);
        } catch (err) {
            console.warn('[SafeVoucher] WhatsApp notify skipped:', err && err.message);
        }
    }

    global.MisterSmartSafeVoucher = {
        printSafeVoucherThermal,
        exportSafeVoucherPDF,
        notifyAdminSafeTransfer,
    };
})(typeof window !== 'undefined' ? window : globalThis);
