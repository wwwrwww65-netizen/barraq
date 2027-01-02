document.addEventListener('DOMContentLoaded', async () => {
    const form      = document.getElementById('loginForm');
    const userInp   = document.getElementById('username');
    const pwdInp    = document.getElementById('password');
    const errBox    = document.getElementById('login-error');
    const btnSubmit = document.getElementById('btn-login-submit');

    // Make sure we are logged out fully when visiting login page
    localStorage.removeItem('currentUser');

    // ── تبديل الحساب: قراءة ?switch=username من الـ URL ──────────────────
    const urlParams = new URLSearchParams(window.location.search);
    const switchUser = urlParams.get('switch');
    let isSwitchMode = false;

    if (switchUser) {
        isSwitchMode = true;
        userInp.value = switchUser;
        userInp.readOnly = true; // اليوزر محدد مسبقاً لا يتغير

        // إضافة badge جميل يوضّح وضع التبديل
        const switchBadge = document.createElement('div');
        switchBadge.style.cssText = `
            background: rgba(59,130,246,0.12);
            border: 1px solid rgba(59,130,246,0.3);
            border-radius: 10px;
            padding: 10px 14px;
            margin-bottom: 18px;
            display: flex;
            align-items: center;
            gap: 10px;
            font-size: 13px;
            font-weight: 600;
            color: #93c5fd;
            font-family: 'Cairo', sans-serif;
            direction: rtl;
        `;
        const switchIcon = document.createElement('i');
        switchIcon.className = 'ph-fill ph-swap';
        switchIcon.style.fontSize = '18px';
        const switchLabel = document.createElement('span');
        switchLabel.appendChild(document.createTextNode('تبديل الحساب إلى: '));
        const switchName = document.createElement('strong');
        switchName.style.color = '#fff';
        switchName.textContent = switchUser;
        switchLabel.appendChild(switchName);
        switchBadge.append(switchIcon, switchLabel);
        // أضف قبل الـ form مباشرة
        form.parentNode.insertBefore(switchBadge, form);

        // تنسيق حقل username في وضع القراءة
        userInp.style.cssText += `
            background: rgba(59,130,246,0.08) !important;
            border-color: rgba(59,130,246,0.3) !important;
            color: #93c5fd !important;
            cursor: default;
        `;

        // التركيز الفوري على حقل كلمة المرور
        setTimeout(() => { pwdInp.focus(); }, 100);
    }

    const getIpc = () => {
        try { return require('electron').ipcRenderer; } catch (_) { return null; }
    };

    const syncLegacyOwnerAccount = async () => {
        const ipc = getIpc();
        if (!ipc) return;
        try {
            const legacyUser = (localStorage.getItem('admin_username') || '').trim();
            const legacyPwd = (localStorage.getItem('admin_pwd') || '').trim();
            const legacyFull = (localStorage.getItem('admin_fullname') || '').trim();
            if (legacyUser && legacyPwd) {
                const res = await ipc.invoke('auth-sync-owner-account', {
                    username: legacyUser,
                    password: legacyPwd,
                    fullName: legacyFull || 'المدير العام',
                });
                if (res && res.success) {
                    localStorage.removeItem('admin_pwd');
                    if (res.username) localStorage.setItem('admin_username', res.username);
                    if (res.fullName) localStorage.setItem('admin_fullname', res.fullName);
                }
            } else {
                const meta = await ipc.invoke('auth-get-owner-meta');
                if (meta && meta.hasOwnerAccount) {
                    if (meta.username) localStorage.setItem('admin_username', meta.username);
                    if (meta.fullName) localStorage.setItem('admin_fullname', meta.fullName);
                }
            }
        } catch (_) {}
    };

    const initLoginRelinkCard = async () => {
        const ipc = getIpc();
        const card = document.getElementById('login-relink-card');
        const toggleBtn = document.getElementById('login-relink-toggle');
        const panel = document.getElementById('login-relink-panel');
        const autoBtn = document.getElementById('login-relink-auto');
        const dividerEl = document.getElementById('login-relink-divider');
        const codeInp = document.getElementById('login-relink-code');
        const submitBtn = document.getElementById('login-relink-submit');
        const resultEl = document.getElementById('login-relink-result');
        const titleEl = document.getElementById('login-relink-title');
        const descEl = document.getElementById('login-relink-desc');
        if (!ipc || !card || !toggleBtn || !panel || !codeInp || !submitBtn || !resultEl) return;

        const setRelinkResult = (kind, text) => {
            resultEl.className = 'login-relink-result ' + kind;
            resultEl.textContent = text;
            resultEl.hidden = false;
        };

        const friendlyLoginRelinkError = (code) => {
            const raw = String(code || '').replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '').trim();
            const errMap = {
                device_revoked_by_admin: 'تم فصل هذا الجهاز من لوحة الإدارة — يلزم إدخال رمز ربط جديد (XXXX-XXXX) من الجهاز الرئيسي أو لوحة الإدارة.',
                hub_unreachable: 'تعذر الوصول إلى الجهاز الرئيسي على الشبكة المحلية. تأكد أن الجهاز الرئيسي مفتوح ومتصل بنفس الشبكة، أو استخدم رمز الربط أدناه.',
                no_lan_key: 'لا يوجد مفتاح ربط محلي محفوظ على هذا الجهاز. أدخل رمز الربط (XXXX-XXXX) أدناه.',
                hub_pairing_unavailable: 'لم يتمكن الجهاز الرئيسي من إصدار رمز ربط حالياً (تحقق من اتصال الإنترنت على الجهاز الرئيسي).',
                hub_not_licensed: 'الجهاز الرئيسي لا يملك اشتراكاً نشطاً حالياً.',
                invalid_or_expired_pairing_code: 'رمز الربط غير صحيح أو انتهت صلاحيته (15 دقيقة). اطلب رمزاً جديداً من لوحة الإدارة أو الجهاز الرئيسي.',
                invalid_pairing_request: 'رمز الربط غير مكتمل أو غير صالح. تأكد من إدخال الرمز كاملاً (XXXX-XXXX).',
                device_pairing_failed: 'تعذر إتمام ربط الجهاز بالسيرفر. حاول مرة أخرى برمز جديد.',
                pairing_code_device_mismatch: 'هذا الرمز مخصص لجهاز آخر. اطلب رمزاً جديداً.',
                device_limit_reached: 'اكتمل عدد الأجهزة المسموحة في الباقة.',
                cloud_not_licensed: 'ميزة السحابة غير مفعلة لهذا المطعم.',
                license_inactive: 'ترخيص المطعم غير نشط حالياً.',
                too_many_pairing_attempts: 'محاولات كثيرة مؤقتاً. انتظر قليلاً ثم أعد المحاولة.',
                relink_in_progress: 'توجد عملية إعادة ربط قيد التنفيذ حالياً… يرجى الانتظار.',
            };
            if (errMap[raw]) return errMap[raw];
            if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|EHOSTUNREACH|network/i.test(raw)) {
                return 'تعذر الاتصال بالسيرفر. تحقق من اتصال الإنترنت وحاول مرة أخرى.';
            }
            if (/^HTTP\s*5\d\d/i.test(raw)) {
                return 'السيرفر غير متاح مؤقتاً. انتظر لحظة ثم أعد المحاولة.';
            }
            return raw || 'تعذر إعادة الربط بالسحابة';
        };

        const handleRelinkSuccess = async (result) => {
            for (const [k, v] of Object.entries(result.localSettings || {})) {
                try { localStorage.setItem(k, String(v)); } catch (_) {}
            }
            await syncLegacyOwnerAccount();
            const st = result.mergeStats || {};
            card.classList.add('is-success');
            panel.hidden = true;
            toggleBtn.hidden = true;
            if (titleEl) titleEl.textContent = 'تمت إعادة الربط والدمج بنجاح ✓';
            if (descEl) descEl.textContent = 'يمكنك الآن تسجيل الدخول بأي حساب تابع للمطعم.';
            setRelinkResult(
                'success',
                result.reconnectedExisting
                    ? 'تمت استعادة الاتصال السحابي وتزامن الفواتير بنجاح ✓ — يمكنك الآن تسجيل الدخول.'
                    : `المطعم: "${result.restaurantName || 'المطعم'}" · ` +
                      `فواتير جديدة مرفوعة: ${Number(st.ordersUploaded) || 0} · ` +
                      `محدّثة: ${Number(st.ordersUpdated) || 0} · ` +
                      `إقفالات يومية: ${Number(st.closuresUploaded) || 0} · ` +
                      `سجلات مالية/مخزنية: ${Number(st.financialRecordsUploaded) || 0} · ` +
                      `الإصدار الموحد #${Number(result.revision) || 0}`
            );
            codeInp.value = '';
        };

        try {
            const [status, licInfo] = await Promise.all([
                ipc.invoke('cloud-link-status').catch(() => null),
                ipc.invoke('license-get-info').catch(() => null),
            ]);
            if (!status) return;
            const cloudLicensed = status.cloudLicensed !== false && (!licInfo || !licInfo.services || licInfo.services.cloud !== false);
            if (!cloudLicensed) return;
            const isSecondary = status.isHub === false;
            const revokedByAdmin = Boolean(status.revokedByAdmin) || /device_revoked_by_admin/i.test(String(status.error || status.lastError || ''));
            const authBroken = revokedByAdmin || /device_auth_required|device_revoked_by_admin|401|403|unauthorized/i.test(String(status.error || status.lastError || ''));
            const needsSafeRelink = (isSecondary && !status.configured) || authBroken;
            if (!needsSafeRelink) return;
            if (revokedByAdmin) {
                if (titleEl) titleEl.textContent = 'تم فصل هذا الجهاز من لوحة الإدارة';
                if (descEl) descEl.textContent = 'لإعادة ربط الجهاز ودمج أي فواتير محلية بأمان، أدخل رمز ربط جديد (XXXX-XXXX) من الجهاز الرئيسي أو لوحة الإدارة.';
                if (autoBtn) autoBtn.hidden = true;
                if (dividerEl) dividerEl.hidden = true;
            } else if (authBroken && titleEl) {
                titleEl.textContent = 'تعذر توثيق هذا الجهاز مع السحابة';
            }
            card.hidden = false;
        } catch (_) {
            return;
        }

        toggleBtn.addEventListener('click', () => {
            const nextOpen = panel.hidden;
            panel.hidden = !nextOpen;
            toggleBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
            if (nextOpen) setTimeout(() => codeInp.focus(), 60);
        });

        if (autoBtn) autoBtn.addEventListener('click', async () => {
            const origAutoHtml = autoBtn.innerHTML;
            autoBtn.disabled = true;
            submitBtn.disabled = true;
            codeInp.disabled = true;
            autoBtn.innerHTML = '<i class="ph-bold ph-spinner-gap ph-spin"></i> جارٍ الربط التلقائي…';
            setRelinkResult('info', 'جارٍ التواصل مع الجهاز الرئيسي واستعادة الربط السحابي ودمج الفواتير بأمان…');
            try {
                const result = await ipc.invoke('cloud-auto-relink-via-hub');
                if (!result || result.success !== true) {
                    if (result && result.error === 'device_revoked_by_admin') {
                        autoBtn.hidden = true;
                        if (dividerEl) dividerEl.hidden = true;
                        if (titleEl) titleEl.textContent = 'تم فصل هذا الجهاز من لوحة الإدارة';
                    }
                    throw new Error(friendlyLoginRelinkError(result && result.error));
                }
                await handleRelinkSuccess(result);
            } catch (err) {
                setRelinkResult('error', (err && err.message) || 'تعذر الربط التلقائي.');
            } finally {
                autoBtn.disabled = false;
                submitBtn.disabled = false;
                codeInp.disabled = false;
                autoBtn.innerHTML = origAutoHtml;
            }
        });

        codeInp.addEventListener('input', () => {
            const cleaned = codeInp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
            codeInp.value = cleaned.length > 4 ? cleaned.slice(0, 4) + '-' + cleaned.slice(4) : cleaned;
        });

        codeInp.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                submitBtn.click();
            }
        });

        submitBtn.addEventListener('click', async () => {
            const rawCode = codeInp.value.trim().toUpperCase();
            if (rawCode.replace(/[^A-Z0-9]/g, '').length < 6) {
                setRelinkResult('error', 'يرجى إدخال رمز ربط صحيح (مثال: XXXX-XXXX).');
                codeInp.focus();
                return;
            }
            const origSubmitHtml = submitBtn.innerHTML;
            submitBtn.disabled = true;
            if (autoBtn) autoBtn.disabled = true;
            codeInp.disabled = true;
            submitBtn.innerHTML = '<i class="ph-bold ph-spinner-gap ph-spin"></i> جارٍ الدمج…';
            setRelinkResult('info', 'جارٍ أخذ نسخة احتياطية تلقائية ورفع ودمج جميع الفواتير المحلية مع السحابة… يرجى عدم إغلاق التطبيق.');
            try {
                const hostname = await ipc.invoke('get-hostname').catch(() => 'POS');
                const result = await ipc.invoke('cloud-relink-merge-pairing', {
                    code: rawCode,
                    deviceName: hostname,
                });
                if (!result || result.success !== true) {
                    throw new Error(friendlyLoginRelinkError(result && result.error));
                }
                await handleRelinkSuccess(result);
            } catch (err) {
                setRelinkResult('error', `تعذر الدمج (بياناتك المحلية محفوظة بالكامل ولم تُمس): ${err && err.message ? err.message : 'خطأ غير متوقع'}`);
            } finally {
                submitBtn.disabled = false;
                if (autoBtn) autoBtn.disabled = false;
                codeInp.disabled = false;
                submitBtn.innerHTML = origSubmitHtml;
            }
        });
    };

    setTimeout(async () => {
        try {
            const ipc = getIpc();
            if (!ipc) return;
            const access = await ipc.invoke('license-evaluate-access');
            if (!access.ok) {
                const lock = access.lock ? '?lock=' + encodeURIComponent(access.lock) : '';
                window.location.href = 'activation.html' + lock;
                return;
            }
            void syncLegacyOwnerAccount();
            void initLoginRelinkCard();
        } catch (_) {}
    }, 0);

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const uVal = userInp.value.trim();
        const pVal = pwdInp.value.trim();

        errBox.style.display = 'none';

        // Visual Loading
        const origHTML = btnSubmit.innerHTML;
        btnSubmit.innerHTML = '<i class="ph-fill ph-spinner-gap ph-spin"></i> جاري المصادقة...';
        btnSubmit.style.pointerEvents = 'none';

        let authenticatedUser = null;
        let hasSyncedOwner = false;

        // 1. Primary encrypted SQLite auth (Owner account + all synced restaurant employees)
        const ipc = getIpc();
        if (ipc) {
            try {
                const auth = await ipc.invoke('auth-employee-login', { username: uVal, password: pVal });
                hasSyncedOwner = Boolean(auth && auth.hasOwnerAccount);
                if (auth && auth.success && auth.employee) {
                    if (auth.employee.isOwner || auth.employee.role === 'المدير العام') {
                        const ownerUsername = auth.employee.username || uVal;
                        const ownerName = auth.employee.name || 'المدير العام';
                        localStorage.setItem('admin_username', ownerUsername);
                        localStorage.setItem('admin_fullname', ownerName);
                        localStorage.removeItem('admin_pwd');
                        authenticatedUser = {
                            username: ownerName,
                            name: ownerName,
                            loginUsername: ownerUsername,
                            displayName: ownerName,
                            role: 'المدير العام',
                            avatar: 'avatar.svg',
                            empId: 'owner',
                            isOwner: true,
                        };
                    } else {
                        authenticatedUser = {
                            username: auth.employee.name,
                            name: auth.employee.name,
                            displayName: auth.employee.name,
                            loginUsername: uVal,
                            role: auth.employee.role,
                            avatar: auth.employee.avatar || 'avatar.svg',
                            empId: auth.employee.id,
                        };
                    }
                }
            } catch (err) {
                console.error('Login DB Error:', err);
            }
        }

        // 2. Legacy localStorage fallback ONLY on unmigrated Hub before owner_account is stored
        if (!authenticatedUser && !hasSyncedOwner) {
            const adminUser = (localStorage.getItem('admin_username') || '').trim();
            const adminPwd  = (localStorage.getItem('admin_pwd') || '').trim();
            if (adminUser && adminPwd && uVal === adminUser && pVal === adminPwd) {
                if (ipc) {
                    try {
                        const mig = await ipc.invoke('auth-sync-owner-account', {
                            username: adminUser,
                            password: adminPwd,
                            fullName: (localStorage.getItem('admin_fullname') || '').trim() || 'المدير العام',
                        });
                        if (mig && mig.success) localStorage.removeItem('admin_pwd');
                    } catch (_) {}
                }
                const ownerFullName = (localStorage.getItem('admin_fullname') || '').trim() || 'المدير العام';
                authenticatedUser = {
                    username: ownerFullName,
                    name: ownerFullName,
                    loginUsername: adminUser,
                    displayName: ownerFullName,
                    role: 'المدير العام',
                    avatar: 'avatar.svg',
                    empId: 'owner',
                    isOwner: true,
                };
            }
        }

        if (authenticatedUser) {
            setTimeout(() => {
                localStorage.setItem('currentUser', JSON.stringify(authenticatedUser));
                // نظّف الـ URL من معامل switch عند النجاح
                window.location.href = 'index.html';
            }, 800);
        } else {
            // Fail
            btnSubmit.innerHTML = origHTML;
            btnSubmit.style.pointerEvents = 'auto';

            errBox.style.display = 'block';
            pwdInp.value = ''; // clear password
            pwdInp.focus();

            const box = document.querySelector('.login-box');
            if (box) {
                box.style.opacity = '1';
                box.style.animation = 'none';
            }
        }
    });

});
