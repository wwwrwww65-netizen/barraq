/**
 * cashier-report-core.js — المحرك الموحّد لهوية الكاشير، الصلاحيات، الحسابات، وتقارير A4 PDF / Excel
 * يُستخدم في: orders.html، sales.html، cashier-report.html (وقابل للاستيراد في Node/Vitest للاختبار)
 */
(function (root) {
    'use strict';

    const DEFAULT_RESTAURANT_NAMES = new Set([
        'Mister Smart',
        'Mister Casher',
        'مطابخ ومحائذ Mister Casher',
    ]);

    const OWNER_EXPLICIT_ALIASES = new Set([
        'المدير العام system admin',
        'المدير العام',
        'المدير',
        'system admin',
        'super admin',
        'owner',
    ]);

    function normalizeText(value) {
        return String(value == null ? '' : value)
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
    }

    function cleanText(value) {
        return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    }

    function round2(n) {
        return Math.round((Number(n) || 0) * 100) / 100;
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function sanitizeFilenamePart(value, fallback) {
        const cleaned = String(value == null ? '' : value)
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
            .replace(/\s+/g, '_')
            .replace(/_+/g, '_')
            .replace(/^[._]+|[._]+$/g, '')
            .slice(0, 60);
        return cleaned || fallback || 'report';
    }

    function getStorage(storageOverride) {
        if (storageOverride) return storageOverride;
        try {
            if (typeof root !== 'undefined' && root.localStorage) return root.localStorage;
        } catch (_) {}
        return null;
    }

    function readJsonFromStorage(key, fallback, storageOverride) {
        const st = getStorage(storageOverride);
        if (!st || typeof st.getItem !== 'function') return fallback;
        try {
            const raw = st.getItem(key);
            if (!raw) return fallback;
            const parsed = JSON.parse(raw);
            return parsed == null ? fallback : parsed;
        } catch (_) {
            return fallback;
        }
    }

    function formatCurrency(amount) {
        const val = round2(amount);
        if (root && root.MisterCasherCurrency && typeof root.MisterCasherCurrency.format === 'function') {
            return root.MisterCasherCurrency.format(val);
        }
        return val.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }) + ' ر.س';
    }

    function formatNumber(amount) {
        const val = round2(amount);
        if (root && root.MisterCasherCurrency && typeof root.MisterCasherCurrency.formatNumber === 'function') {
            return root.MisterCasherCurrency.formatNumber(val);
        }
        return val.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
    }

    function cleanOwnerDisplayName(rawName) {
        let name = cleanText(rawName);
        if (!name) return 'المدير العام';
        if (normalizeText(name) === 'المدير العام system admin' || normalizeText(name) === 'system admin') {
            return 'المدير العام';
        }
        name = name.replace(/\s*system\s*admin\s*/gi, '').trim();
        return name || 'المدير العام';
    }

    function getOwnerMetaSync(ownerMeta, storageOverride) {
        const st = getStorage(storageOverride);
        const meta = ownerMeta && typeof ownerMeta === 'object' ? ownerMeta : {};
        const lsUsername = st && typeof st.getItem === 'function' ? cleanText(st.getItem('admin_username')) : '';
        const lsFullName = st && typeof st.getItem === 'function' ? cleanText(st.getItem('admin_fullname')) : '';
        const current = readJsonFromStorage('currentUser', null, st);
        const currentOwnerName = current && (current.isOwner === true || current.role === 'المدير العام')
            ? cleanText(current.displayName || current.name || '')
            : '';

        const username = cleanText(meta.username || lsUsername || (current && current.isOwner ? current.loginUsername : ''));
        const fullName = cleanOwnerDisplayName(meta.fullName || lsFullName || currentOwnerName || 'المدير العام');

        return {
            username,
            fullName,
        };
    }

    async function fetchOwnerMeta(storageOverride) {
        let remoteMeta = null;
        try {
            if (typeof root !== 'undefined' && typeof root.require === 'function') {
                const { ipcRenderer } = root.require('electron');
                if (ipcRenderer && typeof ipcRenderer.invoke === 'function') {
                    remoteMeta = await ipcRenderer.invoke('auth-get-owner-meta');
                }
            }
        } catch (_) {
            remoteMeta = null;
        }
        return getOwnerMetaSync(remoteMeta, storageOverride);
    }

    function getCurrentSessionUser(storageOverride, ownerMeta) {
        const raw = readJsonFromStorage('currentUser', null, storageOverride);
        const owner = getOwnerMetaSync(ownerMeta, storageOverride);
        if (!raw || typeof raw !== 'object') {
            return {
                id: '',
                name: '',
                loginUsername: '',
                role: '',
                isOwner: false,
            };
        }
        const role = cleanText(raw.role || '');
        const isOwner = raw.isOwner === true || role === 'المدير العام' || role.includes('Super Admin');
        if (isOwner) {
            return {
                id: 'owner',
                name: cleanOwnerDisplayName(raw.displayName || raw.name || owner.fullName || raw.username),
                loginUsername: cleanText(raw.loginUsername || owner.username || ''),
                role: role || 'المدير العام',
                isOwner: true,
            };
        }
        return {
            id: cleanText(raw.empId || raw.id || ''),
            name: cleanText(raw.displayName || raw.name || raw.username || ''),
            loginUsername: cleanText(raw.loginUsername || ''),
            role,
            isOwner: false,
        };
    }

    function isSuperRoleName(roleName) {
        const r = cleanText(roleName);
        if (!r) return false;
        return r === 'المدير العام' || r.includes('Super Admin') || r.includes('المدير العام');
    }

    function getCurrentRolePerms(storageOverride) {
        const current = readJsonFromStorage('currentUser', null, storageOverride);
        if (!current || typeof current !== 'object') return null;
        const roleName = cleanText(current.role || '');
        if (!roleName) return null;
        const roles = readJsonFromStorage('system_roles', [], storageOverride);
        if (!Array.isArray(roles)) return null;
        const roleObj = roles.find((r) => r && cleanText(r.name) === roleName);
        return roleObj && roleObj.perms && typeof roleObj.perms === 'object' ? roleObj.perms : null;
    }

    /**
     * معيار RBAC العالمي:
     * - المدير العام / المالك أو من يملك sys_admin أو sales_view_all يرى ويفلتر جميع الكواشير.
     * - الكاشير العادي (دون sales_view_all) يرى عملياته وتقاريره الشخصية فقط.
     */
    function canViewAllCashiers(storageOverride) {
        const current = readJsonFromStorage('currentUser', null, storageOverride);
        if (!current || typeof current !== 'object') return false;
        if (current.isOwner === true || isSuperRoleName(current.role)) return true;
        const perms = getCurrentRolePerms(storageOverride);
        if (!perms) return false;
        if (perms.sys_admin === true) return true;
        return perms.sales_view_all === true;
    }

    /**
     * حماية مسح سجل المبيعات: متاح فقط للمالك / المدير العام أو من يملك صلاحية إدارة النظام الكاملة.
     */
    function canClearSales(storageOverride) {
        const current = readJsonFromStorage('currentUser', null, storageOverride);
        if (!current || typeof current !== 'object') return false;
        if (current.isOwner === true || isSuperRoleName(current.role)) return true;
        const perms = getCurrentRolePerms(storageOverride);
        return Boolean(perms && perms.sys_admin === true);
    }

    function buildEmployeeIndexes(employees) {
        const byId = new Map();
        const byName = new Map();
        const byUsername = new Map();
        const list = Array.isArray(employees) ? employees : [];
        for (const emp of list) {
            if (!emp || typeof emp !== 'object') continue;
            const id = cleanText(emp.id);
            const name = cleanText(emp.name);
            const username = cleanText(emp.username);
            if (id) byId.set(id, emp);
            if (name) byName.set(normalizeText(name), emp);
            if (username) byUsername.set(normalizeText(username), emp);
        }
        return { byId, byName, byUsername };
    }

    function resolveCashierIdentity(rawObj, employees, ownerMeta, storageOverride) {
        const src = rawObj && typeof rawObj === 'object' ? rawObj : {};
        const owner = getOwnerMetaSync(ownerMeta, storageOverride);
        const idx = employees && employees.byId ? employees : buildEmployeeIndexes(employees);

        const rawId = cleanText(src.cashierId || src.empId || src.byId || '');
        const rawName = cleanText(src.cashier || src.emp || src.by || src.cashierName || src.createdBy || '');
        const rawUsername = cleanText(src.cashierUsername || '');
        const normName = normalizeText(rawName);
        const normUsername = normalizeText(rawUsername);
        const ownerNormName = normalizeText(owner.fullName);
        const ownerNormUser = normalizeText(owner.username);

        // 1) Explicit immutable ID match
        if (rawId) {
            if (normalizeText(rawId) === 'owner') {
                return {
                    key: 'owner',
                    id: 'owner',
                    name: owner.fullName,
                    role: 'المدير العام',
                    isOwner: true,
                    isFormer: false,
                    isUnknown: false,
                };
            }
            const empById = idx.byId.get(rawId);
            if (empById) {
                return {
                    key: 'emp:' + cleanText(empById.id),
                    id: cleanText(empById.id),
                    name: cleanText(empById.name || rawName || empById.username || 'موظف'),
                    role: cleanText(empById.role || ''),
                    isOwner: false,
                    isFormer: empById.status === 'end',
                    isUnknown: false,
                };
            }
        }

        // 2) Explicit owner alias or owner login username
        if (normName && (OWNER_EXPLICIT_ALIASES.has(normName) || (ownerNormUser && normName === ownerNormUser))) {
            return {
                key: 'owner',
                id: 'owner',
                name: owner.fullName,
                role: 'المدير العام',
                isOwner: true,
                isFormer: false,
                isUnknown: false,
            };
        }
        if (normUsername && ownerNormUser && normUsername === ownerNormUser) {
            return {
                key: 'owner',
                id: 'owner',
                name: owner.fullName,
                role: 'المدير العام',
                isOwner: true,
                isFormer: false,
                isUnknown: false,
            };
        }

        // 3) Match registered employee by name or username
        if (normName) {
            const empMatch = idx.byName.get(normName) || idx.byUsername.get(normName);
            if (empMatch) {
                return {
                    key: 'emp:' + cleanText(empMatch.id),
                    id: cleanText(empMatch.id),
                    name: cleanText(empMatch.name || rawName),
                    role: cleanText(empMatch.role || ''),
                    isOwner: false,
                    isFormer: empMatch.status === 'end',
                    isUnknown: false,
                };
            }
        }
        if (normUsername) {
            const empMatchU = idx.byUsername.get(normUsername);
            if (empMatchU) {
                return {
                    key: 'emp:' + cleanText(empMatchU.id),
                    id: cleanText(empMatchU.id),
                    name: cleanText(empMatchU.name || rawName || rawUsername),
                    role: cleanText(empMatchU.role || ''),
                    isOwner: false,
                    isFormer: empMatchU.status === 'end',
                    isUnknown: false,
                };
            }
        }

        // 4) Match owner full display name (checked after employees so a staff member sharing a first name isn't shadowed)
        if (normName && ownerNormName && normName === ownerNormName) {
            return {
                key: 'owner',
                id: 'owner',
                name: owner.fullName,
                role: 'المدير العام',
                isOwner: true,
                isFormer: false,
                isUnknown: false,
            };
        }

        // 5) Historical / deleted employee name
        if (rawName) {
            return {
                key: 'name:' + normName,
                id: rawId || '',
                name: rawName,
                role: '',
                isOwner: false,
                isFormer: true,
                isUnknown: false,
            };
        }

        // 6) Unknown / legacy order with empty cashier field
        return {
            key: 'unknown',
            id: '',
            name: 'غير محدد',
            role: '',
            isOwner: false,
            isFormer: false,
            isUnknown: true,
        };
    }

    function resolveOrderCashier(order, employees, ownerMeta, storageOverride) {
        return resolveCashierIdentity(order, employees, ownerMeta, storageOverride);
    }

    function getCurrentUserFilterKey(currentUser, employees, ownerMeta, storageOverride) {
        const user = currentUser && typeof currentUser === 'object'
            ? currentUser
            : getCurrentSessionUser(storageOverride, ownerMeta);
        if (!user) return 'unknown';
        if (user.isOwner === true || isSuperRoleName(user.role) || normalizeText(user.id) === 'owner') {
            return 'owner';
        }
        const resolved = resolveCashierIdentity(
            {
                cashierId: user.id || user.empId || '',
                cashier: user.name || user.username || '',
                cashierUsername: user.loginUsername || '',
            },
            employees,
            ownerMeta,
            storageOverride
        );
        return resolved.key;
    }

    function matchesCashierFilter(order, filterKey, employees, ownerMeta, storageOverride) {
        const key = cleanText(filterKey);
        if (!key || key === 'all') return true;
        const resolved = resolveOrderCashier(order, employees, ownerMeta, storageOverride);
        return resolved.key === key;
    }

    function buildCashierOptions(orders, employees, ownerMeta, storageOverride) {
        const owner = getOwnerMetaSync(ownerMeta, storageOverride);
        const idx = buildEmployeeIndexes(employees);
        const options = [
            {
                key: 'all',
                label: 'جميع الكواشير',
                name: 'جميع الكواشير',
                role: '',
                isOwner: false,
                isFormer: false,
                isUnknown: false,
            },
        ];

        const seenKeys = new Set(['all']);
        const addOption = (opt) => {
            if (!opt || !opt.key || seenKeys.has(opt.key)) return;
            seenKeys.add(opt.key);
            options.push(opt);
        };

        // 1) Owner / General Manager
        addOption({
            key: 'owner',
            label: owner.fullName === 'المدير العام' ? 'المدير العام' : `${owner.fullName} (المدير العام)`,
            name: owner.fullName,
            role: 'المدير العام',
            isOwner: true,
            isFormer: false,
            isUnknown: false,
        });

        // 2) Registered employees (active first, then ended if they have orders or are listed)
        const empList = Array.isArray(employees) ? employees : [];
        const activeEmps = empList.filter((e) => e && e.name && e.status !== 'end');
        const endedEmps = empList.filter((e) => e && e.name && e.status === 'end');

        for (const emp of activeEmps) {
            const key = 'emp:' + cleanText(emp.id);
            const roleSuffix = emp.role ? ` (${cleanText(emp.role)})` : '';
            addOption({
                key,
                label: cleanText(emp.name) + roleSuffix,
                name: cleanText(emp.name),
                role: cleanText(emp.role || ''),
                isOwner: false,
                isFormer: false,
                isUnknown: false,
            });
        }

        // 3) Scan orders to discover ended employees with history, former deleted cashiers, and unknown orders
        const historicalFormer = new Map();
        const endedWithOrders = new Set();
        let hasUnknown = false;

        for (const o of Array.isArray(orders) ? orders : []) {
            if (!o || typeof o !== 'object') continue;
            const res = resolveOrderCashier(o, idx, owner, storageOverride);
            if (res.isUnknown) {
                hasUnknown = true;
            } else if (res.key.startsWith('emp:') && res.isFormer) {
                endedWithOrders.add(res.key);
            } else if (res.key.startsWith('name:') && !historicalFormer.has(res.key)) {
                historicalFormer.set(res.key, res);
            }
        }

        for (const emp of endedEmps) {
            const key = 'emp:' + cleanText(emp.id);
            if (!endedWithOrders.has(key)) continue;
            addOption({
                key,
                label: `${cleanText(emp.name)} (سابق)`,
                name: cleanText(emp.name),
                role: cleanText(emp.role || ''),
                isOwner: false,
                isFormer: true,
                isUnknown: false,
            });
        }

        for (const res of historicalFormer.values()) {
            addOption({
                key: res.key,
                label: `${res.name} (سابق)`,
                name: res.name,
                role: '',
                isOwner: false,
                isFormer: true,
                isUnknown: false,
            });
        }

        if (hasUnknown) {
            addOption({
                key: 'unknown',
                label: 'غير محدد (فواتير قديمة)',
                name: 'غير محدد',
                role: '',
                isOwner: false,
                isFormer: false,
                isUnknown: true,
            });
        }

        return options;
    }

    function buildReturnedIdsSet(returnsList) {
        const set = new Set();
        for (const r of Array.isArray(returnsList) ? returnsList : []) {
            if (!r || typeof r !== 'object') continue;
            if (r.orderId != null && String(r.orderId).trim()) set.add(String(r.orderId).trim());
            if (r.origId != null && String(r.origId).trim()) set.add(String(r.origId).trim());
        }
        return set;
    }

    function isOrderReturned(order, returnedIdsSet) {
        if (!order || typeof order !== 'object') return false;
        if (order.status === 'returned') return true;
        if (returnedIdsSet && order.orderId != null && returnedIdsSet.has(String(order.orderId).trim())) {
            return true;
        }
        return false;
    }

    function parseOrderTimestamp(order) {
        if (!order || typeof order !== 'object') return NaN;
        let ts = order.timestamp != null ? order.timestamp : order.createdAt;
        if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) return ts;
        if (typeof ts === 'string' && ts.trim()) {
            const asNum = Number(ts);
            if (Number.isFinite(asNum) && asNum > 0) return asNum;
            const parsed = Date.parse(ts);
            if (!Number.isNaN(parsed)) return parsed;
        }
        const dateStrVal = order.dateStr || order.date || '';
        if (dateStrVal && typeof dateStrVal === 'string') {
            const direct = Date.parse(dateStrVal);
            if (!Number.isNaN(direct)) return direct;
            if (dateStrVal.includes('/')) {
                const parts = dateStrVal.split(/,?\s/)[0].split('/');
                if (parts.length === 3) {
                    const iso = Date.parse(`${parts[2]}-${parts[1]}-${parts[0]}T00:00:00`);
                    if (!Number.isNaN(iso)) return iso;
                }
            }
        }
        return NaN;
    }

    function parseLocalYmd(str) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || '').trim());
        if (!m) return null;
        const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        return Number.isNaN(d.getTime()) ? null : d;
    }

    function isTimestampInPeriod(tsInput, period, customRange) {
        if (!period || period === 'all') return true;
        if (tsInput == null || tsInput === '' || tsInput === 0) return false;

        let d = null;
        if (typeof tsInput === 'object') {
            const ts = parseOrderTimestamp(tsInput);
            if (Number.isFinite(ts) && ts > 0) {
                d = new Date(ts);
            } else {
                const rawStr = cleanText(tsInput.dateStr || tsInput.date || '');
                d = parseLocalYmd(rawStr) || (rawStr ? new Date(rawStr) : null);
            }
        } else if (typeof tsInput === 'string') {
            const trimmed = tsInput.trim();
            if (!trimmed) return false;
            const ymd = parseLocalYmd(trimmed);
            if (ymd) {
                d = ymd;
            } else {
                const asNum = Number(trimmed);
                d = (Number.isFinite(asNum) && asNum > 0) ? new Date(asNum) : new Date(trimmed);
            }
        } else {
            const asNum = Number(tsInput);
            if (!Number.isFinite(asNum) || asNum <= 0) return false;
            d = new Date(asNum);
        }

        if (!d || Number.isNaN(d.getTime())) return false;

        if (period === 'custom') {
            const cfg = customRange || {};
            if (cfg.singleDate) {
                const y = d.getFullYear();
                const m = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                return `${y}-${m}-${day}` === String(cfg.singleDate).trim();
            }
            const fromDate = cfg.from ? parseLocalYmd(cfg.from) : null;
            const toDate = cfg.to ? parseLocalYmd(cfg.to) : null;
            let startMs = fromDate ? fromDate.getTime() : 0;
            let endMs = toDate
                ? new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 23, 59, 59, 999).getTime()
                : Number.MAX_SAFE_INTEGER;
            if (fromDate && toDate && startMs > endMs) {
                const swapStart = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 0, 0, 0, 0).getTime();
                const swapEnd = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate(), 23, 59, 59, 999).getTime();
                startMs = swapStart;
                endMs = swapEnd;
            }
            const ms = d.getTime();
            return ms >= startMs && ms <= endMs;
        }

        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (period === 'today' || period === 'day') {
            return d >= startOfToday;
        }
        if (period === 'yesterday') {
            const startOfYest = new Date(startOfToday);
            startOfYest.setDate(startOfYest.getDate() - 1);
            return d >= startOfYest && d < startOfToday;
        }
        if (period === 'week' || period === 'this_week' || period === '7days') {
            const startOfWeek = new Date(startOfToday);
            startOfWeek.setDate(startOfWeek.getDate() - 7);
            return d >= startOfWeek;
        }
        if (period === 'month' || period === 'this_month') {
            const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
            return d >= startOfMonth;
        }
        return true;
    }

    function getPeriodLabel(period, customRange) {
        const labels = {
            all: 'جميع الأوقات',
            today: 'اليوم',
            day: 'اليوم',
            yesterday: 'الأمس',
            week: 'آخر 7 أيام',
            this_week: 'آخر 7 أيام',
            month: 'هذا الشهر',
            this_month: 'هذا الشهر',
            custom: 'فترة مخصصة',
        };
        const base = labels[period] || 'جميع الأوقات';
        if (period === 'custom' && customRange) {
            if (customRange.singleDate) return `تاريخ: ${customRange.singleDate}`;
            if (customRange.from && customRange.to) return `من ${customRange.from} إلى ${customRange.to}`;
            if (customRange.from) return `من ${customRange.from}`;
            if (customRange.to) return `حتى ${customRange.to}`;
        }
        return base;
    }

    function splitOrderPayment(order) {
        if (root && root.PaymentSplit && typeof root.PaymentSplit.splitOrderAmounts === 'function') {
            return root.PaymentSplit.splitOrderAmounts(order);
        }
        const pm = cleanText(order && order.paymentMethod);
        const total = round2(order && order.total);
        const isDelivery = Boolean(
            order && (order.hungerStation === true || order.orderType === 'توصيل' || order.orderType === 'هنقرستيشن')
        );
        const isPaid = Boolean(order && order.hsPaymentStatus === 'paid');
        let deliveryCompany = (order && order.deliveryCompany) || 'توصيل';
        if (order && order.hungerStation === true && !order.deliveryCompany) deliveryCompany = 'هنقرستيشن';

        if (isDelivery && !isPaid) {
            const breakdown = {};
            breakdown[deliveryCompany] = total;
            return { cash: 0, network: 0, hungerStation: total, deliveryBreakdown: breakdown };
        }
        if (isDelivery && isPaid) {
            const hsMethod = cleanText(order.hsPaymentMethod);
            if (hsMethod.includes('كاش') || hsMethod === 'cash') {
                return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
            }
            return { cash: 0, network: total, hungerStation: 0, deliveryBreakdown: {} };
        }
        if (pm === 'مجزأ') {
            const c = round2(order && order.splitCash);
            const n = round2(order && order.splitNetwork);
            if (c < 0 || n < 0) return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
            if (c || n) return { cash: c, network: n, hungerStation: 0, deliveryBreakdown: {} };
            return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
        }
        if (pm.includes('كاش') || pm === 'cash' || pm === 'نقد') {
            return { cash: total, network: 0, hungerStation: 0, deliveryBreakdown: {} };
        }
        return { cash: 0, network: total, hungerStation: 0, deliveryBreakdown: {} };
    }

    /**
     * حساب ملخص موحد لجميع الشاشات (KPIs + تفصيل شركات التوصيل + أداء كل كاشير)
     */
    function computeOrdersSummary(orders, returnsList, options) {
        const opts = options || {};
        const employees = opts.employees || [];
        const ownerMeta = opts.ownerMeta || null;
        const storage = opts.storage || null;
        const idx = buildEmployeeIndexes(employees);
        const returnedIds = opts.returnedIds instanceof Set
            ? opts.returnedIds
            : buildReturnedIdsSet(returnsList);

        let totalOrders = 0;
        let completedCount = 0;
        let returnedCount = 0;
        let grossSales = 0;
        let cashSales = 0;
        let networkSales = 0;
        let deliveryUnpaidSales = 0;
        const deliveryTotals = {};
        const perCashierMap = new Map();
        const ordersById = new Map();
        for (const lo of Array.isArray(opts.ordersLookup) ? opts.ordersLookup : []) {
            if (lo && lo.orderId != null) ordersById.set(String(lo.orderId).trim(), lo);
        }

        const ensureBucket = (resolved) => {
            if (!perCashierMap.has(resolved.key)) {
                perCashierMap.set(resolved.key, {
                    key: resolved.key,
                    id: resolved.id,
                    name: resolved.name,
                    role: resolved.role,
                    isOwner: resolved.isOwner,
                    isFormer: resolved.isFormer,
                    isUnknown: resolved.isUnknown,
                    orderCount: 0,
                    returnedCount: 0,
                    total: 0,
                    cash: 0,
                    network: 0,
                    delivery: 0,
                    avg: 0,
                    sharePct: 0,
                    returnsTotal: 0,
                    returnsCount: 0,
                });
            }
            return perCashierMap.get(resolved.key);
        };

        for (const o of Array.isArray(orders) ? orders : []) {
            if (!o || typeof o !== 'object') continue;
            totalOrders++;
            if (o.orderId != null) ordersById.set(String(o.orderId).trim(), o);

            const resolved = resolveOrderCashier(o, idx, ownerMeta, storage);
            const bucket = ensureBucket(resolved);
            const returned = isOrderReturned(o, returnedIds);

            if (returned) {
                returnedCount++;
                bucket.returnedCount++;
                continue;
            }

            completedCount++;
            const amt = round2(o.total);
            grossSales = round2(grossSales + amt);

            const pay = splitOrderPayment(o);
            cashSales = round2(cashSales + pay.cash);
            networkSales = round2(networkSales + pay.network);
            deliveryUnpaidSales = round2(deliveryUnpaidSales + (pay.hungerStation || 0));

            if (pay.deliveryBreakdown) {
                for (const [comp, val] of Object.entries(pay.deliveryBreakdown)) {
                    deliveryTotals[comp] = round2((deliveryTotals[comp] || 0) + val);
                }
            }
            // Also track paid delivery companies under their company total for delivery KPI cards
            if (o.hungerStation === true || Boolean(o.deliveryCompany) || o.orderType === 'توصيل' || cleanText(o.paymentMethod) === 'توصيل') {
                const compName = o.deliveryCompany || (o.hungerStation === true ? 'هنقرستيشن' : 'توصيل');
                if (!pay.deliveryBreakdown || !Object.prototype.hasOwnProperty.call(pay.deliveryBreakdown, compName)) {
                    deliveryTotals[compName] = round2((deliveryTotals[compName] || 0) + amt);
                }
            }

            bucket.orderCount++;
            bucket.total = round2(bucket.total + amt);
            bucket.cash = round2(bucket.cash + pay.cash);
            bucket.network = round2(bucket.network + pay.network);
            bucket.delivery = round2(bucket.delivery + (pay.hungerStation || 0));
        }

        // Attribute returns cleanly: prefer original order's cashier if found, else operator who processed return (r.by || r.emp)
        let returnsTotal = 0;
        let returnsCount = 0;
        const filterKey = cleanText(opts.cashierFilterKey || 'all');

        for (const r of Array.isArray(returnsList) ? returnsList : []) {
            if (!r || typeof r !== 'object') continue;
            const rAmt = round2(r.amount);
            const rOrderId = cleanText(r.orderId || r.origId || '');
            const origOrder = rOrderId ? ordersById.get(rOrderId) : null;

            const actor = origOrder
                ? resolveOrderCashier(origOrder, idx, ownerMeta, storage)
                : (r.orderCashier || r.orderCashierId
                    ? resolveCashierIdentity({ cashier: r.orderCashier, cashierId: r.orderCashierId }, idx, ownerMeta, storage)
                    : resolveCashierIdentity({ cashier: r.by || r.emp || '', cashierId: r.byId || '' }, idx, ownerMeta, storage));

            if (filterKey && filterKey !== 'all' && actor.key !== filterKey) {
                continue;
            }
            returnsCount++;
            returnsTotal = round2(returnsTotal + rAmt);
            const bucket = ensureBucket(actor);
            bucket.returnsCount++;
            bucket.returnsTotal = round2(bucket.returnsTotal + rAmt);
        }

        const perCashier = Array.from(perCashierMap.values())
            .map((b) => ({
                ...b,
                avg: b.orderCount > 0 ? round2(b.total / b.orderCount) : 0,
                sharePct: grossSales > 0 ? round2((b.total / grossSales) * 100) : 0,
            }))
            .sort((a, b) => b.total - a.total || b.orderCount - a.orderCount);

        return {
            totalOrders,
            completedCount,
            returnedCount,
            grossSales,
            cashSales,
            networkSales,
            deliveryUnpaidSales,
            deliveryTotals,
            averageOrder: completedCount > 0 ? round2(grossSales / completedCount) : 0,
            returnsCount,
            returnsTotal,
            perCashier,
        };
    }

    function formatOrderItemsSummary(order) {
        if (!order || !Array.isArray(order.items) || order.items.length === 0) return '—';
        return order.items
            .map((item) => {
                const name = cleanText(item && (item.name || item.productName || item.itemName)) || 'صنف';
                const qty = Number(item && (item.qty != null ? item.qty : item.quantity)) || 1;
                return `${name} ×${qty}`;
            })
            .join('، ');
    }

    function formatDateShort(ts) {
        const d = ts ? new Date(ts) : new Date();
        if (Number.isNaN(d.getTime())) return '';
        return (
            d.getFullYear() +
            '-' +
            String(d.getMonth() + 1).padStart(2, '0') +
            '-' +
            String(d.getDate()).padStart(2, '0')
        );
    }

    function csvEscapeCell(val) {
        const str = String(val == null ? '' : val).replace(/\r?\n/g, ' ');
        return '"' + str.replace(/"/g, '""') + '"';
    }

    function buildOrdersCsvContent(config) {
        const cfg = config || {};
        const orders = Array.isArray(cfg.orders) ? cfg.orders : [];
        const employees = cfg.employees || [];
        const ownerMeta = cfg.ownerMeta || null;
        const storage = cfg.storage || null;
        const idx = buildEmployeeIndexes(employees);
        const returnedIds = cfg.returnedIds instanceof Set ? cfg.returnedIds : buildReturnedIdsSet(cfg.returns);
        const reportTitle = cleanText(cfg.reportTitle || 'تقرير المبيعات');
        const cashierLabel = cleanText(cfg.cashierLabel || 'جميع الكواشير');
        const periodLabel = cleanText(cfg.periodLabel || 'جميع الأوقات');
        const includeStatus = cfg.includeStatus === true;

        const nowStr = new Date().toLocaleString('en-GB', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        });

        const lines = [];
        lines.push([reportTitle, `الكاشير: ${cashierLabel}`, `الفترة: ${periodLabel}`, `تاريخ التصدير: ${nowStr}`].map(csvEscapeCell).join(','));
        lines.push('');

        const headers = [
            'رقم الطلب',
            'التاريخ والوقت',
            'الكاشير',
            'نوع الطلب',
            ...(includeStatus ? ['الحالة'] : []),
            'طريقة الدفع',
            'كاش',
            'شبكة',
            'توصيل',
            'عدد الأصناف',
            'تفاصيل الطلب',
            'الإجمالي',
        ];
        lines.push(headers.map(csvEscapeCell).join(','));

        let sumTotal = 0;
        let sumCash = 0;
        let sumNet = 0;
        let sumDel = 0;
        let completedCount = 0;

        for (const o of orders) {
            if (!o || typeof o !== 'object') continue;
            const resolved = resolveOrderCashier(o, idx, ownerMeta, storage);
            const returned = isOrderReturned(o, returnedIds);
            const pay = returned ? { cash: 0, network: 0, hungerStation: 0 } : splitOrderPayment(o);
            const total = round2(o.total);
            const itemsCount = Array.isArray(o.items) ? o.items.length : (Number(o.itemsCount) || 0);
            const itemsSummary = formatOrderItemsSummary(o);

            if (!returned) {
                completedCount++;
                sumTotal = round2(sumTotal + total);
                sumCash = round2(sumCash + pay.cash);
                sumNet = round2(sumNet + pay.network);
                sumDel = round2(sumDel + (pay.hungerStation || 0));
            }

            const row = [
                o.orderId || '—',
                o.date || o.dateStr || (o.timestamp ? new Date(o.timestamp).toLocaleString('ar-SA-u-nu-latn') : '—'),
                resolved.name,
                o.type || o.orderType || 'محلي',
                ...(includeStatus ? [returned ? 'مسترجع' : 'مكتمل'] : []),
                o.paymentMethod || '—',
                pay.cash.toFixed(2),
                pay.network.toFixed(2),
                (pay.hungerStation || 0).toFixed(2),
                itemsCount,
                itemsSummary,
                total.toFixed(2),
            ];
            lines.push(row.map(csvEscapeCell).join(','));
        }

        const totalRow = [
            'الإجمالي (المكتملة فقط)',
            `عدد الفواتير المكتملة: ${completedCount}`,
            cashierLabel,
            '',
            ...(includeStatus ? [''] : []),
            '',
            sumCash.toFixed(2),
            sumNet.toFixed(2),
            sumDel.toFixed(2),
            '',
            '',
            sumTotal.toFixed(2),
        ];
        lines.push(totalRow.map(csvEscapeCell).join(','));

        return '\uFEFF' + lines.join('\r\n');
    }

    function exportOrdersCSV(config) {
        const cfg = config || {};
        const csvContent = buildOrdersCsvContent(cfg);
        const datePart = formatDateShort(Date.now());
        const base = sanitizeFilenamePart(cfg.filenamePrefix || 'تقرير_المبيعات', 'sales_report');
        const cashierPart = sanitizeFilenamePart(cfg.cashierName || cfg.cashierLabel || 'جميع_الكواشير', 'all');
        const filename = `${base}_${cashierPart}_${datePart}.csv`;

        if (typeof document === 'undefined' || typeof Blob === 'undefined') {
            return { filename, csvContent };
        }
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => {
            try { URL.revokeObjectURL(url); } catch (_) {}
        }, 1500);
        return { filename, csvContent };
    }

    async function loadRestaurantBranding(storageOverride) {
        const s = readJsonFromStorage('restaurant_settings', {}, storageOverride) || {};
        const rawName = cleanText(s.name || '');
        const restName = !rawName || DEFAULT_RESTAURANT_NAMES.has(rawName) ? 'Mister Smart' : rawName;
        const branch = cleanText(s.branch || '');
        const phone = cleanText(s.phone || '');
        const whatsapp = cleanText(s.whatsapp || '');

        let logoBase64 = '';
        if (typeof s.logo === 'string' && s.logo.startsWith('data:')) {
            logoBase64 = s.logo;
        } else if (typeof s.logo === 'string' && s.logo.trim()) {
            try {
                if (root && root.api && typeof root.api.readLocalImage === 'function') {
                    logoBase64 = (await root.api.readLocalImage(s.logo.trim())) || '';
                }
            } catch (_) {}
        }
        if (!logoBase64) {
            try {
                if (root && root.api && typeof root.api.readLocalImage === 'function') {
                    logoBase64 = (await root.api.readLocalImage('2222.png')) || '';
                }
            } catch (_) {}
        }
        return { restName, branch, phone, whatsapp, logoBase64 };
    }

    /**
     * توليد قالب HTML احترافي مقاس A4 لتقرير الكاشير (يُحوّل إلى PDF عبر export-html-pdf)
     */
    function buildCashierReportPdfHtml(config) {
        const cfg = config || {};
        const branding = cfg.branding || { restName: 'Mister Smart', branch: '', phone: '', whatsapp: '', logoBase64: '' };
        const orders = Array.isArray(cfg.orders) ? cfg.orders : [];
        const employees = cfg.employees || [];
        const ownerMeta = cfg.ownerMeta || null;
        const storage = cfg.storage || null;
        const idx = buildEmployeeIndexes(employees);
        const returnedIds = cfg.returnedIds instanceof Set ? cfg.returnedIds : buildReturnedIdsSet(cfg.returns);
        const summary = cfg.summary || computeOrdersSummary(orders, cfg.returns || [], {
            employees,
            ownerMeta,
            storage,
            returnedIds,
            cashierFilterKey: cfg.cashierKey || 'all',
        });

        const reportTitle = cleanText(cfg.reportTitle || 'تقرير مبيعات الكاشير');
        const cashierLabel = cleanText(cfg.cashierLabel || 'جميع الكواشير');
        const cashierKey = cleanText(cfg.cashierKey || 'all');
        const periodLabel = cleanText(cfg.periodLabel || 'جميع الأوقات');
        const issuerName = cleanText(cfg.issuerName || getCurrentSessionUser(storage, ownerMeta).name || 'المدير العام');
        const includeStatus = cfg.includeStatus === true;
        const showComparison = cashierKey === 'all' && summary.perCashier.length > 0;

        const nowFormatted = new Date().toLocaleString('ar-u-nu-latn', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        });

        const logoMarkup = branding.logoBase64
            ? `<img src="${branding.logoBase64}" alt="Logo" class="brand-logo">`
            : `<div class="brand-logo-fallback">MS</div>`;

        const kpiCards = [
            { label: 'صافي المبيعات', value: formatCurrency(summary.grossSales), tone: 'emerald' },
            { label: includeStatus ? 'الطلبات المكتملة' : 'عدد الفواتير', value: String(summary.completedCount), tone: 'blue' },
            { label: 'المبيعات النقدية (كاش)', value: formatCurrency(summary.cashSales), tone: 'green' },
            { label: 'مبيعات الشبكة / البطاقة', value: formatCurrency(summary.networkSales), tone: 'indigo' },
        ];

        if (summary.deliveryUnpaidSales > 0) {
            kpiCards.push({ label: 'مبيعات شركات التوصيل', value: formatCurrency(summary.deliveryUnpaidSales), tone: 'amber' });
        } else {
            kpiCards.push({ label: 'متوسط الفاتورة', value: formatCurrency(summary.averageOrder), tone: 'amber' });
        }

        if (includeStatus || summary.returnsCount > 0) {
            kpiCards.push({
                label: `المرتجعات (${includeStatus ? summary.returnedCount : summary.returnsCount})`,
                value: formatCurrency(summary.returnsTotal),
                tone: 'rose',
            });
        }

        const comparisonTableHtml = showComparison
            ? `
            <section class="report-section">
                <div class="section-head">
                    <h3>ملخص أداء الكواشير</h3>
                    <span class="section-meta">${summary.perCashier.length} كاشير</span>
                </div>
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>الكاشير</th>
                            <th class="num">الطلبات</th>
                            <th class="num">كاش</th>
                            <th class="num">شبكة</th>
                            <th class="num">توصيل</th>
                            <th class="num">متوسط الفاتورة</th>
                            <th class="num">الإجمالي</th>
                            <th class="num">النسبة</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${summary.perCashier.map((row) => `
                            <tr>
                                <td class="bold">${escapeHtml(row.name)}${row.isFormer ? ' <span class="tag-muted">(سابق)</span>' : ''}</td>
                                <td class="num">${row.orderCount}</td>
                                <td class="num">${escapeHtml(formatCurrency(row.cash))}</td>
                                <td class="num">${escapeHtml(formatCurrency(row.network))}</td>
                                <td class="num">${escapeHtml(formatCurrency(row.delivery))}</td>
                                <td class="num">${escapeHtml(formatCurrency(row.avg))}</td>
                                <td class="num bold text-emerald">${escapeHtml(formatCurrency(row.total))}</td>
                                <td class="num">${row.sharePct.toFixed(1)}%</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </section>
            `
            : '';

        const detailRowsHtml = orders.length === 0
            ? `<tr><td colspan="${includeStatus ? 9 : 8}" class="empty-row">لا توجد عمليات مسجلة مطابقة لمعايير التصفية المحددة.</td></tr>`
            : orders.map((o, i) => {
                const resolved = resolveOrderCashier(o, idx, ownerMeta, storage);
                const returned = isOrderReturned(o, returnedIds);
                const itemsText = formatOrderItemsSummary(o);
                const statusBadge = returned
                    ? '<span class="pill pill-red">مسترجع</span>'
                    : '<span class="pill pill-green">مكتمل</span>';
                const dateText = o.date || o.dateStr || (o.timestamp ? new Date(o.timestamp).toLocaleString('ar-u-nu-latn') : '—');
                return `
                    <tr class="${returned ? 'row-returned' : ''}">
                        <td class="num muted">${i + 1}</td>
                        <td class="bold mono">${escapeHtml(o.orderId || '—')}</td>
                        <td class="small">${escapeHtml(dateText)}</td>
                        <td class="bold">${escapeHtml(resolved.name)}</td>
                        <td>${escapeHtml(o.type || o.orderType || 'محلي')}</td>
                        <td>${escapeHtml(o.paymentMethod || '—')}</td>
                        ${includeStatus ? `<td>${statusBadge}</td>` : ''}
                        <td class="items-cell">${escapeHtml(itemsText)}</td>
                        <td class="num bold ${returned ? 'text-rose' : 'text-emerald'}">${escapeHtml(formatCurrency(o.total))}</td>
                    </tr>
                `;
            }).join('');

        return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(reportTitle)} - ${escapeHtml(cashierLabel)}</title>
<style>
    @page { size: A4 portrait; margin: 10mm 9mm 14mm 9mm; }
    * { box-sizing: border-box; }
    html, body {
        margin: 0; padding: 0;
        background: #ffffff;
        color: #0f172a;
        font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif;
        font-size: 11px;
        line-height: 1.45;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
    }
    .doc { width: 100%; }
    .header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 14px;
        padding-bottom: 12px;
        border-bottom: 2.5px solid #0f172a;
        margin-bottom: 12px;
    }
    .brand-block { display: flex; align-items: center; gap: 10px; }
    .brand-logo { width: 52px; height: 52px; object-fit: contain; border-radius: 10px; border: 1px solid #e2e8f0; padding: 3px; background: #fff; }
    .brand-logo-fallback { width: 48px; height: 48px; border-radius: 10px; background: #0f172a; color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 16px; }
    .brand-info h1 { margin: 0; font-size: 17px; font-weight: 800; color: #0f172a; }
    .brand-info p { margin: 2px 0 0; font-size: 10.5px; color: #475569; }
    .title-block { text-align: left; }
    .report-badge {
        display: inline-block;
        background: #0f172a;
        color: #ffffff;
        padding: 4px 12px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 800;
        margin-bottom: 4px;
    }
    .meta-line { font-size: 10px; color: #475569; margin: 2px 0; }
    .context-strip {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
        background: #f8fafc;
        border: 1.5px solid #cbd5e1;
        border-right: 4px solid #0ea5e9;
        border-radius: 10px;
        padding: 9px 14px;
        margin-bottom: 12px;
    }
    .context-item { display: flex; flex-direction: column; }
    .context-item small { font-size: 9.5px; color: #64748b; font-weight: 700; }
    .context-item strong { font-size: 12.5px; color: #0f172a; font-weight: 800; }
    .kpi-grid {
        display: grid;
        grid-template-columns: repeat(${Math.min(kpiCards.length, 6)}, minmax(0, 1fr));
        gap: 8px;
        margin-bottom: 14px;
    }
    .kpi-card {
        border: 1px solid #e2e8f0;
        border-top: 3px solid #3b82f6;
        border-radius: 9px;
        padding: 8px 10px;
        background: #ffffff;
        break-inside: avoid;
    }
    .kpi-card.tone-emerald { border-top-color: #10b981; background: #f0fdf4; }
    .kpi-card.tone-blue { border-top-color: #2563eb; background: #eff6ff; }
    .kpi-card.tone-green { border-top-color: #16a34a; background: #f7fee7; }
    .kpi-card.tone-indigo { border-top-color: #6366f1; background: #eef2ff; }
    .kpi-card.tone-amber { border-top-color: #f59e0b; background: #fffbeb; }
    .kpi-card.tone-rose { border-top-color: #e11d48; background: #fff1f2; }
    .kpi-card small { display: block; font-size: 9.5px; font-weight: 700; color: #475569; margin-bottom: 3px; }
    .kpi-card strong { display: block; font-size: 13px; font-weight: 800; color: #0f172a; font-variant-numeric: tabular-nums; }
    .report-section { margin-bottom: 14px; }
    .section-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
    .section-head h3 { margin: 0; font-size: 12.5px; font-weight: 800; color: #0f172a; }
    .section-meta { font-size: 10px; font-weight: 700; color: #475569; background: #f1f5f9; padding: 2px 8px; border-radius: 999px; }
    .data-table { width: 100%; border-collapse: collapse; font-size: 10px; }
    .data-table thead { display: table-header-group; }
    .data-table tfoot { display: table-footer-group; }
    .data-table tr { break-inside: avoid; }
    .data-table th {
        background: #0f172a;
        color: #ffffff;
        font-weight: 700;
        padding: 6px 6px;
        text-align: right;
        border: 1px solid #0f172a;
        white-space: nowrap;
    }
    .data-table td {
        padding: 5.5px 6px;
        border: 1px solid #e2e8f0;
        vertical-align: middle;
        color: #1e293b;
    }
    .data-table tbody tr:nth-child(even) td { background: #f8fafc; }
    .data-table tbody tr.row-returned td { background: #fff1f2; color: #9f1239; }
    .data-table tfoot td {
        background: #f1f5f9;
        border-top: 2px solid #0f172a;
        font-weight: 800;
        color: #0f172a;
        padding: 7px 6px;
    }
    .num { text-align: left; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bold { font-weight: 800; }
    .mono { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .small { font-size: 9.2px; color: #475569; white-space: nowrap; }
    .muted { color: #64748b; }
    .tag-muted { color: #64748b; font-size: 9px; font-weight: 600; }
    .text-emerald { color: #047857 !important; }
    .text-rose { color: #be123c !important; }
    .items-cell { max-width: 170px; font-size: 9.2px; color: #475569; line-height: 1.35; }
    .pill { display: inline-block; padding: 1.5px 7px; border-radius: 999px; font-size: 9px; font-weight: 800; }
    .pill-green { background: #dcfce7; color: #166534; }
    .pill-red { background: #ffe4e6; color: #be123c; }
    .empty-row { text-align: center !important; padding: 20px !important; color: #64748b !important; font-weight: 700; }
    .signatures {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 24px;
        margin-top: 18px;
        padding-top: 12px;
        border-top: 1px dashed #cbd5e1;
        break-inside: avoid;
    }
    .sig-box {
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 10px 14px;
    }
    .sig-box .sig-title { font-size: 10.5px; font-weight: 800; color: #334155; margin-bottom: 22px; }
    .sig-box .sig-line { border-top: 1px solid #94a3b8; padding-top: 4px; font-size: 9.5px; color: #64748b; display: flex; justify-content: space-between; }
</style>
</head>
<body>
<div class="doc">
    <header class="header">
        <div class="brand-block">
            ${logoMarkup}
            <div class="brand-info">
                <h1>${escapeHtml(branding.restName)}</h1>
                ${branding.branch ? `<p>الفرع: ${escapeHtml(branding.branch)}</p>` : ''}
                ${branding.phone ? `<p dir="ltr" style="text-align:right;">هاتف: ${escapeHtml(branding.phone)}</p>` : ''}
            </div>
        </div>
        <div class="title-block">
            <div class="report-badge">${escapeHtml(reportTitle)}</div>
            <div class="meta-line">تاريخ الإصدار: <strong>${escapeHtml(nowFormatted)}</strong></div>
            <div class="meta-line">أُصدر بواسطة: <strong>${escapeHtml(issuerName)}</strong></div>
        </div>
    </header>

    <section class="context-strip">
        <div class="context-item">
            <small>الكاشير المحدد</small>
            <strong>${escapeHtml(cashierLabel)}</strong>
        </div>
        <div class="context-item">
            <small>الفترة الزمنية</small>
            <strong>${escapeHtml(periodLabel)}</strong>
        </div>
        <div class="context-item">
            <small>إجمالي السجلات</small>
            <strong>${orders.length} عملية</strong>
        </div>
    </section>

    <section class="kpi-grid">
        ${kpiCards.map((c) => `
            <div class="kpi-card tone-${c.tone}">
                <small>${escapeHtml(c.label)}</small>
                <strong>${escapeHtml(c.value)}</strong>
            </div>
        `).join('')}
    </section>

    ${comparisonTableHtml}

    <section class="report-section">
        <div class="section-head">
            <h3>تفاصيل الفواتير والطلبات</h3>
            <span class="section-meta">${orders.length} سجل</span>
        </div>
        <table class="data-table">
            <thead>
                <tr>
                    <th class="num">#</th>
                    <th>رقم الطلب</th>
                    <th>التاريخ والوقت</th>
                    <th>الكاشير</th>
                    <th>النوع</th>
                    <th>طريقة الدفع</th>
                    ${includeStatus ? '<th>الحالة</th>' : ''}
                    <th>تفاصيل الأصناف</th>
                    <th class="num">الإجمالي</th>
                </tr>
            </thead>
            <tbody>
                ${detailRowsHtml}
            </tbody>
            <tfoot>
                <tr>
                    <td colspan="${includeStatus ? 5 : 4}">الإجمالي الكلي (المكتملة: ${summary.completedCount})</td>
                    <td colspan="3" style="font-size:9.5px;">كاش: ${escapeHtml(formatCurrency(summary.cashSales))} | شبكة: ${escapeHtml(formatCurrency(summary.networkSales))}${summary.deliveryUnpaidSales > 0 ? ` | توصيل: ${escapeHtml(formatCurrency(summary.deliveryUnpaidSales))}` : ''}</td>
                    <td class="num text-emerald">${escapeHtml(formatCurrency(summary.grossSales))}</td>
                </tr>
            </tfoot>
        </table>
    </section>

    <section class="signatures">
        <div class="sig-box">
            <div class="sig-title">توقيع الكاشير (${escapeHtml(cashierKey === 'all' ? 'المسؤول' : cashierLabel)})</div>
            <div class="sig-line"><span>الاسم والتوقيع</span><span>التاريخ</span></div>
        </div>
        <div class="sig-box">
            <div class="sig-title">اعتماد الإدارة / المحاسب</div>
            <div class="sig-line"><span>الاسم والتوقيع</span><span>التاريخ</span></div>
        </div>
    </section>
</div>
</body>
</html>`;
    }

    let isPdfExportInProgress = false;

    async function exportCashierReportPDF(config) {
        if (isPdfExportInProgress) return { success: false, busy: true };
        isPdfExportInProgress = true;
        try {
            const cfg = config || {};
            const branding = await loadRestaurantBranding(cfg.storage);
            const html = buildCashierReportPdfHtml({ ...cfg, branding });
            const datePart = formatDateShort(Date.now());
            const base = sanitizeFilenamePart(cfg.filenamePrefix || 'تقرير_المبيعات', 'sales_report');
            const cashierPart = sanitizeFilenamePart(cfg.cashierName || cfg.cashierLabel || 'جميع_الكواشير', 'all');
            const filename = `${base}_${cashierPart}_${datePart}.pdf`;
            const footerLeftText = `${branding.restName} — ${cleanText(cfg.reportTitle || 'تقرير المبيعات')} (${cleanText(cfg.cashierLabel || 'جميع الكواشير')})`;

            if (root && root.api && typeof root.api.exportHtmlToPdf === 'function') {
                const res = await root.api.exportHtmlToPdf({
                    html,
                    filename,
                    footerLeftText,
                    landscape: false,
                });
                if (res && res.success) {
                    alert('تم استخراج وحفظ التقرير كـ PDF بنجاح!\n' + (res.path || filename));
                    return res;
                }
                if (res && res.cancel) return res;
                if (res && res.error) {
                    alert('تعذر تصدير التقرير كـ PDF: ' + res.error);
                    return res;
                }
            } else if (typeof root !== 'undefined' && typeof root.require === 'function') {
                const { ipcRenderer } = root.require('electron');
                if (ipcRenderer && typeof ipcRenderer.invoke === 'function') {
                    const res = await ipcRenderer.invoke('export-html-pdf', {
                        html,
                        filename,
                        footerLeftText,
                        landscape: false,
                    });
                    if (res && res.success) {
                        alert('تم استخراج وحفظ التقرير كـ PDF بنجاح!\n' + (res.path || filename));
                        return res;
                    }
                    if (res && res.cancel) return res;
                }
            }

            if (typeof root !== 'undefined' && typeof root.print === 'function') {
                root.print();
            }
            return { success: true, fallback: 'print' };
        } catch (err) {
            console.error('[CashierReportCore] PDF export failed:', err);
            alert('حدث خطأ أثناء تصدير PDF: ' + (err && err.message ? err.message : 'خطأ غير متوقع'));
            return { success: false, error: err && err.message };
        } finally {
            isPdfExportInProgress = false;
        }
    }

    const api = {
        normalizeText,
        cleanText,
        round2,
        escapeHtml,
        sanitizeFilenamePart,
        cleanOwnerDisplayName,
        getOwnerMetaSync,
        fetchOwnerMeta,
        getCurrentSessionUser,
        isSuperRoleName,
        canViewAllCashiers,
        canClearSales,
        buildEmployeeIndexes,
        resolveCashierIdentity,
        resolveOrderCashier,
        getCurrentUserFilterKey,
        matchesCashierFilter,
        buildCashierOptions,
        buildReturnedIdsSet,
        isOrderReturned,
        parseOrderTimestamp,
        isTimestampInPeriod,
        getPeriodLabel,
        splitOrderPayment,
        computeOrdersSummary,
        formatOrderItemsSummary,
        formatCurrency,
        formatNumber,
        buildOrdersCsvContent,
        exportOrdersCSV,
        buildCashierReportPdfHtml,
        exportCashierReportPDF,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    root.CashierReportCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
