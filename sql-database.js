const Database = require('better-sqlite3');
const crypto = require('crypto');

let db;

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
            operation_id TEXT PRIMARY KEY,
            created_at INTEGER NOT NULL,
            operation TEXT NOT NULL,
            payload TEXT NOT NULL,
            state TEXT NOT NULL DEFAULT 'pending'
        );

        CREATE TABLE IF NOT EXISTS lan_op_log (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            operation_id TEXT UNIQUE NOT NULL,
            origin_device_id TEXT NOT NULL,
            origin_seq INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            operation TEXT NOT NULL,
            payload TEXT NOT NULL,
            applied_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS lan_vector_floor (
            origin_device_id TEXT PRIMARY KEY,
            max_origin_seq INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS lan_shared_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );
    `);

    // Migrate legacy sync_outbox table if required columns are missing
    try {
        const outboxCols = db.prepare('PRAGMA table_info(sync_outbox)').all().map(c => c.name);
        const requiredOutboxCols = ['operation_id', 'created_at', 'operation', 'payload', 'state'];
        if (requiredOutboxCols.some(col => !outboxCols.includes(col))) {
            db.exec(`
                DROP TABLE IF EXISTS sync_outbox;
                CREATE TABLE sync_outbox (
                    operation_id TEXT PRIMARY KEY,
                    created_at INTEGER NOT NULL,
                    operation TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    state TEXT NOT NULL DEFAULT 'pending'
                );
            `);
        }
    } catch (_) {}

    // Create indexes for performance
    db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_sku_wh ON inventory(sku, warehouseId) WHERE sku IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_name_wh ON inventory(name, warehouseId) WHERE name IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_orders_timestamp ON orders(timestamp DESC);
        CREATE INDEX IF NOT EXISTS idx_sync_outbox_state_created ON sync_outbox(state, created_at);
        CREATE INDEX IF NOT EXISTS idx_lan_op_log_origin ON lan_op_log(origin_device_id, origin_seq);
        CREATE INDEX IF NOT EXISTS idx_lan_op_log_created ON lan_op_log(created_at);
    `);

    // Backward-compatible outbox self-healing metadata columns
    try { db.exec('ALTER TABLE sync_outbox ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0'); } catch (_) {}
    try { db.exec('ALTER TABLE sync_outbox ADD COLUMN last_error TEXT'); } catch (_) {}
    try { db.exec('ALTER TABLE sync_outbox ADD COLUMN last_attempt_at INTEGER NOT NULL DEFAULT 0'); } catch (_) {}
    try { db.exec('ALTER TABLE sync_outbox ADD COLUMN next_retry_at INTEGER NOT NULL DEFAULT 0'); } catch (_) {}
    try { db.exec('ALTER TABLE sync_outbox ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0'); } catch (_) {}
}

function closeDb() {
    if (db && db.open) {
        db.close();
    }
}

// Run a local mutation and its cloud outbox record in one SQLite transaction.
// Nested database transactions use savepoints in better-sqlite3.
function runInTransaction(callback) {
    if (!db || !db.open) throw new Error('database_not_initialized');
    if (typeof callback !== 'function') throw new TypeError('transaction_callback_required');
    return db.transaction(callback)();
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
function findOrderByUuid(uuid) {
    if (!uuid || typeof uuid !== 'string') return null;
    const clean = uuid.trim();
    if (!clean) return null;
    try {
        const pattern = '%"uuid":"' + clean.replace(/[%_\\]/g, '') + '"%';
        const rows = db.prepare('SELECT orderId, data FROM orders WHERE data LIKE ? LIMIT 20').all(pattern);
        for (const r of rows) {
            try {
                const parsed = JSON.parse(r.data);
                if (parsed && String(parsed.uuid || '') === clean) {
                    return { orderId: r.orderId, order: parsed };
                }
            } catch (_) {}
        }
    } catch (_) {}
    return null;
}

function saveOrder(orderData) {
    try {
        const save = db.transaction(function() {
            if (!orderData || typeof orderData !== 'object') {
                return { success: false, message: 'Invalid order payload' };
            }
            const submittedOrderId = String(orderData.orderId || '');
            if (orderData.uuid) {
                const existingByUuid = findOrderByUuid(String(orderData.uuid));
                if (existingByUuid) {
                    return {
                        success: true,
                        duplicate: true,
                        idempotent: true,
                        orderId: existingByUuid.orderId,
                        originalOrderId: submittedOrderId || existingByUuid.orderId,
                        reassigned: Boolean(submittedOrderId && existingByUuid.orderId !== submittedOrderId)
                    };
                }
            }

            let reassigned = false;
            let originalOrderId = null;
            const check = submittedOrderId
                ? db.prepare('SELECT orderId, data FROM orders WHERE orderId = ?').get(submittedOrderId)
                : null;
            if (check) {
                let existing = null;
                try { existing = check.data ? JSON.parse(check.data) : null; } catch (_) {}
                if (existing && existing.uuid && orderData.uuid && String(existing.uuid) === String(orderData.uuid)) {
                    return { success: true, duplicate: true, idempotent: true, orderId: submittedOrderId };
                }
                if (existing && !orderData.uuid && JSON.stringify(existing) === JSON.stringify(orderData)) {
                    return { success: true, duplicate: true, idempotent: true, orderId: submittedOrderId };
                }
                let nextNum = getMaxOrderNumber() + 1;
                let candidateId = '#INV-' + String(nextNum).padStart(5, '0');
                while (db.prepare('SELECT 1 FROM orders WHERE orderId = ?').get(candidateId)) {
                    nextNum++;
                    candidateId = '#INV-' + String(nextNum).padStart(5, '0');
                }
                originalOrderId = submittedOrderId;
                orderData.originalOrderId = orderData.originalOrderId || submittedOrderId;
                orderData.orderId = candidateId;
                orderData.icv = nextNum;
                const tag = '[رقم الفاتورة الأصلي ' + submittedOrderId + ']';
                if (!String(orderData.orderNotes || '').includes(tag)) {
                    orderData.orderNotes = (String(orderData.orderNotes || '') + ' ' + tag).trim();
                }
                reassigned = true;
            } else if (!submittedOrderId) {
                let nextNum = getMaxOrderNumber() + 1;
                let candidateId = '#INV-' + String(nextNum).padStart(5, '0');
                while (db.prepare('SELECT 1 FROM orders WHERE orderId = ?').get(candidateId)) {
                    nextNum++;
                    candidateId = '#INV-' + String(nextNum).padStart(5, '0');
                }
                orderData.orderId = candidateId;
                orderData.icv = nextNum;
                reassigned = true;
            }

            const wh = orderData.inventoryDeductWarehouse;
            if (orderData.items) {
                for (let item of orderData.items) buildLineDeductions(item, wh, orderData.orderId);
            }

            db.prepare('INSERT INTO orders (orderId, timestamp, updatedAt, data) VALUES (?, ?, ?, ?)').run(
                orderData.orderId, orderData.timestamp || Date.now(), orderData.updatedAt || Date.now(), JSON.stringify(orderData)
            );
            return {
                success: true,
                orderId: orderData.orderId,
                ...(reassigned ? { reassigned: true, originalOrderId: originalOrderId || orderData.orderId } : {})
            };
        });
        const result = save();
        if (!result.success) return result;
        console.log('[SQL-DB] Order ' + (result.orderId || orderData.orderId) + ' saved successfully');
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

        let targetOrderId = String(orderData.orderId);
        let existingRow = db.prepare('SELECT orderId, data FROM orders WHERE orderId = ?').get(targetOrderId);
        if (orderData.uuid) {
            let existingParsed = null;
            if (existingRow) {
                try { existingParsed = JSON.parse(existingRow.data); } catch (_) {}
            }
            if (!existingParsed || (existingParsed.uuid && String(existingParsed.uuid) !== String(orderData.uuid))) {
                const byUuid = findOrderByUuid(String(orderData.uuid));
                if (byUuid) {
                    targetOrderId = byUuid.orderId;
                    existingRow = db.prepare('SELECT orderId, data FROM orders WHERE orderId = ?').get(targetOrderId);
                }
            }
        }
        if (existingRow) {
            const old = JSON.parse(existingRow.data);
            const newData = Object.assign({}, old, orderData, {
                orderId: targetOrderId,
                originalOrderId: old.originalOrderId || orderData.originalOrderId,
                timestamp: orderData.timestamp || old.timestamp,
                editVersion: Number(old.editVersion || 0) + 1,
                updatedAt: orderData.updatedAt || Date.now(),
            });
            db.prepare('UPDATE orders SET timestamp = ?, updatedAt = ?, data = ? WHERE orderId = ?').run(
                newData.timestamp,
                newData.updatedAt,
                JSON.stringify(newData),
                targetOrderId
            );
        } else {
            orderData.editVersion = orderData.editVersion || 1;
            db.prepare('INSERT INTO orders (orderId, timestamp, updatedAt, data) VALUES (?, ?, ?, ?)').run(
                targetOrderId,
                orderData.timestamp || Date.now(),
                orderData.updatedAt || Date.now(),
                JSON.stringify(orderData)
            );
        }
        return { success: true, orderId: targetOrderId };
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
        db.prepare('INSERT OR REPLACE INTO products (id, data) VALUES (?, ?)').run(product.id, JSON.stringify(product));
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
        db.prepare('INSERT OR REPLACE INTO categories (id, data) VALUES (?, ?)').run(category.id, JSON.stringify(category));
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
}

function getCategories() {
    return _getAllFromTable('categories');
}

// ---------------------------------------------------------
// Promotions (stored as a dedicated system_data key for sync/backup compatibility)
// ---------------------------------------------------------
function getPromotions() {
    try {
        const row = db.prepare("SELECT value FROM system_data WHERE key = 'promotions'").get();
        const value = row ? JSON.parse(row.value) : [];
        return Array.isArray(value) ? value : [];
    } catch (e) {
        console.error('getPromotions failed:', e.message);
        return [];
    }
}

function savePromotion(promotion) {
    try {
        if (!promotion || typeof promotion !== 'object' || !promotion.id || !String(promotion.name || '').trim()) {
            return { success: false, error: 'invalid_promotion' };
        }
        if (!['all', 'category', 'products'].includes(promotion.scope)) return { success: false, error: 'invalid_scope' };
        if (promotion.discountType !== 'percentage') return { success: false, error: 'invalid_discount_type' };
        const value = Number(promotion.discountValue);
        if (!Number.isFinite(value) || value <= 0 || value > 100) {
            return { success: false, error: 'invalid_discount_value' };
        }
        if (promotion.scope === 'category' && !(Array.isArray(promotion.categoryIds) ? promotion.categoryIds : (promotion.categoryId != null ? [promotion.categoryId] : [])).filter(id => id != null && String(id).trim()).length) return { success: false, error: 'category_required' };
        if (promotion.scope === 'products' && (!Array.isArray(promotion.productIds) || !promotion.productIds.length)) {
            return { success: false, error: 'products_required' };
        }
        const start = promotion.startsAt ? new Date(promotion.startsAt).getTime() : NaN;
        const end = promotion.endsAt ? new Date(promotion.endsAt).getTime() : NaN;
        if (promotion.startsAt && !Number.isFinite(start)) return { success: false, error: 'invalid_start_date' };
        if (promotion.endsAt && !Number.isFinite(end)) return { success: false, error: 'invalid_end_date' };
        if (promotion.startsAt && promotion.endsAt && end <= start) return { success: false, error: 'invalid_date_range' };

        const list = getPromotions();
        const normalized = Object.assign({}, promotion, {
            id: String(promotion.id), name: String(promotion.name).trim(),
            discountValue: value, isActive: promotion.isActive === true,
            productIds: Array.isArray(promotion.productIds) ? promotion.productIds.map(String) : [],
            categoryIds: Array.isArray(promotion.categoryIds) ? Array.from(new Set(promotion.categoryIds.filter(id => id != null && String(id).trim()).map(String))) : (promotion.categoryId != null && String(promotion.categoryId).trim() ? [String(promotion.categoryId)] : [])
        });
        const index = list.findIndex(item => item && String(item.id) === normalized.id);
        if (index >= 0) list[index] = normalized;
        else list.push(normalized);
        const write = db.prepare("INSERT OR REPLACE INTO system_data (key, value) VALUES ('promotions', ?)");
        db.transaction(() => write.run(JSON.stringify(list)))();
        return { success: true, promotion: normalized };
    } catch (e) {
        console.error('savePromotion failed:', e.message);
        return { success: false, error: e.message };
    }
}

function deletePromotion(id) {
    try {
        if (!id) return { success: false, error: 'invalid_id' };
        const list = getPromotions().filter(item => String(item.id) !== String(id));
        const write = db.prepare("INSERT OR REPLACE INTO system_data (key, value) VALUES ('promotions', ?)");
        db.transaction(() => write.run(JSON.stringify(list)))();
        return { success: true };
    } catch (e) {
        console.error('deletePromotion failed:', e.message);
        return { success: false, error: e.message };
    }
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
        return { success: true };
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
    'deliveryCompanies', 'customers', 'promotions', 'zatca_keys', 'zatca_csid', 'migration_done'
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
        promotions: getPromotions(),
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
        promotions: getPromotions(),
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

function getOwnerAccount() {
    if (!db || !db.open) return null;
    try {
        const row = db.prepare("SELECT value FROM system_data WHERE key = 'owner_account'").get();
        if (!row || !row.value) return null;
        const parsed = JSON.parse(row.value);
        if (!parsed || typeof parsed !== 'object') return null;
        const username = String(parsed.username || '').trim();
        const passwordHash = isEmployeePasswordHash(parsed.passwordHash) ? parsed.passwordHash : '';
        if (!username || !passwordHash) return null;
        return {
            username,
            fullName: String(parsed.fullName || '').trim() || 'المدير العام',
            passwordHash,
            updatedAt: Number(parsed.updatedAt) || 0,
        };
    } catch (_) {
        return null;
    }
}

function buildOwnerAccountRecord(input) {
    const src = input && typeof input === 'object' ? input : {};
    const existing = getOwnerAccount();
    const username = String(src.username !== undefined ? src.username : (existing ? existing.username : '')).trim().slice(0, 200);
    const fullName = String(src.fullName !== undefined ? src.fullName : (existing ? existing.fullName : '')).trim().slice(0, 200) || 'المدير العام';
    let passwordHash = isEmployeePasswordHash(src.passwordHash) ? src.passwordHash : '';
    if (!passwordHash && typeof src.password === 'string' && src.password.length > 0) {
        passwordHash = isEmployeePasswordHash(src.password) ? src.password : hashEmployeePassword(src.password);
    } else if (!passwordHash && existing && existing.passwordHash) {
        passwordHash = existing.passwordHash;
    }
    if (!username || !passwordHash) return null;
    return {
        username,
        fullName,
        passwordHash,
        updatedAt: Number(src.updatedAt) || Date.now(),
    };
}

function saveOwnerAccount(input) {
    if (!db || !db.open) return false;
    const record = buildOwnerAccountRecord(input);
    if (!record) return false;
    db.prepare("INSERT OR REPLACE INTO system_data (key, value) VALUES ('owner_account', ?)").run(JSON.stringify(record));
    return true;
}

function verifyOwnerPassword(password) {
    const owner = getOwnerAccount();
    if (!owner || !owner.passwordHash) return { ok: false, hasOwnerAccount: false };
    const supplied = typeof password === 'string' ? password : '';
    if (!supplied) return { ok: false, hasOwnerAccount: true };
    return { ok: verifyEmployeePassword(supplied, owner.passwordHash), hasOwnerAccount: true };
}

function normalizeEmployeeCredentialData(data) {
    const normalized = Object.assign({}, data);
    if (data.owner_account && typeof data.owner_account === 'object' && !Array.isArray(data.owner_account)) {
        const record = buildOwnerAccountRecord(data.owner_account);
        if (record) normalized.owner_account = record;
        else delete normalized.owner_account;
    }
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
    const cleanUser = String(username || '').trim();
    const cleanPwd = typeof password === 'string' ? password : '';
    const owner = getOwnerAccount();
    const hasOwnerAccount = Boolean(owner && owner.passwordHash);
    if (hasOwnerAccount && cleanUser === owner.username) {
        if (cleanPwd && verifyEmployeePassword(cleanPwd, owner.passwordHash)) {
            return {
                success: true,
                hasOwnerAccount: true,
                employee: {
                    id: 'owner',
                    name: owner.fullName || 'المدير العام',
                    username: owner.username,
                    role: 'المدير العام',
                    avatar: 'avatar.svg',
                    isOwner: true,
                },
            };
        }
        return { success: false, hasOwnerAccount: true };
    }
    const snapshot = readFull();
    const employee = (snapshot.employees || []).find(e => e && e.username === cleanUser && e.status !== 'end');
    if (!employee) return { success: false, hasOwnerAccount };
    let ok = verifyEmployeePassword(cleanPwd, employee.passwordHash);
    if (!ok && typeof employee.password === 'string' && employee.password.length) {
        const supplied = Buffer.from(String(cleanPwd));
        const legacy = Buffer.from(employee.password);
        ok = supplied.length === legacy.length && crypto.timingSafeEqual(supplied, legacy);
        if (ok) {
            const updated = snapshot.employees.map(e => e && e.id === employee.id ? Object.assign({}, e, { passwordHash: hashEmployeePassword(employee.password), password: undefined }) : e);
            if (!writeFull({ employees: updated })) return { success: false, hasOwnerAccount, error: 'credential_migration_failed' };
        }
    }
    if (!ok) return { success: false, hasOwnerAccount };
    return { success: true, hasOwnerAccount, employee: { id: employee.id, name: employee.name, role: employee.role, avatar: employee.avatar || 'avatar.svg' } };
}

function getEmployeeJoinChallenge(username) {
    const cleanUser = String(username || '').trim();
    const owner = getOwnerAccount();
    if (owner && owner.username === cleanUser && isEmployeePasswordHash(owner.passwordHash)) {
        return { employeeId: 'owner', salt: owner.passwordHash.split('$')[2] };
    }
    migrateEmployeePasswords();
    const snapshot = readFull();
    const employee = (snapshot.employees || []).find(e => e && e.username === cleanUser && e.status !== 'end');
    if (!employee || !isEmployeePasswordHash(employee.passwordHash)) return null;
    return { employeeId: employee.id, salt: employee.passwordHash.split('$')[2] };
}

function verifyEmployeeJoinProof(username, nonce, deviceId, proofHex) {
    const cleanUser = String(username || '').trim();
    const owner = getOwnerAccount();
    if (owner && owner.username === cleanUser && isEmployeePasswordHash(owner.passwordHash)) {
        const parts = owner.passwordHash.split('$');
        const key = Buffer.from(parts[3], 'hex');
        const expected = crypto.createHmac('sha256', key).update(`${nonce}\n${deviceId}\n${cleanUser}`).digest();
        let supplied;
        try { supplied = Buffer.from(String(proofHex || ''), 'hex'); } catch (_) { supplied = Buffer.alloc(0); }
        const success = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
        return success ? { success: true, authKey: key, employee: { id: 'owner', name: owner.fullName || 'المدير العام', role: 'المدير العام', avatar: 'avatar.svg', isOwner: true } } : { success: false };
    }
    migrateEmployeePasswords();
    const snapshot = readFull();
    const employee = (snapshot.employees || []).find(e => e && e.username === cleanUser && e.status !== 'end');
    if (!employee || !isEmployeePasswordHash(employee.passwordHash)) return { success: false };
    const parts = employee.passwordHash.split('$');
    const key = Buffer.from(parts[3], 'hex');
    const expected = crypto.createHmac('sha256', key).update(`${nonce}\n${deviceId}\n${cleanUser}`).digest();
    let supplied;
    try { supplied = Buffer.from(String(proofHex || ''), 'hex'); } catch (_) { supplied = Buffer.alloc(0); }
    const success = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
    return success ? { success: true, authKey: key, employee: { id: employee.id, name: employee.name, role: employee.role, avatar: employee.avatar || 'avatar.svg' } } : { success: false };
}

function writeFull(data, options) {
    if (!data || typeof data !== 'object') return false;
    try {
        data = normalizeEmployeeCredentialData(data);
        const writeOp = db.transaction(function() {
            if (options && options.replaceAll === true) {
                for (const table of ['orders', 'products', 'categories', 'inventory', 'day_closures', 'day_closure_details', 'kitchen_tx']) {
                    db.prepare('DELETE FROM ' + table).run();
                }
                // Keep migration_done, promotions, and owner_account so factory/ops reset never locks out the owner login.
                db.prepare("DELETE FROM system_data WHERE key NOT IN ('migration_done', 'promotions', 'owner_account')").run();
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
        });

        writeOp();
        return true;
    } catch (e) {
        console.error('writeFull Error:', e.message);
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

function enqueueSyncOperation(operation, payload, operationId) {
    const id = operationId || crypto.randomUUID();
    const now = Date.now();
    db.prepare('INSERT INTO sync_outbox(operation_id,created_at,operation,payload,state,retry_count,last_attempt_at,next_retry_at,updated_at) VALUES(?,?,?,?,?,0,0,0,?)')
        .run(id, now, String(operation), JSON.stringify(payload), 'pending', now);
    return id;
}

function getPendingSyncOperations(limit) {
    const n = Math.max(1, Math.min(500, Number(limit) || 100));
    return db.prepare('SELECT operation_id,created_at,operation,payload,state,retry_count,last_error,last_attempt_at,next_retry_at,updated_at FROM sync_outbox WHERE state = ? ORDER BY created_at, rowid LIMIT ?').all('pending', n)
        .map((row) => {
            let parsed = null;
            try { parsed = JSON.parse(row.payload); } catch (_) { parsed = { __corruptPayload: true, raw: String(row.payload || '').slice(0, 200) }; }
            return { ...row, payload: parsed };
        });
}

function markSyncOperation(operationId, state, errorMessage) {
    if (state === 'pending') return false;
    const now = Date.now();
    if (errorMessage !== undefined) {
        return db.prepare('UPDATE sync_outbox SET state = ?, last_error = ?, updated_at = ? WHERE operation_id = ?')
            .run(String(state), errorMessage == null ? null : String(errorMessage).slice(0, 500), now, String(operationId)).changes > 0;
    }
    return db.prepare('UPDATE sync_outbox SET state = ?, updated_at = ? WHERE operation_id = ?')
        .run(String(state), now, String(operationId)).changes > 0;
}

function recordSyncAttemptFailure(operationId, errorMessage, nextRetryAt) {
    const now = Date.now();
    return db.prepare('UPDATE sync_outbox SET retry_count = retry_count + 1, last_error = ?, last_attempt_at = ?, next_retry_at = ?, updated_at = ? WHERE operation_id = ?')
        .run(String(errorMessage || '').slice(0, 500), now, Number(nextRetryAt) || 0, now, String(operationId)).changes > 0;
}

function replaceSyncOperationId(oldOperationId, newOperationId) {
    const now = Date.now();
    return db.prepare('UPDATE sync_outbox SET operation_id = ?, retry_count = 0, next_retry_at = 0, last_error = NULL, updated_at = ? WHERE operation_id = ?')
        .run(String(newOperationId), now, String(oldOperationId)).changes > 0;
}

function updateSyncOperationPayload(operationId, newOperation, newPayload) {
    const now = Date.now();
    return db.prepare('UPDATE sync_outbox SET operation = ?, payload = ?, retry_count = 0, next_retry_at = 0, last_error = NULL, updated_at = ? WHERE operation_id = ?')
        .run(String(newOperation), JSON.stringify(newPayload), now, String(operationId)).changes > 0;
}

function requeueFailedSyncOperations() {
    const now = Date.now();
    return db.prepare("UPDATE sync_outbox SET state = 'pending', retry_count = 0, next_retry_at = 0, updated_at = ? WHERE state IN ('failed', 'conflict')")
        .run(now).changes;
}

function clearUnsyncedOutbox(reason) {
    const now = Date.now();
    return db.prepare("UPDATE sync_outbox SET state = 'synced', last_error = ?, updated_at = ? WHERE state IN ('pending', 'failed', 'conflict')")
        .run(String(reason || 'cleared').slice(0, 200), now).changes;
}

function hasPendingOrderUpload(orderId, uuid) {
    const rows = db.prepare("SELECT payload FROM sync_outbox WHERE state = 'pending' AND operation = 'saveOrder'").all();
    const targetId = String(orderId || '');
    const targetUuid = String(uuid || '');
    for (const row of rows) {
        try {
            const p = JSON.parse(row.payload);
            const arg = Array.isArray(p && p.args) ? p.args[0] : p;
            if (!arg || typeof arg !== 'object') continue;
            if (targetUuid && arg.uuid && String(arg.uuid) === targetUuid) return true;
            if (targetId && arg.orderId && String(arg.orderId) === targetId) return true;
        } catch (_) {}
    }
    return false;
}

function getSyncConflictCount() {
    return db.prepare("SELECT count(*) AS n FROM sync_outbox WHERE state = 'conflict'").get().n;
}

function getSyncOutboxSummary() {
    const rows = db.prepare("SELECT state, count(*) AS n FROM sync_outbox GROUP BY state").all();
    const result = { pending: 0, conflict: 0, failed: 0, synced: 0, oldestPendingAt: 0, totalUnsynced: 0, recentErrors: [] };
    for (const row of rows) {
        if (Object.prototype.hasOwnProperty.call(result, row.state)) result[row.state] = Number(row.n) || 0;
    }
    result.totalUnsynced = result.pending + result.conflict + result.failed;
    try {
        const oldest = db.prepare("SELECT MIN(created_at) AS ts FROM sync_outbox WHERE state = 'pending'").get();
        result.oldestPendingAt = Number(oldest && oldest.ts) || 0;
        const errs = db.prepare("SELECT operation_id, operation, state, retry_count, last_error, last_attempt_at FROM sync_outbox WHERE state IN ('pending','failed','conflict') AND last_error IS NOT NULL AND last_error <> '' ORDER BY updated_at DESC LIMIT 5").all();
        result.recentErrors = errs;
    } catch (_) {}
    return result;
}

function hasSyncOutboxOperation(operationId) {
    const id = String(operationId || '').trim();
    if (!id) return false;
    return Boolean(db.prepare('SELECT 1 FROM sync_outbox WHERE operation_id = ?').get(id));
}

function hasLanOperation(operationId) {
    const id = String(operationId || '').trim();
    if (!id) return false;
    return Boolean(db.prepare('SELECT 1 FROM lan_op_log WHERE operation_id = ?').get(id));
}

function getLanOperationMeta(operationId) {
    const id = String(operationId || '').trim();
    if (!id) return null;
    try {
        const row = db.prepare('SELECT origin_device_id, origin_seq FROM lan_op_log WHERE operation_id = ?').get(id);
        if (!row || !row.origin_device_id) return null;
        return { deviceId: String(row.origin_device_id), seq: Number(row.origin_seq) || 0 };
    } catch (_) {
        return null;
    }
}

function getLanOpVector() {
    const vector = {};
    try {
        const floors = db.prepare('SELECT origin_device_id, max_origin_seq FROM lan_vector_floor').all();
        for (const r of floors) {
            if (r && r.origin_device_id) {
                vector[String(r.origin_device_id)] = Math.max(0, Number(r.max_origin_seq) || 0);
            }
        }
        const logs = db.prepare('SELECT origin_device_id, MAX(origin_seq) AS max_seq FROM lan_op_log GROUP BY origin_device_id').all();
        for (const r of logs) {
            if (r && r.origin_device_id) {
                const k = String(r.origin_device_id);
                vector[k] = Math.max(vector[k] || 0, Number(r.max_seq) || 0);
            }
        }
    } catch (_) {}
    return vector;
}

function seedLanOpVector(vector) {
    if (!vector || typeof vector !== 'object') return false;
    try {
        const stmt = db.prepare(`
            INSERT INTO lan_vector_floor(origin_device_id, max_origin_seq) VALUES(?, ?)
            ON CONFLICT(origin_device_id) DO UPDATE SET max_origin_seq = MAX(max_origin_seq, excluded.max_origin_seq)
        `);
        const tx = db.transaction(() => {
            for (const [origin, seqVal] of Object.entries(vector)) {
                const cleanOrigin = String(origin || '').trim().slice(0, 200);
                const cleanSeq = Math.max(0, Math.floor(Number(seqVal) || 0));
                if (cleanOrigin && cleanSeq > 0) stmt.run(cleanOrigin, cleanSeq);
            }
        });
        tx();
        return true;
    } catch (_) {
        return false;
    }
}

function recordLocalLanOperation(operationId, originDeviceId, operation, payload) {
    const opId = String(operationId || crypto.randomUUID()).trim();
    const origin = String(originDeviceId || 'local').trim().slice(0, 200);
    const now = Date.now();
    const logMax = db.prepare('SELECT MAX(origin_seq) AS m FROM lan_op_log WHERE origin_device_id = ?').get(origin);
    const floorRow = db.prepare('SELECT max_origin_seq AS m FROM lan_vector_floor WHERE origin_device_id = ?').get(origin);
    const nextOriginSeq = Math.max(Number(logMax && logMax.m) || 0, Number(floorRow && floorRow.m) || 0) + 1;
    db.prepare(`
        INSERT OR IGNORE INTO lan_op_log(operation_id, origin_device_id, origin_seq, created_at, operation, payload, applied_at)
        VALUES(?, ?, ?, ?, ?, ?, ?)
    `).run(opId, origin, nextOriginSeq, now, String(operation), JSON.stringify(payload), now);
    return {
        operation_id: opId,
        origin_device_id: origin,
        origin_seq: nextOriginSeq,
        created_at: now,
        operation: String(operation),
    };
}

function recordRemoteLanOperation(entry) {
    if (!entry || !entry.operation_id || !entry.origin_device_id || !entry.operation) return false;
    const now = Date.now();
    const originSeq = Math.max(1, Math.floor(Number(entry.origin_seq) || 1));
    const createdAt = Number(entry.created_at) || now;
    const payloadStr = typeof entry.payload === 'string' ? entry.payload : JSON.stringify(entry.payload || {});
    const info = db.prepare(`
        INSERT OR IGNORE INTO lan_op_log(operation_id, origin_device_id, origin_seq, created_at, operation, payload, applied_at)
        VALUES(?, ?, ?, ?, ?, ?, ?)
    `).run(
        String(entry.operation_id).trim(),
        String(entry.origin_device_id).trim().slice(0, 200),
        originSeq,
        createdAt,
        String(entry.operation),
        payloadStr,
        now
    );
    return info.changes > 0;
}

function getLanOperationsMissingForVector(peerVector, limit) {
    const pv = (peerVector && typeof peerVector === 'object') ? peerVector : {};
    const maxItems = Math.max(1, Math.min(500, Number(limit) || 150));
    const localVector = getLanOpVector();
    const missing = [];
    let hasMore = false;
    let gapDetected = false;

    for (const [origin, localMax] of Object.entries(localVector)) {
        const peerSeen = Math.max(0, Math.floor(Number(pv[origin]) || 0));
        if (localMax <= peerSeen) continue;
        const minRow = db.prepare('SELECT MIN(origin_seq) AS min_seq FROM lan_op_log WHERE origin_device_id = ?').get(origin);
        const minInLog = Number(minRow && minRow.min_seq) || 0;
        if (minInLog === 0 || minInLog > peerSeen + 1) {
            gapDetected = true;
        }
        const rows = db.prepare(`
            SELECT seq, operation_id, origin_device_id, origin_seq, created_at, operation, payload
            FROM lan_op_log
            WHERE origin_device_id = ? AND origin_seq > ?
            ORDER BY origin_seq ASC
            LIMIT ?
        `).all(origin, peerSeen, maxItems + 1);
        for (const r of rows) {
            let parsedPayload = {};
            try { parsedPayload = JSON.parse(r.payload); } catch (_) { parsedPayload = {}; }
            missing.push({
                seq: r.seq,
                operation_id: r.operation_id,
                origin_device_id: r.origin_device_id,
                origin_seq: r.origin_seq,
                created_at: r.created_at,
                operation: r.operation,
                payload: parsedPayload,
            });
        }
    }

    missing.sort((a, b) => (a.created_at - b.created_at) || (a.seq - b.seq));
    if (missing.length > maxItems) {
        hasMore = true;
        missing.length = maxItems;
    }
    return { operations: missing, hasMore, gapDetected, localVector };
}

function pruneLanOpLog(maxRows) {
    const keep = Math.max(500, Number(maxRows) || 10000);
    try {
        const total = Number(db.prepare('SELECT COUNT(*) AS c FROM lan_op_log').get().c) || 0;
        if (total <= keep) return 0;
        const cutRow = db.prepare('SELECT seq FROM lan_op_log ORDER BY seq DESC LIMIT 1 OFFSET ?').get(keep);
        if (!cutRow || !cutRow.seq) return 0;
        const cutSeq = Number(cutRow.seq);
        const tx = db.transaction(() => {
            // Preserve floor watermarks BEFORE deleting old log rows
            const floors = db.prepare('SELECT origin_device_id, MAX(origin_seq) AS m FROM lan_op_log WHERE seq <= ? GROUP BY origin_device_id').all(cutSeq);
            const upsertFloor = db.prepare(`
                INSERT INTO lan_vector_floor(origin_device_id, max_origin_seq) VALUES(?, ?)
                ON CONFLICT(origin_device_id) DO UPDATE SET max_origin_seq = MAX(max_origin_seq, excluded.max_origin_seq)
            `);
            for (const f of floors) {
                if (f && f.origin_device_id) upsertFloor.run(f.origin_device_id, Number(f.m) || 0);
            }
            return db.prepare('DELETE FROM lan_op_log WHERE seq <= ?').run(cutSeq).changes;
        });
        return tx();
    } catch (_) {
        return 0;
    }
}

function getLanOpStats() {
    try {
        const row = db.prepare('SELECT COUNT(*) AS c, COALESCE(MAX(seq), 0) AS max_seq FROM lan_op_log').get();
        return {
            totalOps: Number(row && row.c) || 0,
            maxSeq: Number(row && row.max_seq) || 0,
            vector: getLanOpVector(),
        };
    } catch (_) {
        return { totalOps: 0, maxSeq: 0, vector: {} };
    }
}

function getLanSharedSetting(key) {
    if (!db || !db.open || !key) return undefined;
    try {
        const row = db.prepare('SELECT value FROM lan_shared_settings WHERE key = ?').get(String(key));
        return row ? String(row.value) : undefined;
    } catch (_) {
        return undefined;
    }
}

function getAllLanSharedSettings() {
    if (!db || !db.open) return {};
    try {
        const rows = db.prepare('SELECT key, value FROM lan_shared_settings').all();
        const out = {};
        for (const r of rows) {
            if (r && r.key) out[String(r.key)] = String(r.value);
        }
        return out;
    } catch (_) {
        return {};
    }
}

function setLanSharedSetting(key, value) {
    if (!db || !db.open || !key) return false;
    const now = Date.now();
    db.prepare(`
        INSERT INTO lan_shared_settings(key, value, updated_at) VALUES(?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(String(key), String(value), now);
    return true;
}

function deleteLanSharedSetting(key) {
    if (!db || !db.open || !key) return false;
    db.prepare('DELETE FROM lan_shared_settings WHERE key = ?').run(String(key));
    return true;
}

function clearLanSharedSettings() {
    if (!db || !db.open) return false;
    db.prepare('DELETE FROM lan_shared_settings').run();
    return true;
}

function seedLanSharedSettings(entries, overwriteExisting = false) {
    if (!db || !db.open || !entries || typeof entries !== 'object') return 0;
    const now = Date.now();
    const stmt = overwriteExisting
        ? db.prepare(`INSERT INTO lan_shared_settings(key, value, updated_at) VALUES(?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
        : db.prepare('INSERT OR IGNORE INTO lan_shared_settings(key, value, updated_at) VALUES(?, ?, ?)');
    let changed = 0;
    const tx = db.transaction(() => {
        for (const [k, v] of Object.entries(entries)) {
            if (!k || v === undefined || v === null) continue;
            const info = stmt.run(String(k), String(v), now);
            if (info && info.changes > 0) changed++;
        }
    });
    tx();
    return changed;
}

module.exports = {
    initDb,
    closeDb,
    runInTransaction,
    checkpointDb,
    findOrderByUuid,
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
    getPromotions,
    savePromotion,
    deletePromotion,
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
    getOwnerAccount,
    buildOwnerAccountRecord,
    saveOwnerAccount,
    verifyOwnerPassword,
    authenticateEmployee,
    getEmployeeJoinChallenge,
    verifyEmployeeJoinProof,
    migrateEmployeePasswords,
    enqueueSyncOperation,
    getPendingSyncOperations,
    markSyncOperation,
    recordSyncAttemptFailure,
    replaceSyncOperationId,
    updateSyncOperationPayload,
    requeueFailedSyncOperations,
    clearUnsyncedOutbox,
    hasPendingOrderUpload,
    hasSyncOutboxOperation,
    getSyncConflictCount,
    getSyncOutboxSummary,
    hasLanOperation,
    getLanOperationMeta,
    getLanOpVector,
    seedLanOpVector,
    recordLocalLanOperation,
    recordRemoteLanOperation,
    getLanOperationsMissingForVector,
    pruneLanOpLog,
    getLanOpStats,
    getLanSharedSetting,
    getAllLanSharedSettings,
    setLanSharedSetting,
    deleteLanSharedSetting,
    clearLanSharedSettings,
    seedLanSharedSettings
};
