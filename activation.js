document.addEventListener('DOMContentLoaded', async () => {
    const { ipcRenderer } = require('electron');

    const elDeviceId = document.getElementById('act-device-id');
    const elStatus = document.getElementById('act-status-text');
    const elAllowed = document.getElementById('act-allowed-text');
    const elTrialEnd = document.getElementById('act-trial-end');
    const elEndsLabel = document.getElementById('act-ends-label');
    const elRemaining = document.getElementById('act-remaining-text');
    const elMessage = document.getElementById('act-message');
    const elLock = document.getElementById('act-lock-banner');
    const btnTrial = document.getElementById('btn-start-trial');
    const btnWebPortal = document.getElementById('btn-web-portal');
    const btnPermanent = document.getElementById('btn-permanent');
    const btnCheck = document.getElementById('btn-check-status');
    const btnLogin = document.getElementById('btn-go-login');
    const btnCopy = document.getElementById('btn-copy-device');
    const upgradeModal = document.getElementById('act-upgrade-modal');

    function setMsg(text, type) {
        elMessage.textContent = text || '';
        elMessage.className = 'act-message' + (type ? ' ' + type : '');
    }

    function collectRestaurantPackage(includeTransientPassword) {
        let settings = {};
        try {
            settings = JSON.parse(localStorage.getItem('restaurant_settings') || '{}');
        } catch (_) {}
        const pkg = {
            restaurantName: settings.name || '',
            branch: settings.branch || '',
            phone: settings.phone || '',
            ownerPhone: settings.phone || '',
            ownerEmail: settings.ownerEmail || localStorage.getItem('owner_email') || '',
            tax: settings.tax || '',
            adminUsername: localStorage.getItem('admin_username') || '',
            adminFullName: localStorage.getItem('admin_fullname') || localStorage.getItem('setup_admin') || '',
            restaurantSettings: localStorage.getItem('restaurant_settings') || '',
        };
        if (includeTransientPassword) {
            try {
                const pwd = sessionStorage.getItem('__mc_setup_owner_pwd') || localStorage.getItem('admin_pwd') || '';
                if (pwd && pwd.length >= 6) pkg.ownerPassword = pwd;
                sessionStorage.removeItem('__mc_setup_owner_pwd');
            } catch (_) {}
        }
        return pkg;
    }

    function applyLockFromUrl() {
        const params = new URLSearchParams(window.location.search);
        const lock = params.get('lock');
        if (!lock) return;
        const messages = {
            offline: 'يجب الاتصال بالإنترنت لتوثيق الجهاز. مرّ أكثر من 3 أيام دون مزامنة مع الخادم.',
            time_tamper: 'تم اكتشاف تلاعب بساعة Windows. أعد ضبط الوقت ثم تواصل مع الدعم.',
            trial_tamper: 'بيانات التجربة غير متطابقة بين مسارات التخزين.',
            expired: 'انتهت الفترة التجريبية أو الترخيص.',
            blocked: 'تم إيقاف الترخيص من الإدارة.',
        };
        showLockBanner(messages[lock] || 'النظام مقفل. تحقق من الاتصال أو التفعيل.', 'locked');
        btnTrial.disabled = lock === 'time_tamper' || lock === 'trial_tamper';
    }

    function showLockBanner(text, type) {
        elLock.style.display = 'block';
        elLock.textContent = text;
        // إزالة جميع كلاسات الحالة
        elLock.classList.remove('act-lock--active', 'act-lock--trial', 'act-lock--locked');
        if (type === 'active') {
            elLock.classList.add('act-lock--active');
        } else if (type === 'trial') {
            elLock.classList.add('act-lock--trial');
        } else {
            elLock.classList.add('act-lock--locked');
        }
    }

    function hideLockBanner() {
        elLock.style.display = 'none';
        elLock.className = 'act-lock';
    }

    async function refreshUi() {
        try {
            const info = await ipcRenderer.invoke('license-get-info');
            elDeviceId.textContent = info.deviceId || '—';
            elStatus.textContent = info.statusLabel || info.status || '—';
            elAllowed.textContent = String(info.allowedClients ?? '—');
            if (elEndsLabel) {
                elEndsLabel.textContent = info.status === 'trial' ? 'تنتهي التجربة' : 'تاريخ انتهاء الترخيص';
            }
            elTrialEnd.textContent = info.endsAtLabel || info.trialEndsAtLabel || '—';
            if (elRemaining) {
                elRemaining.textContent = info.remainingText || '—';
                if (info.status === 'active' && info.isPermanent) {
                    elRemaining.style.color = '#10b981';
                } else if (info.remainingDays !== null && info.remainingDays <= 3) {
                    elRemaining.style.color = '#ef4444';
                } else if (info.status === 'active' || info.status === 'trial') {
                    elRemaining.style.color = '#3b82f6';
                } else {
                    elRemaining.style.color = '';
                }
            }
            if (info.canLogin) {
                btnLogin.style.display = 'flex';
            } else {
                btnLogin.style.display = 'none';
            }
        } catch (e) {
            setMsg(e.message, 'err');
        }
    }

    btnCopy.addEventListener('click', () => {
        const t = elDeviceId.textContent;
        if (navigator.clipboard) navigator.clipboard.writeText(t);
        setMsg('تم نسخ معرف الجهاز.', 'ok');
    });

    btnTrial.addEventListener('click', async () => {
        btnTrial.disabled = true;
        setMsg('جاري بدء التجربة والتوثيق...', '');
        try {
            const pkg = collectRestaurantPackage(true);
            localStorage.setItem('mc_trial_blob_mirror', '1');
            const r = await ipcRenderer.invoke('license-start-trial', pkg);
            if (r.success) {
                if (r.trialBlob) {
                    localStorage.setItem('mc_license_trial_blob', r.trialBlob);
                }
                try {
                    await ipcRenderer.invoke('license-save-ls-trial-blob', r.trialBlob || '');
                } catch (_) {}
                setMsg(
                    r.offline
                        ? 'بدأت التجربة محلياً. يُفضّل الاتصال بالإنترنت خلال 3 أيام للتوثيق.'
                        : 'تم بدء التجربة وتوثيق المنشأة بنجاح.',
                    'ok'
                );
                btnLogin.style.display = 'flex';
                await refreshUi();
            } else {
                setMsg(r.error || 'فشل بدء التجربة', 'err');
            }
        } catch (e) {
            setMsg(e.message, 'err');
        }
        btnTrial.disabled = false;
    });

    if (btnWebPortal) {
        btnWebPortal.addEventListener('click', async () => {
            btnWebPortal.disabled = true;
            setMsg('جاري تجهيز رابط الدخول الآمن إلى بوابة الاشتراك...', '');
            try {
                const r = await ipcRenderer.invoke('license-open-web-portal', { intent: 'billing', locale: 'ar' });
                if (r && r.success) {
                    setMsg('تم فتح بوابة الاشتراك في المتصفح بحساب مطعمك تلقائياً! بعد التفعيل سيتحدث البرنامج تلقائياً خلال ثوانٍ.', 'ok');
                } else {
                    setMsg((r && r.error) || 'تعذر الاتصال بالخادم لفتح بوابة الاشتراك. تحقق من الإنترنت.', 'err');
                }
            } catch (e) {
                setMsg(e.message || 'تعذر فتح بوابة الاشتراك', 'err');
            }
            btnWebPortal.disabled = false;
        });
    }

    btnPermanent.addEventListener('click', async () => {
        btnPermanent.disabled = true;
        setMsg('جاري إرسال طلب التفعيل الدائم...', '');
        try {
            const pkg = collectRestaurantPackage();
            const r = await ipcRenderer.invoke('license-request-permanent', pkg);
            if (r.success) {
                setMsg('تم إرسال طلب التفعيل. انتظر موافقة الإدارة ثم اضغط «التحقق من حالة التفعيل».', 'ok');
            } else {
                setMsg(r.error || 'فشل الإرسال', 'err');
            }
        } catch (e) {
            setMsg(e.message, 'err');
        }
        btnPermanent.disabled = false;
    });

    btnCheck.addEventListener('click', async () => {
        btnCheck.disabled = true;
        setMsg('جاري التحقق من الحالة...', '');
        try {
            const r = await ipcRenderer.invoke('license-check-status');
            if (r.success) {
                await refreshUi();
                if (r.found && r.status === 'active') {
                    hideLockBanner();
                    showLockBanner('✅ تم تفعيل الترخيص بنجاح! جاري الدخول إلى النظام...', 'active');
                    setMsg('تم تحديث حالة الترخيص — النظام مفعّل.', 'ok');
                    btnLogin.style.display = 'flex';
                    const access = await ipcRenderer.invoke('license-evaluate-access');
                    if (access.ok) {
                        setTimeout(() => { window.location.href = 'login.html'; }, 500);
                    }
                } else if (r.found && (r.status === 'trial' || r.status === 'grace')) {
                    hideLockBanner();
                    showLockBanner(
                        r.status === 'grace'
                            ? '🟠 أنت في فترة السماح (3 أيام) — جدد باقتك عبر الموقع لعدم انقطاع الخدمة. جاري الدخول...'
                            : '🟡 الجهاز في فترة التجربة المجانية. جاري الدخول إلى النظام...',
                        'trial'
                    );
                    setMsg(r.status === 'grace' ? 'فترة سماح نشطة — يُنصح بالتجديد.' : 'تم تحديث بيانات التجربة.', 'ok');
                    btnLogin.style.display = 'flex';
                    const access = await ipcRenderer.invoke('license-evaluate-access');
                    if (access.ok) {
                        setTimeout(() => { window.location.href = 'login.html'; }, 500);
                    }
                } else if (!r.found) {
                    setMsg('لم يُعثر على ترخيص بعد. ابدأ التجربة أو انتظر التفعيل.', '');
                } else {
                    const statusLabels = {
                        blocked: '🔴 الترخيص موقوف من الإدارة',
                        expired: '🔴 انتهت صلاحية الترخيص',
                    };
                    showLockBanner(statusLabels[r.status] || ('الحالة: ' + r.status), 'locked');
                    setMsg(statusLabels[r.status] || ('الحالة: ' + r.status), 'err');
                }
            } else {
                setMsg(r.error || 'فشل الاتصال بالخادم', 'err');
            }
        } catch (e) {
            setMsg(e.message, 'err');
        }
        btnCheck.disabled = false;
    });

    btnLogin.addEventListener('click', async () => {
        const access = await ipcRenderer.invoke('license-evaluate-access');
        if (access.ok) {
            window.location.href = 'login.html';
        } else {
            setMsg(access.message || 'لا يمكن الدخول حالياً.', 'err');
        }
    });

    document.getElementById('btn-upgrade-close').addEventListener('click', () => {
        upgradeModal.style.display = 'none';
    });

    document.getElementById('btn-upgrade-request').addEventListener('click', async () => {
        const hub = upgradeModal.dataset.hubDeviceId || '';
        const client = upgradeModal.dataset.clientDeviceId || '';
        const r = await ipcRenderer.invoke('license-request-upgrade', { clientDeviceId: client, hubDeviceId: hub });
        setMsg(r.success ? 'تم إرسال طلب الترقية.' : (r.error || 'فشل'), r.success ? 'ok' : 'err');
        upgradeModal.style.display = 'none';
    });

    ipcRenderer.on('license-peer-rejected', (e, data) => {
        upgradeModal.dataset.hubDeviceId = data.hubDeviceId || '';
        upgradeModal.dataset.clientDeviceId = data.clientDeviceId || '';
        document.getElementById('act-upgrade-msg').textContent =
            'تم الوصول للحد الأقصى للأجهزة (' + (data.allowedClients || '?') + '). هل تود طلب ترقية؟';
        upgradeModal.style.display = 'flex';
    });

    ipcRenderer.on('license-killed', async (e, data) => {
        if (data && data.restored) {
            hideLockBanner();
            showLockBanner(
                data.reason === 'active'
                    ? '✅ تم تفعيل الترخيص بنجاح! يمكنك الآن الدخول إلى النظام.'
                    : '🟡 تم استعادة الفترة التجريبية بنجاح.',
                data.reason === 'active' ? 'active' : 'trial'
            );
            setMsg('تم تحديث حالة الترخيص تلقائياً من الإدارة.', 'ok');
            await refreshUi();
            return;
        }
        const reason = (data && data.reason) || 'blocked';
        btnLogin.style.display = 'none';
        // إذا كنا بالفعل على صفحة التفعيل — لا نُعيد التحميل، نكتفي بإظهار البنر
        const isOnActivationPage = window.location.href.includes('activation');
        if (isOnActivationPage) {
            const lockMessages = {
                blocked: 'تم إيقاف الترخيص من الإدارة.',
                expired: 'انتهت الفترة التجريبية أو الترخيص.',
                offline: 'يجب الاتصال بالإنترنت لتوثيق الجهاز.',
                time_tamper: 'تم اكتشاف تلاعب بساعة Windows.',
                trial_tamper: 'بيانات التجربة غير متطابقة.',
            };
            showLockBanner(lockMessages[reason] || 'النظام مقفل. تحقق من الاتصال أو التفعيل.', 'locked');
            await refreshUi();
        } else {
            window.location.href = 'activation.html?lock=' + encodeURIComponent(reason);
        }
    });

    applyLockFromUrl();
    try {
        const cachedId = localStorage.getItem('mc_device_id');
        if (cachedId) elDeviceId.textContent = cachedId;
    } catch (_) {}
    setTimeout(async () => {
        await refreshUi();
        try {
            const id = elDeviceId.textContent;
            if (id && id !== '—' && id !== 'جاري التحميل...') {
                localStorage.setItem('mc_device_id', id);
            }
        } catch (_) {}
    }, 0);
});
