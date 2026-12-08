
    // --- Firebase manager device approval ---
    const deviceApprovalCard = document.getElementById('firebase-device-approval-card');
    if (deviceApprovalCard) {
        let currentSettingsUser = null;
        try { currentSettingsUser = JSON.parse(localStorage.getItem('currentUser') || 'null'); } catch (_) {}
        const currentRole = String(currentSettingsUser && currentSettingsUser.role || '').trim().toLowerCase();
        const isDeviceApprover = ['المدير العام', 'مدير نظام', 'owner', 'manager'].includes(currentRole);
        if (!isDeviceApprover) {
            deviceApprovalCard.style.display = 'none';
        } else {
            const statusEl = document.getElementById('firebase-device-approval-status');
            const listEl = document.getElementById('firebase-device-requests-list');
            const refreshEl = document.getElementById('btn-firebase-device-requests-refresh');

            const showApprovalStatus = (message, isError = false) => {
                if (!statusEl) return;
                statusEl.textContent = message;
                statusEl.style.color = isError ? '#ef4444' : 'var(--text-muted)';
            };

            const renderDeviceRequests = (requests) => {
                if (!listEl) return;
                listEl.replaceChildren();
                if (!requests.length) {
                    const empty = document.createElement('p');
                    empty.textContent = 'لا توجد طلبات اعتماد أجهزة معلّقة.';
                    empty.style.cssText = 'color:var(--text-muted);font-size:0.9rem;padding:12px 0;';
                    listEl.appendChild(empty);
                    return;
                }
                for (const request of requests) {
                    const row = document.createElement('div');
                    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:14px;border:1px solid var(--border-light);border-radius:10px;background:rgba(0,0,0,0.12);';
                    const info = document.createElement('div');
                    info.style.cssText = 'display:grid;gap:4px;min-width:180px;flex:1;';
                    const name = document.createElement('strong');
                    name.textContent = request.deviceName || 'جهاز جديد';
                    const details = document.createElement('small');
                    details.textContent = 'الإصدار: ' + (request.appVersion || 'غير معروف')
                        + ' · المعرّف: ' + String(request.deviceId || '').slice(0, 16);
                    details.style.color = 'var(--text-muted)';
                    info.append(name, details);
                    const actions = document.createElement('div');
                    actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
                    const approve = document.createElement('button');
                    approve.type = 'button';
                    approve.className = 'btn btn-primary';
                    approve.textContent = 'موافقة';
                    approve.style.background = '#16a34a';
                    const reject = document.createElement('button');
                    reject.type = 'button';
                    reject.className = 'btn btn-primary';
                    reject.textContent = 'رفض';
                    reject.style.background = '#dc2626';
                    const runAction = async (kind) => {
                        approve.disabled = true;
                        reject.disabled = true;
                        showApprovalStatus(kind === 'approve' ? 'جارٍ اعتماد الجهاز...' : 'جارٍ رفض الطلب...');
                        try {
                            const result = kind === 'approve'
                                ? await window.api.approveFirebaseDevice(request.requestId)
                                : await window.api.rejectFirebaseDevice(request.requestId);
                            if (!result || !result.success) {
                                showApprovalStatus('تعذر تنفيذ العملية: ' + (result && result.code || 'unknown_error'), true);
                            } else {
                                showApprovalStatus(kind === 'approve' ? 'تم اعتماد الجهاز.' : 'تم رفض الطلب.');
                            }
                        } catch (error) {
                            showApprovalStatus('تعذر الاتصال بخدمة اعتماد الأجهزة.', true);
                        }
                        await refreshDeviceRequests();
                    };
                    approve.addEventListener('click', () => runAction('approve'));
                    reject.addEventListener('click', () => runAction('reject'));
                    actions.append(approve, reject);
                    row.append(info, actions);
                    listEl.appendChild(row);
                }
            };

            async function refreshDeviceRequests() {
                if (refreshEl) refreshEl.disabled = true;
                showApprovalStatus('جارٍ تحميل طلبات الأجهزة...');
                try {
                    const result = await window.api.listFirebaseDeviceRequests();
                    if (!result || !result.success) {
                        showApprovalStatus('تعذر تحميل الطلبات: ' + (result && result.code || 'unknown_error'), true);
                        renderDeviceRequests([]);
                        return;
                    }
                    renderDeviceRequests(result.requests || []);
                    showApprovalStatus('عدد الطلبات المعلّقة: ' + (result.requests || []).length);
                } catch (error) {
                    showApprovalStatus('خدمة اعتماد الأجهزة غير متاحة على هذا الجهاز.', true);
                    renderDeviceRequests([]);
                } finally {
                    if (refreshEl) refreshEl.disabled = false;
                }
            }

            if (refreshEl) refreshEl.addEventListener('click', refreshDeviceRequests);
            refreshDeviceRequests();
        }
    }
