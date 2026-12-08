const Database = require('better-sqlite3');
const crypto = require('crypto');

let db;
let suppressSyncEvents = false;

function enqueueSyncEvent(entityType, entityId, operation, payload) {
    if (suppressSyncEvents) return null;
    if (!db || !db.open) throw new Error('Database is not initialized');
    const eventId = crypto.randomUUID();
    const now = Date.now();
    const safePayload = JSON.stringify(payload);
    db.prepare(`
        INSERT INTO sync_outbox
            (eventId, entityType, entityId, operation, payload, createdAt, attempts, nextAttemptAt, status)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'pending')
    `).run(eventId, entityType, String(entityId), operation, safePayload, now, now);
    return eventId;
}

let dbReady = false;

function isEmployeePasswordHash(value) {

    return typeof value === 'string' && /^scrypt\$v1\$[0-9a-f]{32}\$[0-9a-f]{128}$/i.test(value);
}

function hashEmployeePassword(password) {
    const salt = crypto.randomBytes(16);
    const key = crypto.scryptSync(String(password), salt, 64);
    return 'scrypt$v1$' + salt.toString('hex') + '$' + key.toString('hex');
}

function verifyEmployeePassword(password, stored) {
    if (!isEmployeePasswordHash(stored)) return false;
    const parts = stored.split('$');
    const salt = Buffer.from(parts[2], 'hex');
    const expected = Buffer.from(parts[3], 'hex');
    const actual = crypto.scryptSync(String(password), salt, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function initDb(dbPath) {
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');

    db.exec(`
        CREATE TABLE IF NOT EXISTS system_data (
            key TEXT PRIMARY KEY,
            value TEXT
        );

        CREATE TABLE IF NOT EXISTS orders (
            orderId TEXT PRIMARY KEY,
            timestamp INTEGER,
            updatedAt INTEGER,
            data TEXT
        );

        CREATE TABLE IF NOT EXISTS products (
            id TEXT PRIMARY KEY,
            data TEXT
        );

        CREATE TABLE IF NOT EXISTS categories (
            id TEXT PRIMARY KEY,
            data TEXT
        );

        CREATE TABLE IF NOT EXISTS inventory (
            id TEXT PRIMARY KEY,
            sku TEXT,
            name TEXT,
            warehouseId TEXT,
            data TEXT
        );

        CREATE TABLE IF NOT EXISTS day_closures (
            id TEXT PRIMARY KEY,
            closedAt INTEGER,
            data TEXT
        );

        CREATE TABLE IF NOT EXISTS day_closure_details (
            id TEXT PRIMARY KEY,
            data TEXT
        );

        CREATE TABLE IF NOT EXISTS kitchen_tx (
            id TEXT PRIMARY KEY,
            data TEXT
        );

        CREATE TABLE IF NOT EXISTS sync_outbox (
            eventId TEXT PRIMARY KEY,
            entityType TEXT NOT NULL,
            entityId TEXT NOT NULL,
            operation TEXT NOT NULL,
            payload TEXT NOT NULL,
            createdAt INTEGER NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            nextAttemptAt INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            lastError TEXT
        );

        CREATE TABLE IF NOT EXISTS sync_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
    `);

    // Create indexes for performance
    db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_sku_wh ON inventory(sku, warehouseId) WHERE sku IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_name_wh ON inventory(name, warehouseId) WHERE name IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_orders_timestamp ON orders(timestamp DESC);
    `);
}

function closeDb() {
    if (db && db.open) {
        db.close();
    }
}

// ---------------------------------------------------------
// Helper
// ---------------------------------------------------------
function _getAllFromTable(tableName) {
    try {
        // جلب id الصف أيضاً ودمجه في البيانات المُعادة لمنع مشكلة التكرار عند الحفظ
        const hasIdColumn = ['inventory', 'products', 'categories', 'kitchen_tx'].includes(tableName);
        if (hasIdColumn) {
            const rows = db.prepare('SELECT id, data FROM ' + tableName).all();
            return rows.map(function(r) {
                const parsed = JSON.parse(r.data);
                if (!parsed.id) parsed.id = r.id; // ضمان وجود id في الكائن
                return parsed;
            });
        }
        const rows = db.prepare('SELECT data FROM ' + tableName).all();
        return rows.map(function(r) { return JSON.parse(r.data); });
    } catch (e) {
        console.error('Error reading from ' + tableName + ':', e.message);
        return [];
    }
}

// ---------------------------------------------------------
// Orders
// ---------------------------------------------------------
function saveOrder(orderData) {
    try {
        const save = db.transaction(function() {
            const check = db.prepare('SELECT orderId FROM orders WHERE orderId = ?').get(orderData.orderId);
            if (check) return { success: false, duplicate: true, message: 'Order already exists' };

            const wh = orderData.inventoryDeductWarehouse;
            if (orderData.items) {
                for (let item of orderData.items) buildLineDeductions(item, wh, orderData.orderId);
            }

            db.prepare('INSERT INTO orders (orderId, timestamp, updatedAt, data) VALUES (?, ?, ?, ?)').run(
                orderData.orderId, orderData.timestamp || Date.now(), orderData.updatedAt || Date.now(), JSON.stringify(orderData)
            );
            enqueueSyncEvent('order', orderData.orderId, 'upsert', orderData);
            return { success: true };
        });
        const result = save();
        if (!result.success) return result;
        console.log('[SQL-DB] Order ' + orderData.orderId + ' saved successfully');
        return result;
    } catch (e) {
        console.error('DB saveOrder failed:', e.message);
        throw e;
    }
}

function updateOrder(orderData) {
    try {
        if (!orderData || orderData.orderId == null) {
            return { success: false, error: 'invalid order' };
        }

        const existingRow = db.prepare('SELECT data FROM orders WHERE orderId = ?').get(orderData.orderId);
        if (existingRow) {
            const old = JSON.parse(existingRow.data);
            const newData = Object.assign({}, old, orderData, {
                orderId: orderData.orderId,
                timestamp: orderData.timestamp || old.timestamp,
                editVersion: Number(old.editVersion || 0) + 1,
                updatedAt: orderData.updatedAt || Date.now(),
            });
            db.prepare('UPDATE orders SET timestamp = ?, updatedAt = ?, data = ? WHERE orderId = ?').run(
                newData.timestamp,
                newData.updatedAt,
                JSON.stringify(newData),
                orderData.orderId
            );
            enqueueSyncEvent('order', newData.orderId, 'upsert', newData);
        } else {
            orderData.editVersion = orderData.editVersion || 1;
            db.prepare('INSERT INTO orders (orderId, timestamp, updatedAt, data) VALUES (?, ?, ?, ?)').run(
                orderData.orderId,
                orderData.timestamp || Date.now(),
                orderData.updatedAt || Date.now(),
                JSON.stringify(orderData)
            );
            enqueueSyncEvent('order', orderData.orderId, 'upsert', orderData);
        }
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
}

function getOrders(limit) {
    try {
        // Default: last 500 orders for UI display (fast). Pass limit=0 for all orders (backup/reports).
        const sql = (limit === 0)
            ? 'SELECT data FROM orders ORDER BY timestamp DESC'
            : `SELECT data FROM orders ORDER BY timestamp DESC LIMIT ${limit || 500}`;
        const rows = db.prepare(sql).all();
        return rows.map(function(r) { return JSON.parse(r.data); });
    } catch (e) {
        return [];
    }
}

/** جلب جميع طلبات التوصيل بسرعة باستخدام فلتر نصي قبل الترجمة (Lightning Fast) */
function getDeliveryOrders(sinceTimestamp) {
    try {
        let sql = `
            SELECT data FROM orders 
            WHERE (data LIKE '%"deliveryCompany"%' 
               OR data LIKE '%"هنقرستيشن"%' 
               OR data LIKE '%"hungerStation":true%')
        `;
        if (sinceTimestamp && typeof sinceTimestamp === 'number' && sinceTimestamp > 0) {
            sql += ` AND timestamp >= ${sinceTimestamp} `;
        }
        sql += ` ORDER BY timestamp DESC `;
        
        const rows = db.prepare(sql).all();
        
        const results = [];
        for (const r of rows) {
            try {
                const o = JSON.parse(r.data);
                if (o.deliveryCompany || (o.orderType || '').includes('هنقرستيشن') || o.hungerStation === true) {
                    results.push(o);
                }
            } catch(e) {}
        }
        return results;
    } catch (e) {
        return [];
    }
}

/** جلب آخر طلب فقط لاستخراج رقم الفاتورة — أسرع بكثير من جلب 500 سجل */
function getLastOrderMeta() {
    try {
        const row = db.prepare('SELECT data FROM orders ORDER BY timestamp DESC LIMIT 1').get();
        if (!row) return null;
        const o = JSON.parse(row.data);
        return { orderId: o.orderId, invoiceHash: o.invoiceHash || null };
    } catch (e) {
        return null;
    }
}

/** الحصول على أعلى رقم تسلسلي للطلبات مباشرة من SQL بدون جلب JSON
 *  نستخدم MAX() مع CAST مباشرة في SQLite — أسرع بكثير من جلب كل الصفوف وتحليلها بـ JavaScript
 */
function getMaxOrderNumber() {
    try {
        // استخراج الأرقام من orderId مثل "#INV-00123" عبر CAST في SQLite مباشرة
        // CAST(REPLACE(orderId, '#INV-', '') AS INTEGER) يعطي 123 مباشرة
        const row = db.prepare(`
            SELECT MAX(
                CAST(REPLACE(REPLACE(orderId, '#INV-', ''), '#', '') AS INTEGER)
            ) AS maxNum FROM orders
        `).get();
        const n = row && row.maxNum != null ? Number(row.maxNum) : 0;
        return isNaN(n) ? 0 : n;
    } catch (e) {
        // Fallback: regex loop (بطيء لكن آمن)
        try {
            const rows = db.prepare('SELECT orderId FROM orders').all();
            let maxId = 0;
            for (const r of rows) {
                const match = String(r.orderId || '').match(/\d+/);
                if (match) {
                    const num = parseInt(match[0], 10);
                    if (num > maxId) maxId = num;
                }
            }
            return maxId;
        } catch (_) {
            return 0;
        }
    }
}

// ---------------------------------------------------------
// Products
// ---------------------------------------------------------
function saveProduct(product) {
    try {
        const save = db.transaction(() => {
            db.prepare('INSERT OR REPLACE INTO products (id, data) VALUES (?, ?)').run(product.id, JSON.stringify(product));
            enqueueSyncEvent('product', product.id, 'upsert', product);
        });
        save();
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
}

function getProducts() {
    return _getAllFromTable('products');
}

// ---------------------------------------------------------
// Categories
// ---------------------------------------------------------
function saveCategory(category) {
    try {
        const save = db.transaction(() => {
            db.prepare('INSERT OR REPLACE INTO categories (id, data) VALUES (?, ?)').run(category.id, JSON.stringify(category));
            enqueueSyncEvent('category', category.id, 'upsert', category);
        });
        save();
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
}

function getCategories() {
    return _getAllFromTable('categories');
}

// ---------------------------------------------------------
// Inventory
// ---------------------------------------------------------
function getInventory() {
    return _getAllFromTable('inventory');
}

function saveInventoryItem(item) {
    try {
        if (!item || typeof item !== 'object') {
            return { success: false, error: 'invalid item' };
        }
        const saveInventory = db.transaction(() => {
        const wh = item.warehouseId || 'main';
        const id = item.id || ('INV-' + Date.now() + '-' + Math.floor(Math.random() * 1000));

        let existing = null;
        if (item.sku) {
            existing = db.prepare('SELECT data, id FROM inventory WHERE sku = ? AND warehouseId = ?').get(item.sku, wh);
        }
        if (!existing && item.name) {
            existing = db.prepare('SELECT data, id FROM inventory WHERE name = ? AND warehouseId = ?').get(item.name, wh);
        }

        const merged = Object.assign({ warehouseId: wh }, item);
        let finalId = id;

        if (existing) {
            const oldData = JSON.parse(existing.data);
            finalId = existing.id;
            merged.id = finalId;
            const updatedData = Object.assign({}, oldData, merged);
            db.prepare('UPDATE inventory SET sku = ?, name = ?, data = ? WHERE id = ?').run(
                updatedData.sku || null,
                updatedData.name || null,
                JSON.stringify(updatedData),
                finalId
            );
        } else {
            merged.id = finalId;
            db.prepare('INSERT INTO inventory (id, sku, name, warehouseId, data) VALUES (?, ?, ?, ?, ?)').run(
                finalId,
                merged.sku || null,
                merged.name || null,
                wh,
                JSON.stringify(merged)
            );
        }
        enqueueSyncEvent('inventory', finalId, 'upsert', merged);
        return { success: true };
        });
        return saveInventory();
    } catch (e) {
        console.error('saveInventoryItem failed:', e.message);
        return { success: false, error: e.message };
    }
}

// ---------------------------------------------------------
// Inventory Deductions
// ---------------------------------------------------------
function buildLineDeductions(lineItem, warehouseId, orderId) {
    if (!orderId) orderId = '';
    const qtySold = Number(lineItem.qty) || 1;
    const soldName = lineItem.name || lineItem.nameAr;
    const useWh = warehouseId != null && warehouseId !== '';

    const prodRow = lineItem.id != null ? db.prepare('SELECT data FROM products WHERE id = ?').get(String(lineItem.id)) : null;
    const prod = prodRow ? JSON.parse(prodRow.data) : null;
    const rawList = prod && Array.isArray(prod.rawMaterials) ? prod.rawMaterials : null;

    const lines = [];
    if (rawList && rawList.length) {
        for (const r of rawList) {
            const n = r.name || r.inventoryName;
            const per = Number(r.qtyPerUnit) || Number(r.qty) || 0;
            const q = per * qtySold;
            const s = r.sku || '';
            if (n && q > 0) lines.push({ name: n, qty: q, sku: s });
        }
    } else if (soldName) {
        lines.push({ name: soldName, qty: qtySold, sku: lineItem.sku || '' });
    }

    function findInv(invName, invSku) {
        if (!invSku) invSku = '';
        const cleanName = (invName || '').trim();
        const cleanSku = (invSku || '').trim();
        const priorities = ['restaurant', 'beverages', 'main'];

        // When the caller selected a warehouse, never fall through to a different one.
        if (useWh) {
            if (cleanSku) {
                const row = db.prepare('SELECT id, data FROM inventory WHERE sku = ? AND warehouseId = ?').get(cleanSku, warehouseId);
                if (row) return JSON.parse(row.data);
            }
            if (cleanName) {
                const row = db.prepare('SELECT id, data FROM inventory WHERE name = ? AND warehouseId = ?').get(cleanName, warehouseId);
                if (row) return JSON.parse(row.data);
            }
            return null;
        }

        if (cleanSku) {
            for (const p of priorities) {
                const row = db.prepare('SELECT id, data FROM inventory WHERE sku = ? AND warehouseId = ?').get(cleanSku, p);
                if (row) return JSON.parse(row.data);
            }
        }
        if (cleanName) {
            for (const p of priorities) {
                const row = db.prepare('SELECT id, data FROM inventory WHERE name = ? AND warehouseId = ?').get(cleanName, p);
                if (row) return JSON.parse(row.data);
            }
        }
        if (cleanSku) {
            const match = db.prepare('SELECT id, data FROM inventory WHERE sku = ?').get(cleanSku);
            if (match) return JSON.parse(match.data);
        }
        if (cleanName) {
            const match = db.prepare('SELECT id, data FROM inventory WHERE name = ?').get(cleanName);
            if (match) return JSON.parse(match.data);
        }
        return null;
    }

    for (const d of lines) {
        const row = findInv(d.name, d.sku);
        if (row) {
            const oldQty = Number(row.qty) || 0;
            const deduction = Number(d.qty) || 0;

            if (row.physicalQty != null) {
                const oldPhys = Number(row.physicalQty) || 0;
                row.physicalQty = oldQty > 0 ? (oldPhys - (deduction * (oldPhys / oldQty))) : (oldPhys - deduction);
            }
            row.qty = oldQty - deduction;

            const saved = saveInventoryItem(row);
            if (!saved || !saved.success) throw new Error(saved && saved.error || 'تعذر حفظ خصم المخزون');

            if ((row.warehouseId || 'main') === 'restaurant') {
                const tx = {
                    id: 'SALE-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
                    type: 'pos_sale',
                    itemName: row.name,
                    itemSku: row.sku || '',
                    qty: d.qty,
                    unit: row.unit || '',
                    date: new Date().toISOString(),
                    notes: 'خصم مبيعات POS - فاتورة #' + (orderId || 'Direct')
                };
                db.prepare('INSERT OR IGNORE INTO kitchen_tx (id, data) VALUES (?, ?)').run(tx.id, JSON.stringify(tx));
                enqueueSyncEvent('kitchenTx', tx.id, 'upsert', tx);
            }
        }
    }
}

// ---------------------------------------------------------
// Day Closures
// ---------------------------------------------------------
function getDayClosures() {
    try {
        const rows = db.prepare('SELECT data FROM day_closures ORDER BY closedAt DESC').all();
        return rows.map(function(r) { return JSON.parse(r.data); });
    } catch (e) {
        return [];
    }
}

function getDayClosureDetail(id) {
    try {
        const row = db.prepare('SELECT data FROM day_closures WHERE id = ?').get(id);
        const targetRow = row || db.prepare('SELECT data FROM day_closures WHERE id = ?').get('DAY-' + id);
        if (!targetRow) return null;
        const base = JSON.parse(targetRow.data);
        const detailsRow = db.prepare('SELECT data FROM day_closure_details WHERE id = ?').get(base.id);
        const details = detailsRow ? JSON.parse(detailsRow.data) : { shifts: [] };
        return Object.assign({}, base, { shifts: details.shifts || [] });
    } catch (e) {
        return null;
    }
}

function appendDayClosure(summary, shifts) {
    try {
        if (!summary || !summary.id) return { success: false, error: 'invalid closure' };
        const dupKey = summary.id || ('DAY-' + (summary.closedAt || ''));
        summary.id = dupKey;

        const exists = db.prepare('SELECT id FROM day_closures WHERE id = ?').get(dupKey);
        if (!exists) {
            const strippedSummary = Object.assign({}, summary);
            delete strippedSummary.shifts;
            delete strippedSummary.allDayShifts;
            db.prepare('INSERT INTO day_closures (id, closedAt, data) VALUES (?, ?, ?)').run(
                dupKey,
                summary.closedAt || 0,
                JSON.stringify(strippedSummary)
            );
        }

        db.prepare('INSERT OR REPLACE INTO day_closure_details (id, data) VALUES (?, ?)').run(
            dupKey,
            JSON.stringify({ shifts: Array.isArray(shifts) ? shifts : [] })
        );
        enqueueSyncEvent('dayClosure', dupKey, 'upsert', {
            summary: (() => {
                const safe = Object.assign({}, summary);
                delete safe.shifts;
                delete safe.allDayShifts;
                return safe;
            })(),
            shifts: Array.isArray(shifts) ? shifts : []
        });
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
}

// ---------------------------------------------------------
// Full DB & Slice Operations (For Sync / Backup)
// ---------------------------------------------------------
const SYSTEM_KEYS = [
    'purchases', 'suppliers', 'inventoryTx', 'returns', 'expenses', 'bankTransfers',
    'hrExpenses', 'otherIncome', 'employees', 'attendance', 'penaltyRules',
    'chartOfAccounts', 'journalEntries', 'systemNotifications', 'inventoryAlertState',
    'deliveryCompanies', 'customers', 'zatca_keys', 'zatca_csid', 'migration_done'
];

function readSlice(keys) {
    const out = {};
    for (const key of keys) {
        if (key === 'orders') {
            // UI pages: last 500 orders (fast)
            out[key] = getOrders();
        } else if (key === 'orders_all') {
            // Financial reports only: ALL orders (no limit)
            out['orders'] = getOrders(0);
        } else if (['products', 'categories', 'inventory', 'day_closures'].includes(key)) {
            out[key] = _getAllFromTable(key);
        } else if (key === 'day_closure_details') {
            const rows = db.prepare('SELECT id, data FROM day_closure_details').all();
            out[key] = {};
            for (const r of rows) {
                out[key][r.id] = JSON.parse(r.data);
            }
        } else if (key === 'kitchenTx') {
            out[key] = _getAllFromTable('kitchen_tx');
        } else {
            const row = db.prepare('SELECT value FROM system_data WHERE key = ?').get(key);
            out[key] = row ? JSON.parse(row.value) : (SYSTEM_KEYS.includes(key) ? [] : null);
        }
    }
    return out;
}

function readFull() {
    const data = {
        orders: getOrders(0), // 0 = no limit — fetch ALL orders for complete backup/reports
        products: getProducts(),
        categories: getCategories(),
        inventory: getInventory(),
        day_closures: getDayClosures(),
        day_closure_details: readSlice(['day_closure_details']).day_closure_details || {},
        kitchenTx: _getAllFromTable('kitchen_tx')
    };

    const rows = db.prepare('SELECT key, value FROM system_data').all();
    for (const r of rows) {
        // Don't overwrite the keys we already have from dedicated tables
        if (!['migration_done'].includes(r.key)) {
            data[r.key] = JSON.parse(r.value);
        }
    }

    return data;
}

function readUI() {
    const data = {
        orders: getOrders(500), // Only 500 for UI responsiveness
        products: getProducts(),
        categories: getCategories(),
        inventory: getInventory(),
        day_closures: getDayClosures(),
        day_closure_details: readSlice(['day_closure_details']).day_closure_details || {},
        kitchenTx: _getAllFromTable('kitchen_tx')
    };

    const rows = db.prepare('SELECT key, value FROM system_data').all();
    for (const r of rows) {
        if (!['migration_done'].includes(r.key)) {
            data[r.key] = JSON.parse(r.value);
        }
    }

    return data;
}

function normalizeEmployeeCredentialData(data) {
    const normalized = Object.assign({}, data);
    if (Array.isArray(data.employees)) {
        let current = [];
        try {
            const row = db.prepare("SELECT value FROM system_data WHERE key = 'employees'").get();
            current = row ? JSON.parse(row.value) : [];
        } catch (_) {}
        const oldById = new Map((current || []).filter(e => e && e.id != null).map(e => [String(e.id), e]));
        normalized.employees = data.employees.map((source) => {
            const employee = Object.assign({}, source);
            const old = employee.id != null ? oldById.get(String(employee.id)) : null;
            let hash = isEmployeePasswordHash(employee.passwordHash) ? employee.passwordHash : '';
            if (typeof employee.password === 'string' && employee.password.length) {
                hash = isEmployeePasswordHash(employee.password) ? employee.password : hashEmployeePassword(employee.password);
            } else if (!hash && old) {
                if (isEmployeePasswordHash(old.passwordHash)) hash = old.passwordHash;
                else if (typeof old.password === 'string' && old.password.length) hash = hashEmployeePassword(old.password);
            }
            delete employee.password;
            if (hash) employee.passwordHash = hash;
            else delete employee.passwordHash;
            return employee;
        });
    }
    if (Array.isArray(data.system_roles)) {
        normalized.system_roles = data.system_roles.map((role) => {
            const safeRole = Object.assign({}, role);
            delete safeRole.password;
            delete safeRole.passwordHash;
            return safeRole;
        });
    }
    return normalized;
}

function migrateEmployeePasswords() {
    const snapshot = readFull();
    const needsEmployeeMigration = Array.isArray(snapshot.employees) && snapshot.employees.some(e => e && e.password);
    const needsRoleMigration = Array.isArray(snapshot.system_roles) && snapshot.system_roles.some(r => r && (r.password || r.passwordHash));
    if (!needsEmployeeMigration && !needsRoleMigration) return true;
    const update = {};
    if (Array.isArray(snapshot.employees)) update.employees = snapshot.employees;
    if (Array.isArray(snapshot.system_roles)) update.system_roles = snapshot.system_roles;
    return writeFull(update);
}

function authenticateEmployee(username, password) {
    const snapshot = readFull();
    const employee = (snapshot.employees || []).find(e => e && e.username === String(username || '').trim() && e.status !== 'end');
    if (!employee) return { success: false };
    let ok = verifyEmployeePassword(password, employee.passwordHash);
    if (!ok && typeof employee.password === 'string' && employee.password.length) {
        const supplied = Buffer.from(String(password));
        const legacy = Buffer.from(employee.password);
        ok = supplied.length === legacy.length && crypto.timingSafeEqual(supplied, legacy);
        if (ok) {
            const updated = snapshot.employees.map(e => e && e.id === employee.id ? Object.assign({}, e, { passwordHash: hashEmployeePassword(employee.password), password: undefined }) : e);
            if (!writeFull({ employees: updated })) return { success: false, error: 'credential_migration_failed' };
        }
    }
    if (!ok) return { success: false };
    return { success: true, employee: { id: employee.id, name: employee.name, role: employee.role, avatar: employee.avatar || 'avatar.svg' } };
}

const CLOUD_SYNC_ALLOWED_KEYS = new Set([
    'purchases', 'suppliers', 'inventoryTx', 'returns', 'expenses', 'bankTransfers',
    'hrExpenses', 'otherIncome', 'attendance', 'penaltyRules', 'chartOfAccounts',
    'journalEntries', 'customers', 'deliveryCompanies', 'systemNotifications',
    'inventoryAlertState', 'restaurantSettings',
    'hrCycle', 'hrMeta', 'shift_history', 'kitchenStock', 'issueOrders',
    'supplierPayments', 'customer_transactions'
]);

function enqueueChangedSystemKeys(changedKeys, normalizedData) {
    for (const key of changedKeys) {
        if (!CLOUD_SYNC_ALLOWED_KEYS.has(key)) continue;
        if (!Object.prototype.hasOwnProperty.call(normalizedData, key)) continue;
        enqueueSyncEvent('systemData', key, 'upsert', { key, value: normalizedData[key] });
    }
}

function enqueueEntityDiff(entityType, idKey, previousRows, nextRows) {
    const before = new Map((previousRows || []).filter(x => x && x[idKey] != null).map(x => [String(x[idKey]), x]));
    const after = new Map((nextRows || []).filter(x => x && x[idKey] != null).map(x => [String(x[idKey]), x]));
    for (const [id, value] of after) {
        const old = before.get(id);
        if (!old || JSON.stringify(old) !== JSON.stringify(value)) enqueueSyncEvent(entityType, id, 'upsert', value);
    }
    for (const id of before.keys()) {
        if (!after.has(id)) enqueueSyncEvent(entityType, id, 'delete', { [idKey]: id, deleted: true });
    }
}

function sanitizeEmployeeForCloud(source) {
    if (!source || typeof source !== 'object') return null;
    const safe = {};
    for (const key of ['id', 'name', 'role', 'avatar', 'status', 'active', 'startDate', 'branchId']) {
        if (source[key] !== undefined && source[key] !== null) safe[key] = source[key];
    }
    return safe;
}

function enqueueEmployeeDiff(previousRows, nextRows) {
    const before = new Map((previousRows || []).filter(x => x && x.id != null).map(x => [String(x.id), x]));
    const after = new Map((nextRows || []).filter(x => x && x.id != null).map(x => [String(x.id), x]));
    for (const [id, value] of after) {
        const old = before.get(id);
        const safe = sanitizeEmployeeForCloud(value);
        const oldSafe = sanitizeEmployeeForCloud(old);
        if (!old || JSON.stringify(oldSafe) !== JSON.stringify(safe)) {
            enqueueSyncEvent('employee', id, 'upsert', safe);
        }
    }
    for (const id of before.keys()) {
        if (!after.has(id)) enqueueSyncEvent('employee', id, 'delete', { id, deleted: true });
    }
}

function writeFull(data, options) {
    if (!data || typeof data !== 'object') return false;
    try {
        data = normalizeEmployeeCredentialData(data);
        const writeOp = db.transaction(function() {
            const changedSystemKeys = [];
            const previousEntities = {};
            let previousEmployees = [];
            if (Array.isArray(data.employees)) {
                const employeeRow = db.prepare("SELECT value FROM system_data WHERE key = 'employees'").get();
                try { previousEmployees = employeeRow ? JSON.parse(employeeRow.value || '[]') : []; } catch (_) { previousEmployees = []; }
            }
            let previousClosureDetails = {};
            if (Object.prototype.hasOwnProperty.call(data, 'day_closures') && Array.isArray(data.day_closures)) {
                previousClosureDetails = Object.fromEntries(db.prepare('SELECT id, data FROM day_closure_details').all().map(row => [row.id, JSON.parse(row.data)]));
            }
            const entityTables = [
                ['orders', 'SELECT data FROM orders'], ['products', 'SELECT data FROM products'],
                ['categories', 'SELECT data FROM categories'], ['inventory', 'SELECT data FROM inventory'],
                ['kitchenTx', 'SELECT data FROM kitchen_tx'], ['day_closures', 'SELECT data FROM day_closures']
            ];
            for (const [key, sql] of entityTables) {
                if (Object.prototype.hasOwnProperty.call(data, key) && Array.isArray(data[key])) {
                    previousEntities[key] = db.prepare(sql).all().map(row => JSON.parse(row.data));
                }
            }
            if (!(options && options.replaceAll === true)) {
                for (const key of Object.keys(data)) {
                    if (!CLOUD_SYNC_ALLOWED_KEYS.has(key)) continue;
                    const previous = db.prepare('SELECT value FROM system_data WHERE key = ?').get(key);
                    const previousJson = previous ? previous.value : null;
                    const nextJson = JSON.stringify(data[key]);
                    if (previousJson !== nextJson) changedSystemKeys.push(key);
                }
            }
            if (options && options.replaceAll === true) {
                for (const table of ['orders', 'products', 'categories', 'inventory', 'day_closures', 'day_closure_details', 'kitchen_tx']) {
                    db.prepare('DELETE FROM ' + table).run();
                }
                db.prepare("DELETE FROM system_data WHERE key != 'migration_done'").run();
            }
            if (Array.isArray(data.orders)) {
                const stmt = db.prepare('INSERT OR REPLACE INTO orders (orderId, timestamp, updatedAt, data) VALUES (?, ?, ?, ?)');
                for (const item of data.orders) {
                    if (item && item.orderId) stmt.run(item.orderId, item.timestamp || 0, item.updatedAt || 0, JSON.stringify(item));
                }
            }
            if (Array.isArray(data.products)) {
                // المصفوفة المرسلة هي الحالة المعتمدة: احذف السجلات التي لم تعد موجودة
                // وإلا ستبقى الأصناف المحذوفة في SQLite وتعود عند إعادة القراءة.
                const keepProductIds = new Set(data.products.filter(item => item && item.id).map(item => String(item.id)));
                const existingProductIds = db.prepare('SELECT id FROM products').all();
                const deleteProduct = db.prepare('DELETE FROM products WHERE id = ?');
                for (const row of existingProductIds) {
                    if (!keepProductIds.has(String(row.id))) deleteProduct.run(row.id);
                }
                const stmt = db.prepare('INSERT OR REPLACE INTO products (id, data) VALUES (?, ?)');
                for (const item of data.products) {
                    if (item && item.id) stmt.run(item.id, JSON.stringify(item));
                }
            }
            if (Array.isArray(data.categories)) {
                // مزامنة الحذف للأقسام أيضاً حتى لا يعيدها التخزين القديم.
                const keepCategoryIds = new Set(data.categories.filter(item => item && item.id).map(item => String(item.id)));
                const existingCategoryIds = db.prepare('SELECT id FROM categories').all();
                const deleteCategory = db.prepare('DELETE FROM categories WHERE id = ?');
                for (const row of existingCategoryIds) {
                    if (!keepCategoryIds.has(String(row.id))) deleteCategory.run(row.id);
                }
                const stmt = db.prepare('INSERT OR REPLACE INTO categories (id, data) VALUES (?, ?)');
                for (const item of data.categories) {
                    if (item && item.id) stmt.run(item.id, JSON.stringify(item));
                }
            }
            if (Array.isArray(data.inventory)) {
                // احذف سجلات المخزون التي حُذفت من المصفوفة، مع الحفاظ على هوية السجل
                // عبر id أو sku+warehouseId أو name+warehouseId كما يفعل UPSERT أدناه.
                const existingInventoryRows = db.prepare('SELECT id, sku, name, warehouseId FROM inventory').all();
                const keepInventoryIds = new Set();
                for (const item of data.inventory) {
                    if (!item) continue;
                    const wh = item.warehouseId || 'main';
                    let existing = item.id
                        ? existingInventoryRows.find(row => String(row.id) === String(item.id))
                        : null;
                    if (!existing && item.sku) {
                        existing = existingInventoryRows.find(row => row.sku === item.sku && (row.warehouseId || 'main') === wh);
                    }
                    if (!existing && item.name) {
                        existing = existingInventoryRows.find(row => row.name === item.name && (row.warehouseId || 'main') === wh);
                    }
                    if (existing) keepInventoryIds.add(String(existing.id));
                }
                const deleteInventory = db.prepare('DELETE FROM inventory WHERE id = ?');
                for (const row of existingInventoryRows) {
                    if (!keepInventoryIds.has(String(row.id))) deleteInventory.run(row.id);
                }

                // استخدم UPSERT ذكي يعتمد على (sku+warehouseId) أو (name+warehouseId) بدلاً من id
                // لمنع تكرار السجلات عندما يكون item.id فارغاً
                for (const item of data.inventory) {
                    if (!item) continue;
                    const wh = item.warehouseId || 'main';
                    let existingRow = null;
                    if (item.id) {
                        existingRow = db.prepare('SELECT id FROM inventory WHERE id = ?').get(item.id);
                    }
                    if (!existingRow && item.sku) {
                        existingRow = db.prepare('SELECT id FROM inventory WHERE sku = ? AND warehouseId = ?').get(item.sku, wh);
                    }
                    if (!existingRow && item.name) {
                        existingRow = db.prepare('SELECT id FROM inventory WHERE name = ? AND warehouseId = ?').get(item.name, wh);
                    }
                    const finalId = (existingRow && existingRow.id) || item.id || ('INV-' + Date.now() + '-' + Math.floor(Math.random() * 9999));
                    const merged = Object.assign({}, item, { id: finalId, warehouseId: wh });
                    db.prepare('INSERT INTO inventory (id, sku, name, warehouseId, data) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET sku=excluded.sku, name=excluded.name, data=excluded.data').run(
                        finalId, merged.sku || null, merged.name || null, wh, JSON.stringify(merged)
                    );
                }
            }
            if (Array.isArray(data.day_closures)) {
                const stmt = db.prepare('INSERT OR REPLACE INTO day_closures (id, closedAt, data) VALUES (?, ?, ?)');
                for (const item of data.day_closures) {
                    if (item) stmt.run(item.id || ('DAY-' + item.closedAt), item.closedAt || 0, JSON.stringify(item));
                }
            }
            if (data.day_closure_details && typeof data.day_closure_details === 'object') {
                const stmt = db.prepare('INSERT OR REPLACE INTO day_closure_details (id, data) VALUES (?, ?)');
                for (const id in data.day_closure_details) {
                    stmt.run(id, JSON.stringify(data.day_closure_details[id]));
                }
            }
            if (Array.isArray(data.kitchenTx)) {
                const stmt = db.prepare('INSERT OR REPLACE INTO kitchen_tx (id, data) VALUES (?, ?)');
                for (const item of data.kitchenTx) {
                    if (item && item.id) stmt.run(item.id, JSON.stringify(item));
                }
            }

            const sysStmt = db.prepare('INSERT OR REPLACE INTO system_data (key, value) VALUES (?, ?)');
            const skipKeys = ['orders', 'products', 'categories', 'inventory', 'day_closures', 'day_closure_details', 'kitchenTx'];
            for (const key of Object.keys(data)) {
                if (!skipKeys.includes(key)) {
                    sysStmt.run(key, JSON.stringify(data[key]));
                }
            }
            enqueueChangedSystemKeys(changedSystemKeys, data);
            if (!(options && options.suppressSync === true)) {
                if (Array.isArray(data.employees)) enqueueEmployeeDiff(previousEmployees, data.employees);
                if (previousEntities.orders) enqueueEntityDiff('order', 'orderId', previousEntities.orders, data.orders);
                if (previousEntities.products) enqueueEntityDiff('product', 'id', previousEntities.products, data.products);
                if (previousEntities.categories) enqueueEntityDiff('category', 'id', previousEntities.categories, data.categories);
                if (previousEntities.inventory) enqueueEntityDiff('inventory', 'id', previousEntities.inventory, data.inventory);
                if (previousEntities.kitchenTx) enqueueEntityDiff('kitchenTx', 'id', previousEntities.kitchenTx, data.kitchenTx);
                if (previousEntities.day_closures) {
                    const oldRows = previousEntities.day_closures;
                    const newRows = data.day_closures || [];
                    const oldMap = new Map(oldRows.filter(x => x && x.id).map(x => [String(x.id), x]));
                    const newMap = new Map(newRows.filter(x => x && x.id).map(x => [String(x.id), x]));
                    for (const [id, summary] of newMap) {
                        const old = oldMap.get(id);
                        const oldDetails = previousClosureDetails[id] || { shifts: [] };
                        const details = data.day_closure_details && data.day_closure_details[id] || oldDetails;
                        if (!old || JSON.stringify(old) !== JSON.stringify(summary) || JSON.stringify(oldDetails) !== JSON.stringify(details)) {
                            const clean = Object.assign({}, summary); delete clean.shifts; delete clean.allDayShifts;
                            enqueueSyncEvent('dayClosure', id, 'upsert', { summary: clean, shifts: details.shifts || [] });
                        }
                    }
                    for (const id of oldMap.keys()) if (!newMap.has(id)) enqueueSyncEvent('dayClosure', id, 'delete', { id, deleted: true });
                }
            }
        });

        const previousSuppress = suppressSyncEvents;
        if (options && options.suppressSync === true) suppressSyncEvents = true;
        try { writeOp(); } finally { suppressSyncEvents = previousSuppress; }
        return true;
    } catch (e) {
        console.error('writeFull Error:', e.message);
        return false;
    }
}

function getSyncOutboxStatus() {
    const row = db.prepare(`
        SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
            MIN(createdAt) AS oldestCreatedAt
        FROM sync_outbox
    `).get();
    return {
        total: Number(row.total || 0),
        pending: Number(row.pending || 0),
        failed: Number(row.failed || 0),
        oldestCreatedAt: row.oldestCreatedAt || null
    };
}

function getPendingSyncEvents(limit = 100) {
    const safeLimit = Math.max(1, Math.min(250, Number(limit) || 100));
    return db.prepare(`
        SELECT eventId, entityType, entityId, operation, payload, createdAt, attempts, nextAttemptAt, status
        FROM sync_outbox
        WHERE status IN ('pending', 'failed') AND nextAttemptAt <= ?
        ORDER BY createdAt ASC
        LIMIT ?
    `).all(Date.now(), safeLimit).map(row => ({
        ...row,
        payload: JSON.parse(row.payload)
    }));
}

function acknowledgeSyncEvents(eventIds) {
    if (!Array.isArray(eventIds) || eventIds.length === 0) return 0;
    const ids = eventIds.map(String).filter(Boolean).slice(0, 250);
    if (!ids.length) return 0;
    const stmt = db.prepare("DELETE FROM sync_outbox WHERE eventId = ?");
    const run = db.transaction(() => ids.reduce((count, id) => count + stmt.run(id).changes, 0));
    return run();
}

function retrySyncEvent(eventId, errorMessage) {
    const row = db.prepare('SELECT attempts FROM sync_outbox WHERE eventId = ?').get(String(eventId));
    if (!row) return false;
    const attempts = Number(row.attempts || 0) + 1;
    const delay = Math.min(6 * 60 * 60 * 1000, 1000 * Math.pow(2, Math.min(attempts, 12)));
    db.prepare(`
        UPDATE sync_outbox
        SET attempts = ?, nextAttemptAt = ?, status = 'failed', lastError = ?
        WHERE eventId = ?
    `).run(attempts, Date.now() + delay, String(errorMessage || 'sync_failed').slice(0, 500), String(eventId));
    return true;
}

function getSystemDataValue(key) {
    try {
        const row = db.prepare('SELECT value FROM system_data WHERE key = ?').get(String(key || ''));
        return row ? JSON.parse(row.value) : null;
    } catch (_) { return null; }
}

function deleteSystemDataValue(key, options = {}) {
    const safeKey = String(key || '').trim();
    if (!/^[A-Za-z0-9_]{1,80}$/.test(safeKey) || !CLOUD_SYNC_ALLOWED_KEYS.has(safeKey)) return false;
    try {
        const remove = db.transaction(() => {
            const result = db.prepare('DELETE FROM system_data WHERE key = ?').run(safeKey);
            if (result.changes && !(options && options.suppressSync === true)) {
                enqueueSyncEvent('systemData', safeKey, 'delete', { key: safeKey, deleted: true });
            }
            return true;
        });
        return remove();
    } catch (error) {
        console.error('[SQL-DB] Could not delete synced system data:', error.message);
        return false;
    }
}

function getCloudSyncCursor(tenantId) {
    try {
        const row = db.prepare('SELECT value FROM sync_meta WHERE key = ?').get('lastPulledAt:' + String(tenantId || ''));
        const value = Number(row && row.value || 0);
        return Number.isFinite(value) && value > 0 ? value : 0;
    } catch (_) { return 0; }
}

function setCloudSyncCursor(tenantId, timestamp) {
    try {
        const value = Math.max(0, Math.trunc(Number(timestamp) || 0));
        db.prepare('INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
            .run('lastPulledAt:' + String(tenantId || ''), String(value));
        return true;
    } catch (error) {
        console.error('[SQL-DB] Could not persist cloud sync cursor:', error.message);
        return false;
    }
}

function checkpointDb() {
    try {
        if (db) {
            db.pragma('wal_checkpoint(TRUNCATE)');
        }
    } catch(e) {
        console.error('Failed to checkpoint DB', e);
    }
}

module.exports = {
    initDb,
    closeDb,
    checkpointDb,
    saveOrder,
    updateOrder,
    getOrders,
    getDeliveryOrders,
    getLastOrderMeta,
    getMaxOrderNumber,
    saveProduct,
    getProducts,
    saveCategory,
    getCategories,
    saveInventoryItem,
    getInventory,
    buildLineDeductions,
    getDayClosures,
    getDayClosureDetail,
    appendDayClosure,
    readSlice,
    readFull,
    readUI,
    writeFull,
    authenticateEmployee,
    migrateEmployeePasswords,
    getSyncOutboxStatus,
    getPendingSyncEvents,
    acknowledgeSyncEvents,
    retrySyncEvent,
    getCloudSyncCursor,
    setCloudSyncCursor,
    getSystemDataValue,
    deleteSystemDataValue
};
