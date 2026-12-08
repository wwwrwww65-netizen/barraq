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

    setTimeout(async () => {
        try {
            const { ipcRenderer } = require('electron');
            const access = await ipcRenderer.invoke('license-evaluate-access');
            if (!access.ok) {
                const lock = access.lock ? '?lock=' + encodeURIComponent(access.lock) : '';
                window.location.href = 'activation.html' + lock;
            }
        } catch (_) {}
    }, 0);

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const adminUser = localStorage.getItem('admin_username') || '';
        const adminPwd  = localStorage.getItem('admin_pwd') || '';

        const uVal = userInp.value.trim();
        const pVal = pwdInp.value.trim();

        errBox.style.display = 'none';

        // Visual Loading
        const origHTML = btnSubmit.innerHTML;
        btnSubmit.innerHTML = '<i class="ph-fill ph-spinner-gap ph-spin"></i> جاري المصادقة...';
        btnSubmit.style.pointerEvents = 'none';

        let authenticatedUser = null;

        if (adminUser && adminPwd && uVal === adminUser && pVal === adminPwd) {
            authenticatedUser = { username: 'المدير العام System Admin', role: 'المدير العام', avatar: 'avatar.svg' };
        } else {
            // Ensure Database Auth for Staff
            try {
                const { ipcRenderer } = require('electron');
                const auth = await ipcRenderer.invoke('auth-employee-login', { username: uVal, password: pVal });
                if (auth && auth.success && auth.employee) {
                    authenticatedUser = {
                        username: auth.employee.name,
                        role: auth.employee.role,
                        avatar: auth.employee.avatar || 'avatar.svg',
                        empId: auth.employee.id
                    };
                }
            } catch (err) {
                console.error('Login DB Error:', err);
            }
        }

        if (!authenticatedUser && !isSwitchMode && window.api && typeof window.api.signInFirebaseEmployee === 'function') {
            try {
                const cloudAuth = await window.api.signInFirebaseEmployee({ username: uVal, password: pVal });
                if (cloudAuth && cloudAuth.success) {
                    let enrollment = await window.api.getFirebaseDeviceEnrollmentStatus();
                    if (enrollment && enrollment.status === 'not_requested') {
                        enrollment = await window.api.requestFirebaseDeviceEnrollment({
                            deviceName: navigator.userAgent,
                            appVersion: 'desktop'
                        });
                    }
                    btnSubmit.innerHTML = origHTML;
                    btnSubmit.style.pointerEvents = 'auto';
                    errBox.style.display = 'block';
                    if (enrollment && enrollment.status === 'approved') {
                        errBox.textContent = 'تم تسجيل موافقة المدير على هذا الجهاز، لكن الدخول عن بُعد ينتظر استكمال التحقق الآمن من هوية الجهاز ومزامنة البيانات. يمكنك استخدام الجهاز المحلي أو شبكة LAN حالياً.';
                    } else if (enrollment && enrollment.success) {
                        errBox.textContent = 'تم التحقق من الحساب وإرسال طلب اعتماد هذا الجهاز إلى المدير. لن يُسمح بالدخول حتى موافقة المدير وتفعيل المزامنة.';
                    } else {
                        errBox.textContent = 'تم التحقق من الحساب، لكن تعذر إرسال طلب اعتماد الجهاز. تحقق من اتصال الإنترنت وقواعد Firestore.';
                    }
                    pwdInp.value = '';
                    return;
                }
            } catch (cloudError) {
                console.warn('Firebase sign-in fallback unavailable:', cloudError && cloudError.message);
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
            box.style.animation = 'none';
            setTimeout(() => { box.style.animation = 'slideUpFade 0.4s reverse forwards'; }, 10);
            setTimeout(() => { box.style.animation = 'slideUpFade 0.4s forwards'; }, 400);
        }
    });

});
