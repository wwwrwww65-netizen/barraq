document.addEventListener('DOMContentLoaded', async () => {
    const form      = document.getElementById('loginForm');
    const userInp   = document.getElementById('username');
    const pwdInp    = document.getElementById('password');
    const errBox    = document.getElementById('login-error');
    const btnSubmit = document.getElementById('btn-login-submit');

    // Make sure we are logged out fully when visiting login page
    localStorage.removeItem('currentUser');
    localStorage.removeItem('cloudEmployeeSession');
    let localLicenseAccess = false;
    let cloudEmployeeLogin = false;
    let localFallbackUser = null;
    try {
        const { ipcRenderer } = require('electron');
        const access = await ipcRenderer.invoke('license-evaluate-access');
        localLicenseAccess = !!(access && access.ok);
    } catch (_) {}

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

        if (localLicenseAccess) {
            const adminUser = localStorage.getItem('admin_username') || '';
            const adminPwd  = localStorage.getItem('admin_pwd') || '';
            if (adminUser && adminPwd && uVal === adminUser && pVal === adminPwd) {
                authenticatedUser = { username: 'المدير العام System Admin', role: 'المدير العام', avatar: 'avatar.svg' };
            } else {
                // Keep the existing local SQLite/LAN employee login when this device has a valid local license.
                try {
                    const { ipcRenderer } = require('electron');
                    const auth = await ipcRenderer.invoke('auth-employee-login', { username: uVal, password: pVal });
                    if (auth && auth.success && auth.employee) {
                        const localUser = {
                            username: auth.employee.name,
                            role: auth.employee.role,
                            avatar: auth.employee.avatar || 'avatar.svg',
                            empId: auth.employee.id
                        };
                        if (auth.employee.firebaseUid) localFallbackUser = localUser;
                        else authenticatedUser = localUser;
                    }
                } catch (err) {
                    console.error('Login DB Error:', err);
                }
            }
        }

        if (!authenticatedUser && !isSwitchMode && window.api && typeof window.api.signInFirebaseEmployee === 'function') {
            try {
                const cloudAuth = await window.api.signInFirebaseEmployee({ username: uVal, password: pVal });
                if (cloudAuth && cloudAuth.success && cloudAuth.employee) {
                    cloudEmployeeLogin = true;
                    authenticatedUser = {
                        username: cloudAuth.employee.name || uVal,
                        role: cloudAuth.employee.role || 'cashier',
                        avatar: 'avatar.svg',
                        empId: cloudAuth.employee.id || ''
                    };
                } else if (cloudAuth && !['invalid_credentials', 'too_many_attempts', 'network_error', 'auth_service_unavailable'].includes(cloudAuth.code)) {
                    const messages = {
                        device_approval_pending: 'تم إرسال طلب اعتماد هذا الجهاز إلى مدير المطعم. بعد الموافقة، سجّل الدخول مرة أخرى.',
                        device_request_denied: 'تعذر إرسال طلب اعتماد الجهاز؛ تحقق من اتصال الإنترنت وصلاحيات Firebase.',
                        device_request_failed: 'لم نتمكن من إرسال طلب اعتماد الجهاز. حاول مرة أخرى بعد قليل.',
                        device_request_already_exists: 'يوجد طلب اعتماد سابق لهذا الجهاز. راجع مدير المطعم.',
                        device_limit_reached: 'اكتمل عدد الأجهزة المسموح به لهذا المطعم. تواصل مع جهة إصدار الترخيص لزيادة العدد.',
                        restaurant_license_inactive: 'ترخيص المطعم منتهٍ أو موقوف. لا يمكن تسجيل الدخول من جهاز جديد.',
                        restaurant_license_missing: 'لم يتم العثور على ترخيص المطعم المرتبط بهذا الحساب.',
                        restaurant_license_missing_or_inactive: 'ترخيص المطعم غير موجود أو غير نشط.',
                        employee_disabled: 'تم إيقاف حساب هذا الموظف.',
                        employee_not_provisioned: 'هذا الحساب غير مرتبط بمطعم. اطلب من مدير المطعم إنشاء الحساب من لوحة الموظفين.',
                        employee_membership_missing: 'تعذر العثور على عضوية الموظف في المطعم.',
                        restaurant_binding_invalid: 'ربط حساب الموظف بترخيص المطعم غير صحيح. تواصل مع الدعم.',
                        device_enrollment_denied: 'رفضت قواعد أمان Firebase تسجيل هذا الجهاز. تحقق من نشر قواعد Firestore الصحيحة.',
                        device_counter_missing: 'عداد أجهزة المطعم غير مهيأ. يجب تهيئته من جهاز المدير.',
                        device_disabled: 'هذا الجهاز مسجل لكنه موقوف.',
                        device_already_claimed: 'معرّف هذا الجهاز مرتبط بحساب آخر.',
                        firestore_permission_denied: 'لا تسمح قواعد Firestore بالوصول. لم يتم اعتماد قواعد التسجيل التلقائي بعد.'
                    };
                    btnSubmit.innerHTML = origHTML;
                    btnSubmit.style.pointerEvents = 'auto';
                    errBox.style.display = 'block';
                    errBox.textContent = messages[cloudAuth.code] || 'تعذر إكمال تسجيل الدخول السحابي: ' + String(cloudAuth.code || 'unknown');
                    pwdInp.value = '';
                    return;
                } else if (cloudAuth && ['network_error', 'auth_service_unavailable'].includes(cloudAuth.code) && localFallbackUser && localLicenseAccess) {
                    // Previously licensed LAN/offline devices keep their local login during an outage.
                    authenticatedUser = localFallbackUser;
                }
            } catch (cloudError) {
                console.warn('Firebase sign-in fallback unavailable:', cloudError && cloudError.message);
                if (localFallbackUser && localLicenseAccess) authenticatedUser = localFallbackUser;
            }
        }

        if (authenticatedUser) {
            setTimeout(() => {
                localStorage.setItem('currentUser', JSON.stringify(authenticatedUser));
                if (cloudEmployeeLogin) localStorage.setItem('cloudEmployeeSession', '1');
                else localStorage.removeItem('cloudEmployeeSession');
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
            box.style.animation = 'none';
            setTimeout(() => { box.style.animation = 'slideUpFade 0.4s reverse forwards'; }, 10);
            setTimeout(() => { box.style.animation = 'slideUpFade 0.4s forwards'; }, 400);
        }
    });

});
