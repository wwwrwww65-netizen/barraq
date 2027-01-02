document.addEventListener('DOMContentLoaded', () => {

    (function injectLicenseSettingsPage() {
        const nav = document.querySelector('.sidebar .nav-menu');
        const pagesHost = document.querySelector('.settings-pages-container');
        if (!nav || !pagesHost || document.getElementById('page-license')) return;

        if (!nav.querySelector('[data-target="page-license"]')) {
            const tab = document.createElement('a');
            tab.href = '#';
            tab.className = 'nav-item settings-tab';
            tab.setAttribute('data-target', 'page-license');
            tab.innerHTML = '<i class="ph ph-medal"></i><span>الإصدار والاشتراكات</span>';
            const advTab = nav.querySelector('[data-target="page-advanced"]');
            if (advTab) nav.insertBefore(tab, advTab);
            else nav.appendChild(tab);
        }

        const page = document.createElement('div');
        page.id = 'page-license';
        page.className = 'settings-page';
        page.innerHTML = `
            <div class="settings-grid">
                <div class="settings-card" style="grid-column: 1 / -1; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 40px 20px;">
                    <div style="background: var(--accent-blue); width: 80px; height: 80px; border-radius: 50%; display: flex; align-items: center; justify-content: center; margin-bottom: 20px; box-shadow: 0 10px 25px rgba(59, 130, 246, 0.4);">
                        <i class="ph-fill ph-medal" style="font-size: 40px; color: #fff !important;"></i>
                    </div>
                    <h2 style="margin-bottom: 10px; font-size: 1.8rem; color: var(--text-primary);">نظام إدارة المطاعم — Mister Smart</h2>
                    <p style="color: var(--text-muted); font-size: 1rem; margin-bottom: 24px;">الإصدار الحالي: <span id="set-license-app-version" dir="ltr">v—</span></p>
                    <div id="set-license-grace-banner" style="display:none;width:100%;max-width:540px;margin-bottom:18px;padding:12px 16px;border-radius:12px;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.45);color:#f59e0b;font-size:.88rem;font-weight:700;text-align:right;"></div>
                    
                    <div style="background: var(--bg-card-hover); padding: 25px; border-radius: 16px; width: 100%; max-width: 540px; border: 1px solid var(--border-light); margin-bottom: 26px; text-align: right;">
                        <div style="display: flex; justify-content: space-between; margin-bottom: 15px; border-bottom: 1px dashed var(--border-light); padding-bottom: 15px;">
                            <span style="color: var(--text-secondary);"><i class="ph ph-fingerprint"></i> معرّف الجهاز:</span>
                            <strong id="set-license-device-id" dir="ltr" style="user-select: all; font-family: monospace; color: var(--text-primary);">—</strong>
                        </div>
                        <div style="display: flex; justify-content: space-between; margin-bottom: 15px; border-bottom: 1px dashed var(--border-light); padding-bottom: 15px;">
                            <span style="color: var(--text-secondary);"><i class="ph ph-star"></i> حالة النسخة / الباقة:</span>
                            <span id="set-license-status" style="font-weight: bold; padding: 4px 12px; border-radius: 20px; background: rgba(59, 130, 246, 0.1); color: var(--accent-blue);">—</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; margin-bottom: 15px; border-bottom: 1px dashed var(--border-light); padding-bottom: 15px;">
                            <span style="color: var(--text-secondary);"><i class="ph ph-cloud"></i> نمط التشغيل والخدمات:</span>
                            <strong id="set-license-services" style="color: var(--text-primary);">—</strong>
                        </div>
                        <div style="display: flex; justify-content: space-between; margin-bottom: 15px; border-bottom: 1px dashed var(--border-light); padding-bottom: 15px;">
                            <span style="color: var(--text-secondary);"><i class="ph ph-devices"></i> الأجهزة المرتبطة المسموحة:</span>
                            <strong id="set-license-allowed" style="color: var(--text-primary);">—</strong>
                        </div>
                        <div style="display: flex; justify-content: space-between; margin-bottom: 15px; border-bottom: 1px dashed var(--border-light); padding-bottom: 15px;" id="starts-at-container">
                            <span style="color: var(--text-secondary);"><i class="ph ph-calendar-check"></i> تاريخ بداية التفعيل:</span>
                            <strong id="set-license-starts-at" dir="ltr" style="color: var(--text-primary);">—</strong>
                        </div>
                        <div style="display: flex; justify-content: space-between; margin-bottom: 15px; border-bottom: 1px dashed var(--border-light); padding-bottom: 15px;" id="trial-ends-container">
                            <span style="color: var(--text-secondary);" id="set-license-ends-label"><i class="ph ph-clock-countdown"></i> تاريخ الانتهاء:</span>
                            <strong id="set-license-trial-ends" dir="ltr" style="color: var(--text-primary);">—</strong>
                        </div>
                        <div style="display: flex; justify-content: space-between;" id="remaining-time-container">
                            <span style="color: var(--text-secondary);"><i class="ph ph-hourglass-high"></i> المدة المتبقية:</span>
                            <strong id="set-license-remaining" style="color: var(--accent-blue); font-weight: 800;">—</strong>
                        </div>
                    </div>

                    <div style="display: flex; gap: 12px; flex-wrap: wrap; justify-content: center; align-items: center;">
                        <button type="button" class="btn btn-primary" id="btn-license-web-portal" style="display:none;min-width:230px;justify-content:center;background:linear-gradient(135deg,#7c3aed,#06b6d4) !important;border:none !important;color:#fff !important;">
                            <i class="ph-fill ph-globe"></i> الاشتراك / تجديد أو ترقية الباقة
                        </button>
                        <button type="button" class="btn btn-primary" id="btn-license-refresh" style="min-width: 180px; justify-content: center;">
                            <i class="ph ph-arrows-clockwise"></i> تحديث الحالة
                        </button>
                        <button type="button" class="btn btn-primary" id="btn-open-extra-devices-modal" style="background-color: var(--accent-blue) !important; border-color: var(--accent-blue) !important; justify-content: center; display: none; min-width: 190px;">
                            <i class="ph ph-plus-circle"></i> طلب إضافة أجهزة
                        </button>
                    </div>
                    <p id="set-license-msg" style="margin-top: 20px; font-size: 14px; color: var(--text-secondary);"></p>
                </div>
            </div>
        `;
        const advPage = document.getElementById('page-advanced');
        if (advPage) pagesHost.insertBefore(page, advPage);
        else pagesHost.appendChild(page);

        // Inject modal directly into body to avoid CSS transform scoping issues
        if (!document.getElementById('modal-extra-devices')) {
            const modalDiv = document.createElement('div');
            modalDiv.id = 'modal-extra-devices';
            modalDiv.className = 'factory-modal-overlay';
            modalDiv.setAttribute('aria-hidden', 'true');
            modalDiv.innerHTML = `
                <div class="factory-modal-box" role="dialog" aria-modal="true" style="text-align: right; padding: 30px;">
                    <h3 class="factory-modal-title" style="margin-top: 0; display: flex; align-items: center; gap: 12px; font-size: 1.4rem; margin-bottom: 15px; color: var(--text-primary);">
                        <i class="ph-fill ph-desktop" style="color: var(--accent-blue); font-size: 1.8rem;"></i>
                        طلب أجهزة إضافية
                    </h3>
                    <p class="factory-modal-text" style="color: var(--text-secondary); margin-bottom: 25px; font-size: 1rem; line-height: 1.6;">
                        حدد عدد الأجهزة الإضافية التي ترغب بربطها بنظامك. سيتم إرسال الطلب للإدارة للمراجعة والموافقة.
                    </p>
                    <div style="margin-bottom: 30px;">
                        <label style="display: block; color: var(--text-secondary); margin-bottom: 10px; font-size: 0.95rem; font-weight: 600;">العدد المطلوب:</label>
                        <input type="number" id="input-extra-devices" min="1" max="50" value="1" class="input-modern" style="text-align: center; font-size: 1.2rem; font-weight: bold;">
                    </div>
                    <div class="factory-modal-actions" style="display: flex; gap: 12px;">
                        <button type="button" id="btn-cancel-extra-devices" class="factory-btn factory-btn-muted" style="flex: 1; justify-content: center; font-size: 1rem; padding: 12px;">إلغاء</button>
                        <button type="button" id="btn-confirm-extra-devices" class="factory-btn" style="flex: 1; background: var(--accent-blue); color: white; border: none; justify-content: center; font-size: 1rem; padding: 12px;"><i class="ph-fill ph-paper-plane-tilt"></i> إرسال الطلب</button>
                    </div>
                </div>
            `;
            document.body.appendChild(modalDiv);
        }

        const btnWebPortal = document.getElementById('btn-license-web-portal');
        const btnRef = document.getElementById('btn-license-refresh');
        const btnOpenExtraDevices = document.getElementById('btn-open-extra-devices-modal');
        const modalExtraDevices = document.getElementById('modal-extra-devices');
        const btnCancelExtraDevices = document.getElementById('btn-cancel-extra-devices');
        const btnConfirmExtraDevices = document.getElementById('btn-confirm-extra-devices');
        const inputExtraDevices = document.getElementById('input-extra-devices');

        const elDev = document.getElementById('set-license-device-id');
        const elAppVersion = document.getElementById('set-license-app-version');
        const elSt = document.getElementById('set-license-status');
        const elServices = document.getElementById('set-license-services');
        const elGraceBanner = document.getElementById('set-license-grace-banner');
        const elAl = document.getElementById('set-license-allowed');
        const elMsg = document.getElementById('set-license-msg');
        const trialContainer = document.getElementById('trial-ends-container');
        const elTrial = document.getElementById('set-license-trial-ends');
        const elStarts = document.getElementById('set-license-starts-at');
        const elRemaining = document.getElementById('set-license-remaining');

        let currentDeviceId = null;

        function isCurrentUserOwnerOrAdmin() {
            try {
                const raw = JSON.parse(localStorage.getItem('currentUser') || 'null');
                if (!raw) return false;
                if (raw.role === 'المدير العام' || raw.role === '1' || raw.role === 'مدير نظام') return true;
                const roles = JSON.parse(localStorage.getItem('system_roles') || '[]');
                const matched = Array.isArray(roles) ? roles.find((r) => String(r.id) === String(raw.role) || r.name === raw.role) : null;
                return Boolean(matched && matched.perms && matched.perms.sys_admin);
            } catch (_) {
                return false;
            }
        }

        async function refreshLicenseUi() {
            try {
                const { ipcRenderer } = require('electron');
                const info = await ipcRenderer.invoke('license-get-info');
                if (elAppVersion && info && info.appVersion) elAppVersion.textContent = 'v' + info.appVersion;
                if (elDev) elDev.textContent = info.deviceId || '—';
                currentDeviceId = info.deviceId;

                if (elSt) {
                    elSt.textContent = info.statusLabel || info.status || '—';
                    if (info.status === 'active') {
                        elSt.style.background = 'rgba(39, 174, 96, 0.15)';
                        elSt.style.color = '#27ae60';
                    } else if (info.status === 'trial' || info.status === 'grace') {
                        elSt.style.background = 'rgba(243, 156, 18, 0.15)';
                        elSt.style.color = '#f39c12';
                    } else {
                        elSt.style.background = 'rgba(231, 76, 60, 0.15)';
                        elSt.style.color = '#e74c3c';
                    }
                }

                if (elServices) {
                    const cloudOn = !info.services || info.services.cloud !== false;
                    elServices.textContent = cloudOn
                        ? 'محلي (LAN) + مزامنة سحابية (Cloud)'
                        : 'محلي فقط (LAN مدى الحياة — بدون سحابة)';
                }

                if (elGraceBanner) {
                    if (info.inGracePeriod) {
                        elGraceBanner.style.display = 'block';
                        elGraceBanner.textContent = 'تنبيه: انتهت مدة باقتك وأنت حالياً في فترة السماح (3 أيام). بادر بالتجديد عبر بوابة الموقع لضمان عدم توقف الكاشير.';
                    } else if (!info.isPermanent && info.remainingDays !== null && info.remainingDays <= 7 && info.status !== 'expired') {
                        elGraceBanner.style.display = 'block';
                        elGraceBanner.textContent = `تذكير: يتبقى ${Math.max(0, info.remainingDays)} يوم على انتهاء باقتك. يمكنك التجديد المبكر الآن وستُضاف المدة فوق رصيدك المتبقي تلقائياً.`;
                    } else {
                        elGraceBanner.style.display = 'none';
                    }
                }

                if (elAl) elAl.textContent = String(info.allowedClients ?? '—');
                if (elStarts) elStarts.textContent = info.startsAtLabel || '—';
                if (trialContainer) trialContainer.style.display = 'flex';
                if (elTrial) {
                    elTrial.textContent = info.endsAtLabel || info.trialEndsAtLabel || '—';
                    elTrial.style.color = info.isPermanent ? '#27ae60' : (info.remainingDays !== null && info.remainingDays <= 5 ? '#e74c3c' : 'var(--text-primary)');
                }
                if (elRemaining) {
                    elRemaining.textContent = info.remainingText || '—';
                    if (info.isPermanent) {
                        elRemaining.style.color = '#27ae60';
                    } else if (info.remainingDays !== null && info.remainingDays <= 5) {
                        elRemaining.style.color = '#e74c3c';
                    } else {
                        elRemaining.style.color = 'var(--accent-blue)';
                    }
                }

                const ownerAdmin = isCurrentUserOwnerOrAdmin();
                if (btnWebPortal) {
                    btnWebPortal.style.display = (ownerAdmin && info.isHub !== false) ? 'inline-flex' : 'none';
                }
                if (btnOpenExtraDevices) {
                    btnOpenExtraDevices.style.display = (ownerAdmin && (info.status === 'active' || info.status === 'trial' || info.status === 'grace')) ? 'inline-flex' : 'none';
                }

            } catch (e) {
                if (elMsg) elMsg.textContent = e.message;
            }
        }
        refreshLicenseUi();
        try {
            const { ipcRenderer } = require('electron');
            ipcRenderer.on('license-killed', (_ev, data) => {
                if (data && data.restored) refreshLicenseUi();
            });
        } catch (_) { }

        btnWebPortal?.addEventListener('click', async () => {
            if (!isCurrentUserOwnerOrAdmin()) return;
            btnWebPortal.disabled = true;
            if (elMsg) elMsg.textContent = 'جاري فتح بوابة الاشتراك بحساب مطعمك تلقائياً...';
            try {
                const { ipcRenderer } = require('electron');
                const r = await ipcRenderer.invoke('license-open-web-portal', { intent: 'billing', locale: 'ar' });
                if (r && r.success) {
                    if (elMsg) elMsg.textContent = 'تم فتح بوابة الاشتراك في المتصفح تلقائياً! بعد التفعيل سيتحدث الترخيص داخل البرنامج خلال ثوانٍ.';
                } else if (elMsg) {
                    elMsg.textContent = (r && r.error) || 'تعذر فتح بوابة الاشتراك. تحقق من الاتصال بالإنترنت.';
                }
            } catch (e) {
                if (elMsg) elMsg.textContent = e.message || 'تعذر فتح بوابة الاشتراك';
            }
            btnWebPortal.disabled = false;
        });

        btnRef?.addEventListener('click', async () => {
            btnRef.disabled = true;
            if (elMsg) elMsg.textContent = 'جاري التحديث من السحابة...';
            try {
                const { ipcRenderer } = require('electron');
                const r = await ipcRenderer.invoke('license-refresh-manual');
                if (r.success) {
                    if (elMsg) elMsg.textContent = r.found
                        ? 'تم التحديث بنجاح.'
                        : 'لم يُعثر على ترخيص في السحابة بعد.';
                    await refreshLicenseUi();
                } else if (elMsg) elMsg.textContent = r.error || 'فشل التحديث';
            } catch (e) {
                if (elMsg) elMsg.textContent = e.message;
            }
            btnRef.disabled = false;
        });

        // Modal Logic for Extra Devices
        btnOpenExtraDevices?.addEventListener('click', () => {
            if (modalExtraDevices) {
                modalExtraDevices.classList.add('active');
                modalExtraDevices.setAttribute('aria-hidden', 'false');
                if (inputExtraDevices) inputExtraDevices.focus();
            }
        });

        function closeExtraDevicesModal() {
            if (modalExtraDevices) {
                modalExtraDevices.classList.remove('active');
                modalExtraDevices.setAttribute('aria-hidden', 'true');
            }
        }

        btnCancelExtraDevices?.addEventListener('click', closeExtraDevicesModal);

        modalExtraDevices?.addEventListener('click', (e) => {
            if (e.target === modalExtraDevices) closeExtraDevicesModal();
        });

        btnConfirmExtraDevices?.addEventListener('click', async () => {
            const count = parseInt(inputExtraDevices.value, 10);
            if (isNaN(count) || count < 1) {
                alert('الرجاء إدخال عدد صحيح للأجهزة المطلوبة.');
                return;
            }

            btnConfirmExtraDevices.disabled = true;
            const originalHtml = btnConfirmExtraDevices.innerHTML;
            btnConfirmExtraDevices.innerHTML = '<i class="ph-fill ph-spinner-gap ph-spin"></i> إرسال...';

            try {
                const { ipcRenderer } = require('electron');
                const restaurantSettings = localStorage.getItem('restaurant_settings');
                let restName = '';
                let phone = '';
                if (restaurantSettings) {
                    const parsed = JSON.parse(restaurantSettings);
                    restName = parsed.name || '';
                    phone = parsed.phone || localStorage.getItem('wa_settings') ? JSON.parse(localStorage.getItem('wa_settings')).admin : '';
                }

                const r = await ipcRenderer.invoke('license-request-extra-devices', {
                    restaurantName: restName,
                    phone: phone,
                    adminUsername: localStorage.getItem('admin_username') || '',
                    deviceId: currentDeviceId,
                    requestedDevicesCount: count
                });

                if (r.success) {
                    alert('تم إرسال طلب زيادة الأجهزة بنجاح! سيتم مراجعة طلبك وإبلاغك عند التفعيل.');
                    closeExtraDevicesModal();
                } else {
                    alert('فشل إرسال الطلب: ' + (r.error || 'خطأ غير معروف'));
                }
            } catch (e) {
                alert('حدث خطأ أثناء إرسال الطلب: ' + e.message);
            }

            btnConfirmExtraDevices.innerHTML = originalHtml;
            btnConfirmExtraDevices.disabled = false;
        });
    })();

    const selPerf = document.getElementById('set-perf-mode');
    const perfStatus = document.getElementById('set-perf-status');
    function updatePerfStatusText() {
        if (!perfStatus || !window.MC_PERF) return;
        let mode = 'auto';
        try {
            mode = localStorage.getItem('mc_perf_override') || 'auto';
        } catch (_) { }
        if (mode === 'weak') {
            perfStatus.textContent = 'الوضع الحالي: توفير طاقة (يدوي)';
        } else if (mode === 'strong') {
            perfStatus.textContent = 'الوضع الحالي: أداء كامل (يدوي)';
        } else if (window.MC_PERF.isWeak) {
            perfStatus.textContent = 'تلقائي: توفير طاقة — تم اكتشاف جهاز ضعيف';
        } else {
            perfStatus.textContent = 'تلقائي: أداء كامل';
        }
    }
    if (selPerf) {
        (async () => {
            try {
                const { ipcRenderer } = require('electron');
                const disk = await ipcRenderer.invoke('mc-get-perf-override');
                if (disk && disk.override) {
                    localStorage.setItem('mc_perf_override', disk.override);
                    selPerf.value = disk.override;
                } else {
                    selPerf.value = localStorage.getItem('mc_perf_override') || 'auto';
                }
            } catch (_) {
                try {
                    selPerf.value = localStorage.getItem('mc_perf_override') || 'auto';
                } catch (__) {
                    selPerf.value = 'auto';
                }
            }
            updatePerfStatusText();
        })();
        selPerf.addEventListener('change', () => {
            if (window.MC_PERF && typeof window.MC_PERF.setOverride === 'function') {
                window.MC_PERF.setOverride(selPerf.value);
            } else {
                try {
                    localStorage.setItem('mc_perf_override', selPerf.value);
                    const { ipcRenderer } = require('electron');
                    ipcRenderer.invoke('mc-save-perf-override', selPerf.value).finally(() => {
                        window.location.reload();
                    });
                } catch (_) {
                    window.location.reload();
                }
            }
        });
    }

    const form = document.querySelector('#settings-form');
    const dropZone = document.getElementById('drop-zone');
    const logoInput = document.getElementById('logo-input');
    const previewLogo = document.getElementById('preview-logo');

    const inputName = document.getElementById('set-name');
    const inputBranch = document.getElementById('set-branch');
    const inputTax = document.getElementById('set-tax');
    const inputTaxRate = document.getElementById('set-tax-rate');
    const inputPhone = document.getElementById('set-phone');
    const inputWhatsapp = document.getElementById('set-whatsapp');
    const inputFooter = document.getElementById('set-footer');
    const selCurrencyPreset = document.getElementById('set-currency-preset');
    const wrapCurrencyCustom = document.getElementById('set-currency-custom-wrap');
    const inputCurrencySymbol = document.getElementById('set-currency-symbol');
    const inputCurrencyLabel = document.getElementById('set-currency-label');
    const chkAutoDropShift = document.getElementById('set-auto-drop-shift');
    const chkAutoDropDay = document.getElementById('set-auto-drop-day');
    const chkAutoDropKeepEnabled = document.getElementById('set-auto-drop-keep-enabled');
    const wrapAutoDropKeep = document.getElementById('set-auto-drop-keep-wrap');
    const inputAutoDropKeepAmount = document.getElementById('set-auto-drop-keep-amount');

    let base64Logo = '';

    function toggleCurrencyCustom() {
        if (!wrapCurrencyCustom || !selCurrencyPreset) return;
        wrapCurrencyCustom.style.display = selCurrencyPreset.value === 'CUSTOM' ? 'block' : 'none';
    }

    function toggleAutoDropKeepWrap() {
        if (!wrapAutoDropKeep || !chkAutoDropKeepEnabled) return;
        wrapAutoDropKeep.style.display = chkAutoDropKeepEnabled.checked ? 'block' : 'none';
    }

    // --- Live VAT Rate Status Indicator ---
    const taxStatusEl = document.getElementById('tax-rate-live-status');
    function updateTaxRateLiveStatus() {
        if (!taxStatusEl || !inputTaxRate) return;
        const raw = String(inputTaxRate.value || '').trim();
        const parsed = raw === '' ? NaN : parseFloat(raw);
        if (Number.isFinite(parsed) && parsed > 0) {
            const cleanPct = Math.round(parsed * 100) / 100;
            taxStatusEl.className = 'tax-status-pill tax-on';
            taxStatusEl.innerHTML = `<i class="ph-fill ph-receipt"></i><span>الضريبة مفعّلة بنسبة <strong>${cleanPct}%</strong> — ستُطبَّق وتظهر تلقائياً في الكاشير والفواتير.</span>`;
        } else {
            taxStatusEl.className = 'tax-status-pill tax-off';
            taxStatusEl.innerHTML = `<i class="ph-fill ph-eye-slash"></i><span>الضريبة غير مفعّلة — لن يظهر أي نص أو قيمة للضريبة (ولا 0%) في الفواتير أبداً.</span>`;
        }
    }
    if (inputTaxRate) {
        inputTaxRate.addEventListener('input', () => {
            updateTaxRateLiveStatus();
            if (typeof window._refreshPrintStudioPreview === 'function') window._refreshPrintStudioPreview();
        });
    }

    // --- LocalStorage Integration: Load Existing ---
    const saved = localStorage.getItem('restaurant_settings');
    if (saved) {
        const d = JSON.parse(saved);
        if (d.name) inputName.value = d.name;
        if (d.branch) inputBranch.value = d.branch;
        if (d.tax && d.tax !== '300123456780003' && d.tax !== '310000000000003') inputTax.value = d.tax;
        if (d.taxRate !== undefined && d.taxRate !== null && String(d.taxRate).trim() !== '' && Number(d.taxRate) > 0) {
            inputTaxRate.value = d.taxRate;
        } else if (inputTaxRate) {
            inputTaxRate.value = '';
        }
        if (d.phone) inputPhone.value = d.phone;
        if (d.whatsapp) inputWhatsapp.value = d.whatsapp;
        if (d.footer) inputFooter.value = d.footer;
        if (d.logo) {
            base64Logo = d.logo;
            previewLogo.src = base64Logo;
            previewLogo.style.display = 'block';
        }
        if (selCurrencyPreset && d.currencyPreset) selCurrencyPreset.value = d.currencyPreset;
        if (inputCurrencySymbol && d.currencySymbol) inputCurrencySymbol.value = d.currencySymbol;
        if (inputCurrencyLabel && d.currencyLabel) inputCurrencyLabel.value = d.currencyLabel;
        if (chkAutoDropShift) chkAutoDropShift.checked = d.autoDropOnShiftClose === true;
        if (chkAutoDropDay) chkAutoDropDay.checked = d.autoDropOnDayClose === true;
        if (chkAutoDropKeepEnabled) chkAutoDropKeepEnabled.checked = d.autoDropKeepFloatEnabled === true;
        if (inputAutoDropKeepAmount && d.autoDropKeepFloat != null && Number(d.autoDropKeepFloat) > 0) {
            inputAutoDropKeepAmount.value = d.autoDropKeepFloat;
        }
    }
    updateTaxRateLiveStatus();
    toggleCurrencyCustom();
    toggleAutoDropKeepWrap();
    if (selCurrencyPreset) selCurrencyPreset.addEventListener('change', toggleCurrencyCustom);
    if (chkAutoDropKeepEnabled) chkAutoDropKeepEnabled.addEventListener('change', toggleAutoDropKeepWrap);

    // --- Load Printers for Cashier ---
    const setCashierPrinter = document.getElementById('set-cashier-printer');
    const savedCashierPrinter = localStorage.getItem('cashier_printer') || '';

    try {
        const { ipcRenderer } = require('electron');
        ipcRenderer.invoke('get-printers').then(printers => {
            if (printers && printers.length > 0) {
                printers.forEach(p => {
                    const option = document.createElement('option');
                    option.value = p.name;
                    option.text = p.name;
                    option.style.color = '#000';
                    if (p.name === savedCashierPrinter) option.selected = true;
                    setCashierPrinter.appendChild(option);
                });
            }
        }).catch(e => console.error(e));
    } catch (e) { }

    // --- Drag & Drop Image Logic ---
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, preventDefaults, false);
    });

    function preventDefaults(e) { e.preventDefault(); e.stopPropagation(); }

    ['dragenter', 'dragover'].forEach(eventName => {
        dropZone.addEventListener(eventName, () => dropZone.classList.add('dragover'), false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, () => dropZone.classList.remove('dragover'), false);
    });

    dropZone.addEventListener('drop', handleDrop, false);
    logoInput.addEventListener('change', function () { handleFiles(this.files); });

    function handleDrop(e) {
        const dt = e.dataTransfer;
        const files = dt.files;
        handleFiles(files);
    }

    function handleFiles(files) {
        if (!files || files.length === 0) return;
        const file = files[0];

        if (!file.type.startsWith('image/')) {
            alert('الرجاء رفع صورة فقط');
            return;
        }

        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onloadend = function () {
            base64Logo = reader.result;
            previewLogo.src = base64Logo;
            previewLogo.style.display = 'block';
        }
    }

    // --- Form Save Logic ---
    form.addEventListener('submit', (e) => {
        e.preventDefault();

        const btn = document.querySelector('.btn-save-settings');
        const originalText = btn.innerHTML;
        btn.innerHTML = '<i class="ph-fill ph-spinner-gap ph-spin"></i> جاري حفظ السحابة...';
        btn.style.pointerEvents = 'none';

        const rawTaxRateStr = String(inputTaxRate ? inputTaxRate.value : '').trim();
        const taxRateVal = rawTaxRateStr === '' ? NaN : parseFloat(rawTaxRateStr);
        const cleanTaxRate = (Number.isFinite(taxRateVal) && taxRateVal > 0)
            ? Math.round(taxRateVal * 100) / 100
            : 0;
        let prev = {};
        try {
            const pr = localStorage.getItem('restaurant_settings');
            prev = pr ? JSON.parse(pr) : {};
        } catch (e) { }
        const keepFloatRaw = parseFloat(inputAutoDropKeepAmount ? inputAutoDropKeepAmount.value : '0');
        const keepFloatClean = Number.isFinite(keepFloatRaw) && keepFloatRaw > 0
            ? Math.round(keepFloatRaw * 100) / 100
            : 0;
        const cleanTaxNumber = String(inputTax ? inputTax.value : '').trim();
        const data = {
            ...prev,
            name: inputName.value || 'Mister Smart',
            branch: inputBranch.value,
            tax: cleanTaxNumber,
            taxRate: cleanTaxRate,
            phone: inputPhone.value,
            whatsapp: inputWhatsapp.value,
            footer: inputFooter.value,
            logo: base64Logo || '2222.png',
            currencyPreset: selCurrencyPreset ? selCurrencyPreset.value : 'SAR',
            autoDropOnShiftClose: chkAutoDropShift ? chkAutoDropShift.checked === true : false,
            autoDropOnDayClose: chkAutoDropDay ? chkAutoDropDay.checked === true : false,
            autoDropKeepFloatEnabled: chkAutoDropKeepEnabled ? chkAutoDropKeepEnabled.checked === true : false,
            autoDropKeepFloat: keepFloatClean,
        };
        if (data.currencyPreset === 'CUSTOM') {
            data.currencySymbol = inputCurrencySymbol ? inputCurrencySymbol.value.trim() : '';
            data.currencyLabel = inputCurrencyLabel ? inputCurrencyLabel.value.trim() : '';
        } else {
            delete data.currencySymbol;
            delete data.currencyLabel;
        }

        localStorage.setItem('restaurant_settings', JSON.stringify(data));
        if (setCashierPrinter) {
            localStorage.setItem('cashier_printer', setCashierPrinter.value);
        }
        if (typeof window._savePrintStudioSettings === 'function') {
            window._savePrintStudioSettings({ silent: true });
        }
        updateTaxRateLiveStatus();

        setTimeout(() => {
            alert('تم تطبيق إعدادات الهوية والطباعة بنجاح على النظام الكلي (الكاشير والمطبخ والفواتير والتقارير)!');
            btn.innerHTML = originalText;
            btn.style.pointerEvents = 'auto';

            // Trigger global sync from script.js manually here for immediate visual update
            if (typeof window.syncGlobalSettings === 'function') {
                window.syncGlobalSettings();
            }

        }, 600);
    });

    // Reset settings
    const resetBtn = document.getElementById('btn-reset-settings');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            if (confirm('هل تريد استعادة شعار واسم "Mister Smart" ومسح بيانات المطعم الحالية؟')) {
                // مسح بيانات المطعم وإعادة الشعار الرسمي للبرنامج
                localStorage.removeItem('restaurant_settings');
                location.reload();
            }
        });
    }

    // --- حالة المزامنة المحلية المشفّرة والمنسّق المؤقت (LAN Mesh) ---
    (function initLanMeshSettingsCard() {
        const lanBox = document.getElementById('lan-status-box');
        const lanIcon = document.getElementById('lan-icon');
        const lanTitle = document.getElementById('lan-mesh-title');
        const lanSubtitle = document.getElementById('lan-status-text');
        const lanMetaEl = document.getElementById('lan-mesh-meta');
        const lanPeersEl = document.getElementById('lan-mesh-peers');
        const lanDiagEl = document.getElementById('lan-mesh-diagnostic');
        const lanScanBtn = document.getElementById('lan-scan-now-btn');
        const lanSyncBtn = document.getElementById('lan-sync-now-btn');
        const manualIpInput = document.getElementById('lan-manual-ip-input');
        const manualIpAddBtn = document.getElementById('lan-manual-ip-add');
        const manualIpFeedback = document.getElementById('lan-manual-ip-feedback');
        const manualIpList = document.getElementById('lan-manual-ip-list');
        if (!lanTitle || !lanSubtitle) return;
        let ipc;
        try { ipc = require('electron').ipcRenderer; } catch (_) { return; }

        const formatTime = (ts) => {
            if (!ts) return '—';
            try { return new Date(ts).toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
            catch (_) { return '—'; }
        };

        const showManualFeedback = (text, isError) => {
            if (!manualIpFeedback) return;
            manualIpFeedback.style.display = text ? 'block' : 'none';
            manualIpFeedback.textContent = text || '';
            manualIpFeedback.style.background = isError ? 'rgba(239,68,68,.12)' : 'rgba(16,185,129,.12)';
            manualIpFeedback.style.border = isError ? '1px solid rgba(239,68,68,.35)' : '1px solid rgba(16,185,129,.35)';
            manualIpFeedback.style.color = isError ? '#f87171' : '#34d399';
        };

        const friendlyManualIpError = (code) => {
            const map = {
                invalid_private_ip: 'أدخل عنوان شبكة محلية صحيحاً (مثل 192.168.1.50 أو 10.0.255.133).',
                wrong_restaurant: 'الجهاز على هذا العنوان يتبع مطعماً آخر (مفتاح التشفير غير متطابق).',
                not_mister_smart: 'العنوان لا يشغّل نظام مستر سمارت على المنفذ 41235.',
                self: 'هذا هو عنوان جهازك الحالي نفسه.',
                timeout: 'تعذر الوصول للجهاز (تحقق أن التطبيق مفتوح وأن جدار الحماية أو الراوتر لا يعزل الأجهزة).',
                unreachable: 'تعذر الاتصال بالعنوان — تأكد من فتح البرنامج على الجهاز الآخر والسماح بالمنفذ 41235.',
            };
            return map[code] || `تعذر الاتصال بالجهاز (${code || 'غير متاح'}).`;
        };

        const renderLanMesh = (snap) => {
            if (!snap || typeof snap !== 'object') return;
            const total = Math.max(1, Number(snap.totalDevices) || 1);
            const isStandby = snap.ready && snap.hubOnline === false && total > 1;
            if (!snap.ready) {
                if (lanBox) { lanBox.style.background = 'rgba(148,163,184,.08)'; lanBox.style.borderColor = 'rgba(148,163,184,.28)'; }
                if (lanIcon) { lanIcon.className = 'ph-fill ph-wifi-high'; lanIcon.style.color = '#94a3b8'; }
                lanTitle.textContent = 'المزامنة المحلية قيد التهيئة';
                lanSubtitle.textContent = snap.isHub
                    ? 'جاري تجهيز مفتاح التشفير المحلي الخاص بالمطعم…'
                    : 'في الباقة السحابية يصل مفتاح التشفير المحلي تلقائياً عند الاتصال، وفي الباقة المحلية فقط يُسلَّم عند ضم الجهاز للشبكة.';
            } else if (isStandby) {
                if (lanBox) { lanBox.style.background = 'rgba(56,189,248,.1)'; lanBox.style.borderColor = 'rgba(56,189,248,.42)'; }
                if (lanIcon) { lanIcon.className = 'ph-fill ph-shield-check'; lanIcon.style.color = '#38bdf8'; }
                lanTitle.textContent = snap.role === 'standby_leader'
                    ? `منسّق محلي مؤقت نشط (${total} أجهزة — الرئيسي مغلق)`
                    : `مزامنة محلية مؤقتة نشطة (${total} أجهزة — الرئيسي مغلق)`;
                lanSubtitle.textContent = `الأجهزة الفرعية تتزامن فيما بينها بتشفير AES-256-GCM عبر (${snap.leaderHostname || 'المنسّق المؤقت'}) وستندمج الفواتير تلقائياً مع الرئيسي فور عودته.`;
            } else {
                if (lanBox) { lanBox.style.background = 'rgba(16,185,129,.1)'; lanBox.style.borderColor = 'rgba(16,185,129,.32)'; }
                if (lanIcon) { lanIcon.className = 'ph-fill ph-broadcast'; lanIcon.style.color = 'var(--accent-green)'; }
                lanTitle.textContent = total > 1
                    ? `المزامنة المحلية المشفّرة نشطة (${total} أجهزة متصلة)`
                    : (snap.scanning ? 'جارٍ فحص الشبكة المحلية تلقائياً…' : 'المزامنة المحلية المشفّرة جاهزة (جهاز واحد متصل حالياً)');
                const lastStr = snap.lastSyncAt ? ` · آخر مزامنة: ${formatTime(snap.lastSyncAt)}` : '';
                lanSubtitle.textContent = `الفواتير والأصناف والمخزون والموظفون تتزامن محلياً بدون إنترنت (تشفير AES-256-GCM)${lastStr}`;
            }

            if (lanMetaEl) {
                lanMetaEl.replaceChildren();
                const ips = Array.isArray(snap.localIps) ? snap.localIps : [];
                if (ips.length > 0) {
                    const ipChip = document.createElement('span');
                    ipChip.dir = 'ltr';
                    ipChip.style.cssText = 'padding:2px 8px;border-radius:6px;background:rgba(148,163,184,.12);font-family:monospace;';
                    ipChip.textContent = `IP: ${ips.join(', ')}`;
                    lanMetaEl.appendChild(ipChip);
                }
                if (snap.diagnosticHint === 'tcp_radar_active') {
                    const radarBadge = document.createElement('span');
                    radarBadge.style.cssText = 'padding:2px 8px;border-radius:6px;background:rgba(16,185,129,.14);color:#34d399;border:1px solid rgba(16,185,129,.28);';
                    radarBadge.textContent = 'رادار TCP المشفّر نشط (تجاوز حظر البث في الراوتر تلقائياً) ✓';
                    lanMetaEl.appendChild(radarBadge);
                } else if (snap.scanning) {
                    const scanBadge = document.createElement('span');
                    scanBadge.style.cssText = 'padding:2px 8px;border-radius:6px;background:rgba(56,189,248,.14);color:#38bdf8;';
                    scanBadge.textContent = 'جاري مسح الشبكة المحلية…';
                    lanMetaEl.appendChild(scanBadge);
                }
            }

            if (lanPeersEl) {
                lanPeersEl.replaceChildren();
                const peers = Array.isArray(snap.peers) ? snap.peers : [];
                for (const p of peers) {
                    const row = document.createElement('div');
                    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:8px;background:rgba(148,163,184,.08);font-size:.76rem;flex-wrap:wrap;';
                    const left = document.createElement('span');
                    const roleText = p.isHub ? 'الجهاز الرئيسي' : (p.role === 'standby_leader' ? 'منسّق مؤقت' : 'جهاز فرعي');
                    const waTag = p.waReady ? ' · واتساب جاهز' : '';
                    left.textContent = `${roleText} — ${p.hostname || p.ip}${waTag}`;
                    const right = document.createElement('span');
                    right.style.color = p.isHub ? '#10b981' : '#38bdf8';
                    right.dir = 'ltr';
                    const transportTag = p.transport === 'tcp' ? 'TCP مشفّر ✓' : 'متصل ✓';
                    right.textContent = `${p.ip} · ${transportTag}`;
                    row.append(left, right);
                    lanPeersEl.appendChild(row);
                }
            }

            if (lanDiagEl) {
                const fwWarn = snap.firewallBlockWarning;
                if (fwWarn && (fwWarn.blockedOnPublic || fwWarn.blockedOnPrivate)) {
                    lanDiagEl.style.display = 'block';
                    lanDiagEl.style.background = 'rgba(239,68,68,.12)';
                    lanDiagEl.style.border = '1px solid rgba(239,68,68,.38)';
                    lanDiagEl.style.color = '#fca5a5';
                    const scopeTxt = fwWarn.blockedOnPublic && fwWarn.blockedOnPrivate
                        ? 'الشبكات الخاصة والعامة'
                        : (fwWarn.blockedOnPublic ? 'الشبكات العامة (والمودمات بدون إنترنت)' : 'الشبكات الخاصة');
                    lanDiagEl.textContent = `تنبيه مهم: توجد قاعدة حظر (Block) في جدار حماية ويندوز على ملف البرنامج لـ ${scopeTxt}، وهذا يمنع المزامنة المحلية عند انقطاع الإنترنت. أعد تثبيت آخر نسخة من البرنامج كمسؤول ليقوم بإزالة الحظر تلقائياً.`;
                } else if (snap.diagnosticHint === 'no_network_interface') {
                    lanDiagEl.style.display = 'block';
                    lanDiagEl.style.background = 'rgba(245,158,11,.1)';
                    lanDiagEl.style.border = '1px solid rgba(245,158,11,.35)';
                    lanDiagEl.style.color = '#fbbf24';
                    lanDiagEl.textContent = 'لا يوجد اتصال شبكة محلية (Wi-Fi أو Ethernet) نشط حالياً على هذا الجهاز.';
                } else if (snap.diagnosticHint === 'no_peers_check_firewall_or_isolation') {
                    lanDiagEl.style.display = 'block';
                    lanDiagEl.style.background = 'rgba(245,158,11,.08)';
                    lanDiagEl.style.border = '1px solid rgba(245,158,11,.28)';
                    lanDiagEl.style.color = 'var(--text-secondary)';
                    lanDiagEl.textContent = 'لم يتم العثور على أجهزة أخرى بعد فحص الشبكة المحلية. تأكد من فتح البرنامج على الجهاز الآخر وعلى نفس الشبكة. إذا كان الراوتر يفعّل عزل أجهزة الواي فاي (AP / Client Isolation) أو جدار حماية ويندوز يحظر المنفذ 41235، فاسمح بتواصل الأجهزة أو أضف الـ IP يدوياً من الخيار أدناه.';
                } else {
                    lanDiagEl.style.display = 'none';
                    lanDiagEl.textContent = '';
                }
            }

            if (manualIpList) {
                manualIpList.replaceChildren();
                const savedIps = Array.isArray(snap.manualPeerIps) ? snap.manualPeerIps : [];
                for (const ip of savedIps) {
                    const pill = document.createElement('span');
                    pill.style.cssText = 'display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.3);font-size:.74rem;font-family:monospace;';
                    pill.dir = 'ltr';
                    const txt = document.createElement('span');
                    txt.textContent = ip;
                    const rm = document.createElement('button');
                    rm.type = 'button';
                    rm.textContent = '×';
                    rm.title = 'إزالة العنوان';
                    rm.style.cssText = 'background:none;border:none;color:#f87171;cursor:pointer;font-size:.95rem;line-height:1;padding:0 2px;';
                    rm.addEventListener('click', async () => {
                        const r = await ipc.invoke('lan-mesh-remove-manual-ip', ip).catch(() => null);
                        if (r && r.status) renderLanMesh(r.status);
                    });
                    pill.append(txt, rm);
                    manualIpList.appendChild(pill);
                }
            }
        };

        if (lanScanBtn) {
            lanScanBtn.addEventListener('click', async () => {
                lanScanBtn.disabled = true;
                lanScanBtn.textContent = 'جارٍ الفحص…';
                try {
                    const res = await ipc.invoke('lan-mesh-scan-now');
                    if (res && res.status) renderLanMesh(res.status);
                } catch (_) {
                } finally {
                    lanScanBtn.disabled = false;
                    lanScanBtn.textContent = 'فحص الشبكة';
                }
            });
        }

        if (lanSyncBtn) {
            lanSyncBtn.addEventListener('click', async () => {
                lanSyncBtn.disabled = true;
                lanSyncBtn.textContent = 'جارٍ المزامنة…';
                try {
                    const res = await ipc.invoke('lan-mesh-sync-now');
                    if (res && res.status) renderLanMesh(res.status);
                } catch (_) {
                } finally {
                    lanSyncBtn.disabled = false;
                    lanSyncBtn.textContent = 'مزامنة محلية';
                }
            });
        }

        if (manualIpAddBtn && manualIpInput) {
            const doAddManualIp = async () => {
                const val = manualIpInput.value.trim();
                if (!val) return showManualFeedback('أدخل عنوان IP أولاً.', true);
                manualIpAddBtn.disabled = true;
                manualIpAddBtn.textContent = 'جارٍ الاتصال…';
                showManualFeedback('', false);
                try {
                    const res = await ipc.invoke('lan-mesh-add-manual-ip', val);
                    if (res && res.status) renderLanMesh(res.status);
                    if (res && res.success) {
                        manualIpInput.value = '';
                        const name = (res.probeResult && res.probeResult.hostname) || val;
                        showManualFeedback(`تم الاتصال والمزامنة المشفّرة مع (${name}) بنجاح ✓`, false);
                    } else {
                        showManualFeedback(friendlyManualIpError(res && res.error), true);
                    }
                } catch (err) {
                    showManualFeedback(friendlyManualIpError(err && err.message), true);
                } finally {
                    manualIpAddBtn.disabled = false;
                    manualIpAddBtn.textContent = 'إضافة واتصال';
                }
            };
            manualIpAddBtn.addEventListener('click', doAddManualIp);
            manualIpInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doAddManualIp(); } });
        }

        ipc.on('lan-mesh-state-changed', (_ev, snap) => renderLanMesh(snap));
        ipc.invoke('lan-mesh-status').then(renderLanMesh).catch(() => { });
    })();

    // --- حالة المزامنة مع خادم المطعم (عنوان ثابت داخل التطبيق) ---
    const cloudSyncTitle = document.getElementById('cloud-sync-title');
    const cloudSyncSubtitle = document.getElementById('cloud-sync-subtitle');
    const cloudSyncCounts = document.getElementById('cloud-sync-counts');
    const cloudSyncIcon = document.getElementById('cloud-sync-icon');
    const cloudSyncConflicts = document.getElementById('cloud-sync-conflicts');
    const cloudSyncNow = document.getElementById('cloud-sync-now');
    const cloudInviteArea = document.getElementById('cloud-invite-area');
    const cloudPairingLabel = document.getElementById('cloud-pairing-label');
    const cloudInviteCreate = document.getElementById('cloud-invite-create');
    const cloudInviteResult = document.getElementById('cloud-invite-result');
    const cloudRelinkArea = document.getElementById('cloud-relink-area');
    const cloudRelinkLabel = document.getElementById('cloud-relink-label');
    const cloudRelinkDesc = document.getElementById('cloud-relink-desc');
    const cloudRelinkAuto = document.getElementById('cloud-relink-auto');
    const cloudRelinkCode = document.getElementById('cloud-relink-code');
    const cloudRelinkSubmit = document.getElementById('cloud-relink-submit');
    const cloudRelinkResult = document.getElementById('cloud-relink-result');
    const cloudUpgradeCtaArea = document.getElementById('cloud-upgrade-cta-area');
    const cloudUpgradeBtn = document.getElementById('cloud-upgrade-btn');
    const cloudUpgradeNote = document.getElementById('cloud-upgrade-note');
    let cloudSyncTimer = null;

    if (cloudSyncTitle && cloudSyncNow) {
        const { ipcRenderer } = require('electron');
        const renderCloudConflicts = async () => {
            if (!cloudSyncConflicts) return;
            cloudSyncConflicts.replaceChildren();
            let rows = [];
            try { rows = await ipcRenderer.invoke('cloud-get-conflicts'); } catch (_) { }
            for (const conflict of Array.isArray(rows) ? rows : []) {
                const box = document.createElement('div');
                box.style.cssText = 'border:1px solid rgba(251,191,36,.3);border-radius:9px;padding:10px;background:rgba(251,191,36,.06);';
                const label = document.createElement('div');
                label.style.cssText = 'font-size:.8rem;color:var(--text-secondary);word-break:break-word;';
                label.textContent = `${conflict.type || 'تعارض'} — ${conflict.path || 'تعديل متزامن'}`;
                const actions = document.createElement('div');
                actions.style.cssText = 'display:flex;gap:8px;margin-top:8px;';
                for (const [choice, title] of [['keep_server', 'اعتماد بيانات الخادم'], ['keep_local', 'اعتماد بيانات هذا الجهاز']]) {
                    const button = document.createElement('button');
                    button.type = 'button'; button.className = 'btn btn-primary'; button.textContent = title;
                    button.style.cssText = 'padding:7px 10px;font-size:.75rem;';
                    button.addEventListener('click', async () => {
                        button.disabled = true;
                        try {
                            const result = await ipcRenderer.invoke('cloud-resolve-conflict', conflict.id, choice);
                            if (!result || result.success !== true) throw new Error(result && result.error || 'تعذر حل التعارض');
                            await refreshCloudStatus();
                        } catch (error) { alert(error.message || 'تعذر حل التعارض'); button.disabled = false; }
                    });
                    actions.appendChild(button);
                }
                box.append(label, actions); cloudSyncConflicts.appendChild(box);
            }
        };
        const formatSyncTime = (ts) => {
            if (!ts) return '—';
            try { return new Date(ts).toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
            catch (_) { return '—'; }
        };
        const renderPeerDevices = (peers) => {
            let container = document.getElementById('cloud-sync-peers');
            if (!container && cloudSyncCounts && cloudSyncCounts.parentNode) {
                container = document.createElement('div');
                container.id = 'cloud-sync-peers';
                container.style.cssText = 'display:grid;gap:6px;margin-top:10px;';
                cloudSyncCounts.insertAdjacentElement('afterend', container);
            }
            if (!container) return;
            container.replaceChildren();
            const list = Array.isArray(peers) ? peers : [];
            if (!list.length) return;
            for (const peer of list) {
                const row = document.createElement('div');
                row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:8px;background:rgba(148,163,184,.08);font-size:.76rem;';
                const name = document.createElement('span');
                const roleLabel = peer.isHub ? 'الجهاز الرئيسي' : 'جهاز فرعي';
                const selfTag = peer.isSelf ? ' (هذا الجهاز)' : '';
                name.textContent = `${roleLabel}${selfTag} — ${String(peer.deviceId || '').slice(0, 8)}`;
                const badge = document.createElement('span');
                if (peer.verifiedSynced) {
                    badge.style.color = '#22c55e';
                    badge.textContent = `متزامن ✓ (إصدار ${Number(peer.localRevision) || 0})`;
                } else if (peer.pendingCount > 0) {
                    badge.style.color = '#f59e0b';
                    badge.textContent = `قيد الإرسال: ${peer.pendingCount} (إصدار ${Number(peer.localRevision) || 0})`;
                } else if (!peer.online) {
                    badge.style.color = '#94a3b8';
                    badge.textContent = `غير متصل (إصدار ${Number(peer.localRevision) || 0})`;
                } else {
                    badge.style.color = '#f59e0b';
                    badge.textContent = `جارٍ التطابق (إصدار ${Number(peer.localRevision) || 0})`;
                }
                row.append(name, badge);
                container.appendChild(row);
            }
        };
        const isSettingsOwnerOrAdmin = () => {
            try {
                const raw = JSON.parse(localStorage.getItem('currentUser') || 'null');
                if (!raw) return false;
                if (raw.isOwner === true || raw.role === 'المدير العام' || raw.role === '1' || raw.role === 'مدير نظام') return true;
                const roles = JSON.parse(localStorage.getItem('system_roles') || '[]');
                const matched = Array.isArray(roles) ? roles.find((r) => String(r.id) === String(raw.role) || r.name === raw.role) : null;
                return Boolean(matched && matched.perms && matched.perms.sys_admin);
            } catch (_) {
                return false;
            }
        };
        const friendlyCloudRelinkError = (code) => {
            const errMap = {
                device_revoked_by_admin: 'تم فصل هذا الجهاز من لوحة الإدارة — يلزم إدخال رمز ربط جديد (XXXX-XXXX) من الجهاز الرئيسي أو لوحة الإدارة.',
                hub_unreachable: 'تعذر الوصول إلى الجهاز الرئيسي على الشبكة المحلية. تأكد أن الجهاز الرئيسي مفتوح ومتصل بنفس الشبكة، أو أدخل رمز الربط أدناه.',
                no_lan_key: 'لا يوجد مفتاح ربط محلي محفوظ على هذا الجهاز. أدخل رمز الربط (XXXX-XXXX) أدناه.',
                hub_pairing_unavailable: 'لم يتمكن الجهاز الرئيسي من إصدار رمز ربط حالياً (تحقق من اتصال الإنترنت على الجهاز الرئيسي).',
                hub_not_licensed: 'الجهاز الرئيسي لا يملك اشتراكاً نشطاً حالياً.',
                invalid_or_expired_pairing_code: 'رمز الربط غير صحيح أو انتهت صلاحيته (15 دقيقة). اطلب رمزاً جديداً.',
                pairing_code_device_mismatch: 'هذا الرمز مخصص لجهاز آخر. اطلب رمزاً جديداً من الجهاز الرئيسي أو لوحة الإدارة.',
                device_limit_reached: 'اكتمل عدد الأجهزة المسموحة في الباقة.',
                cloud_not_licensed: 'ميزة السحابة غير مفعلة لهذا المطعم.',
                license_inactive: 'ترخيص المطعم غير نشط حالياً.',
                too_many_pairing_attempts: 'محاولات كثيرة مؤقتاً. انتظر قليلاً ثم أعد المحاولة.',
                relink_in_progress: 'توجد عملية إعادة ربط قيد التنفيذ حالياً… يرجى الانتظار.',
            };
            return errMap[code] || code || 'تعذر إعادة الربط بالسحابة';
        };
        const refreshCloudStatus = async () => {
            try {
                const [status, licInfo] = await Promise.all([
                    ipcRenderer.invoke('cloud-link-status'),
                    ipcRenderer.invoke('license-get-info').catch(() => null),
                ]);
                const cloudLicensed = status.cloudLicensed !== false && (!licInfo || !licInfo.services || licInfo.services.cloud !== false);
                const revokedByAdmin = Boolean(status.revokedByAdmin) || /device_revoked_by_admin/i.test(String(status.error || status.lastError || ''));
                const authBroken = revokedByAdmin || /device_auth_required|device_revoked_by_admin|401|403|unauthorized/i.test(String(status.error || status.lastError || ''));
                const needsSafeRelink = cloudLicensed && ((!status.configured && !status.isHub) || authBroken);
                if (cloudInviteArea) {
                    cloudInviteArea.style.display = cloudLicensed && status.configured && status.online !== false && status.isHub && status.hasSnapshot ? 'block' : 'none';
                }
                if (cloudRelinkArea) {
                    cloudRelinkArea.style.display = needsSafeRelink ? 'block' : 'none';
                }
                if (cloudRelinkAuto) {
                    cloudRelinkAuto.style.display = revokedByAdmin ? 'none' : 'inline-flex';
                }
                if (cloudRelinkLabel) {
                    cloudRelinkLabel.textContent = revokedByAdmin
                        ? 'تم فصل هذا الجهاز من لوحة الإدارة — أدخل رمز ربط جديد لإعادة ربطه بأمان'
                        : 'إعادة ربط هذا الجهاز بالسحابة (مع حفظ ودمج جميع فواتيره المحلية بأمان)';
                }
                if (cloudRelinkDesc) {
                    cloudRelinkDesc.textContent = revokedByAdmin
                        ? 'لحماية المطعم تم إيقاف الربط التلقائي لهذا الجهاز. اطلب رمز ربط جديد (XXXX-XXXX) من الجهاز الرئيسي أو لوحة الإدارة لإعادة الربط ودمج أي فواتير محلية بأمان.'
                        : 'جرّب الربط التلقائي من الجهاز الرئيسي بنقرة واحدة، أو أدخل رمز ربط الجهاز (XXXX-XXXX). سيأخذ النظام نسخة احتياطية تلقائية أولاً ثم يرفع ويدمج جميع الفواتير دون فقدان أي بيانات.';
                }
                if (cloudUpgradeCtaArea) {
                    if (!cloudLicensed) {
                        cloudUpgradeCtaArea.style.display = 'block';
                        const canUpgradeHere = status.isHub !== false && isSettingsOwnerOrAdmin();
                        if (cloudUpgradeBtn) cloudUpgradeBtn.style.display = canUpgradeHere ? 'inline-flex' : 'none';
                        if (cloudUpgradeNote) {
                            cloudUpgradeNote.textContent = canUpgradeHere
                                ? 'فوراً عند الاشتراك أو الترقية إلى باقة (محلي + سحابي)، سترتبط جميع أجهزة مطعمك بالسحابة تلقائياً دون أي إعداد يدوي.'
                                : 'يمكن لصاحب المطعم الاشتراك أو الترقية إلى السحابة من الجهاز الرئيسي، وسترتبط جميع الأجهزة تلقائياً فور التفعيل.';
                        }
                    } else {
                        cloudUpgradeCtaArea.style.display = 'none';
                    }
                }
                const outbox = status.outbox || {};
                const pendingCount = Number(outbox.pending) || 0;
                const failedCount = Number(outbox.failed) || 0;
                if (!cloudLicensed) {
                    cloudSyncTitle.textContent = 'النسخة المحلية (LAN فقط)';
                    cloudSyncSubtitle.textContent = 'جميع أجهزة مطعمك تعمل على الشبكة المحلية بكفاءة وبدون حاجة للإنترنت.';
                    cloudSyncIcon.className = 'ph-fill ph-hard-drives'; cloudSyncIcon.style.color = '#10b981';
                    cloudSyncNow.style.display = 'none';
                } else if (revokedByAdmin) {
                    cloudSyncTitle.textContent = 'تم فصل هذا الجهاز من لوحة الإدارة';
                    cloudSyncSubtitle.textContent = 'الفواتير الجديدة محفوظة محلياً بأمان — أدخل رمز ربط جديد (XXXX-XXXX) أدناه لإعادة الربط ودمج البيانات.';
                    cloudSyncIcon.className = 'ph-fill ph-shield-warning'; cloudSyncIcon.style.color = '#ef4444';
                    cloudSyncNow.style.display = '';
                } else if (!status.configured && !status.isHub) {
                    cloudSyncTitle.textContent = 'تنبيه: انقطع الربط السحابي على هذا الجهاز الفرعي!';
                    cloudSyncSubtitle.textContent = 'الفواتير الجديدة تُحفظ محلياً فقط حالياً — اضغط «الربط التلقائي» أو أدخل رمز الربط (XXXX-XXXX) أدناه لدمج فواتير هذا الجهاز بأمان.';
                    cloudSyncIcon.className = 'ph-fill ph-cloud-warning'; cloudSyncIcon.style.color = '#ef4444';
                    cloudSyncNow.style.display = '';
                } else if (!status.configured) {
                    cloudSyncTitle.textContent = 'بانتظار تفعيل الربط السحابي';
                    cloudSyncSubtitle.textContent = 'يُفعّل الربط تلقائيًا بعد اعتماد ميزة السحابة لهذا المطعم.';
                    cloudSyncIcon.className = 'ph-fill ph-cloud-slash'; cloudSyncIcon.style.color = '#94a3b8';
                    cloudSyncNow.style.display = '';
                } else if (status.online === false) {
                    cloudSyncTitle.textContent = authBroken
                        ? 'تنبيه: تعذر توثيق هذا الجهاز مع السحابة!'
                        : 'وضع أوفلاين — البيانات محفوظة محليًا';
                    cloudSyncSubtitle.textContent = authBroken
                        ? 'اضغط «الربط التلقائي» أو أدخل رمز ربط جديد (XXXX-XXXX) أدناه لإعادة الربط ودمج البيانات بأمان.'
                        : (status.error || 'سيُعاد الإرسال والتحقق تلقائياً عند عودة الاتصال.');
                    cloudSyncIcon.className = 'ph-fill ph-cloud-slash'; cloudSyncIcon.style.color = (status.pendingAlert || authBroken) ? '#ef4444' : '#f59e0b';
                    cloudSyncNow.style.display = '';
                } else if (status.pendingAlert || failedCount > 0) {
                    cloudSyncTitle.textContent = 'تنبيه: توجد عمليات تحتاج متابعة وإصلاح';
                    cloudSyncSubtitle.textContent = status.lastError || 'اضغط "مزامنة الآن" لإعادة المحاولة والتحقق الشامل.';
                    cloudSyncIcon.className = 'ph-fill ph-cloud-warning'; cloudSyncIcon.style.color = '#ef4444';
                    cloudSyncNow.style.display = '';
                } else if (status.verifiedInSync && pendingCount === 0) {
                    cloudSyncTitle.textContent = status.allDevicesSynced
                        ? 'متطابق 100% مع الخادم وجميع الأجهزة'
                        : 'متطابق 100% مع الخادم';
                    cloudSyncSubtitle.textContent = `إصدار السحابة: ${Number(status.revision ?? status.serverRevision) || 0} · آخر تحقق: ${formatSyncTime(status.lastVerifiedAt || status.lastSuccessfulSyncAt)}`;
                    cloudSyncIcon.className = 'ph-fill ph-cloud-check'; cloudSyncIcon.style.color = '#22c55e';
                    cloudSyncNow.style.display = '';
                } else {
                    cloudSyncTitle.textContent = pendingCount > 0 ? `متصل — جارٍ رفع ${pendingCount} عملية` : 'متصل بخادم المطعم — جارٍ التحقق';
                    cloudSyncSubtitle.textContent = `إصدار محلي/سحابي: ${Number(status.localRevision) || 0} / ${Number(status.revision ?? status.serverRevision) || 0}`;
                    cloudSyncIcon.className = 'ph-fill ph-cloud-arrow-up'; cloudSyncIcon.style.color = '#3b82f6';
                    cloudSyncNow.style.display = '';
                }
                if (!cloudLicensed) {
                    cloudSyncCounts.textContent = '';
                    renderPeerDevices([]);
                } else {
                    const ordersCount = status.serverCounts && status.serverCounts.orders != null ? ` · الفواتير بالسحابة: ${status.serverCounts.orders}` : '';
                    const healedInfo = Number(status.autoHealedCount) > 0 ? ` · إصلاح تلقائي: ${status.autoHealedCount}` : '';
                    cloudSyncCounts.textContent = `قيد الإرسال: ${pendingCount} · فاشلة: ${failedCount} · تعارضات: ${Number(outbox.conflict) || 0}${ordersCount}${healedInfo}`;
                    renderPeerDevices(status.peerDevices);
                }
                await renderCloudConflicts();
            } catch (error) {
                cloudSyncTitle.textContent = 'تعذر قراءة حالة المزامنة';
                cloudSyncSubtitle.textContent = error.message || 'ستبقى البيانات المحلية محفوظة.';
            }
        };
        if (cloudUpgradeBtn) cloudUpgradeBtn.addEventListener('click', async () => {
            if (!isSettingsOwnerOrAdmin()) return;
            const origHtml = cloudUpgradeBtn.innerHTML;
            cloudUpgradeBtn.disabled = true;
            cloudUpgradeBtn.innerHTML = '<i class="ph-bold ph-spinner-gap ph-spin"></i> جاري فتح بوابة الترقية…';
            try {
                const res = await ipcRenderer.invoke('license-open-web-portal', { intent: 'upgrade', locale: 'ar' });
                if (res && res.success) {
                    if (cloudUpgradeNote) cloudUpgradeNote.textContent = 'تم فتح بوابة الاشتراك في المتصفح تلقائياً بحساب مطعمك! فور التفعيل ستتصل جميع الأجهزة بالسحابة تلقائياً خلال ثوانٍ.';
                } else if (cloudUpgradeNote) {
                    cloudUpgradeNote.textContent = (res && res.error) || 'تعذر فتح بوابة الترقية. تحقق من الاتصال بالإنترنت.';
                }
            } catch (e) {
                if (cloudUpgradeNote) cloudUpgradeNote.textContent = (e && e.message) || 'تعذر فتح بوابة الترقية.';
            } finally {
                cloudUpgradeBtn.disabled = false;
                cloudUpgradeBtn.innerHTML = origHtml;
            }
        });
        if (cloudRelinkCode) cloudRelinkCode.addEventListener('input', () => {
            const cleaned = cloudRelinkCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
            cloudRelinkCode.value = cleaned.length > 4 ? cleaned.slice(0, 4) + '-' + cleaned.slice(4) : cleaned;
        });
        if (cloudRelinkAuto) cloudRelinkAuto.addEventListener('click', async () => {
            const origHtml = cloudRelinkAuto.innerHTML;
            cloudRelinkAuto.disabled = true;
            if (cloudRelinkSubmit) cloudRelinkSubmit.disabled = true;
            cloudRelinkAuto.innerHTML = '<i class="ph-bold ph-spinner-gap ph-spin"></i> جارٍ الربط التلقائي عبر الجهاز الرئيسي…';
            if (cloudRelinkResult) {
                cloudRelinkResult.style.display = 'block';
                cloudRelinkResult.style.background = 'rgba(59,130,246,.12)';
                cloudRelinkResult.style.color = 'var(--text-primary)';
                cloudRelinkResult.textContent = 'جارٍ التواصل مع الجهاز الرئيسي واستعادة الربط السحابي ودمج الفواتير بأمان…';
            }
            try {
                const result = await ipcRenderer.invoke('cloud-auto-relink-via-hub');
                if (!result || result.success !== true) {
                    throw new Error(friendlyCloudRelinkError(result && result.error));
                }
                for (const [k, v] of Object.entries(result.localSettings || {})) {
                    try { localStorage.setItem(k, String(v)); } catch (_) { }
                }
                const st = result.mergeStats || {};
                if (cloudRelinkResult) {
                    cloudRelinkResult.style.display = 'block';
                    cloudRelinkResult.style.background = 'rgba(34,197,94,.12)';
                    cloudRelinkResult.style.color = '#4ade80';
                    cloudRelinkResult.textContent = result.reconnectedExisting
                        ? 'تمت استعادة الربط السحابي وتزامن الفواتير بنجاح ✓'
                        : `تم الربط التلقائي والدمج بنجاح مع "${result.restaurantName || 'المطعم'}" ✓ — فواتير مرفوعة: ${Number(st.ordersUploaded) || 0} · محدّثة: ${Number(st.ordersUpdated) || 0} · الإصدار الموحد #${Number(result.revision) || 0}`;
                }
                await refreshCloudStatus();
            } catch (error) {
                if (cloudRelinkResult) {
                    cloudRelinkResult.style.display = 'block';
                    cloudRelinkResult.style.background = 'rgba(239,68,68,.12)';
                    cloudRelinkResult.style.color = '#fca5a5';
                    cloudRelinkResult.textContent = (error && error.message) || 'تعذر الربط التلقائي.';
                }
                await refreshCloudStatus();
            } finally {
                cloudRelinkAuto.disabled = false;
                if (cloudRelinkSubmit) cloudRelinkSubmit.disabled = false;
                cloudRelinkAuto.innerHTML = origHtml;
            }
        });
        cloudSyncNow.addEventListener('click', async () => {
            cloudSyncNow.disabled = true; cloudSyncNow.textContent = 'جارٍ التزامن…';
            try {
                const result = await ipcRenderer.invoke('cloud-sync-now');
                if (result && result.success === false) throw new Error(result.error || 'تعذر الاتصال بالخادم');
            } catch (error) {
                cloudSyncSubtitle.textContent = error.message || 'تعذر الاتصال بالخادم.';
            } finally {
                cloudSyncNow.disabled = false; cloudSyncNow.textContent = 'مزامنة الآن';
                await refreshCloudStatus();
            }
        });
        if (cloudRelinkSubmit) cloudRelinkSubmit.addEventListener('click', async () => {
            const rawCode = (cloudRelinkCode && cloudRelinkCode.value || '').trim().toUpperCase();
            if (rawCode.replace(/[^A-Z0-9]/g, '').length < 6) {
                if (cloudRelinkResult) {
                    cloudRelinkResult.style.display = 'block';
                    cloudRelinkResult.style.background = 'rgba(239,68,68,.12)';
                    cloudRelinkResult.style.color = '#fca5a5';
                    cloudRelinkResult.textContent = 'يرجى إدخال رمز ربط صحيح (مثال: XXXX-XXXX).';
                }
                return;
            }
            cloudRelinkSubmit.disabled = true;
            cloudRelinkSubmit.textContent = 'جارٍ النسخ الاحتياطي والدمج…';
            if (cloudRelinkResult) {
                cloudRelinkResult.style.display = 'block';
                cloudRelinkResult.style.background = 'rgba(59,130,246,.12)';
                cloudRelinkResult.style.color = 'var(--text-primary)';
                cloudRelinkResult.textContent = 'جارٍ أخذ نسخة احتياطية تلقائية ورفع ودمج الفواتير المحلية مع السحابة… لا تغلق التطبيق.';
            }
            try {
                const hostname = await ipcRenderer.invoke('get-hostname').catch(() => 'POS');
                const result = await ipcRenderer.invoke('cloud-relink-merge-pairing', {
                    code: rawCode,
                    deviceName: hostname,
                });
                if (!result || result.success !== true) {
                    throw new Error(friendlyCloudRelinkError(result && result.error));
                }
                for (const [k, v] of Object.entries(result.localSettings || {})) {
                    try { localStorage.setItem(k, String(v)); } catch (_) { }
                }
                const st = result.mergeStats || {};
                if (cloudRelinkResult) {
                    cloudRelinkResult.style.display = 'block';
                    cloudRelinkResult.style.background = 'rgba(34,197,94,.12)';
                    cloudRelinkResult.style.color = '#4ade80';
                    cloudRelinkResult.textContent =
                        `تمت إعادة الربط بنجاح مع "${result.restaurantName || 'المطعم'}" ✓ — ` +
                        `فواتير جديدة مرفوعة: ${Number(st.ordersUploaded) || 0} · ` +
                        `فواتير محدثة: ${Number(st.ordersUpdated) || 0} · ` +
                        `إقفالات يومية: ${Number(st.closuresUploaded) || 0} · ` +
                        `سجلات مالية/مخزنية: ${Number(st.financialRecordsUploaded) || 0} · ` +
                        `الإصدار الموحد #${Number(result.revision) || 0}`;
                }
                if (cloudRelinkCode) cloudRelinkCode.value = '';
                await refreshCloudStatus();
            } catch (error) {
                if (cloudRelinkResult) {
                    cloudRelinkResult.style.display = 'block';
                    cloudRelinkResult.style.background = 'rgba(239,68,68,.12)';
                    cloudRelinkResult.style.color = '#fca5a5';
                    cloudRelinkResult.textContent = `تعذر الدمج (بياناتك المحلية محفوظة ولم تُمس): ${error.message || 'خطأ غير متوقع'}`;
                }
            } finally {
                cloudRelinkSubmit.disabled = false;
                cloudRelinkSubmit.textContent = 'إعادة ربط ودمج البيانات بأمان';
            }
        });
        if (cloudInviteCreate) cloudInviteCreate.addEventListener('click', async () => {
            const label = (cloudPairingLabel && cloudPairingLabel.value || '').trim();
            cloudInviteCreate.disabled = true; cloudInviteCreate.textContent = 'جارٍ إنشاء رمز الربط…';
            try {
                const result = await ipcRenderer.invoke('cloud-create-pairing-code', { label });
                if (!result || result.success !== true) throw new Error(result && result.error || 'تعذر إنشاء رمز ربط الجهاز');
                const expiry = new Date(result.expiresAt).toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
                cloudInviteResult.style.display = 'block';
                cloudInviteResult.replaceChildren();
                const codeRow = document.createElement('div');
                codeRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;';
                const codeEl = document.createElement('strong');
                codeEl.dir = 'ltr';
                codeEl.style.cssText = 'font-family:monospace;font-size:1.35rem;letter-spacing:.14em;color:#10b981;user-select:all;';
                codeEl.textContent = result.code;
                const copyBtn = document.createElement('button');
                copyBtn.type = 'button';
                copyBtn.className = 'btn btn-primary';
                copyBtn.style.cssText = 'padding:6px 12px;font-size:.76rem;';
                copyBtn.textContent = 'نسخ الرمز';
                copyBtn.addEventListener('click', () => {
                    if (navigator.clipboard) navigator.clipboard.writeText(result.code);
                    copyBtn.textContent = 'تم النسخ ✓';
                    setTimeout(() => { copyBtn.textContent = 'نسخ الرمز'; }, 1800);
                });
                codeRow.append(codeEl, copyBtn);
                const hint = document.createElement('div');
                hint.style.cssText = 'margin-top:6px;font-size:.78rem;color:var(--text-secondary);';
                hint.textContent = `صالح لمرة واحدة حتى الساعة ${expiry} (15 دقيقة). أدخله في الجهاز الجديد لربطه بالمطعم مباشرةً.`;
                cloudInviteResult.append(codeRow, hint);
                if (cloudPairingLabel) cloudPairingLabel.value = '';
            } catch (error) { alert(error.message || 'تعذر إنشاء رمز ربط الجهاز'); }
            finally { cloudInviteCreate.disabled = false; cloudInviteCreate.textContent = 'إنشاء رمز ربط جهاز'; }
        });
        refreshCloudStatus();
        ipcRenderer.on('cloud-sync-state-changed', () => { refreshCloudStatus(); });
        cloudSyncTimer = setInterval(refreshCloudStatus, 15000);
        window.addEventListener('beforeunload', () => { if (cloudSyncTimer) clearInterval(cloudSyncTimer); }, { once: true });
    }

    // --- Google Drive (OAuth حقيقي + رفع/استعادة) ---
    const btnGoogleLogin = document.getElementById('btn-google-login');
    const gdStatusBox = document.getElementById('google-drive-status');
    const gdIcon = document.getElementById('gd-icon');
    const gdTitle = document.getElementById('gd-title');
    const gdSubtitle = document.getElementById('gd-subtitle');
    const btnGdBackup = document.getElementById('btn-gd-backup');
    const btnGdRestore = document.getElementById('btn-gd-restore');

    let isDriveLinked = null;

    function updateDriveUI() {
        if (isDriveLinked) {
            gdStatusBox.style.background = 'rgba(66, 133, 244, 0.1)';
            gdStatusBox.style.borderColor = '#4285F4';
            gdIcon.className = 'ph-fill ph-cloud-check';
            gdIcon.style.color = '#4285F4';
            gdTitle.innerText = 'متصل بنجاح';
            gdSubtitle.innerText = 'الحساب: ' + (isDriveLinked.email || '—');

            btnGoogleLogin.innerHTML = '<i class="ph-fill ph-sign-out"></i> إلغاء الربط بالحساب';
            btnGoogleLogin.style.background = 'var(--bg-card)';
            btnGoogleLogin.style.border = '1px solid var(--border-light)';
            btnGoogleLogin.style.color = '#EA4335';

            btnGdBackup.style.display = 'block';
            btnGdRestore.style.display = 'block';
        } else {
            gdStatusBox.style.background = 'rgba(234, 67, 53, 0.1)';
            gdStatusBox.style.borderColor = 'rgba(234, 67, 53, 0.3)';
            gdIcon.className = 'ph-fill ph-cloud-slash';
            gdIcon.style.color = '#EA4335';
            gdTitle.innerText = 'غير متصل';
            gdSubtitle.innerText = 'لم يتم ربط أي حساب حتى الآن';

            btnGoogleLogin.innerHTML = '<i class="ph-fill ph-google-logo"></i> تسجيل الدخول بحساب Google';
            btnGoogleLogin.style.background = '#4285F4';
            btnGoogleLogin.style.border = 'none';
            btnGoogleLogin.style.color = 'white';

            btnGdBackup.style.display = 'none';
            btnGdRestore.style.display = 'none';
        }
    }

    (async function refreshGoogleDriveStatus() {
        try {
            const { ipcRenderer } = require('electron');
            const st = await ipcRenderer.invoke('google-drive-status');
            if (!st.configOk) {
                isDriveLinked = null;
                gdSubtitle.innerText =
                    'أضف ملف google-oauth.json بجانب التطبيق (أو متغيرات البيئة) — راجع google-oauth.example.json';
                updateDriveUI();
                return;
            }
            if (st.linked) {
                isDriveLinked = { email: st.email || '', linkedAt: new Date().toISOString() };
                localStorage.setItem('google_drive_linked', JSON.stringify(isDriveLinked));
            } else {
                isDriveLinked = null;
                localStorage.removeItem('google_drive_linked');
            }
            updateDriveUI();
            if (typeof loadDriveAutoUi === 'function') loadDriveAutoUi();
        } catch (e) {
            gdSubtitle.innerText = 'يتطلب تشغيل التطبيق عبر Electron (.exe)';
        }
    })();

    btnGoogleLogin.addEventListener('click', async () => {
        try {
            const { ipcRenderer } = require('electron');
            if (isDriveLinked) {
                if (
                    !confirm(
                        'هل أنت متأكد من إلغاء ربط حساب Google Drive؟ لن يُحذف الملف من Drive، لكن هذا الجهاز لن يصل إليه حتى تعيد الربط.'
                    )
                ) {
                    return;
                }
                await ipcRenderer.invoke('google-drive-disconnect');
                localStorage.removeItem('google_drive_linked');
                isDriveLinked = null;
                updateDriveUI();
                return;
            }

            btnGoogleLogin.disabled = true;
            btnGoogleLogin.innerHTML =
                '<i class="ph-fill ph-spinner-gap ph-spin"></i> انتظر نافذة المتصفح وأكمل تسجيل الدخول...';
            const res = await ipcRenderer.invoke('google-drive-auth-start');
            btnGoogleLogin.disabled = false;

            if (res.success) {
                isDriveLinked = { email: res.email || '', linkedAt: new Date().toISOString() };
                localStorage.setItem('google_drive_linked', JSON.stringify(isDriveLinked));
                alert('تم الربط بنجاح مع Google Drive.');
                updateDriveUI();
            } else {
                alert(
                    res.message ||
                    res.error ||
                    'فشل الربط. تأكد من إضافة عنوان إعادة التوجيه في Google Cloud:\nhttp://127.0.0.1:45231/oauth2callback'
                );
                updateDriveUI();
            }
        } catch (e) {
            alert('خطأ: ' + (e && e.message));
            btnGoogleLogin.disabled = false;
            updateDriveUI();
        }
    });

    btnGdBackup.addEventListener('click', async () => {
        const originalText = btnGdBackup.innerHTML;
        btnGdBackup.innerHTML = '<i class="ph-fill ph-spinner-gap ph-spin"></i> جاري الرفع...';
        btnGdBackup.style.pointerEvents = 'none';
        try {
            const { ipcRenderer } = require('electron');
            const backupData = {};
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                backupData[key] = localStorage.getItem(key);
            }
            const res = await ipcRenderer.invoke('google-drive-backup', backupData);
            if (res.success) {
                alert(
                    'تم رفع النسخة إلى Google Drive بنجاح.\nالحجم تقريباً: ' +
                    res.sizeKB +
                    ' KB\n(' +
                    (res.mode === 'update' ? 'تحديث نفس الملف' : 'ملف جديد') +
                    ')'
                );
            } else {
                alert('فشل الرفع: ' + (res.error || res.message || 'غير معروف'));
            }
        } catch (e) {
            alert('خطأ: ' + (e && e.message));
        }
        btnGdBackup.innerHTML = originalText;
        btnGdBackup.style.pointerEvents = 'auto';
    });

    btnGdRestore.addEventListener('click', async () => {
        if (
            !await ModernDialog.confirm(
                'تحذير: سيتم استبدال قاعدة البيانات على هذا الجهاز وإعدادات localStorage من آخر نسخة على Drive.\n\nأنصح بأخذ نسخة يدوية أولاً.\n\nهل تريد المتابعة؟',
                'تأكيد الاستعادة السحابية'
            )
        ) {
            return;
        }
        const originalText = btnGdRestore.innerHTML;
        btnGdRestore.innerHTML = '<i class="ph-fill ph-spinner-gap ph-spin"></i> جاري التحميل...';
        btnGdRestore.style.pointerEvents = 'none';
        try {
            const { ipcRenderer } = require('electron');
            const res = await ipcRenderer.invoke('google-drive-restore');
            if (res.success) {
                const ls = res.localStorage || {};
                Object.keys(ls).forEach((k) => {
                    try {
                        localStorage.setItem(k, ls[k]);
                    } catch (e) { }
                });
                ipcRenderer.send('notify-db-changed');
                await ModernDialog.alert('تمت الاستعادة بنجاح. سيتم الآن إعادة تحميل الشاشة.', 'نجاح');
                location.reload();
            } else {
                await ModernDialog.alert('فشل الاستعادة: ' + (res.message || res.error || 'غير معروف'), 'فشل');
            }
        } catch (e) {
            alert('خطأ: ' + (e && e.message));
        }
        btnGdRestore.innerHTML = originalText;
        btnGdRestore.style.pointerEvents = 'auto';
    });

    const gdAutoEnabled = document.getElementById('gd-auto-enabled');
    const gdAutoInterval = document.getElementById('gd-auto-interval');
    const gdAutoLast = document.getElementById('gd-auto-last');
    let prevAutoEnabled = false;

    async function loadDriveAutoUi() {
        try {
            const { ipcRenderer } = require('electron');
            const s = await ipcRenderer.invoke('google-drive-get-auto');
            if (gdAutoEnabled) gdAutoEnabled.checked = !!s.enabled;
            if (gdAutoInterval) gdAutoInterval.value = String(s.intervalMinutes || 360);
            prevAutoEnabled = !!s.enabled;
            if (gdAutoLast) {
                let t = s.lastAutoRunAt
                    ? 'آخر نسخ تلقائي ناجح: ' + new Date(s.lastAutoRunAt).toLocaleString('ar-SA')
                    : 'لم يُسجَّل نسخ تلقائي ناجح بعد';
                if (s.lastAutoError) t += ' — آخر خطأ: ' + s.lastAutoError;
                gdAutoLast.textContent = t;
            }
        } catch (e) { }
    }

    async function saveDriveAuto(resetSchedule) {
        try {
            const { ipcRenderer } = require('electron');
            const enabled = gdAutoEnabled ? gdAutoEnabled.checked : false;
            const intervalMinutes = gdAutoInterval ? parseInt(gdAutoInterval.value, 10) || 360 : 360;
            await ipcRenderer.invoke('google-drive-save-auto', {
                enabled,
                intervalMinutes,
                resetSchedule: !!resetSchedule,
            });
            prevAutoEnabled = enabled;
            await loadDriveAutoUi();
        } catch (e) {
            alert('فشل حفظ إعداد النسخ التلقائي');
        }
    }

    if (gdAutoEnabled) {
        gdAutoEnabled.addEventListener('change', async () => {
            const nowOn = gdAutoEnabled.checked;
            await saveDriveAuto(nowOn && !prevAutoEnabled);
        });
    }
    if (gdAutoInterval) {
        gdAutoInterval.addEventListener('change', () => saveDriveAuto(false));
    }

    try {
        const { ipcRenderer } = require('electron');
        ipcRenderer.on('google-drive-auto-backup', () => {
            loadDriveAutoUi();
        });
    } catch (e) { }

    loadDriveAutoUi();

    // --- نسخ احتياطي على قرص / USB ---
    const elLocalPath = document.getElementById('local-backup-path');
    const btnLocalBrowse = document.getElementById('btn-local-backup-browse');
    const btnLocalOpen = document.getElementById('btn-local-backup-open');
    const btnLocalNow = document.getElementById('btn-local-backup-now');
    const btnLocalRestore = document.getElementById('btn-local-backup-restore');
    const restoreSection = document.getElementById('restore-backup-section');
    const restorePathEl = document.getElementById('restore-backup-path');
    const btnRestoreBrowse = document.getElementById('btn-restore-browse');
    const btnRestoreConfirm = document.getElementById('btn-restore-confirm');
    const btnRestoreCancel = document.getElementById('btn-restore-cancel');
    const restoreInfo = document.getElementById('restore-backup-info');
    const restoreInfoDate = document.getElementById('restore-info-date');
    const restoreInfoOrders = document.getElementById('restore-info-orders');
    const restoreInfoProducts = document.getElementById('restore-info-products');
    const localAutoEn = document.getElementById('local-backup-auto-enabled');
    const localAutoInt = document.getElementById('local-backup-auto-interval');
    const localAutoLast = document.getElementById('local-backup-auto-last');
    let prevLocalAutoEnabled = false;
    let selectedRestoreFolder = null;

    function collectAllLocalStorage() {
        const o = {};
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            o[k] = localStorage.getItem(k);
        }
        return o;
    }

    async function refreshLocalBackupUi() {
        try {
            const { ipcRenderer } = require('electron');
            const s = await ipcRenderer.invoke('local-disk-backup-get-settings');
            const p = (s && s.folderPath) || '';
            if (elLocalPath) {
                elLocalPath.textContent = p || 'لم يُحدد بعد — يمكنك الضغط «نسخ الآن» لاختيار المجلد';
            }
            if (btnLocalOpen) {
                btnLocalOpen.style.display = p ? 'inline-flex' : 'none';
            }
            if (localAutoEn) {
                localAutoEn.checked = !!(s && s.enabled);
                prevLocalAutoEnabled = !!(s && s.enabled);
            }
            if (localAutoInt && s) localAutoInt.value = String(s.intervalMinutes || 360);
            if (localAutoLast && s) {
                let t = s.lastAutoRunAt
                    ? 'آخر نسخ تلقائي ناجح: ' + new Date(s.lastAutoRunAt).toLocaleString('ar-SA')
                    : 'لم يُسجَّل نسخ تلقائي ناجح بعد';
                if (s.lastAutoError) t += ' — آخر خطأ: ' + s.lastAutoError;
                localAutoLast.textContent = t;
            }
        } catch (e) { }
    }

    async function saveLocalBackupSettings(partial) {
        try {
            const { ipcRenderer } = require('electron');
            await ipcRenderer.invoke('local-disk-backup-save-settings', partial);
            await refreshLocalBackupUi();
        } catch (e) {
            alert('فشل حفظ إعداد النسخ المحلي');
        }
    }

    if (btnLocalBrowse) {
        btnLocalBrowse.addEventListener('click', async () => {
            try {
                const { ipcRenderer } = require('electron');
                const r = await ipcRenderer.invoke('local-disk-backup-pick-folder');
                if (r.canceled || !r.folderPath) return;
                await saveLocalBackupSettings({ folderPath: r.folderPath });
            } catch (e) {
                alert('خطأ: ' + (e && e.message));
            }
        });
    }

    if (btnLocalOpen) {
        btnLocalOpen.addEventListener('click', async () => {
            try {
                const { ipcRenderer } = require('electron');
                const s = await ipcRenderer.invoke('local-disk-backup-get-settings');
                const p = (s && s.folderPath) || '';
                if (!p) return;
                const res = await ipcRenderer.invoke('local-disk-backup-open-folder', p);
                if (!res.success && res.error) console.warn(res.error);
            } catch (e) { }
        });
    }

    if (btnLocalNow) {
        btnLocalNow.addEventListener('click', async () => {
            const orig = btnLocalNow.innerHTML;
            btnLocalNow.innerHTML = '<i class="ph-fill ph-spinner-gap ph-spin"></i> جاري النسخ...';
            btnLocalNow.style.pointerEvents = 'none';
            try {
                const { ipcRenderer } = require('electron');
                const s = await ipcRenderer.invoke('local-disk-backup-get-settings');
                const parentDir = (s && s.folderPath) || '';
                const res = await ipcRenderer.invoke('local-disk-backup-execute', {
                    parentDir: parentDir || undefined,
                    localStorageSnapshot: collectAllLocalStorage(),
                });
                if (res.canceled) {
                    /* لا شيء */
                } else if (res.success) {
                    await ModernDialog.alert('تم حفظ النسخة بنجاح في:\n' + (res.destDir || ''), 'اكتمل النسخ الاحتياطي');
                } else {
                    await ModernDialog.alert('فشل النسخ: ' + (res.error || 'غير معروف'), 'خطأ');
                }
            } catch (e) {
                await ModernDialog.alert('خطأ: ' + (e && e.message), 'خطأ');
            }
            btnLocalNow.innerHTML = orig;
            btnLocalNow.style.pointerEvents = 'auto';
        });
    }

    // زر استعادة نسخة احتياطية
    if (btnLocalRestore) {
        btnLocalRestore.addEventListener('click', () => {
            if (restoreSection.style.display === 'none') {
                restoreSection.style.display = 'block';
                btnLocalRestore.innerHTML = '<i class="ph-fill ph-x-circle"></i> إغلاق استعادة النسخة';
            } else {
                restoreSection.style.display = 'none';
                btnLocalRestore.innerHTML = '<i class="ph-fill ph-download-simple"></i> استعادة نسخة احتياطية';
            }
        });
    }

    // اختيار مجلد النسخة الاحتياطية
    if (btnRestoreBrowse) {
        btnRestoreBrowse.addEventListener('click', async () => {
            try {
                const { ipcRenderer } = require('electron');
                const r = await ipcRenderer.invoke('local-disk-backup-pick-folder');
                if (r.canceled || !r.folderPath) return;

                selectedRestoreFolder = r.folderPath;
                restorePathEl.textContent = r.folderPath;

                // فحص محتوى المجلد وعرض المعلومات
                const info = await ipcRenderer.invoke('restore-backup-get-info', r.folderPath);
                if (info.success) {
                    restoreInfo.style.display = 'block';
                    restoreInfoDate.textContent = info.date || '-';
                    restoreInfoOrders.textContent = info.ordersCount || '0';
                    restoreInfoProducts.textContent = info.productsCount || '0';
                } else {
                    restoreInfo.style.display = 'none';
                    alert('⚠️ هذا المجلد لا يحتوي على نسخة احتياطية صالحة!\n\nتأكد من اختيار مجلد MisterSmartPOS_backup_xxx أو نسخة احتياطية سابقة صالحة');
                }
            } catch (e) {
                alert('خطأ: ' + (e && e.message));
            }
        });
    }

    // إلغاء الاستعادة
    if (btnRestoreCancel) {
        btnRestoreCancel.addEventListener('click', () => {
            restoreSection.style.display = 'none';
            btnLocalRestore.innerHTML = '<i class="ph-fill ph-download-simple"></i> استعادة نسخة احتياطية';
            selectedRestoreFolder = null;
            restorePathEl.textContent = 'لم يتم اختيار مجلد بعد';
            restoreInfo.style.display = 'none';
        });
    }

    // تأكيد الاستعادة
    if (btnRestoreConfirm) {
        btnRestoreConfirm.addEventListener('click', async () => {
            if (!selectedRestoreFolder) {
                alert('⚠️ يرجى اختيار مجلد النسخة الاحتياطية أولاً!');
                return;
            }

            const confirmMsg = `⚠️ تأكيد استعادة النسخة الاحتياطية\n\n` +
                `سيتم استبدال قاعدة البيانات الحالية بالكامل!\n\n` +
                `📂 النسخة المختارة:\n${selectedRestoreFolder}\n\n` +
                `هل أنت متأكد من المتابعة؟`;

            if (!await ModernDialog.confirm(confirmMsg, 'تأكيد الاستعادة')) {
                return;
            }

            const origText = btnRestoreConfirm.innerHTML;
            btnRestoreConfirm.innerHTML = '<i class="ph-fill ph-spinner-gap ph-spin"></i> جاري الاستعادة...';
            btnRestoreConfirm.disabled = true;

            try {
                const { ipcRenderer } = require('electron');
                const res = await ipcRenderer.invoke('restore-backup-execute', {
                    backupFolder: selectedRestoreFolder,
                });

                if (res.success) {
                    await ModernDialog.alert('✅ تم استعادة النسخة الاحتياطية بنجاح!\n\nسيتم الآن إعادة تشغيل البرنامج لتطبيق البيانات الجديدة.', 'نجاح الاستعادة');
                    ipcRenderer.send('app-reload');
                } else {
                    await ModernDialog.alert('❌ فشلت عملية الاستعادة:\n' + (res.error || 'خطأ غير معروف'), 'فشل');
                }
            } catch (e) {
                await ModernDialog.alert('❌ خطأ أثناء الاستعادة:\n' + (e && e.message), 'خطأ');
            } finally {
                btnRestoreConfirm.innerHTML = origText;
                btnRestoreConfirm.disabled = false;
            }
        });
    }

    if (localAutoEn) {
        localAutoEn.addEventListener('change', async () => {
            const nowOn = localAutoEn.checked;
            const s = await (async () => {
                try {
                    const { ipcRenderer } = require('electron');
                    return await ipcRenderer.invoke('local-disk-backup-get-settings');
                } catch (e) {
                    return {};
                }
            })();
            if (nowOn && !(s && s.folderPath)) {
                localAutoEn.checked = false;
                alert('حدّد أولاً مجلداً هدفاً بزر «اختيار مجلد» (قرص آخر أو USB).');
                return;
            }
            await saveLocalBackupSettings({
                enabled: nowOn,
                resetSchedule: nowOn && !prevLocalAutoEnabled,
            });
            prevLocalAutoEnabled = nowOn;
        });
    }

    if (localAutoInt) {
        localAutoInt.addEventListener('change', async () => {
            const mins = parseInt(localAutoInt.value, 10) || 360;
            await saveLocalBackupSettings({ intervalMinutes: mins });
        });
    }

    try {
        const { ipcRenderer } = require('electron');
        ipcRenderer.on('local-disk-auto-backup', () => {
            refreshLocalBackupUi();
        });
    } catch (e) { }

    refreshLocalBackupUi();

    // --- WhatsApp Bot Logic ---
    const btnWaLink = document.getElementById('btn-wa-link');
    const waStatusText = document.getElementById('wa-status-text');
    const waQrContainer = document.getElementById('wa-qr-container');
    const inputWaAdmin = document.getElementById('set-wa-admin');
    const inputWaHubIp = document.getElementById('set-wa-hub-ip');
    const inputWaLoans = document.getElementById('set-wa-loans');
    const inputWaReports = document.getElementById('set-wa-reports');
    const inputWaSafe = document.getElementById('set-wa-safe');

    // Load WhatsApp Settings
    const waSettingsRaw = localStorage.getItem('wa_settings');
    if (waSettingsRaw) {
        const waOpts = JSON.parse(waSettingsRaw);
        // If admin exists in storage, always prefer it over the HTML default.
        if (waOpts.admin) inputWaAdmin.value = waOpts.admin;
        if (inputWaHubIp && waOpts.hubIp) inputWaHubIp.value = waOpts.hubIp;
        if (waOpts.loans !== undefined) inputWaLoans.checked = waOpts.loans;
        if (waOpts.reports !== undefined) inputWaReports.checked = waOpts.reports;
        const setExpenses = document.getElementById('set-wa-expenses');
        if (setExpenses && waOpts.expenses !== undefined) setExpenses.checked = waOpts.expenses;
        if (inputWaSafe && waOpts.safeTransfers !== undefined) inputWaSafe.checked = waOpts.safeTransfers;

        // Repair case: wa_settings exists but admin is empty, while the UI has a value (HTML default or user-filled).
        // Without this, the input may look filled but staff/accounting pages will still read an empty admin and skip sending.
        try {
            const uiAdmin = (inputWaAdmin?.value || '').trim();
            if (!waOpts.admin && uiAdmin) {
                waOpts.admin = uiAdmin;
                localStorage.setItem('wa_settings', JSON.stringify(waOpts));
                console.warn('[WA][Settings] wa_settings.admin was empty -> repaired from UI value.');
            }
        } catch (e) { }
    } else {
        // Bootstrap wa_settings from currently visible UI values (including default admin value)
        const waBootstrap = {
            admin: (inputWaAdmin?.value || '').trim(),
            hubIp: (inputWaHubIp?.value || '').trim(),
            loans: inputWaLoans ? inputWaLoans.checked : true,
            expenses: document.getElementById('set-wa-expenses') ? document.getElementById('set-wa-expenses').checked : true,
            reports: inputWaReports ? inputWaReports.checked : true,
            safeTransfers: inputWaSafe ? inputWaSafe.checked : true
        };
        localStorage.setItem('wa_settings', JSON.stringify(waBootstrap));
        console.warn('[WA][Settings] wa_settings was missing -> bootstrapped from current form values.');
    }

    try {
        const { ipcRenderer } = require('electron');
        // لا نستخدم require('qrcode') لأن preload.js يشغّل النوافذ في وضع sandbox ولا يسمح إلا بـ require('electron')
        const QRCodeLib = (typeof window !== 'undefined' && window.QRCode) || null;

        // ── تهيئة الوضع الافتراضي (النافذة المتخفية دائماً) ─────────────────────────────────
        localStorage.setItem('wa_mode', 'bot');

        const waBadge = document.getElementById('wa-connection-badge');
        const waDot = document.getElementById('wa-connection-dot');
        const waStatusTextBadge = document.getElementById('wa-connection-status-text');
        let waAuthCdTimer = null;

        function resetWaLinkButton() {
            if (!btnWaLink) return;
            btnWaLink.disabled = false;
            btnWaLink.style.background = '#25D366';
            btnWaLink.innerHTML = '<i class="ph-bold ph-app-window" id="btn-wa-link-icon"></i> <span id="btn-wa-link-text">فتح نافذة واتساب</span>';
        }

        let _waStatusMode = '';
        window.setWaStatus = function (status, remotePeer) {
            _waStatusMode = status;
            if (status === 'connected') {
                if (waAuthCdTimer) {
                    clearInterval(waAuthCdTimer);
                    waAuthCdTimer = null;
                }
                if (waBadge) {
                    waBadge.style.background = 'rgba(37,211,102,0.15)';
                    waBadge.style.color = '#10b981';
                }
                if (waDot) {
                    waDot.style.background = '#10b981';
                    waDot.style.boxShadow = '0 0 5px #10b981';
                }
                if (waStatusTextBadge) waStatusTextBadge.textContent = 'متصل نشط (هذا الجهاز)';
                if (waStatusText) {
                    waStatusText.innerText = 'الواتساب متصل على هذا الجهاز — ويرسل تلقائياً جميع إشعارات المطعم لكل الأجهزة المرتبطة';
                    waStatusText.style.color = '#10b981';
                }
                if (waQrContainer) waQrContainer.style.display = 'none';
                resetWaLinkButton();
                localStorage.setItem('wa_connected', 'true');
            } else if (status === 'remote_connected' && remotePeer) {
                if (waAuthCdTimer) {
                    clearInterval(waAuthCdTimer);
                    waAuthCdTimer = null;
                }
                const peerLabel = (remotePeer.hostname || remotePeer.ip || 'جهاز المطعم') + (remotePeer.ip ? ' · ' + remotePeer.ip : '');
                if (waBadge) {
                    waBadge.style.background = 'rgba(14,165,233,0.16)';
                    waBadge.style.color = '#38bdf8';
                }
                if (waDot) {
                    waDot.style.background = '#38bdf8';
                    waDot.style.boxShadow = '0 0 6px #38bdf8';
                }
                if (waStatusTextBadge) waStatusTextBadge.textContent = 'مربوط تلقائياً عبر الشبكة';
                if (waStatusText) {
                    waStatusText.innerText = `متصل تلقائياً عبر جهاز المطعم (${peerLabel}) — أي عملية من هذا الجهاز ستُرسل بواتساب تلقائياً دون الحاجة لربط واتساب هنا.`;
                    waStatusText.style.color = '#38bdf8';
                }
                if (waQrContainer) waQrContainer.style.display = 'none';
                resetWaLinkButton();
                localStorage.setItem('wa_connected', 'false');
            } else if (status === 'loading') {
                if (waBadge) {
                    waBadge.style.background = 'rgba(245,158,11,0.15)';
                    waBadge.style.color = '#f59e0b';
                }
                if (waDot) {
                    waDot.style.background = '#f59e0b';
                    waDot.style.boxShadow = '0 0 5px #f59e0b';
                }
                if (waStatusTextBadge) waStatusTextBadge.textContent = 'جاري الاتصال...';
                if (waStatusText) {
                    waStatusText.innerText = 'جاري التحقق من الاتصال...';
                    waStatusText.style.color = '#f59e0b';
                }
            } else {
                if (waAuthCdTimer) {
                    clearInterval(waAuthCdTimer);
                    waAuthCdTimer = null;
                }
                if (waBadge) {
                    waBadge.style.background = 'rgba(239,68,68,0.15)';
                    waBadge.style.color = '#ef4444';
                }
                if (waDot) {
                    waDot.style.background = '#ef4444';
                    waDot.style.boxShadow = '0 0 5px #ef4444';
                }
                if (waStatusTextBadge) waStatusTextBadge.textContent = 'غير متصل';
                if (waStatusText) {
                    waStatusText.innerText = 'غير متصل. اضغط «فتح نافذة واتساب» لمسح الرمز والربط.';
                    waStatusText.style.color = '#ef4444';
                }
                localStorage.setItem('wa_connected', 'false');
            }
        };

        // التحقق المبدئي من الاتصال عند تحميل الإعدادات
        setTimeout(() => {
            setWaStatus('loading');
            ipcRenderer.send('wa-check-status');
        }, 1000);

        // زر التفعيل الرئيسي (فتح نافذة واتساب)
        if (btnWaLink) {
            btnWaLink.disabled = false;
            btnWaLink.addEventListener('click', () => {
                ipcRenderer.send('wa-show-window');
                if (waStatusText) {
                    waStatusText.innerText = 'تم فتح نافذة واتساب — امسح الكود ثم أغلق النافذة (أو تصفح الواتساب)';
                    waStatusText.style.color = '#25D366';
                }
            });
        }

        // زر التحديث - يعيد الاتصال بدون مسح الجلسة
        const btnWaRefresh = document.getElementById('btn-wa-refresh');
        if (btnWaRefresh) {
            btnWaRefresh.addEventListener('click', () => {
                setWaStatus('loading');
                ipcRenderer.send('wa-refresh');
                setTimeout(() => ipcRenderer.send('wa-check-status'), 2000);
            });
        }

        // زر إلغاء الربط - يمسح الجلسة ويقطع الاتصال نهائياً
        const btnWaDisconnect = document.getElementById('btn-wa-disconnect');
        if (btnWaDisconnect) {
            btnWaDisconnect.addEventListener('click', () => {
                if (!confirm('هل أنت متأكد من إلغاء ربط واتساب؟\nسيتم مسح جلسة الاتصال وستحتاج لمسح QR من جديد.')) return;
                ipcRenderer.send('wa-disconnect');
                setWaStatus('disconnected');
                localStorage.removeItem('wa_connected');
                if (waQrContainer) {
                    waQrContainer.style.display = 'block';
                    waQrContainer.innerHTML = '<i class="ph ph-plugs" style="font-size:48px; color:var(--accent-red);"></i><br><small style="color:var(--accent-red); margin-top:8px; display:block;">تم إلغاء الربط</small>';
                }
                if (waStatusText) waStatusText.innerText = 'تم قطع الاتصال ومسح الجلسة';
            });
        }

        ipcRenderer.on('wa-qr', async (e, qrString) => {
            if (waStatusText) {
                waStatusText.innerText = 'يرجى مسح الكود باستخدام واتساب (الأجهزة المرتبطة > ربط جهاز)';
                waStatusText.style.color = 'var(--accent-orange)';
            }
            if (btnWaLink) btnWaLink.innerHTML = '<i class="ph ph-qr-code"></i> انتظار المسح...';
            if (waQrContainer) {
                waQrContainer.style.display = 'flex';
                waQrContainer.style.flexDirection = 'column';
                waQrContainer.style.alignItems = 'center';
                try {
                    if (typeof qrString === 'string' && qrString.startsWith('data:image/')) {
                        waQrContainer.innerHTML = `<img src="${qrString}" style="width:240px;height:240px;border-radius:12px;border:3px solid #10b981;box-shadow:0 0 20px rgba(16,185,129,0.4);background:#fff;display:block;"><br><small style="color:var(--text-muted);font-size:12px;margin-top:6px;display:block;">افتح واتساب &gt; الأجهزة المرتبطة &gt; ربط جهاز</small>`;
                    } else if (QRCodeLib && typeof QRCodeLib.toDataURL === 'function') {
                        const qrImageBase64 = await QRCodeLib.toDataURL(qrString, {
                            width: 250,
                            margin: 3,
                            color: { dark: '#000000', light: '#ffffff' }
                        });
                        waQrContainer.innerHTML = `<img src="${qrImageBase64}" style="width:240px;height:240px;border-radius:12px;border:3px solid #10b981;box-shadow:0 0 20px rgba(16,185,129,0.4);background:#fff;display:block;"><br><small style="color:var(--text-muted);font-size:12px;margin-top:6px;display:block;">افتح واتساب &gt; الأجهزة المرتبطة &gt; ربط جهاز</small>`;
                    } else {
                        waQrContainer.innerHTML = '<div style="padding:12px; border-radius:10px; background:rgba(37,211,102,0.08); border:1px solid rgba(37,211,102,0.3); color:#10b981; font-size:13px; font-weight:700;">اضغط زر «فتح نافذة واتساب» بالأسفل لمسح رمز QR مباشرة داخل نافذة واتساب.</div>';
                    }
                } catch (_) {
                    waQrContainer.innerHTML = '<div style="padding:12px; border-radius:10px; background:rgba(37,211,102,0.08); border:1px solid rgba(37,211,102,0.3); color:#10b981; font-size:13px; font-weight:700;">اضغط زر «فتح نافذة واتساب» بالأسفل لمسح رمز QR مباشرة.</div>';
                }
            }
        });

        ipcRenderer.on('wa-ready', () => {
            setWaStatus('connected');
        });

        ipcRenderer.on('wa-remote-ready', (_e, data) => {
            const peer = data && (data.peer || (Array.isArray(data.peers) ? data.peers[0] : null));
            if (peer) setWaStatus('remote_connected', peer);
        });

        ipcRenderer.on('lan-mesh-state-changed', (_e, snap) => {
            if (_waStatusMode === 'connected' || localStorage.getItem('wa_connected') === 'true') return;
            const waPeers = snap && Array.isArray(snap.waReadyPeers) ? snap.waReadyPeers : [];
            if (waPeers.length > 0) {
                setWaStatus('remote_connected', waPeers[0]);
            } else if (_waStatusMode === 'remote_connected') {
                setWaStatus('disconnected');
            }
        });

        ipcRenderer.on('wa-authenticated', () => {
            if (waStatusText) {
                waStatusText.innerText = 'تم مسح الكود ✓ — جاري تهيئة الجلسة...';
                waStatusText.style.color = '#10b981';
            }
            if (btnWaLink) {
                btnWaLink.innerHTML = '<i class="ph-fill ph-spinner-gap ph-spin"></i> جاري الاتصال...';
                btnWaLink.disabled = true;
            }

            let secondsLeft = 35;
            if (waQrContainer) {
                waQrContainer.style.display = 'block';
                waQrContainer.innerHTML = `
                <div style="text-align:center; padding:10px;">
                    <i class="ph-fill ph-check-circle" style="font-size:52px; color:#10b981;"></i>
                    <div style="margin-top:12px; font-size:15px; color:#10b981; font-weight:800;">تم مسح الكود بنجاح ✓</div>
                    <div style="margin-top:6px; font-size:13px; color:var(--text-muted);">جاري تهيئة الجلسة مع خوادم واتساب...</div>
                    <div style="margin:14px auto; width:190px; height:7px; background:rgba(255,255,255,0.08); border-radius:4px; overflow:hidden;">
                        <div id="wa-cd-fill" style="height:100%; width:100%; background:linear-gradient(90deg,#10b981,#34d399); border-radius:4px; transition:width 1s linear;"></div>
                    </div>
                    <div id="wa-cd-text" style="font-size:13px; color:var(--text-muted);">
                        يُتوقع الاتصال خلال <strong style="color:#10b981; font-size:18px;">${secondsLeft}</strong> ثانية
                    </div>
                </div>`;
            }

            const fillEl = document.getElementById('wa-cd-fill');
            const txtEl = document.getElementById('wa-cd-text');
            if (waAuthCdTimer) clearInterval(waAuthCdTimer);
            waAuthCdTimer = setInterval(() => {
                secondsLeft--;
                if (fillEl) fillEl.style.width = Math.max((secondsLeft / 35) * 100, 0) + '%';
                if (txtEl) {
                    if (secondsLeft > 0) {
                        txtEl.innerHTML = `يُتوقع الاتصال خلال <strong style="color:#10b981; font-size:18px;">${secondsLeft}</strong> ثانية`;
                    } else {
                        txtEl.innerHTML = '<strong style="color:#10b981;">جاري التأكيد النهائي...</strong>';
                    }
                }
                if (secondsLeft <= 0) {
                    clearInterval(waAuthCdTimer);
                    waAuthCdTimer = null;
                }
            }, 1000);
        });

        ipcRenderer.on('wa-disconnected', (e, msg) => {
            if (!msg || msg === 'not_started' || msg === 'manual_disconnect') {
                setWaStatus('disconnected');
                resetWaLinkButton();
                return;
            }
            setWaStatus('disconnected');
            if (waStatusText) {
                waStatusText.innerText = 'انقطع الاتصال: ' + msg;
                waStatusText.style.color = 'var(--accent-red)';
            }
            if (btnWaLink) {
                btnWaLink.innerHTML = '<i class="ph-bold ph-link"></i> إعادة محاولة الاتصال';
                btnWaLink.disabled = false;
                btnWaLink.style.background = '';
            }
            if (waQrContainer) {
                waQrContainer.style.display = 'block';
                waQrContainer.innerHTML = '<i class="ph ph-warning-circle" style="font-size:48px; color:var(--accent-red);"></i><br><small style="color:var(--accent-red);">انقطع الاتصال</small>';
            }
        });

    } catch (e) {
        // If not running in Electron
        if (waStatusText) waStatusText.innerText = 'تقنية الواتساب تتطلب تشغيل النظام عبر التطبيق الفعلي (.exe)';
        if (waQrContainer) {
            waQrContainer.style.display = 'block';
            waQrContainer.innerHTML = '<i class="ph ph-desktop" style="font-size:48px; color:var(--text-muted);"></i>';
        }
        if (btnWaLink) btnWaLink.disabled = true;
    }

    // Capture save to storage
    form.addEventListener('submit', () => {
        const waData = {
            admin: (inputWaAdmin?.value || '').trim(),
            hubIp: inputWaHubIp ? inputWaHubIp.value.trim() : '',
            loans: inputWaLoans.checked,
            expenses: document.getElementById('set-wa-expenses') ? document.getElementById('set-wa-expenses').checked : true,
            reports: inputWaReports.checked,
            safeTransfers: inputWaSafe ? inputWaSafe.checked : true
        };
        localStorage.setItem('wa_settings', JSON.stringify(waData));
    });

    // Live-refresh shared restaurant_settings & wa_settings when updated from another device (without interrupting typing)
    function applySyncedSettingsToForm(ev) {
        if (form && document.activeElement && form.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
            return;
        }
        const keys = (ev && ev.detail && Array.isArray(ev.detail.keys)) ? ev.detail.keys : null;
        if (!keys || keys.includes('restaurant_settings')) {
            try {
                const raw = localStorage.getItem('restaurant_settings');
                if (raw) {
                    const d = JSON.parse(raw);
                    if (inputName && d.name !== undefined) inputName.value = d.name;
                    if (inputBranch && d.branch !== undefined) inputBranch.value = d.branch;
                    if (inputTax && d.tax !== undefined) {
                        inputTax.value = (d.tax === '300123456780003' || d.tax === '310000000000003') ? '' : d.tax;
                    }
                    if (inputTaxRate && d.taxRate !== undefined) {
                        inputTaxRate.value = (d.taxRate !== null && String(d.taxRate).trim() !== '' && Number(d.taxRate) > 0) ? d.taxRate : '';
                        updateTaxRateLiveStatus();
                    }
                    if (inputPhone && d.phone !== undefined) inputPhone.value = d.phone;
                    if (inputWhatsapp && d.whatsapp !== undefined) inputWhatsapp.value = d.whatsapp;
                    if (inputFooter && d.footer !== undefined) inputFooter.value = d.footer;
                    if (d.logo && previewLogo) {
                        base64Logo = d.logo;
                        previewLogo.src = base64Logo;
                        previewLogo.style.display = 'block';
                    }
                    if (selCurrencyPreset && d.currencyPreset) selCurrencyPreset.value = d.currencyPreset;
                    if (inputCurrencySymbol && d.currencySymbol !== undefined) inputCurrencySymbol.value = d.currencySymbol;
                    if (inputCurrencyLabel && d.currencyLabel !== undefined) inputCurrencyLabel.value = d.currencyLabel;
                    if (chkAutoDropShift) chkAutoDropShift.checked = d.autoDropOnShiftClose === true;
                    if (chkAutoDropDay) chkAutoDropDay.checked = d.autoDropOnDayClose === true;
                    if (chkAutoDropKeepEnabled) chkAutoDropKeepEnabled.checked = d.autoDropKeepFloatEnabled === true;
                    if (inputAutoDropKeepAmount && d.autoDropKeepFloat != null) inputAutoDropKeepAmount.value = d.autoDropKeepFloat || '';
                    toggleCurrencyCustom();
                    toggleAutoDropKeepWrap();
                }
            } catch (_) { }
        }
        if (!keys || keys.includes('wa_settings')) {
            try {
                const waRaw = localStorage.getItem('wa_settings');
                if (waRaw) {
                    const w = JSON.parse(waRaw);
                    if (inputWaAdmin && w.admin !== undefined) inputWaAdmin.value = w.admin;
                    if (inputWaHubIp && w.hubIp !== undefined) inputWaHubIp.value = w.hubIp;
                    if (inputWaLoans && w.loans !== undefined) inputWaLoans.checked = w.loans;
                    if (inputWaReports && w.reports !== undefined) inputWaReports.checked = w.reports;
                    const setExpenses = document.getElementById('set-wa-expenses');
                    if (setExpenses && w.expenses !== undefined) setExpenses.checked = w.expenses;
                    if (inputWaSafe && w.safeTransfers !== undefined) inputWaSafe.checked = w.safeTransfers;
                }
            } catch (_) { }
        }
        if (!keys || keys.includes('print_settings')) {
            if (typeof window._reloadPrintStudioFromStorage === 'function') {
                window._reloadPrintStudioFromStorage();
            }
        }
    }
    window.addEventListener('mc-settings-updated', applySyncedSettingsToForm);
    window.addEventListener('storage', applySyncedSettingsToForm);

    async function verifyOwnerActionPassword(rawPwd) {
        const pwd = String(rawPwd || '').trim();
        if (!pwd) return false;
        try {
            const { ipcRenderer } = require('electron');
            const res = await ipcRenderer.invoke('auth-verify-owner-password', { password: pwd });
            if (res && res.hasOwnerAccount) return Boolean(res.ok);
        } catch (_) { }
        const legacy = (localStorage.getItem('admin_pwd') || '').trim();
        return Boolean(legacy && pwd === legacy);
    }

    // --- تصفير النظام بالكامل (يظهر للمدير العام فقط) ---
    (function initFactoryReset() {
        const EMPTY_DB = {
            orders: [], products: [], categories: [], inventory: [],
            purchases: [], suppliers: [], inventoryTx: [], returns: [],
            expenses: [], bankTransfers: [], hrExpenses: [], otherIncome: [],
            employees: [], attendance: [], penaltyRules: [],
            chartOfAccounts: [], journalEntries: [],
            systemNotifications: [], inventoryAlertState: {}
        };

        let cUser = {};
        try {
            cUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
        } catch (e) { /* ignore */ }

        const wrap = document.getElementById('settings-factory-reset-wrap');
        const isPrivilegedManager = cUser.role === 'المدير العام' || cUser.role === 'مدير نظام';
        if (wrap && isPrivilegedManager) {
            wrap.style.display = '';
        }

        const mConfirm = document.getElementById('modal-factory-confirm');
        const mPwd = document.getElementById('modal-factory-password');
        const inpPwd = document.getElementById('factory-pwd-input');
        const btnOpen = document.getElementById('btn-factory-reset-open');
        if (!btnOpen || !mConfirm || !mPwd || !inpPwd) return;

        function openModal(el) {
            el.setAttribute('aria-hidden', 'false');
            window.openModalLayer(el);
        }
        function closeModal(el) {
            window.closeModalLayer(el);
            el.setAttribute('aria-hidden', 'true');
        }

        btnOpen.addEventListener('click', () => openModal(mConfirm));

        const btnNo = document.getElementById('btn-factory-confirm-no');
        const btnYes = document.getElementById('btn-factory-confirm-yes');
        const btnPwdCancel = document.getElementById('btn-factory-pwd-cancel');
        const btnPwdSubmit = document.getElementById('btn-factory-pwd-submit');
        if (btnNo) btnNo.addEventListener('click', () => closeModal(mConfirm));
        if (btnYes) {
            btnYes.addEventListener('click', () => {
                closeModal(mConfirm);
                inpPwd.value = '';
                openModal(mPwd);
                setTimeout(() => inpPwd.focus(), 80);
            });
        }
        if (btnPwdCancel) {
            btnPwdCancel.addEventListener('click', () => {
                closeModal(mPwd);
                inpPwd.value = '';
            });
        }
        if (btnPwdSubmit) {
            btnPwdSubmit.addEventListener('click', async () => {
                const pwd = inpPwd.value.trim();
                const pwdValid = await verifyOwnerActionPassword(pwd);
                if (!pwdValid) {
                    alert('كلمة السر غير صحيحة. أدخل نفس كلمة سر حساب المدير العام المستخدمة في شاشة تسجيل الدخول.');
                    return;
                }
                if (typeof window.dbWrite !== 'function') {
                    alert('تعذر الاتصال بقاعدة البيانات. شغّل التطبيق من البرنامج الرسمي (Electron).');
                    return;
                }
                const proceedFactoryBackup = confirm(
                    '⚠️ تنبيه مهم قبل تصفير النظام بالكامل:\n\n' +
                    'يُرجى التأكد من أخذ نسخة احتياطية (Backup) لقاعدة البيانات من تبويب «التخزين والنسخ» قبل المتابعة، لأن البيانات المحذوفة لا يمكن التراجع عنها.\n\n' +
                    'هل احتفظت بنسخة احتياطية وتريد المتابعة بالتصفير الآن؟'
                );
                if (!proceedFactoryBackup) return;
                const prevHtml = btnPwdSubmit.innerHTML;
                btnPwdSubmit.disabled = true;
                btnPwdSubmit.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> جاري التصفير...';
                try {
                    const scopeEl = document.querySelector('input[name="factory-reset-scope"]:checked');
                    const scope = scopeEl && scopeEl.value === 'lan' ? 'lan' : 'local';
                    const writeOpts = { broadcast: false, replaceAll: true };

                    // الاحتفاظ بحساب المدير/المالك الحالي داخل قاعدة البيانات حتى لا يُقفل الدخول بعد التصفير
                    const resetDb = JSON.parse(JSON.stringify(EMPTY_DB));
                    try {
                        const existingSlice = typeof window.dbReadSlice === 'function'
                            ? await window.dbReadSlice(['employees'])
                            : (typeof window.dbRead === 'function' ? await window.dbRead() : null);
                        const existingEmps = Array.isArray(existingSlice && existingSlice.employees) ? existingSlice.employees : [];
                        const activeUsername = String(cUser.username || '').trim().toLowerCase();
                        const activeName = String(cUser.name || '').trim().toLowerCase();
                        const activeId = cUser.id != null ? String(cUser.id) : '';
                        const preservedAdmin = existingEmps.find((emp) => {
                            if (!emp) return false;
                            if (activeId && emp.id != null && String(emp.id) === activeId) return true;
                            if (activeUsername && String(emp.username || '').trim().toLowerCase() === activeUsername) return true;
                            if (activeName && String(emp.name || '').trim().toLowerCase() === activeName) return true;
                            return false;
                        });
                        if (preservedAdmin) {
                            resetDb.employees = [preservedAdmin];
                        }
                    } catch (_) { }

                    const ok = await window.dbWrite(resetDb, writeOpts);
                    if (!ok) {
                        alert('فشل حفظ قاعدة البيانات. لم يُمس التخزين المحلي.');
                        return;
                    }
                    if (scope === 'lan') {
                        try {
                            const { ipcRenderer } = require('electron');
                            ipcRenderer.send('broadcast-lan-factory-reset');
                        } catch (ipcErr) {
                            alert('تعذر إخطار الأجهزة الأخرى. شغّل التطبيق من Electron، أو اختر «هذا الجهاز فقط». تم حفظ القاعدة الفارغة على هذا الجهاز فقط.');
                        }
                    }
                    // الاحتفاظ بهوية المطعم والصلاحيات والمظهر، وحذف المفاتيح القديمة (admin_username / admin_fullname / admin_pwd) نهائياً
                    const keptRestaurantSettings = localStorage.getItem('restaurant_settings');
                    const keptSystemRoles = localStorage.getItem('system_roles');
                    const keptTheme = localStorage.getItem('sys_theme');
                    window._networkSyncing = true;
                    try {
                        localStorage.clear();
                        if (keptRestaurantSettings) localStorage.setItem('restaurant_settings', keptRestaurantSettings);
                        if (keptSystemRoles) localStorage.setItem('system_roles', keptSystemRoles);
                        if (keptTheme) localStorage.setItem('sys_theme', keptTheme);
                    } finally {
                        window._networkSyncing = false;
                    }
                    closeModal(mPwd);
                    window.location.href = 'login.html';
                } catch (err) {
                    console.error(err);
                    alert('حدث خطأ أثناء التصفير: ' + (err && err.message ? err.message : String(err)));
                } finally {
                    btnPwdSubmit.disabled = false;
                    btnPwdSubmit.innerHTML = prevHtml;
                }
            });
        }

        mConfirm.addEventListener('click', (e) => {
            if (e.target === mConfirm) closeModal(mConfirm);
        });
        mPwd.addEventListener('click', (e) => {
            if (e.target === mPwd) closeModal(mPwd);
        });
        inpPwd.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') btnPwdSubmit.click();
        });
    })();

    // --- تصفير العمليات الحسابية فقط (يبقي المنتجات والأصناف والإعدادات) ---
    (function initOpsReset() {
        const btnOpen = document.getElementById('btn-ops-reset-open');
        const mConfirm = document.getElementById('modal-ops-reset-confirm');
        const mPwd = document.getElementById('modal-ops-reset-password');
        const inpPwd = document.getElementById('ops-pwd-input');
        const btnNo = document.getElementById('btn-ops-confirm-no');
        const btnYes = document.getElementById('btn-ops-confirm-yes');
        const btnCancel = document.getElementById('btn-ops-pwd-cancel');
        const btnSubmit = document.getElementById('btn-ops-pwd-submit');
        if (!btnOpen || !mConfirm || !mPwd || !inpPwd) return;

        function openM(el) { el.setAttribute('aria-hidden', 'false'); window.openModalLayer(el); }
        function closeM(el) { window.closeModalLayer(el); el.setAttribute('aria-hidden', 'true'); }

        btnOpen.addEventListener('click', () => openM(mConfirm));
        if (btnNo) btnNo.addEventListener('click', () => closeM(mConfirm));
        if (btnYes) btnYes.addEventListener('click', () => { closeM(mConfirm); inpPwd.value = ''; openM(mPwd); setTimeout(() => inpPwd.focus(), 80); });
        if (btnCancel) btnCancel.addEventListener('click', () => { closeM(mPwd); inpPwd.value = ''; });

        mConfirm.addEventListener('click', (e) => { if (e.target === mConfirm) closeM(mConfirm); });
        mPwd.addEventListener('click', (e) => { if (e.target === mPwd) closeM(mPwd); });
        inpPwd.addEventListener('keydown', (e) => { if (e.key === 'Enter') btnSubmit.click(); });

        if (btnSubmit) {
            btnSubmit.addEventListener('click', async () => {
                const pwd = inpPwd.value.trim();
                const pwdValid = await verifyOwnerActionPassword(pwd);
                if (!pwdValid) {
                    alert('كلمة السر غير صحيحة.');
                    return;
                }
                if (typeof window.dbRead !== 'function' || typeof window.dbWrite !== 'function') {
                    alert('تعذر الاتصال بقاعدة البيانات. شغّل التطبيق من البرنامج الرسمي (Electron).');
                    return;
                }
                const proceedOpsBackup = confirm(
                    '⚠️ تنبيه مهم قبل تصفير العمليات الحسابية:\n\n' +
                    'يُرجى التأكد من أخذ نسخة احتياطية (Backup) لقاعدة البيانات من تبويب «التخزين والنسخ» قبل المتابعة، لأن الفواتير والمبيعات والمصروفات والأرصدة التي سيتم تصفيرها لا يمكن التراجع عنها.\n\n' +
                    'هل احتفظت بنسخة احتياطية وتريد المتابعة بالتصفير الآن؟'
                );
                if (!proceedOpsBackup) return;
                const prevHtml = btnSubmit.innerHTML;
                btnSubmit.disabled = true;
                btnSubmit.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> جاري التصفير...';
                try {
                    // اقرأ قاعدة البيانات الحالية
                    const currentDb = await window.dbRead();

                    // تصفير أرصدة الصناديق والكاش في شجرة الحسابات وتصفير سلف الموظفين
                    const resetAccounts = (currentDb.chartOfAccounts || []).map((acc) =>
                        acc && typeof acc === 'object' ? { ...acc, balance: 0 } : acc
                    );
                    const resetEmployees = (currentDb.employees || []).map((emp) =>
                        emp && typeof emp === 'object' ? { ...emp, loans: 0 } : emp
                    );

                    // احتفظ بالبيانات الثابتة (المنتجات، الأصناف، المخزون، الموردين، الموظفين، إلخ)
                    const preserved = {
                        products: currentDb.products || [],
                        categories: currentDb.categories || [],
                        inventory: currentDb.inventory || [],
                        suppliers: currentDb.suppliers || [],
                        employees: resetEmployees,
                        penaltyRules: currentDb.penaltyRules || [],
                        chartOfAccounts: resetAccounts,
                        customers: currentDb.customers || [],
                        inventoryAlertState: currentDb.inventoryAlertState || {},
                    };

                    // قاعدة بيانات جديدة: احتفظ بالثوابت وصفّر جميع العمليات والأرصدة وإقفالات الأيام
                    const newDb = {
                        ...preserved,
                        orders: [],
                        day_closures: [],
                        day_closure_details: {},
                        kitchenTx: [],
                        purchases: [],
                        returns: [],
                        expenses: [],
                        bankTransfers: [],
                        hrExpenses: [],
                        otherIncome: [],
                        inventoryTx: [],
                        journalEntries: [],
                        attendance: [],
                        systemNotifications: [],
                    };

                    const ok = await window.dbWrite(newDb, { broadcast: false, replaceAll: true });
                    if (!ok) {
                        alert('فشل حفظ قاعدة البيانات. لم تُمس البيانات.');
                        return;
                    }

                    // مسح المفاتيح الحسابية ومفاتيح رصيد الدرج والورديات من localStorage دون المساس بالإعدادات
                    const keysToRemove = [
                        'current_shift', 'shift_history', 'daily_summary',
                        'cashier_session', 'open_orders', 'pending_orders',
                        'last_sale_no', 'last_purchase_no', 'last_expense_no',
                        'last_return_no', 'last_order_no',
                        'shift_cash_float', 'last_day_close_drawer', 'last_day_close_at',
                        'last_z_report_time', 'z_report_timestamps',
                        'day_history', '_dashboard_kpi_snap',
                    ];
                    keysToRemove.forEach(k => { try { localStorage.removeItem(k); } catch (e) { } });

                    closeM(mPwd);
                    alert('✅ تم تصفير جميع العمليات الحسابية بنجاح!\n\nالأصناف والمنتجات والإعدادات ظلت كما هي.\nسيتم إعادة تحميل الصفحة الآن.');
                    location.reload();
                } catch (err) {
                    console.error(err);
                    alert('حدث خطأ أثناء التصفير: ' + (err && err.message ? err.message : String(err)));
                } finally {
                    btnSubmit.disabled = false;
                    btnSubmit.innerHTML = prevHtml;
                }
            });
        }
    })();

    // --- Settings Tab Switching ---
    const tabs = document.querySelectorAll('.settings-tab');
    const pages = document.querySelectorAll('.settings-page');
    const tabTitle = document.getElementById('current-tab-title');

    if (tabs.length > 0) {
        tabs.forEach(tab => {
            tab.addEventListener('click', (e) => {
                e.preventDefault();
                const targetId = tab.getAttribute('data-target');
                if (!targetId) return;

                // Update Active Tab
                tabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');

                // Update Active Page
                pages.forEach(p => {
                    p.classList.remove('active');
                });

                const targetPage = document.getElementById(targetId);
                if (targetPage) {
                    targetPage.classList.add('active');
                }

                // Update Title in Header
                if (tabTitle) {
                    tabTitle.textContent = tab.querySelector('span').textContent;
                }

                // Hide Action Buttons if on Support or License Page
                const actionBar = document.querySelector('.settings-actions-bar');
                if (actionBar) {
                    actionBar.style.display = (targetId === 'page-support' || targetId === 'page-license') ? 'none' : 'flex';
                }

                // If support page, update WhatsApp link with restaurant name
                if (targetId === 'page-support') {
                    const waSupportLink = document.getElementById('wa-support-link');
                    if (waSupportLink) {
                        let restaurantName = 'غير محدد';
                        try {
                            const saved = localStorage.getItem('restaurant_settings');
                            if (saved) {
                                const d = JSON.parse(saved);
                                restaurantName = d.name || 'غير محدد';
                            }
                        } catch (e) { }

                        const message = `السلام عليكم، أحتاج دعم فني لنظام مستر سمارت.\nاسم المطعم: ${restaurantName}`;
                        const encodedMessage = encodeURIComponent(message);

                        // Use direct web.whatsapp.com URL so the native window handles it smoothly without wa.me redirects
                        const waWebUrl = `https://web.whatsapp.com/send?phone=967780898998&text=${encodedMessage}`;
                        waSupportLink.href = `https://wa.me/967780898998?text=${encodedMessage}`;

                        // Add click event for "Direct" experience in the internal window
                        waSupportLink.onclick = (e) => {
                            e.preventDefault();

                            try {
                                const { ipcRenderer } = require('electron');
                                // Just show the window and let the URL pre-fill the text.
                                // Do NOT use wa-send-message here, as its automation will auto-hide the window when done.
                                ipcRenderer.send('wa-show-window', waWebUrl);
                            } catch (err) {
                                window.open(waSupportLink.href, '_blank');
                            }
                        };
                    }

                    // Explicitly handle Email support link to open Gmail in browser
                    const emailSupportLink = document.getElementById('email-support-link');
                    if (emailSupportLink) {
                        emailSupportLink.onclick = (e) => {
                            e.preventDefault();

                            // Use Gmail web composer URL instead of mailto to force opening in browser
                            const gmailUrl = 'https://mail.google.com/mail/?view=cm&fs=1&to=info@basmasoft.com';

                            try {
                                const { shell } = require('electron');
                                shell.openExternal(gmailUrl);
                            } catch (err) {
                                window.open(gmailUrl, '_blank');
                            }
                        };
                    }
                }
            });

        });

        // دعم فتح تبويب محدد مباشرة عبر رابط الصفحة مثل: settings.html?tab=page-backup
        try {
            const urlParams = new URLSearchParams(window.location.search);
            const requestedTab = urlParams.get('tab');
            if (requestedTab) {
                const targetTabBtn = document.querySelector(`.settings-tab[data-target="${requestedTab}"]`);
                if (targetTabBtn) {
                    targetTabBtn.click();
                }
            }
        } catch (_) { }
    }

    // --- بطاقة المساعدة في جلب ونسخ قاعدة البيانات من النظام السابق (الإغلاق + زر واتساب) ---
    const backupMigrationHelpCard = document.getElementById('backup-migration-help-card');
    const btnCloseBackupHelp = document.getElementById('btn-close-backup-help');
    if (backupMigrationHelpCard) {
        try {
            if (localStorage.getItem('hide_backup_migration_help') === '1') {
                backupMigrationHelpCard.style.display = 'none';
            }
        } catch (_) { }

        if (btnCloseBackupHelp) {
            btnCloseBackupHelp.addEventListener('click', () => {
                try {
                    localStorage.setItem('hide_backup_migration_help', '1');
                } catch (_) { }
                backupMigrationHelpCard.style.display = 'none';
            });
        }
    }

    const btnBackupWaSupport = document.getElementById('btn-backup-wa-support');
    if (btnBackupWaSupport) {
        btnBackupWaSupport.addEventListener('click', () => {
            let restaurantName = '';
            try {
                const savedSettings = localStorage.getItem('restaurant_settings');
                if (savedSettings) {
                    const parsed = JSON.parse(savedSettings);
                    restaurantName = (parsed.name || '').trim();
                }
            } catch (_) { }

            const baseMsg = 'السلام عليكم فريق خدمة العملاء، أرغب في المساعدة لجلب ونسخ قاعدة بيانات مطعمي من النظام السابق إلى نظامكم.';
            const fullMsg = restaurantName ? `${baseMsg}\nاسم المطعم: ${restaurantName}` : baseMsg;
            const waUrl = `https://wa.me/967785737088?text=${encodeURIComponent(fullMsg)}`;

            try {
                const { shell } = require('electron');
                shell.openExternal(waUrl);
            } catch (_) {
                window.open(waUrl, '_blank');
            }
        });
    }

    // --- تصدير واستيراد المنتجات والمنيو (الفئات + المنتجات + الصور + الأسعار) ---
    (function initProductsExportImport() {
        const btnExport = document.getElementById('btn-export-products');
        const btnImport = document.getElementById('btn-import-products');
        const fileInput = document.getElementById('input-import-products-file');
        const statusEl = document.getElementById('products-transfer-status');
        if (!btnExport || !btnImport || !fileInput) return;

        function setStatus(msg, isError) {
            if (!statusEl) return;
            statusEl.style.display = 'block';
            statusEl.textContent = msg;
            statusEl.style.background = isError ? 'rgba(239, 68, 68, 0.12)' : 'rgba(16, 185, 129, 0.12)';
            statusEl.style.border = isError ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid rgba(16, 185, 129, 0.35)';
            statusEl.style.color = isError ? '#f87171' : '#34d399';
        }

        function mergeById(existingList, incomingList, prefix) {
            const result = Array.isArray(existingList) ? existingList.slice() : [];
            const indexById = new Map();
            result.forEach((item, idx) => {
                if (item && item.id) indexById.set(String(item.id), idx);
            });
            incomingList.forEach((rawItem, idx) => {
                if (!rawItem || typeof rawItem !== 'object') return;
                const item = Object.assign({}, rawItem);
                if (!item.id) item.id = `${prefix}_${Date.now()}_${idx}`;
                const key = String(item.id);
                if (indexById.has(key)) {
                    result[indexById.get(key)] = item;
                } else {
                    indexById.set(key, result.length);
                    result.push(item);
                }
            });
            return result;
        }

        btnExport.addEventListener('click', async () => {
            const prevHtml = btnExport.innerHTML;
            btnExport.disabled = true;
            btnExport.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> جاري التصدير...';
            try {
                let products = [];
                let categories = [];

                try {
                    const { ipcRenderer } = require('electron');
                    const dbProds = await ipcRenderer.invoke('db-get-products');
                    const dbCats = await ipcRenderer.invoke('db-get-categories');
                    if (Array.isArray(dbProds)) products = dbProds;
                    if (Array.isArray(dbCats)) categories = dbCats;
                } catch (_) {
                    if (typeof window.dbRead === 'function') {
                        const fullDb = await window.dbRead();
                        if (fullDb && Array.isArray(fullDb.products)) products = fullDb.products;
                        if (fullDb && Array.isArray(fullDb.categories)) categories = fullDb.categories;
                    }
                }

                if (products.length === 0) {
                    try {
                        const lsProds = JSON.parse(localStorage.getItem('pos_products') || '[]');
                        if (Array.isArray(lsProds)) products = lsProds;
                    } catch (_) { }
                }
                if (categories.length === 0) {
                    try {
                        const lsCats = JSON.parse(localStorage.getItem('pos_categories') || '[]');
                        if (Array.isArray(lsCats)) categories = lsCats;
                    } catch (_) { }
                }

                if (products.length === 0 && categories.length === 0) {
                    setStatus('لا توجد منتجات أو فئات لتصديرها حالياً.', true);
                    return;
                }

                const payload = {
                    format: 'mister-smart-products-export',
                    version: 1,
                    exportedAt: new Date().toISOString(),
                    categoriesCount: categories.length,
                    productsCount: products.length,
                    categories: categories,
                    products: products
                };

                const jsonStr = JSON.stringify(payload, null, 2);
                const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const dateTag = new Date().toISOString().slice(0, 10);
                const a = document.createElement('a');
                a.href = url;
                a.download = `mister-smart-menu-${dateTag}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 1000);

                setStatus(`✅ تم تصدير ${products.length} منتج و ${categories.length} فئة بنجاح (مع الصور والأسعار).`, false);
            } catch (err) {
                console.error('Export products failed:', err);
                setStatus('حدث خطأ أثناء التصدير: ' + (err && err.message ? err.message : String(err)), true);
            } finally {
                btnExport.disabled = false;
                btnExport.innerHTML = prevHtml;
            }
        });

        btnImport.addEventListener('click', () => {
            fileInput.value = '';
            fileInput.click();
        });

        fileInput.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;

            const prevHtml = btnImport.innerHTML;
            btnImport.disabled = true;
            btnImport.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> جاري الاستيراد...';

            const reader = new FileReader();
            reader.onload = async (ev) => {
                try {
                    const parsed = JSON.parse(String(ev.target.result || ''));
                    if (!parsed || typeof parsed !== 'object') {
                        throw new Error('صيغة الملف غير صالحة.');
                    }

                    const incomingProducts = Array.isArray(parsed.products) ? parsed.products : [];
                    const incomingCategories = Array.isArray(parsed.categories) ? parsed.categories : [];

                    if (incomingProducts.length === 0 && incomingCategories.length === 0) {
                        setStatus('الملف لا يحتوي على أي منتجات أو فئات صالحة للاستيراد.', true);
                        return;
                    }

                    const confirmed = confirm(
                        `تم العثور في الملف على:\n` +
                        `• ${incomingCategories.length} فئة\n` +
                        `• ${incomingProducts.length} منتج (مع صورها وأسعارها)\n\n` +
                        `هل تريد استيرادها إلى هذا المطعم الآن؟`
                    );
                    if (!confirmed) {
                        setStatus('تم إلغاء عملية الاستيراد.', false);
                        return;
                    }

                    let savedOk = false;
                    let finalCategories = incomingCategories;
                    let finalProducts = incomingProducts;

                    if (typeof window.dbRead === 'function' && typeof window.dbWrite === 'function') {
                        const currentDb = (await window.dbRead()) || {};
                        finalCategories = mergeById(currentDb.categories, incomingCategories, 'CAT');
                        finalProducts = mergeById(currentDb.products, incomingProducts, 'ITM');
                        const updatedDb = Object.assign({}, currentDb, {
                            categories: finalCategories,
                            products: finalProducts
                        });
                        const ok = await window.dbWrite(updatedDb);
                        if (!ok) throw new Error('فشل حفظ البيانات في قاعدة البيانات المحلية.');
                        savedOk = true;
                    } else {
                        const { ipcRenderer } = require('electron');
                        for (const cat of incomingCategories) {
                            await ipcRenderer.invoke('db-save-category', cat);
                        }
                        for (const prod of incomingProducts) {
                            await ipcRenderer.invoke('db-save-product', prod);
                        }
                        savedOk = true;
                    }

                    if (savedOk) {
                        try {
                            localStorage.setItem('pos_categories', JSON.stringify(finalCategories));
                            localStorage.setItem('pos_products', JSON.stringify(finalProducts));
                        } catch (_) { }

                        const msg = `✅ تم استيراد ${incomingProducts.length} منتج و ${incomingCategories.length} فئة بنجاح!`;
                        setStatus(msg, false);
                        alert(msg + '\nيمكنك الآن فتح شاشة المنيو أو الكاشير لمشاهدة المنتجات.');
                    }
                } catch (err) {
                    console.error('Import products failed:', err);
                    setStatus('فشل استيراد الملف: ' + (err && err.message ? err.message : String(err)), true);
                } finally {
                    btnImport.disabled = false;
                    btnImport.innerHTML = prevHtml;
                    fileInput.value = '';
                }
            };
            reader.onerror = () => {
                setStatus('تعذر قراءة الملف المحدد.', true);
                btnImport.disabled = false;
                btnImport.innerHTML = prevHtml;
                fileInput.value = '';
            };
            reader.readAsText(file, 'UTF-8');
        });
    })();

    // =========================================================================
    // تخصيص طباعة الفواتير والتقارير (2027 Print Studio Controller)
    // =========================================================================
    (function initPrintCustomizationStudio() {
        const PE = window.MisterSmartPrint;
        const pageEl = document.getElementById('page-printing');
        if (!PE || !pageEl) return;

        let installedPrinters = [];
        let menuCategories = [];
        let workingSettings = PE.getPrintSettings();
        let workingPrinters = PE.getDevicePrinters();
        let activePreviewTab = 'customer';
        let activeReportGroup = 'all';
        let reportSearchQuery = '';

        // Cache DOM controls — Invoices
        const elCustAutoPrint = document.getElementById('pc-cust-autoprint');
        const elCustPrinter = document.getElementById('pc-cust-printer');
        const elCustPaper = document.getElementById('pc-cust-paper');
        const elCustMode = document.getElementById('pc-cust-mode');
        const elCustCopies = document.getElementById('pc-cust-copies');
        const elCustLogo = document.getElementById('pc-cust-logo');
        const elCustBranch = document.getElementById('pc-cust-branch');
        const elCustPhone = document.getElementById('pc-cust-phone');
        const elCustCashier = document.getElementById('pc-cust-cashier');
        const elCustNotes = document.getElementById('pc-cust-notes');
        const elCustQr = document.getElementById('pc-cust-qr');
        const elCustFooter = document.getElementById('pc-cust-footer');

        // Cache DOM controls — Waiter Tickets
        const modeCardsWrap = document.getElementById('pc-waiter-mode-cards');
        const waiterOptionsWrap = document.getElementById('pc-waiter-options-wrap');
        const elWaiterPrinter = document.getElementById('pc-waiter-printer');
        const elWaiterPaper = document.getElementById('pc-waiter-paper');
        const elWaiterCopies = document.getElementById('pc-waiter-copies');
        const elWaiterCatBehaviorWrap = document.getElementById('pc-waiter-cat-behavior-wrap');
        const elWaiterCatBehavior = document.getElementById('pc-waiter-cat-behavior');
        const elWaiterBadge = document.getElementById('pc-waiter-badge');
        const elWaiterCashier = document.getElementById('pc-waiter-cashier');
        const elWaiterNotes = document.getElementById('pc-waiter-notes');
        const elWaiterPrices = document.getElementById('pc-waiter-prices');
        const elWaiterLogo = document.getElementById('pc-waiter-logo');
        const elCategoriesHost = document.getElementById('pc-categories-checklist');

        // Preview controls
        const previewFrame = document.getElementById('pc-live-preview-frame');
        const previewPaperBadge = document.getElementById('pc-prev-paper-badge');
        const previewTabs = pageEl.querySelectorAll('.pc-prev-tab');

        // Reports controls
        const elRepDefPaper = document.getElementById('pc-rep-def-paper');
        const elRepDefOrientWrap = document.getElementById('pc-rep-def-orient-wrap');
        const elRepDefOrient = document.getElementById('pc-rep-def-orient');
        const elRepDefPrinter = document.getElementById('pc-rep-def-printer');
        const elRepDefMode = document.getElementById('pc-rep-def-mode');
        const elRepDefBranding = document.getElementById('pc-rep-def-branding');
        const elRepDefKpis = document.getElementById('pc-rep-def-kpis');
        const elReportsList = document.getElementById('pc-reports-list');
        const elReportsSearch = document.getElementById('pc-reports-search');
        const elReportsCountBadge = document.getElementById('pc-reports-custom-count');

        // Sub-tabs switching
        const subtabs = pageEl.querySelectorAll('.print-subtab');
        const subpanels = pageEl.querySelectorAll('.print-subpanel');
        subtabs.forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = btn.getAttribute('data-subtab');
                subtabs.forEach((b) => {
                    b.classList.toggle('active', b === btn);
                    b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
                });
                subpanels.forEach((p) => p.classList.toggle('active', p.id === target));
            });
        });

        function showStudioToast(text, isError) {
            const toast = document.createElement('div');
            toast.style.cssText = `position:fixed;bottom:24px;left:24px;z-index:9999999;padding:12px 20px;border-radius:12px;font-family:'Cairo',sans-serif;font-weight:700;font-size:13.5px;color:#fff;box-shadow:0 12px 30px rgba(0,0,0,0.35);background:${isError ? '#dc2626' : '#059669'};`;
            toast.textContent = text;
            document.body.appendChild(toast);
            setTimeout(() => {
                toast.style.opacity = '0';
                toast.style.transition = 'opacity 0.35s';
                setTimeout(() => toast.remove(), 380);
            }, 3000);
        }

        function buildPrinterOptionsHtml(selectedValue, defaultLabel) {
            let aliases = {};
            try { aliases = JSON.parse(localStorage.getItem('printer_aliases') || '{}') || {}; } catch (_) {}
            const list = Array.isArray(installedPrinters) ? installedPrinters : [];
            let html = `<option value="">${PE.escapeHtml(defaultLabel)}</option>`;
            let foundSelected = !selectedValue;
            list.forEach((p) => {
                const pName = String(p.name || '');
                if (!pName) return;
                const alias = aliases[pName] ? `${aliases[pName]} (${pName})` : pName;
                const sel = pName === selectedValue ? 'selected' : '';
                if (sel) foundSelected = true;
                html += `<option value="${PE.escapeHtml(pName)}" ${sel}>${PE.escapeHtml(alias)}</option>`;
            });
            if (!foundSelected && selectedValue) {
                html += `<option value="${PE.escapeHtml(selectedValue)}" selected>${PE.escapeHtml(selectedValue)} (غير متصلة حالياً)</option>`;
            }
            return html;
        }

        function syncPrinterSelects() {
            const fallbackCashier = localStorage.getItem('cashier_printer') || '';
            const custVal = workingPrinters.customerPrinter || fallbackCashier;
            if (elCustPrinter) {
                elCustPrinter.innerHTML = buildPrinterOptionsHtml(custVal, 'افتراضي الويندوز (Default)');
            }
            if (elWaiterPrinter) {
                elWaiterPrinter.innerHTML = buildPrinterOptionsHtml(workingPrinters.waiterPrinter, 'نفس طابعة الكاشير / العميل (مُوصى به)');
            }
            if (elRepDefPrinter) {
                elRepDefPrinter.innerHTML = buildPrinterOptionsHtml(workingPrinters.defaultReportPrinter, 'تلقائي ذكي (طابعة الكاشير للحراري / افتراضي الويندوز لـ A4)');
            }
        }

        async function loadSystemPrinters() {
            try {
                const { ipcRenderer } = require('electron');
                const list = await ipcRenderer.invoke('get-printers');
                installedPrinters = Array.isArray(list) ? list : [];
            } catch (_) {
                installedPrinters = [];
            }
            syncPrinterSelects();
            renderReportsList();
        }

        async function loadMenuCategories() {
            try {
                const { ipcRenderer } = require('electron');
                const dbCats = await ipcRenderer.invoke('db-get-categories');
                if (Array.isArray(dbCats) && dbCats.length > 0) {
                    menuCategories = dbCats;
                }
            } catch (_) {}
            if (menuCategories.length === 0) {
                try {
                    const lsCats = JSON.parse(localStorage.getItem('pos_categories') || '[]');
                    if (Array.isArray(lsCats)) menuCategories = lsCats;
                } catch (_) {}
            }
            renderCategoriesChecklist();
        }

        function renderCategoriesChecklist() {
            if (!elCategoriesHost) return;
            if (!menuCategories || menuCategories.length === 0) {
                elCategoriesHost.innerHTML = '<span style="font-size:12px;color:var(--text-muted);">لا توجد أقسام مضافة في المنيو بعد — عند إضافة أقسام ستظهر هنا تلقائياً.</span>';
                return;
            }
            const excludedSet = new Set(workingSettings.waiterTicket.excludedCategoryIds || []);
            const sorted = [...menuCategories].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
            elCategoriesHost.innerHTML = sorted.map((c) => {
                const id = String(c.id || '');
                const checked = !excludedSet.has(id) ? 'checked' : '';
                const name = PE.escapeHtml(c.nameAr || c.nameEn || id);
                return `<label class="pc-chip-toggle"><input type="checkbox" class="pc-cat-include-cb" data-cat-id="${PE.escapeHtml(id)}" ${checked}><span>${name}</span></label>`;
            }).join('');

            elCategoriesHost.querySelectorAll('.pc-cat-include-cb').forEach((cb) => {
                cb.addEventListener('change', () => {
                    const nextExcluded = [];
                    elCategoriesHost.querySelectorAll('.pc-cat-include-cb').forEach((item) => {
                        if (!item.checked) nextExcluded.push(item.getAttribute('data-cat-id'));
                    });
                    workingSettings.waiterTicket.excludedCategoryIds = nextExcluded;
                });
            });
        }

        function hydrateFormFromState() {
            const ci = workingSettings.customerInvoice;
            const wt = workingSettings.waiterTicket;
            const rp = workingSettings.reports;

            if (elCustAutoPrint) elCustAutoPrint.checked = ci.autoPrint !== false;
            if (elCustPaper) elCustPaper.value = ci.paperSize;
            if (elCustMode) elCustMode.value = ci.printMode;
            if (elCustCopies) elCustCopies.value = String(ci.copies || 1);
            if (elCustLogo) elCustLogo.checked = ci.showLogo !== false;
            if (elCustBranch) elCustBranch.checked = ci.showBranch !== false;
            if (elCustPhone) elCustPhone.checked = ci.showPhone !== false;
            if (elCustCashier) elCustCashier.checked = ci.showCashier !== false;
            if (elCustNotes) elCustNotes.checked = ci.showNotes !== false;
            if (elCustQr) elCustQr.checked = ci.showQr !== false;
            if (elCustFooter) elCustFooter.checked = ci.showFooter !== false;

            // Waiter mode cards
            if (modeCardsWrap) {
                modeCardsWrap.querySelectorAll('.pc-mode-card').forEach((card) => {
                    const mode = card.getAttribute('data-mode');
                    const isActive = mode === wt.mode;
                    card.classList.toggle('active', isActive);
                    const radio = card.querySelector('input[type="radio"]');
                    if (radio) radio.checked = isActive;
                });
            }
            if (waiterOptionsWrap) waiterOptionsWrap.style.display = wt.mode === 'off' ? 'none' : 'block';
            if (elWaiterCatBehaviorWrap) elWaiterCatBehaviorWrap.style.display = wt.mode === 'split_by_category' ? 'block' : 'none';
            if (elWaiterPaper) elWaiterPaper.value = wt.paperSize;
            if (elWaiterCopies) elWaiterCopies.value = String(wt.copies || 1);
            if (elWaiterCatBehavior) elWaiterCatBehavior.value = wt.categoryPrinterBehavior;
            if (elWaiterBadge) elWaiterBadge.checked = wt.showSectionBadge !== false;
            if (elWaiterCashier) elWaiterCashier.checked = wt.showCashier !== false;
            if (elWaiterNotes) elWaiterNotes.checked = wt.showOrderNotes !== false;
            if (elWaiterPrices) elWaiterPrices.checked = wt.showPrices === true;
            if (elWaiterLogo) elWaiterLogo.checked = wt.showLogo === true;

            // Reports defaults
            if (elRepDefPaper) elRepDefPaper.value = rp.defaultPaperSize;
            if (elRepDefOrient) elRepDefOrient.value = rp.defaultOrientation;
            if (elRepDefOrientWrap) elRepDefOrientWrap.style.display = PE.isThermalPaperSize(rp.defaultPaperSize) ? 'none' : 'block';
            if (elRepDefMode) elRepDefMode.value = rp.defaultPrintMode;
            if (elRepDefBranding) elRepDefBranding.checked = rp.showHeaderBranding !== false;
            if (elRepDefKpis) elRepDefKpis.checked = rp.showSummaryKpis !== false;

            syncPrinterSelects();
            updateCustomReportsCountBadge();
            refreshLivePreview();
        }

        function collectStateFromForm() {
            const selectedModeRadio = modeCardsWrap ? modeCardsWrap.querySelector('input[name="pc_waiter_mode"]:checked') : null;
            workingSettings.customerInvoice = {
                ...workingSettings.customerInvoice,
                autoPrint: elCustAutoPrint ? elCustAutoPrint.checked : true,
                paperSize: elCustPaper ? elCustPaper.value : '80mm',
                printMode: elCustMode ? elCustMode.value : 'silent',
                copies: Math.max(1, Math.min(10, parseInt(elCustCopies ? elCustCopies.value : '1', 10) || 1)),
                showLogo: elCustLogo ? elCustLogo.checked : true,
                showBranch: elCustBranch ? elCustBranch.checked : true,
                showPhone: elCustPhone ? elCustPhone.checked : true,
                showCashier: elCustCashier ? elCustCashier.checked : true,
                showNotes: elCustNotes ? elCustNotes.checked : true,
                showQr: elCustQr ? elCustQr.checked : true,
                showFooter: elCustFooter ? elCustFooter.checked : true,
            };

            workingSettings.waiterTicket = {
                ...workingSettings.waiterTicket,
                mode: selectedModeRadio ? selectedModeRadio.value : 'split_by_category',
                paperSize: elWaiterPaper ? elWaiterPaper.value : '80mm',
                copies: Math.max(1, Math.min(5, parseInt(elWaiterCopies ? elWaiterCopies.value : '1', 10) || 1)),
                categoryPrinterBehavior: elWaiterCatBehavior ? elWaiterCatBehavior.value : 'always_waiter_printer',
                showSectionBadge: elWaiterBadge ? elWaiterBadge.checked : true,
                showCashier: elWaiterCashier ? elWaiterCashier.checked : true,
                showOrderNotes: elWaiterNotes ? elWaiterNotes.checked : true,
                showPrices: elWaiterPrices ? elWaiterPrices.checked : false,
                showLogo: elWaiterLogo ? elWaiterLogo.checked : false,
            };

            workingSettings.reports = {
                ...workingSettings.reports,
                defaultPaperSize: elRepDefPaper ? elRepDefPaper.value : 'A4',
                defaultOrientation: elRepDefOrient ? elRepDefOrient.value : 'portrait',
                defaultPrintMode: elRepDefMode ? elRepDefMode.value : 'silent',
                showHeaderBranding: elRepDefBranding ? elRepDefBranding.checked : true,
                showSummaryKpis: elRepDefKpis ? elRepDefKpis.checked : true,
            };

            if (elCustPrinter) workingPrinters.customerPrinter = elCustPrinter.value || '';
            if (elWaiterPrinter) workingPrinters.waiterPrinter = elWaiterPrinter.value || '';
            if (elRepDefPrinter) workingPrinters.defaultReportPrinter = elRepDefPrinter.value || '';
        }

        function getLiveDraftTaxRate() {
            const raw = String(inputTaxRate ? inputTaxRate.value : '').trim();
            const parsed = raw === '' ? NaN : parseFloat(raw);
            return (Number.isFinite(parsed) && parsed > 0) ? Math.round(parsed * 100) / 100 : 0;
        }

        function buildSampleCustomerHtml() {
            collectStateFromForm();
            const taxPct = getLiveDraftTaxRate();
            const taxEnabled = taxPct > 0;
            const total = 115;
            const taxVal = taxEnabled ? (total - total / (1 + taxPct / 100)) : 0;
            const fmt = (n) => (window.MisterCasherCurrency ? window.MisterCasherCurrency.format(n) : Number(n).toFixed(2) + ' ر.س');
            const itemsHtml = `
                <tr><td class="item-name">مشاوي مشكل عائلي</td><td class="item-qty">1</td><td class="item-price">${fmt(75)}</td></tr>
                <tr><td class="item-name">كباب لحم بلدي</td><td class="item-qty">1</td><td class="item-price">${fmt(25)}</td></tr>
                <tr><td class="item-name">عصير برتقال طازج</td><td class="item-qty">2</td><td class="item-price">${fmt(15)}</td></tr>
            `;
            return PE.buildCustomerInvoiceHTML({
                restName: (inputName && inputName.value.trim()) || 'مطعم ومقهى مستر سمارت',
                restBranch: (inputBranch && inputBranch.value.trim()) || 'الفرع الرئيسي — شارع الملك فهد',
                restPhone: (inputPhone && inputPhone.value.trim()) || '0500000000',
                restTax: taxEnabled ? ((inputTax && inputTax.value.trim()) || '') : '',
                logoBase64: base64Logo || '',
                orderType: 'طلب محلي (عوائل)',
                tableText: 'طاولة: A2',
                orderId: '#INV-00105',
                date: new Date().toLocaleDateString('en-GB') + ' ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
                cashierName: 'أحمد محمد',
                notesText: 'بدون بصل — عصير بدون ثلج',
                itemsHtml,
                subtotalText: fmt(total - taxVal),
                discountText: fmt(0),
                taxEnabled,
                taxLabel: `قيمة الضريبة المضافة (${taxPct}%):`,
                taxText: fmt(taxVal),
                totalText: fmt(total),
                paymentText: 'كاش',
                footerMessage: (inputFooter && inputFooter.value.trim()) || 'شكراً لزيارتكم! بالهناء والشفاء',
                printSettings: workingSettings,
            });
        }

        function buildSampleWaiterHtml(slipNum) {
            collectStateFromForm();
            const wt = workingSettings.waiterTicket;
            const restName = (inputName && inputName.value.trim()) || 'مطعم ومقهى مستر سمارت';
            const dateText = new Date().toLocaleDateString('en-GB') + ' ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
            const sec1 = {
                categoryName: 'قسم المشويات',
                items: [
                    { name: 'مشاوي مشكل عائلي', qty: 1, price: 75 },
                    { name: 'كباب لحم بلدي', qty: 1, price: 25 },
                ],
            };
            const sec2 = {
                categoryName: 'قسم العصائر والمشروبات',
                items: [
                    { name: 'عصير برتقال طازج', qty: 2, price: 7.5 },
                ],
            };
            const isCombined = wt.mode === 'combined';
            return PE.buildWaiterTicketHTML({
                restName,
                logoBase64: base64Logo || '',
                showLogo: wt.showLogo,
                showPrices: wt.showPrices,
                showCashier: wt.showCashier,
                showSectionBadge: wt.showSectionBadge,
                showOrderNotes: wt.showOrderNotes,
                paperSize: wt.paperSize,
                orderId: '#INV-00105',
                orderType: 'محلي (عوائل)',
                tableText: 'طاولة: A2',
                cashierName: 'أحمد محمد',
                date: dateText,
                orderNotes: 'بدون بصل — عصير بدون ثلج',
                isSplit: !isCombined,
                categoryName: slipNum === 2 ? sec2.categoryName : sec1.categoryName,
                sections: isCombined ? [sec1, sec2] : [slipNum === 2 ? sec2 : sec1],
                slipIndex: isCombined ? 1 : slipNum,
                totalSlips: isCombined ? 1 : 2,
            });
        }

        function refreshLivePreview() {
            if (!previewFrame) return;
            collectStateFromForm();
            let html = '';
            let activePaper = '80mm';
            if (activePreviewTab === 'customer') {
                html = buildSampleCustomerHtml();
                activePaper = workingSettings.customerInvoice.paperSize;
            } else if (activePreviewTab === 'waiter1') {
                html = buildSampleWaiterHtml(1);
                activePaper = workingSettings.waiterTicket.paperSize;
            } else {
                html = buildSampleWaiterHtml(2);
                activePaper = workingSettings.waiterTicket.paperSize;
            }
            if (previewPaperBadge) previewPaperBadge.textContent = activePaper;
            const frameWidth = activePaper === '58mm' ? '235px' : (activePaper === '80mm' ? '315px' : '100%');
            previewFrame.style.width = frameWidth;
            previewFrame.srcdoc = html;
        }
        window._refreshPrintStudioPreview = refreshLivePreview;

        function buildSampleReportModel(catalogItem) {
            const fmt = (n) => (window.MisterCasherCurrency ? window.MisterCasherCurrency.format(n) : Number(n).toFixed(2) + ' ر.س');
            if (catalogItem.key === 'expenses') {
                return {
                    title: 'تقرير وسجل المصروفات العامة',
                    subtitle: 'معاينة نموذجية لصياغة تقرير المصروفات',
                    meta: [{ label: 'الفترة', value: 'اليوم' }, { label: 'طريقة الدفع', value: 'كل طرق الدفع' }],
                    kpis: [
                        { label: 'إجمالي المصروفات', value: fmt(685) },
                        { label: 'من الصندوق / الخزينة', value: fmt(485) },
                        { label: 'حساب خارجي', value: fmt(200) },
                    ],
                    tables: [{
                        title: 'سندات الصرف المسجلة',
                        headers: ['رقم السند', 'التاريخ', 'التصنيف', 'البيان', 'المبلغ', 'طريقة الدفع'],
                        rows: [
                            { cells: ['EXP-104', '2027-01-01', 'مواد غذائية', 'شراء خضار طازجة للمطبخ', fmt(260), 'كاش (الدرج)'] },
                            { cells: ['EXP-105', '2027-01-01', 'مواد تغليف', 'أكياس وعلب سفري', fmt(225), 'الخزينة الرئيسية'] },
                            { cells: ['EXP-106', '2027-01-01', 'صيانة', 'صيانة ثلاجة العصائر', fmt(200), 'حساب خارجي'] },
                        ],
                        footerRows: [['إجمالي السندات: 3 سندات', `الإجمالي الكلي: ${fmt(685)}`]],
                    }],
                    totals: [{ label: 'إجمالي المصروفات للفترة', value: fmt(685), highlight: true }],
                };
            }
            return {
                title: catalogItem.title,
                subtitle: 'معاينة نموذجية حسب مقاس الورق المختار',
                meta: [{ label: 'الفترة', value: 'اليوم' }],
                kpis: [
                    { label: 'عدد العمليات', value: '24' },
                    { label: 'الإجمالي', value: fmt(3420) },
                ],
                tables: [{
                    title: catalogItem.title,
                    headers: ['المرجع', 'التاريخ', 'البيان', 'الحالة', 'المبلغ'],
                    rows: [
                        { cells: ['#001', '2027-01-01', 'عملية نموذجية أولى', 'مكتمل', fmt(1250)] },
                        { cells: ['#002', '2027-01-01', 'عملية نموذجية ثانية', 'مكتمل', fmt(2170)] },
                    ],
                    footerRows: [['إجمالي السجلات: 2', `الإجمالي: ${fmt(3420)}`]],
                }],
            };
        }

        function updateCustomReportsCountBadge() {
            if (!elReportsCountBadge) return;
            const overrides = workingSettings.reports.overrides || {};
            const count = Object.values(overrides).filter((o) => o && o.inheritDefault === false).length;
            elReportsCountBadge.textContent = count > 0 ? `${count} مخصص` : 'الكل تلقائي';
        }

        function renderReportsList() {
            if (!elReportsList) return;
            const q = reportSearchQuery.trim().toLowerCase();
            const items = PE.REPORT_CATALOG.filter((item) => {
                if (activeReportGroup !== 'all' && item.group !== activeReportGroup) return false;
                if (q && !(item.title.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q) || item.group.toLowerCase().includes(q))) {
                    return false;
                }
                return true;
            });

            if (items.length === 0) {
                elReportsList.innerHTML = '<div style="text-align:center;padding:28px;color:var(--text-muted);font-weight:700;">لا توجد تقارير مطابقة لبحثك.</div>';
                return;
            }

            elReportsList.innerHTML = items.map((item) => {
                const ov = workingSettings.reports.overrides && workingSettings.reports.overrides[item.key];
                const isCustom = Boolean(ov && ov.inheritDefault === false);
                const effPaper = isCustom ? ov.paperSize : (ov ? workingSettings.reports.defaultPaperSize : (item.defaultPaperSize === '80mm' ? '80mm' : workingSettings.reports.defaultPaperSize));
                const paperSelectVal = isCustom ? ov.paperSize : '__inherit__';
                const orientVal = isCustom ? (ov.orientation || 'portrait') : workingSettings.reports.defaultOrientation;
                const modeVal = isCustom ? (ov.printMode || 'silent') : '__inherit__';
                const printerVal = (workingPrinters.reportPrinters && workingPrinters.reportPrinters[item.key]) || '';
                const isTherm = PE.isThermalPaperSize(effPaper);
                const badgeTxt = isCustom ? `مخصّص (${effPaper})` : `افتراضي (${effPaper})`;

                return `
                    <div class="pc-report-row ${isCustom ? 'is-custom' : ''}" data-report-key="${PE.escapeHtml(item.key)}">
                        <div class="pc-rep-row-top">
                            <div class="pc-rep-meta">
                                <div class="pc-rep-icon"><i class="ph-fill ${PE.escapeHtml(item.icon)}"></i></div>
                                <div>
                                    <h4>
                                        <span>${PE.escapeHtml(item.title)}</span>
                                        <span class="pc-rep-badge ${isCustom ? 'custom' : ''}">${PE.escapeHtml(badgeTxt)}</span>
                                    </h4>
                                    <p>${PE.escapeHtml(item.desc)}</p>
                                </div>
                            </div>
                        </div>
                        <div class="pc-rep-controls">
                            <div class="pc-rep-field">
                                <label>نوع / مقاس الورق</label>
                                <select class="input-modern pc-select pc-rep-paper-sel">
                                    <option value="__inherit__" ${paperSelectVal === '__inherit__' ? 'selected' : ''}>حسب الإعداد العام (${PE.escapeHtml(effPaper)})</option>
                                    ${PE.PAPER_SIZES.map((ps) => `<option value="${ps.value}" ${paperSelectVal === ps.value ? 'selected' : ''}>${PE.escapeHtml(ps.label)}</option>`).join('')}
                                </select>
                            </div>
                            <div class="pc-rep-field">
                                <label>الاتجاه</label>
                                <select class="input-modern pc-select pc-rep-orient-sel" ${isTherm ? 'disabled' : ''}>
                                    <option value="portrait" ${orientVal === 'portrait' ? 'selected' : ''}>عمودي</option>
                                    <option value="landscape" ${orientVal === 'landscape' ? 'selected' : ''}>أفقي</option>
                                </select>
                            </div>
                            <div class="pc-rep-field">
                                <label>الطابعة المخصصة</label>
                                <select class="input-modern pc-select pc-rep-printer-sel">
                                    ${buildPrinterOptionsHtml(printerVal, 'تلقائي حسب الورق المختار')}
                                </select>
                            </div>
                            <div class="pc-rep-field">
                                <label>أسلوب الطباعة</label>
                                <select class="input-modern pc-select pc-rep-mode-sel">
                                    <option value="__inherit__" ${modeVal === '__inherit__' ? 'selected' : ''}>حسب الإعداد العام</option>
                                    <option value="silent" ${modeVal === 'silent' ? 'selected' : ''}>مباشرة صامتة</option>
                                    <option value="preview" ${modeVal === 'preview' ? 'selected' : ''}>معاينة أولاً</option>
                                    <option value="dialog" ${modeVal === 'dialog' ? 'selected' : ''}>نافذة الويندوز</option>
                                </select>
                            </div>
                            <div class="pc-rep-row-btns">
                                <button type="button" class="pc-mini-btn pc-rep-preview-btn" title="معاينة التقرير بهذا المقاس">
                                    <i class="ph ph-eye"></i> معاينة
                                </button>
                                <button type="button" class="pc-mini-btn pc-rep-test-btn" title="طباعة تجربة على الطابعة المختارة">
                                    <i class="ph ph-printer"></i> تجربة
                                </button>
                            </div>
                        </div>
                    </div>
                `;
            }).join('');

            // Wire row events
            elReportsList.querySelectorAll('.pc-report-row').forEach((row) => {
                const key = row.getAttribute('data-report-key');
                const catalogItem = PE.REPORT_CATALOG.find((c) => c.key === key);
                const selPaper = row.querySelector('.pc-rep-paper-sel');
                const selOrient = row.querySelector('.pc-rep-orient-sel');
                const selPrinter = row.querySelector('.pc-rep-printer-sel');
                const selMode = row.querySelector('.pc-rep-mode-sel');
                const btnPrev = row.querySelector('.pc-rep-preview-btn');
                const btnTest = row.querySelector('.pc-rep-test-btn');

                const updateRowOverride = () => {
                    if (!workingSettings.reports.overrides) workingSettings.reports.overrides = {};
                    const pVal = selPaper.value;
                    const mVal = selMode.value;
                    const oVal = selOrient.value;
                    const isCustom = pVal !== '__inherit__' || mVal !== '__inherit__';
                    if (isCustom) {
                        workingSettings.reports.overrides[key] = {
                            inheritDefault: false,
                            paperSize: pVal !== '__inherit__' ? pVal : workingSettings.reports.defaultPaperSize,
                            orientation: oVal || 'portrait',
                            copies: 1,
                            printMode: mVal !== '__inherit__' ? mVal : workingSettings.reports.defaultPrintMode,
                        };
                    } else {
                        workingSettings.reports.overrides[key] = {
                            inheritDefault: true,
                            paperSize: workingSettings.reports.defaultPaperSize,
                            orientation: workingSettings.reports.defaultOrientation,
                            copies: 1,
                            printMode: workingSettings.reports.defaultPrintMode,
                        };
                    }
                    workingPrinters.reportPrinters = workingPrinters.reportPrinters || {};
                    if (selPrinter.value) workingPrinters.reportPrinters[key] = selPrinter.value;
                    else delete workingPrinters.reportPrinters[key];
                    updateCustomReportsCountBadge();
                    renderReportsList();
                };

                selPaper.addEventListener('change', updateRowOverride);
                selOrient.addEventListener('change', updateRowOverride);
                selMode.addEventListener('change', updateRowOverride);
                selPrinter.addEventListener('change', () => {
                    workingPrinters.reportPrinters = workingPrinters.reportPrinters || {};
                    if (selPrinter.value) workingPrinters.reportPrinters[key] = selPrinter.value;
                    else delete workingPrinters.reportPrinters[key];
                });

                btnPrev.addEventListener('click', () => {
                    saveStudioSettings({ silent: true });
                    const effCfg = PE.resolveReportPrintConfig(key);
                    const sampleModel = buildSampleReportModel(catalogItem);
                    const buildFor = (ps, ori) => PE.buildAdaptiveReportHTML(sampleModel, {
                        ...effCfg, paperSize: ps, orientation: ori, logoBase64: base64Logo || '',
                    });
                    PE.openPrintPreviewModal({
                        title: `معاينة: ${catalogItem.title}`,
                        html: buildFor(effCfg.paperSize, effCfg.orientation),
                        paperSize: effCfg.paperSize,
                        orientation: effCfg.orientation,
                        printerName: effCfg.printerName,
                        copies: 1,
                        jobLabel: `test-report:${key}`,
                        rebuildHtml: buildFor,
                    });
                });

                btnTest.addEventListener('click', async () => {
                    saveStudioSettings({ silent: true });
                    const effCfg = PE.resolveReportPrintConfig(key);
                    const sampleModel = buildSampleReportModel(catalogItem);
                    const html = PE.buildAdaptiveReportHTML(sampleModel, { ...effCfg, logoBase64: base64Logo || '' });
                    const res = await PE.sendToElectronPrint({
                        html,
                        printerName: effCfg.printerName,
                        paperSize: effCfg.paperSize,
                        orientation: effCfg.orientation,
                        copies: 1,
                        silent: effCfg.printMode !== 'dialog',
                        jobLabel: `test-report:${key}`,
                    });
                    if (res && res.success) showStudioToast(`تم إرسال طباعة تجريبية لـ "${catalogItem.title}" (${effCfg.paperSize}) ✓`, false);
                    else showStudioToast('تعذرت الطباعة التجريبية: ' + ((res && (res.error || res.reason)) || 'تحقق من الطابعة'), true);
                });
            });
        }

        function saveStudioSettings(opts) {
            collectStateFromForm();
            workingSettings = PE.savePrintSettings(workingSettings);
            workingPrinters = PE.saveDevicePrinters(workingPrinters);
            if (setCashierPrinter && workingPrinters.customerPrinter) {
                setCashierPrinter.value = workingPrinters.customerPrinter;
            }
            if (!opts || !opts.silent) {
                showStudioToast('تم حفظ وتطبيق إعدادات تخصيص الطباعة على جميع الفواتير والتقارير ✓', false);
            }
        }
        window._savePrintStudioSettings = saveStudioSettings;

        // Bind events
        previewTabs.forEach((tab) => {
            tab.addEventListener('click', () => {
                activePreviewTab = tab.getAttribute('data-prev') || 'customer';
                previewTabs.forEach((t) => t.classList.toggle('active', t === tab));
                refreshLivePreview();
            });
        });

        if (modeCardsWrap) {
            modeCardsWrap.querySelectorAll('.pc-mode-card').forEach((card) => {
                card.addEventListener('click', () => {
                    const mode = card.getAttribute('data-mode');
                    workingSettings.waiterTicket.mode = mode;
                    modeCardsWrap.querySelectorAll('.pc-mode-card').forEach((c) => {
                        const active = c === card;
                        c.classList.toggle('active', active);
                        const r = c.querySelector('input[type="radio"]');
                        if (r) r.checked = active;
                    });
                    if (waiterOptionsWrap) waiterOptionsWrap.style.display = mode === 'off' ? 'none' : 'block';
                    if (elWaiterCatBehaviorWrap) elWaiterCatBehaviorWrap.style.display = mode === 'split_by_category' ? 'block' : 'none';
                    refreshLivePreview();
                });
            });
        }

        [
            elCustAutoPrint, elCustPrinter, elCustPaper, elCustMode, elCustCopies,
            elCustLogo, elCustBranch, elCustPhone, elCustCashier, elCustNotes, elCustQr, elCustFooter,
            elWaiterPrinter, elWaiterPaper, elWaiterCopies, elWaiterCatBehavior,
            elWaiterBadge, elWaiterCashier, elWaiterNotes, elWaiterPrices, elWaiterLogo,
        ].filter(Boolean).forEach((el) => {
            el.addEventListener('change', refreshLivePreview);
        });

        [elRepDefPaper, elRepDefOrient, elRepDefPrinter, elRepDefMode, elRepDefBranding, elRepDefKpis]
            .filter(Boolean)
            .forEach((el) => {
                el.addEventListener('change', () => {
                    collectStateFromForm();
                    if (elRepDefOrientWrap && elRepDefPaper) {
                        elRepDefOrientWrap.style.display = PE.isThermalPaperSize(elRepDefPaper.value) ? 'none' : 'block';
                    }
                    renderReportsList();
                });
            });

        const btnApplyGlobalReports = document.getElementById('btn-apply-global-reports');
        if (btnApplyGlobalReports) {
            btnApplyGlobalReports.addEventListener('click', () => {
                collectStateFromForm();
                const overrides = {};
                PE.REPORT_CATALOG.forEach((c) => {
                    overrides[c.key] = {
                        inheritDefault: true,
                        paperSize: workingSettings.reports.defaultPaperSize,
                        orientation: workingSettings.reports.defaultOrientation,
                        copies: workingSettings.reports.defaultCopies || 1,
                        printMode: workingSettings.reports.defaultPrintMode,
                    };
                });
                workingSettings.reports.overrides = overrides;
                workingPrinters.reportPrinters = {};
                updateCustomReportsCountBadge();
                renderReportsList();
                saveStudioSettings({ silent: true });
                showStudioToast(`تم تعميم مقاس (${workingSettings.reports.defaultPaperSize}) على جميع التقارير ✓`, false);
            });
        }

        const groupPills = pageEl.querySelectorAll('.pc-grp-pill');
        groupPills.forEach((pill) => {
            pill.addEventListener('click', () => {
                activeReportGroup = pill.getAttribute('data-group') || 'all';
                groupPills.forEach((p) => p.classList.toggle('active', p === pill));
                renderReportsList();
            });
        });

        if (elReportsSearch) {
            elReportsSearch.addEventListener('input', () => {
                reportSearchQuery = elReportsSearch.value || '';
                renderReportsList();
            });
        }

        document.getElementById('btn-refresh-printers')?.addEventListener('click', async () => {
            await loadSystemPrinters();
            showStudioToast(`تم تحديث قائمة الطابعات (${installedPrinters.length} طابعة متاحة) ✓`, false);
        });

        document.getElementById('btn-save-print-only')?.addEventListener('click', () => {
            saveStudioSettings({ silent: false });
        });

        document.getElementById('btn-test-print-customer')?.addEventListener('click', async () => {
            saveStudioSettings({ silent: true });
            const html = buildSampleCustomerHtml();
            const res = await PE.sendToElectronPrint({
                html,
                printerName: PE.resolveCustomerPrinterName(),
                paperSize: workingSettings.customerInvoice.paperSize,
                orientation: workingSettings.customerInvoice.orientation,
                copies: 1,
                silent: workingSettings.customerInvoice.printMode !== 'dialog',
                jobLabel: 'test-customer-invoice',
            });
            if (res && res.success) showStudioToast('تمت طباعة فاتورة العميل التجريبية بنجاح ✓', false);
            else showStudioToast('تعذرت الطباعة التجريبية: ' + ((res && (res.error || res.reason)) || 'تحقق من الطابعة'), true);
        });

        document.getElementById('btn-test-print-waiter')?.addEventListener('click', async () => {
            saveStudioSettings({ silent: true });
            const wt = workingSettings.waiterTicket;
            if (wt.mode === 'off') {
                showStudioToast('طباعة فاتورة المباشر متوقفة حالياً — اختر نمط طباعة أولاً.', true);
                return;
            }
            const printerName = PE.resolveWaiterPrinterName();
            const slips = wt.mode === 'combined' ? [buildSampleWaiterHtml(1)] : [buildSampleWaiterHtml(1), buildSampleWaiterHtml(2)];
            let okCount = 0;
            for (const slipHtml of slips) {
                const res = await PE.sendToElectronPrint({
                    html: slipHtml,
                    printerName,
                    paperSize: wt.paperSize,
                    orientation: 'portrait',
                    copies: 1,
                    silent: true,
                    jobLabel: 'test-waiter-slip',
                });
                if (res && res.success) okCount++;
            }
            if (okCount === slips.length) {
                showStudioToast(`تمت طباعة ${okCount} ورقة مباشر تجريبية بنفس رقم الطلب (#INV-00105) ✓`, false);
            } else {
                showStudioToast('تعذرت طباعة فاتورة المباشر التجريبية — تحقق من الطابعة.', true);
            }
        });

        // Sync bidirectional cashier printer selector between page-info & page-printing
        if (setCashierPrinter) {
            setCashierPrinter.addEventListener('change', () => {
                workingPrinters.customerPrinter = setCashierPrinter.value || '';
                if (elCustPrinter) elCustPrinter.value = workingPrinters.customerPrinter;
            });
        }
        if (elCustPrinter) {
            elCustPrinter.addEventListener('change', () => {
                workingPrinters.customerPrinter = elCustPrinter.value || '';
                if (setCashierPrinter) setCashierPrinter.value = workingPrinters.customerPrinter;
            });
        }

        window._reloadPrintStudioFromStorage = () => {
            workingSettings = PE.getPrintSettings();
            workingPrinters = PE.getDevicePrinters();
            hydrateFormFromState();
            renderCategoriesChecklist();
            renderReportsList();
        };

        // Initial hydration
        hydrateFormFromState();
        loadSystemPrinters();
        loadMenuCategories();
    })();

});
