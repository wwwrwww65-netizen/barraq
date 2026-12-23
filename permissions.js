document.addEventListener('DOMContentLoaded', () => {

    // --- State and Default Data ---
    const STORAGE_KEY = 'system_roles';
    let roles = [];
    let currentRoleIndex = null;

    const PROMOTION_PERM_KEYS = [
        'promotions_access', 'promotions_create', 'promotions_edit',
        'promotions_toggle', 'promotions_delete'
    ];
    const PROMOTION_CHILD_KEYS = [
        'promotions_create', 'promotions_edit', 'promotions_toggle', 'promotions_delete'
    ];
    const SAFE_PERM_KEYS = [
        'safe_view', 'drawer_drop', 'safe_manage', 'safe_withdraw', 'shift_close', 'day_close'
    ];
    const SAFE_VIEW_CHILD_KEYS = [
        'safe_manage', 'safe_withdraw'
    ];
    const KITCHEN_PERM_KEYS = [
        'kitchen_access', 'kitchen_receive', 'kitchen_handover', 'kitchen_reports'
    ];
    const KITCHEN_CHILD_KEYS = [
        'kitchen_receive', 'kitchen_handover', 'kitchen_reports'
    ];

    const defaultRoles = [
        {
            name: "المدير العام (Super Admin)",
            icon: "ph-crown",
            desc: "صلاحيات مطلقة غير مقيدة",
            perms: { 
                pos_access: true, pos_discount: true, pos_return: true, sales_access: true, sales_view_all: true,
                promotions_access: true, promotions_create: true, promotions_edit: true,
                promotions_toggle: true, promotions_delete: true,
                safe_view: true, drawer_drop: true, safe_manage: true, safe_withdraw: true,
                shift_close: true, day_close: true,
                kitchen_access: true, kitchen_receive: true, kitchen_handover: true, kitchen_reports: true,
                menu_manage: true, inv_manage: true, hr_manage: true, stats_access: true, sys_admin: true,
                fatora_access: true
            }
        },
        {
            name: "كاشير نقطة البيع (Cashier)",
            icon: "ph-monitor",
            desc: "إنطباع واستقبال طلبات الزبائن",
            perms: { 
                pos_access: true, pos_discount: false, pos_return: false, sales_access: false, sales_view_all: false,
                promotions_access: false, promotions_create: false, promotions_edit: false,
                promotions_toggle: false, promotions_delete: false,
                safe_view: false, drawer_drop: false, safe_manage: false, safe_withdraw: false,
                shift_close: true, day_close: true,
                kitchen_access: false, kitchen_receive: false, kitchen_handover: false, kitchen_reports: false,
                menu_manage: false, inv_manage: false, hr_manage: false, stats_access: false, sys_admin: false,
                fatora_access: false
            }
        },
        {
            name: "مشرف المشتريات والمخازن",
            icon: "ph-package",
            desc: "توريد الأغذية ومراقبة الاستهلاك",
            perms: { 
                pos_access: false, pos_discount: false, pos_return: false, sales_access: false, sales_view_all: false,
                promotions_access: false, promotions_create: false, promotions_edit: false,
                promotions_toggle: false, promotions_delete: false,
                safe_view: false, drawer_drop: false, safe_manage: false, safe_withdraw: false,
                shift_close: false, day_close: false,
                kitchen_access: true, kitchen_receive: true, kitchen_handover: true, kitchen_reports: true,
                menu_manage: true, inv_manage: true, hr_manage: false, stats_access: false, sys_admin: false,
                fatora_access: false
            }
        },
        {
            name: "مسؤول الفوترة والزكاة",
            icon: "ph-link",
            desc: "منصة فوترة / ZATCA دون صلاحيات محاسبة كاملة",
            perms: {
                pos_access: false, pos_discount: false, pos_return: false, sales_access: false, sales_view_all: false,
                promotions_access: false, promotions_create: false, promotions_edit: false,
                promotions_toggle: false, promotions_delete: false,
                safe_view: false, drawer_drop: false, safe_manage: false, safe_withdraw: false,
                shift_close: false, day_close: false,
                kitchen_access: false, kitchen_receive: false, kitchen_handover: false, kitchen_reports: false,
                menu_manage: false, inv_manage: false, hr_manage: false, stats_access: false, sys_admin: false,
                fatora_access: true
            }
        }
    ];

    // --- Initialization ---
    function init() {
        const stored = localStorage.getItem(STORAGE_KEY);
        if(!stored) {
            roles = defaultRoles;
            saveRoles();
        } else {
            roles = JSON.parse(stored);
            let migrated = false;
            roles.forEach((r) => {
                if (!r.perms) { r.perms = {}; migrated = true; }
                if (r.perms.fatora_access === undefined) {
                    r.perms.fatora_access = r.perms.hr_manage === true;
                    migrated = true;
                }
                const isSuperRole = typeof r.name === 'string' && (
                    r.name === 'المدير العام' ||
                    r.name.includes('Super Admin') ||
                    r.name.includes('المدير العام')
                );
                PROMOTION_PERM_KEYS.forEach((pk) => {
                    if (r.perms[pk] === undefined) {
                        r.perms[pk] = isSuperRole;
                        migrated = true;
                    }
                });
                const isAccManager = isSuperRole || r.perms.hr_manage === true;
                const isOpsOrFinance = isSuperRole || r.perms.sys_admin === true || r.perms.pos_access === true || r.perms.sales_access === true || r.perms.hr_manage === true;
                const isKitchenDefault = isSuperRole || r.perms.inv_manage === true;
                if (r.perms.safe_view === undefined) { r.perms.safe_view = isAccManager; migrated = true; }
                if (r.perms.drawer_drop === undefined) { r.perms.drawer_drop = isAccManager; migrated = true; }
                if (r.perms.safe_manage === undefined) { r.perms.safe_manage = isAccManager; migrated = true; }
                if (r.perms.safe_withdraw === undefined) { r.perms.safe_withdraw = isSuperRole; migrated = true; }
                if (r.perms.shift_close === undefined) { r.perms.shift_close = isOpsOrFinance; migrated = true; }
                if (r.perms.day_close === undefined) { r.perms.day_close = isOpsOrFinance; migrated = true; }
                KITCHEN_PERM_KEYS.forEach((pk) => {
                    if (r.perms[pk] === undefined) {
                        r.perms[pk] = isKitchenDefault;
                        migrated = true;
                    }
                });
                if (r.perms.sales_view_all === undefined) { r.perms.sales_view_all = isSuperRole || r.perms.sys_admin === true; migrated = true; }
            });
            if (migrated) saveRoles();
        }
        renderRolesList();
    }

    function reloadRolesFromNetworkSync(ev) {
        const keys = (ev && ev.detail && Array.isArray(ev.detail.keys)) ? ev.detail.keys : null;
        if (keys && !keys.includes(STORAGE_KEY)) return;
        try {
            const latestRaw = localStorage.getItem(STORAGE_KEY);
            if (!latestRaw) return;
            const parsed = JSON.parse(latestRaw);
            if (!Array.isArray(parsed)) return;
            const prevSelectedName = (currentRoleIndex !== null && roles[currentRoleIndex]) ? roles[currentRoleIndex].name : null;
            roles = parsed;
            if (prevSelectedName) {
                const nextIdx = roles.findIndex((r) => r && r.name === prevSelectedName);
                if (nextIdx >= 0) {
                    selectRole(nextIdx);
                    return;
                }
                currentRoleIndex = null;
                if (emptyState) emptyState.style.display = '';
                if (editorCard) editorCard.style.display = 'none';
            }
            renderRolesList();
        } catch (_) {}
    }
    window.addEventListener('mc-settings-updated', reloadRolesFromNetworkSync);
    window.addEventListener('storage', reloadRolesFromNetworkSync);

    // --- Rendering ---
    function renderRolesList() {
        const container = document.getElementById('roles-container');
        container.innerHTML = ''; // Clear

        roles.forEach((r, idx) => {
            const el = document.createElement('div');
            el.className = `role-item ${idx === currentRoleIndex ? 'active' : ''}`;
            el.innerHTML = `
                <div class="role-icon"><i class="ph-fill ${r.icon || 'ph-user-gear'}"></i></div>
                <div class="role-info">
                    <h4>${r.name}</h4>
                    <p>${r.desc || 'مستخدم مخصص'}</p>
                </div>
            `;
            el.addEventListener('click', () => selectRole(idx));
            container.appendChild(el);
        });
    }

    // --- Selection and Matrix ---
    const emptyState = document.getElementById('empty-state-card');
    const editorCard = document.getElementById('editor-card');
    const editingTitle = document.getElementById('editing-role-name');

    const permKeys = [
        'pos_access', 'pos_discount', 'pos_return', 'sales_access', 'sales_view_all',
        'promotions_access', 'promotions_create', 'promotions_edit', 'promotions_toggle', 'promotions_delete',
        'safe_view', 'drawer_drop', 'safe_manage', 'safe_withdraw', 'shift_close', 'day_close',
        'kitchen_access', 'kitchen_receive', 'kitchen_handover', 'kitchen_reports',
        'menu_manage', 'inv_manage', 'hr_manage', 'stats_access', 'sys_admin', 'fatora_access'
    ];

    // Smart dependency between sales_access and sales_view_all
    const salesAccessCheckbox = document.getElementById('p_sales_access');
    const salesViewAllCheckbox = document.getElementById('p_sales_view_all');
    if (salesAccessCheckbox && salesViewAllCheckbox) {
        salesAccessCheckbox.addEventListener('change', () => {
            if (!salesAccessCheckbox.checked) salesViewAllCheckbox.checked = false;
        });
        salesViewAllCheckbox.addEventListener('change', () => {
            if (salesViewAllCheckbox.checked) salesAccessCheckbox.checked = true;
        });
    }

    // Smart dependency between promotions_access and its 4 sub-actions
    const promoAccessCheckbox = document.getElementById('p_promotions_access');
    if (promoAccessCheckbox) {
        promoAccessCheckbox.addEventListener('change', () => {
            if (!promoAccessCheckbox.checked) {
                PROMOTION_CHILD_KEYS.forEach((ck) => {
                    const el = document.getElementById(`p_${ck}`);
                    if (el) el.checked = false;
                });
            }
        });
    }
    PROMOTION_CHILD_KEYS.forEach((ck) => {
        const el = document.getElementById(`p_${ck}`);
        if (el) {
            el.addEventListener('change', () => {
                if (el.checked && promoAccessCheckbox) {
                    promoAccessCheckbox.checked = true;
                }
            });
        }
    });

    // Smart dependency between safe_view and safe_manage/safe_withdraw (drawer_drop remains independent for blind cash drops)
    const safeViewCheckbox = document.getElementById('p_safe_view');
    if (safeViewCheckbox) {
        safeViewCheckbox.addEventListener('change', () => {
            if (!safeViewCheckbox.checked) {
                SAFE_VIEW_CHILD_KEYS.forEach((ck) => {
                    const el = document.getElementById(`p_${ck}`);
                    if (el) el.checked = false;
                });
            }
        });
    }
    SAFE_VIEW_CHILD_KEYS.forEach((ck) => {
        const el = document.getElementById(`p_${ck}`);
        if (el) {
            el.addEventListener('change', () => {
                if (el.checked && safeViewCheckbox) {
                    safeViewCheckbox.checked = true;
                }
            });
        }
    });

    // Smart dependency between kitchen_access and its 3 sub-actions
    const kitchenAccessCheckbox = document.getElementById('p_kitchen_access');
    if (kitchenAccessCheckbox) {
        kitchenAccessCheckbox.addEventListener('change', () => {
            if (!kitchenAccessCheckbox.checked) {
                KITCHEN_CHILD_KEYS.forEach((ck) => {
                    const el = document.getElementById(`p_${ck}`);
                    if (el) el.checked = false;
                });
            }
        });
    }
    KITCHEN_CHILD_KEYS.forEach((ck) => {
        const el = document.getElementById(`p_${ck}`);
        if (el) {
            el.addEventListener('change', () => {
                if (el.checked && kitchenAccessCheckbox) {
                    kitchenAccessCheckbox.checked = true;
                }
            });
        }
    });

    function selectRole(idx) {
        currentRoleIndex = idx;
        const role = roles[idx];
        
        renderRolesList(); // re-render to update active class

        // Show editor
        emptyState.style.display = 'none';
        editorCard.style.display = 'flex';
        
        editingTitle.innerText = role.name;

        // Apply checkboxes
        permKeys.forEach(k => {
            const el = document.getElementById(`p_${k}`);
            if (el) el.checked = role.perms[k] === true;
        });

        // If it's Super Admin, maybe visually lock them? We'll just let them edit for now
        if(role.name.includes('Super Admin')) {
            editingTitle.innerHTML = role.name + ' <span style="font-size:11px; background:rgba(239,68,68,0.2); color:#ef4444; padding:3px 8px; border-radius:12px; margin-right:10px;">احذر عند التعديل!</span>';
        }
    }

    // --- Save Logic ---
    function saveRoles() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(roles));
    }

    document.getElementById('btn-save-matrix').addEventListener('click', () => {
        if(currentRoleIndex === null) return;
        
        const btn = document.getElementById('btn-save-matrix');
        const origText = btn.innerHTML;
        btn.innerHTML = '<i class="ph-fill ph-spinner-gap ph-spin"></i> جاري تحديث الصلاحيات...';
        btn.style.pointerEvents = 'none';

        setTimeout(() => {
            // Collect booleans
            permKeys.forEach(k => {
                const el = document.getElementById(`p_${k}`);
                if (el) roles[currentRoleIndex].perms[k] = el.checked;
            });
            // Guarantee consistency: viewing all cashiers' sales implies sales_access
            if (roles[currentRoleIndex].perms.sales_view_all === true) {
                roles[currentRoleIndex].perms.sales_access = true;
            }
            // Guarantee consistency: any promotion action implies page access
            if (PROMOTION_CHILD_KEYS.some(ck => roles[currentRoleIndex].perms[ck] === true)) {
                roles[currentRoleIndex].perms.promotions_access = true;
            }
            // Guarantee consistency: managing/withdrawing from Main Safe implies viewing Main Safe
            if (SAFE_VIEW_CHILD_KEYS.some(ck => roles[currentRoleIndex].perms[ck] === true)) {
                roles[currentRoleIndex].perms.safe_view = true;
            }
            // Guarantee consistency: any kitchen sub-action implies kitchen_access
            if (KITCHEN_CHILD_KEYS.some(ck => roles[currentRoleIndex].perms[ck] === true)) {
                roles[currentRoleIndex].perms.kitchen_access = true;
            }
            
            saveRoles();
            
            btn.innerHTML = origText;
            btn.style.pointerEvents = 'auto';
            alert('تم تشفير وحفظ الصلاحيات بنجاح. ستطبق على المستخدمين المعنيين فور تسجيل دخولهم.');
        }, 800);
    });

    // --- Add New Role Modal ---
    const modal = document.getElementById('add-role-modal');
    const nameInput = document.getElementById('new-role-name');
    
    document.getElementById('btn-add-new-role').addEventListener('click', () => {
        window.openModalLayer(modal, '#new-role-name');
    });

    document.getElementById('close-role-modal').addEventListener('click', () => {
        window.closeModalLayer(modal);
    });

    modal.addEventListener('click', (e) => {
        if(e.target === modal) window.closeModalLayer(modal);
    });

    document.getElementById('btn-save-new-role').addEventListener('click', () => {
        const val = nameInput.value.trim();
        if(!val) return alert('الرجاء إدخال اسم للدور الوظيفي');

        roles.push({
            name: val,
            icon: "ph-user", // generic
            desc: "دور وظيفي مخصص",
            perms: { 
                pos_access: false, pos_discount: false, pos_return: false, sales_access: false, sales_view_all: false,
                promotions_access: false, promotions_create: false, promotions_edit: false,
                promotions_toggle: false, promotions_delete: false,
                safe_view: false, drawer_drop: false, safe_manage: false, safe_withdraw: false,
                shift_close: false, day_close: false,
                kitchen_access: false, kitchen_receive: false, kitchen_handover: false, kitchen_reports: false,
                menu_manage: false, inv_manage: false, hr_manage: false, stats_access: false, sys_admin: false,
                fatora_access: false
            }
        });

        saveRoles();
        window.closeModalLayer(modal);
        nameInput.value = '';
        
        // Select the newly added role automatically
        selectRole(roles.length - 1);
        
        // Scroll to bottom of roles list (optional, but good UX)
        const container = document.getElementById('roles-container');
        container.scrollTop = container.scrollHeight;
    });

    // Run!
    init();
});
