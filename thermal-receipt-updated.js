// Updated thermal receipt printing function with international 80mm standards
// This file contains the improved printCustomerReceipt function

/** أسماء افتراضية في الإعدادات = يُعتبر المستخدم لم يُخصّص هوية المنشأة بعد */
const DEFAULT_RESTAURANT_NAMES = new Set([
  'Mister Smart',
  'Mister Casher',
  'مطابخ ومحائذ Mister Casher',
]);

/**
 * تذييل الطباعة: اسم المنشأة عند التخصيص (اسم غير افتراضي أو شعار ليس 2222.png / base64)، وإلا اسم البرنامج.
 * @param {string|null} settingsRaw — JSON من localStorage restaurant_settings
 * @param {string} displayRestName — الاسم المعروض أعلى الإيصال
 * @param {string|null} reportSuffix — مثل «تقرير وردية» للتقارير؛ null للإيصال العادي
 */
function getReceiptFooterLine(settingsRaw, displayRestName, reportSuffix) {
  let personalized = false;
  if (settingsRaw) {
    try {
      const s = JSON.parse(settingsRaw);
      const name = (s.name || '').trim();
      if (name && !DEFAULT_RESTAURANT_NAMES.has(name)) personalized = true;
      const lg = s.logo;
      if (typeof lg === 'string') {
        if (lg.startsWith('data:')) personalized = true;
        else if (lg && lg !== '2222.png') personalized = true;
      }
    } catch (e) { /* ignore */ }
  }
  const dn = (displayRestName || '').trim();
  if (reportSuffix) {
    if (personalized) return `${dn || 'منشأة'} — ${reportSuffix}`;
    return `Mister Smart — ${reportSuffix}`;
  }
  if (personalized) return dn || 'منشأة';
  return 'Mister Smart — نظام نقاط البيع';
}

function escapeHtmlPrint(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** هل يعرض السطر مبلغاً غير صفري؟ (يعمل بدون MisterCasherCurrency في اختبارات Node) */
function isNonZeroMoneyDisplay(s) {
  if (!s) return false;
  if (typeof globalThis.MisterCasherCurrency !== 'undefined' && MisterCasherCurrency.parseLoose) {
    const v = MisterCasherCurrency.parseLoose(s);
    return Number.isFinite(v) && Math.abs(v) > 0.0001;
  }
  const m = String(s).match(/-?\d+(?:\.\d+)?/);
  return !!(m && parseFloat(m[0]) > 0.0001);
}

function resolveReceiptTaxEnabled(snap, rTax) {
    if (snap && typeof snap.taxEnabled === 'boolean') return snap.taxEnabled;
    if (typeof globalThis !== 'undefined' && globalThis.MisterSmartPrint && typeof globalThis.MisterSmartPrint.getSystemTaxConfig === 'function') {
        const cfg = globalThis.MisterSmartPrint.getSystemTaxConfig();
        if (cfg.hasExplicitSettings) return cfg.enabled;
    } else if (typeof localStorage !== 'undefined') {
        try {
            const raw = localStorage.getItem('restaurant_settings');
            if (raw) {
                const s = JSON.parse(raw);
                const rawRate = s.taxRate === null || s.taxRate === undefined ? '' : String(s.taxRate).trim();
                const parsed = rawRate === '' ? NaN : parseFloat(rawRate);
                return Number.isFinite(parsed) && parsed > 0;
            }
        } catch (_) {}
    }
    return isNonZeroMoneyDisplay(rTax);
}

/**
 * @param {object} [receiptSnap] — إن وُجد يُبنى HTML منه (أمثل قبل مسح السلة/بعد IPC طويل). وإلا يُقرأ من عناصر #r-* في الصفحة.
 * @param {string} [cachedLogo] — شعار base64 مُحمَّل مسبقاً — يتجنب قراءة القرص في كل فاتورة
 * @param {object} [printOverrides] — خيارات اختيارية (forcePrint, paperSize, printerName, printMode)
 */
async function printCustomerReceipt(receiptSnap, cachedLogo, printOverrides) {
    const { ipcRenderer } = require('electron');
    const overrides = printOverrides && typeof printOverrides === 'object' ? printOverrides : {};
    const printEngine = (typeof window !== 'undefined' && window.MisterSmartPrint) ? window.MisterSmartPrint : null;
    const printSettings = printEngine ? printEngine.getPrintSettings() : null;
    const ciCfg = printSettings ? printSettings.customerInvoice : null;

    // إن أوقِفت الطباعة التلقائية لفاتورة العميل (ما لم يكن طلباً يدوياً لإعادة الطباعة)
    if (ciCfg && ciCfg.autoPrint === false && overrides.forcePrint !== true) {
        console.log('ℹ️ Customer receipt auto-print is disabled in Print Settings.');
        return { success: true, skipped: true };
    }

    const sysSet = localStorage.getItem('restaurant_settings');
    const taxCfg = printEngine ? printEngine.getSystemTaxConfig() : null;
    let restName = 'Mister Smart';
    let restTax = '';
    let restBranch = '';
    let restPhone = '';
    let restFooter = '';
    let logoBase64 = cachedLogo || '';

    if (sysSet) {
        try {
            const s = JSON.parse(sysSet);
            if (s.name && !DEFAULT_RESTAURANT_NAMES.has(s.name.trim())) restName = s.name;
            const rawTaxNum = String(s.taxNumber || s.tax || '').trim();
            if (rawTaxNum && rawTaxNum !== '300123456780003' && rawTaxNum !== '310000000000003') {
                restTax = rawTaxNum;
            }
            if (s.branch) restBranch = s.branch;
            if (s.phone) restPhone = s.phone;
            if (s.footer) restFooter = s.footer;

            if (!logoBase64) {
                if (s.logo && s.logo.startsWith('data:')) {
                    logoBase64 = s.logo;
                } else if (s.logo) {
                    try {
                        if (window.api && typeof window.api.readLocalImage === 'function') {
                            logoBase64 = await window.api.readLocalImage(s.logo) || '';
                        }
                    } catch (e) {
                        console.error('Logo conversion error:', e);
                    }
                }
            }
        } catch (e) { }
    }

    if (!logoBase64) {
        try {
            if (window.api && typeof window.api.readLocalImage === 'function') {
                logoBase64 = await window.api.readLocalImage('2222.png') || '';
            }
        } catch (e) {
            console.error('Default logo error:', e);
        }
    }

    const footerLine = getReceiptFooterLine(sysSet, restName, null);
    const paperSize = overrides.paperSize || (ciCfg ? ciCfg.paperSize : '80mm');
    const orientation = overrides.orientation || (ciCfg ? ciCfg.orientation : 'portrait');
    const copies = overrides.copies || (ciCfg ? ciCfg.copies : 1);
    const printMode = overrides.printMode || (ciCfg ? ciCfg.printMode : 'silent');
    const targetPrinter = overrides.printerName !== undefined
        ? overrides.printerName
        : (printEngine ? printEngine.resolveCustomerPrinterName() : (localStorage.getItem('cashier_printer') || ''));

    const enrichedSnap = receiptSnap ? {
        ...receiptSnap,
        taxEnabled: typeof receiptSnap.taxEnabled === 'boolean'
            ? receiptSnap.taxEnabled
            : (taxCfg ? taxCfg.enabled : resolveReceiptTaxEnabled(receiptSnap, receiptSnap.taxText)),
        footerMessage: receiptSnap.footerMessage || restFooter || undefined,
    } : null;

    const buildHtmlForPaper = (ps, ori) => {
        if (printEngine && typeof printEngine.buildCustomerInvoiceHTML === 'function') {
            const el = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);
            const s = enrichedSnap || {
                orderType: el('r-type') ? el('r-type').innerText : '',
                tableText: el('r-table') ? el('r-table').innerText : '',
                orderId: el('r-order-id') ? el('r-order-id').innerText : '',
                date: el('r-date') ? el('r-date').innerText : '',
                itemsHtml: el('r-items') ? el('r-items').innerHTML : '',
                subtotalText: (el('r-subtotal') ? el('r-subtotal').innerText : (el('cart-subtotal') ? el('cart-subtotal').innerText : '')),
                totalText: el('r-total') ? el('r-total').innerText : '',
                discountText: el('r-discount') ? el('r-discount').innerText : '',
                taxLabel: el('r-tax-rate-label') ? el('r-tax-rate-label').innerText : '',
                taxText: el('r-tax') ? el('r-tax').innerText : '',
                paymentText: el('r-payment-method') ? el('r-payment-method').innerText : '',
                notesText: el('r-order-notes') ? el('r-order-notes').innerText : '',
                qrSrc: el('r-qr-code') ? el('r-qr-code').src : '',
                footerMessage: restFooter || undefined,
                taxEnabled: taxCfg ? taxCfg.enabled : resolveReceiptTaxEnabled(null, el('r-tax') ? el('r-tax').innerText : ''),
            };
            const mergedSettings = printSettings
                ? { ...printSettings, customerInvoice: { ...printSettings.customerInvoice, paperSize: ps, orientation: ori } }
                : null;
            return printEngine.buildCustomerInvoiceHTML({
                ...s,
                logoBase64,
                restName,
                restTax: s.taxEnabled ? restTax : '',
                restBranch,
                restPhone,
                footerLine,
                paperSize: ps,
                printSettings: mergedSettings,
            });
        }
        return buildThermalReceiptHTML(logoBase64, restName, restTax, restBranch, restPhone, enrichedSnap, footerLine);
    };

    const html = buildHtmlForPaper(paperSize, orientation);

    if (printMode === 'preview' && printEngine && typeof printEngine.openPrintPreviewModal === 'function') {
        return printEngine.openPrintPreviewModal({
            title: 'فاتورة العميل',
            html,
            paperSize,
            orientation,
            printerName: targetPrinter,
            copies,
            jobLabel: 'customer-invoice',
            rebuildHtml: buildHtmlForPaper,
        });
    }

    try {
        console.log('📤 Sending customer invoice to printer:', targetPrinter || 'Default', '| paper:', paperSize);
        const pr = await ipcRenderer.invoke('print-to-device', {
            html,
            printerName: targetPrinter,
            paperSize,
            orientation,
            copies,
            silent: printMode !== 'dialog',
            jobLabel: 'customer-invoice',
        });
        if (pr && pr.debug) console.log('[طباعة — تشخيص]', pr.debug);
        if (!pr || !pr.success) console.warn('[طباعة — تحقق من الطابعة]', pr);
        else console.log('✅ Print job sent successfully');
        return pr;
    } catch (e) {
        console.error('❌ Customer receipt print failed:', e);
        alert('حدث خطأ في الطباعة: ' + e.message);
        return { success: false, error: e.message };
    }
}

function buildThermalReceiptHTML(logoBase64, restName, restTax, restBranch, restPhone, snap, footerLine) {
    const footerText = footerLine != null
      ? footerLine
      : getReceiptFooterLine(
          typeof localStorage !== 'undefined' ? localStorage.getItem('restaurant_settings') : null,
          restName,
          null
        );
    const el = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);
    const rType = snap ? snap.orderType : (el('r-type') ? el('r-type').innerText : '');
    const rTable = snap ? snap.tableText : (el('r-table') ? el('r-table').innerText : '');
    const rOrderId = snap ? snap.orderId : (el('r-order-id') ? el('r-order-id').innerText : '');
    const rDate = snap ? snap.date : (el('r-date') ? el('r-date').innerText : '');
    const rItemsHtml = snap ? snap.itemsHtml : (el('r-items') ? el('r-items').innerHTML : '');
    const rSubtotal = snap && snap.subtotalText
        ? snap.subtotalText
        : (el('r-subtotal') ? el('r-subtotal').innerText : (el('cart-subtotal') ? el('cart-subtotal').innerText : ''));
    const rTotal = snap ? snap.totalText : (el('r-total') ? el('r-total').innerText : '');
    const rDiscount = snap ? snap.discountText : (el('r-discount') ? el('r-discount').innerText : '');
    const rTaxLabel = snap ? snap.taxLabel : (el('r-tax-rate-label') ? el('r-tax-rate-label').innerText : '');
    const rTax = snap ? snap.taxText : (el('r-tax') ? el('r-tax').innerText : '');
    const rPay = snap ? snap.paymentText : (el('r-payment-method') ? el('r-payment-method').innerText : '');
    const rNotes = snap && snap.notesText ? snap.notesText : (el('r-order-notes') ? el('r-order-notes').innerText : '');
    let qrSrc = '';
    if (snap && snap.qrSrc) qrSrc = snap.qrSrc;
    else {
        const qrEl = el('r-qr-code');
        qrSrc = qrEl ? qrEl.src : '';
    }

    const taxEnabled = resolveReceiptTaxEnabled(snap, rTax);
    const showTaxNumber = taxEnabled && Boolean(restTax && String(restTax).trim());

    let taxFreeSubtotalText = rSubtotal || rTotal;
    try {
        const _calcTotal = parseFloat(String(rTotal).replace(/[^\d.-]/g, '')) || 0;
        const _calcTax = taxEnabled ? (parseFloat(String(rTax).replace(/[^\d.-]/g, '')) || 0) : 0;
        const _calcDis = parseFloat(String(rDiscount).replace(/[^\d.-]/g, '')) || 0;
        const rawSub = _calcTotal - _calcTax + _calcDis;
        if (rawSub >= 0) {
            const curMatch = String(rTotal).match(/[^\d.\s,-]+/g);
            const curSym = curMatch ? curMatch.join('').trim() : '';
            taxFreeSubtotalText = rawSub.toFixed(2) + (curSym ? ' ' + curSym : '');
        }
    } catch (e) {}

    return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        /* === Modern Thermal Receipt CSS — Arabic RTL 80mm ===
           Standards: CSS Logical Properties (2024), W3C Writing Modes L4,
           ESC/POS 80mm printable area: 72-76mm (dead zone: ~4mm per side)
           Safe content width: 70mm = 80mm - 5mm*2 padding
        */
        *, *::before, *::after {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        
        @page {
            size: 80mm auto;   /* عرض الورق الفيزيائي = 80mm */
            margin: 0;         /* الهامش من @page يُصفَّر — سيعوّض بـ padding داخلي */
        }
        
        html {
            -webkit-text-size-adjust: none; /* منع توسيع الخط الوهمي في WebKit */
            text-size-adjust: none;
            overflow: visible;
        }

        body {
            /* عرض 100% وبحد أقصى 80mm، لضمان التوسيط وعدم القص في الطباعة */
            width: 100%;
            max-width: 80mm;
            margin: 0 auto;
            padding: 0;
            background: #ffffff;
            color: #000000;
            direction: rtl;
            unicode-bidi: embed;   /* ضروري لصحة ترتيب النص العربي المختلط */
            font-family: 'Cairo', 'Segoe UI', 'Arial', 'Tahoma', sans-serif;
            text-align: center;
            line-height: 1.4;
            font-size: 10.5pt;     /* نقاط بدلاً من px لاستقلالية DPI الطابعة */
            -webkit-font-smoothing: antialiased;
            overflow: visible;     /* visible — لا نقطع فاتورة طويلة */
            word-break: break-word;
            overflow-wrap: anywhere;
        }
        
        .receipt-wrapper {
            /* تعديل الهوامش لضمان عدم قص جهة اليسار/اليمين وإدخال اليمين للوسط قليلاً */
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
            /* Logical margin للـ RTL */
            margin-left: auto;
            margin-right: auto;
            margin-bottom: 2mm;
            /* ضبط جودة الشعار للطباعة الحرارية */
            filter: grayscale(100%);
            image-rendering: -webkit-optimize-contrast;
            image-rendering: crisp-edges;
        }
        
        .store-name {
            font-size: 16px;
            font-weight: 900;
            margin: 2mm 0 1mm 0;
            line-height: 1.2;
        }
        
        .store-info {
            font-size: 10px;
            margin: 0.5mm 0;
            line-height: 1.4;
        }
        
        .tax-number {
            font-size: 10px;
            font-weight: 700;
            margin: 1mm 0;
        }
        
        .divider {
            border-top: 1.5px dashed #000000;
            margin: 3mm 0;
            width: 100%;
        }
        
        .divider-thick {
            border-top: 2px solid #000000;
            margin: 3mm 0;
            width: 100%;
        }
        
        .order-type {
            font-size: 14px;
            font-weight: 800;
            margin: 2mm 0 1mm 0;
        }
        
        .order-number {
            font-size: 13px;
            font-weight: 700;
            margin: 1mm 0;
        }
        
        .order-date {
            font-size: 9px;
            margin: 1mm 0;
            text-align: right;
        }
        
        .items-table {
            width: 100%;
            table-layout: fixed;
            border-collapse: collapse;
            margin-top: 2mm;
            margin-bottom: 2mm;
            font-size: 9.5pt;
            border: 1.5px solid #000000;
            /* break-inside على الجدول كله — أكثر موثوقية من tr */
            break-inside: avoid;
            page-break-inside: avoid; /* legacy fallback للـ Chromium القديم */
        }
        
        .items-table thead th {
            padding-top: 1.5mm;
            padding-bottom: 1.5mm;
            padding-left: 1.5mm;
            padding-right: 1.5mm;
            border: 1px solid #000000;
            font-weight: 800;
            font-size: 8.5pt;
            text-align: center;
            background: #f0f0f0;
        }
        
        .items-table tbody td {
            padding-top: 1.5mm;
            padding-bottom: 1.5mm;
            padding-left: 1.5mm;
            padding-right: 1.5mm;
            text-align: center;
            vertical-align: middle;
            overflow-wrap: anywhere;
            word-break: break-word;
            border: 1px solid #cccccc;
        }
        
        /* ✅ الحل الصحيح لـ Chromium: break-inside على div داخل td لا على tr */
        .items-table tbody td > div {
            break-inside: avoid;
            page-break-inside: avoid;
        }
        
        .items-table tbody tr {
            /* break-inside على tr غير موثوق في Chromium — نعتمد على الجدول كله */
            page-break-inside: avoid;
        }
        
        /* Logical text-align للـ RTL: start = يمين في RTL، end = يسار */
        .item-name {
            text-align: start !important; /* في RTL تعني إلى اليمين */
            font-weight: 600;
            word-break: break-word;
            overflow-wrap: anywhere;
            max-width: none;
            padding-right: 3mm !important; /* إبعاد النص عن خط الجدول */
        }
        
        .item-qty {
            text-align: center !important;
            font-weight: 700;
        }
        
        .item-price {
            text-align: end !important; /* في RTL تعني إلى اليسار */
            font-weight: 600;
            font-size: 8.5pt;
            white-space: nowrap; /* منع نزول العملة للسطر التالي */
        }
        
        .totals-section {
            margin-top: 2mm;
            margin-bottom: 2mm;
            font-size: 10.5pt;
            break-inside: avoid;
        }
        
        .total-row {
            display: flex;
            justify-content: space-between;
            align-items: baseline; /* محاذاة نص على خط القاعدة */
            padding-top: 1mm;
            padding-bottom: 1mm;
            gap: 3mm;
            min-width: 0;
        }
        
        /* Logical Properties للـ RTL — لا نكتب right/left */
        .total-label {
            text-align: start; /* يمين في RTL */
            flex: 1;
            min-width: 0;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        
        .total-value {
            text-align: end; /* يسار في RTL */
            font-weight: 700;
            min-width: 0;
            flex-shrink: 0;
            max-width: 50%;
            overflow-wrap: anywhere;
            word-break: break-word;
            font-variant-numeric: tabular-nums; /* أرقام بعرض ثابت */
        }
        
        .grand-total {
            font-size: 9pt; /* تصغير إضافي ليتسع في سطر واحد دائماً */
            font-weight: 900;
            border-top: 2px solid #000000;
            padding-top: 2mm;
            margin-top: 1mm;
        }
        
        .payment-method {
            font-size: 11pt;
            font-weight: 700;
            margin-top: 2mm;
            margin-bottom: 2mm;
            padding-top: 1.5mm;
            padding-bottom: 1.5mm;
            padding-left: 3mm;
            padding-right: 3mm;
            border: 1.5px solid #000000;
            display: inline-block;
            min-width: 42mm;
            letter-spacing: 0.02em;
        }
        
        .qr-container {
            margin-top: 3mm;
            margin-bottom: 3mm;
            margin-left: auto;
            margin-right: auto;
            text-align: center;
            break-inside: avoid;
        }
        
        .qr-code {
            /* QR كود ZATCA Phase 1: 25x25mm حد أدنى للمسح الضوئي */
            width: 28mm;
            height: 28mm;
            max-width: 28mm;
            max-height: 28mm;
            margin-left: auto;
            margin-right: auto;
            display: block;
            image-rendering: -webkit-optimize-contrast;
            image-rendering: crisp-edges;
            image-rendering: pixelated;
        }
        
        .footer-message {
            font-size: 10.5pt;
            font-weight: 700;
            margin-top: 3mm;
            margin-bottom: 1mm;
            line-height: 1.5;
        }
        
        .powered-by {
            font-size: 7.5pt;
            color: #555555;
            margin-top: 1mm;
            margin-bottom: 1mm;
        }
    </style>
</head>
<body>
    <div class="receipt-wrapper">
        ${logoBase64 ? `<img src="${logoBase64}" alt="Logo" class="store-logo">` : ''}
        
        <div class="store-name">${restName}</div>
        ${showTaxNumber ? `<div class="tax-number">الرقم الضريبي: ${restTax}</div>` : ''}
        ${restBranch ? `<div class="store-info">${restBranch}</div>` : ''}
        ${restPhone ? `<div class="store-info">هاتف: ${restPhone}</div>` : ''}
        
        <div class="divider"></div>
        
        <div class="order-type">${rType}</div>
        ${rTable ? `<div class="order-number">${rTable}</div>` : ''}
        <div class="order-number">رقم الطلب: ${rOrderId}</div>
        <div class="order-date">${rDate}</div>
        ${rNotes ? `<div style="margin: 2mm 0; padding: 1.5mm; border: 1px dashed #000; font-weight: 700; font-size: 10pt; text-align: center; word-wrap: break-word;">ملاحظات: ${rNotes}</div>` : ''}
        
        <div class="divider-thick"></div>
        
        <table class="items-table">
            <thead>
                <tr>
                    <th style="text-align: right;">الصنف</th>
                    <th style="width: 11mm;">كمية</th>
                    <th style="width: 21mm;">السعر</th>
                </tr>
            </thead>
            <tbody>
                ${rItemsHtml}
            </tbody>
        </table>
        
        <div class="divider-thick"></div>
        
        <div class="totals-section">
            <div class="total-row">
                <span class="total-label">مجموع الأصناف:</span>
                <span class="total-value">${taxFreeSubtotalText}</span>
            </div>
            ${(() => {
                if (isNonZeroMoneyDisplay(rDiscount)) {
                    return `
                    <div class="total-row">
                        <span class="total-label">الخصم:</span>
                        <span class="total-value">${rDiscount}</span>
                    </div>`;
                }
                return '';
            })()}
            ${taxEnabled ? `
            <div class="total-row">
                <span class="total-label">${rTaxLabel}</span>
                <span class="total-value">${rTax}</span>
            </div>` : ''}
            <div class="total-row grand-total">
                <span class="total-label">${taxEnabled ? 'الإجمالي النهائي (شامل الضريبة):' : 'الإجمالي النهائي:'}</span>
                <span class="total-value">${rTotal}</span>
            </div>
        </div>
        
        <div class="divider"></div>
        
        <div class="payment-method">
            ${rPay}
        </div>
        
        ${(taxEnabled && qrSrc && qrSrc.length > 100) ? `
        <div class="qr-container">
            <img id="thermal-qr" src="${qrSrc}" class="qr-code" alt="QR">
        </div>` : ''}
        
        <div class="footer-message">
            شكراً لزيارتكم!<br>
            بالهناء والشفاء
        </div>
        
        <div class="powered-by">${escapeHtmlPrint(footerText)}</div>
    </div>
</body>
</html>`;
}

// Export for use in pos.js
if (typeof window !== 'undefined') {
    window.MisterCasherReceipt = { printCustomerReceipt, buildThermalReceiptHTML, getReceiptFooterLine, escapeHtmlPrint };
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { printCustomerReceipt, buildThermalReceiptHTML, getReceiptFooterLine, escapeHtmlPrint };
}
