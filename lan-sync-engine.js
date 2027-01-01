'use strict';

const crypto = require('crypto');
const http = require('http');
const os = require('os');
const zlib = require('zlib');
const { execFile } = require('child_process');

const LAN_MULTICAST_ADDR = '239.255.41.234';
const MAX_LAN_SYNC_BODY_BYTES = 80 * 1024 * 1024;
const ALLOWED_LAN_OPERATIONS = new Set([
  'saveOrder',
  'updateOrder',
  'saveProduct',
  'saveCategory',
  'saveInventoryItem',
  'savePromotion',
  'deletePromotion',
  'appendDayClosure',
  'mergeSnapshot',
  'writeFull',
  'setting',
]);

const EXCLUDED_LAN_SETTING_KEYS = new Set([
  'currentUser', 'admin_username', 'admin_pwd', 'admin_fullname', 'setup_admin', 'setup_complete',
  'employees_data', '_cloud_sync_keys', 'pos_database',
  'pos_products', 'pos_categories', 'pos_orders',
  'erp_inventory_items', 'erp_inventory_tx', 'erp_purchases', 'erp_expenses', 'erp_suppliers',
  'hr_expenses', 'day_history', 'shift_history', 'day_closures_migrated_v1',
  'pos_suspended_orders', 'pos_order_edit_draft', 'pos_view_mode',
  'cashier_printer', 'printer_aliases', 'print_device_printers',
  'sys_theme', 'mc_sidebar_collapsed', 'mc_perf_override', 'mc_fast_nav',
  'dashboard_kpi_order', '_dashboard_kpi_snap', '_restore_pending',
  'hide_backup_migration_help', 'show_migration_prompt',
  'login_timestamp', 'mc_device_id', 'mc_trial_blob_mirror', 'mc_license_trial_blob',
  'mc_admin_key', 'mc_admin_server_url',
  'last_lan_sync_hub_ip', 'wa_connected', 'wa_mode', 'google_drive_linked', 'alerted_inv_items',
]);

const STRUCTURED_MERGE_SETTING_KEYS = new Set([
  'pos_tables_status',
  'pos_custom_tables',
  'restaurant_settings',
  'print_settings',
  'wa_settings',
  'kitchen_prefs',
  'system_roles',
]);

function isExcludedLanSettingKey(key) {
  const k = String(key || '').trim();
  return !k || k.length > 256 || EXCLUDED_LAN_SETTING_KEYS.has(k) || /password|secret|token|credential|license|admin_key/i.test(k);
}

function sanitizeLanSettingValue(key, value) {
  let text = String(value == null ? '' : value);
  if (key === 'system_roles' || key === 'employees') {
    try {
      const rows = JSON.parse(text);
      if (Array.isArray(rows)) {
        text = JSON.stringify(rows.map((row) => {
          if (!row || typeof row !== 'object') return row;
          const clean = { ...row };
          delete clean.password;
          delete clean.passwordHash;
          return clean;
        }));
      }
    } catch (_) { }
  }
  return text;
}

function shaHex(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function computeVectorDigest(vector) {
  const clean = {};
  if (vector && typeof vector === 'object') {
    for (const k of Object.keys(vector).sort()) {
      const n = Number(vector[k]) || 0;
      if (n > 0) clean[k] = n;
    }
  }
  return shaHex(stable(clean)).slice(0, 16);
}

function deriveLanEncryptionKey(lanKeyHex) {
  return crypto.createHash('sha256').update('mister-smart-lan-ops-v1:' + String(lanKeyHex || '').trim().toLowerCase()).digest();
}

function encryptLanEnvelope(lanKeyHex, obj) {
  const key = deriveLanEncryptionKey(lanKeyHex);
  const iv = crypto.randomBytes(12);
  const raw = Buffer.from(JSON.stringify(obj), 'utf8');
  const shouldCompress = raw.length > 4096;
  const bodyBuf = shouldCompress ? zlib.deflateRawSync(raw) : raw;
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(bodyBuf), cipher.final()]);
  return {
    v: 1,
    z: shouldCompress ? 1 : 0,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: ciphertext.toString('base64'),
  };
}

function decryptLanEnvelope(lanKeyHex, envelope) {
  if (!envelope || typeof envelope !== 'object' || envelope.v !== 1 || !envelope.iv || !envelope.tag || !envelope.data) {
    throw new Error('invalid_lan_envelope');
  }
  const key = deriveLanEncryptionKey(lanKeyHex);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(String(envelope.iv), 'base64'));
  decipher.setAuthTag(Buffer.from(String(envelope.tag), 'base64'));
  const plainBuf = Buffer.concat([
    decipher.update(Buffer.from(String(envelope.data), 'base64')),
    decipher.final(),
  ]);
  const jsonBuf = envelope.z === 1
    ? zlib.inflateRawSync(plainBuf, { maxOutputLength: 256 * 1024 * 1024 })
    : plainBuf;
  return JSON.parse(jsonBuf.toString('utf8'));
}

function recordId(row, pathText) {
  if (!row || typeof row !== 'object') return null;
  for (const key of [
    'id', 'orderId', 'transactionId', 'txId', 'invoiceId', 'invoiceNo', 'voucherNo',
    'purchaseId', 'returnId', 'expenseId', 'transferId', 'entryId', 'journalEntryId',
    'closureId', 'shiftId', 'paymentId', 'receiptId', 'adjustmentId', 'code',
  ]) {
    if (row[key] != null && String(row[key]).trim()) return String(row[key]).trim();
  }
  if (row.empId != null && row.date != null) {
    return `att:${String(row.empId).trim()}|${String(row.date).trim()}`;
  }
  if (pathText === 'kitchenStock' || (row.qty !== undefined && (row.sku || row.name) && row.minQty !== undefined)) {
    const k = String(row.sku || row.name || '').trim().toLowerCase();
    if (k) return `kstock:${k}`;
  }
  if (pathText === 'deliveryCompanies' && row.name) {
    return `deliv:${String(row.name).trim().toLowerCase()}`;
  }
  if (pathText === 'system_roles' && row.name) {
    return `role:${String(row.name).trim().toLowerCase()}`;
  }
  if (pathText === 'pos_custom_tables' && row.name) {
    return `tbl:${String(row.section || '').trim()}|${String(row.name).trim()}`;
  }
  return null;
}

function parseInvoiceNum(orderId) {
  const m = String(orderId || '').match(/^#INV-(\d+)$/);
  return m ? Number(m[1]) : 0;
}

function mergeThreeWay(base, local, remote, pathText) {
  if (stable(local) === stable(base)) return remote;
  if (stable(remote) === stable(base) || stable(local) === stable(remote)) return local;
  if (base === undefined && Array.isArray(local) && Array.isArray(remote)) base = [];
  if (
    base === undefined &&
    local && remote &&
    typeof local === 'object' && typeof remote === 'object' &&
    !Array.isArray(local) && !Array.isArray(remote)
  ) {
    base = {};
  }
  if (typeof base === 'number' && typeof local === 'number' && typeof remote === 'number' && /\.(qty|physicalQty|stock)$/.test(pathText)) {
    return remote + (local - base);
  }
  if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
    const bIds = base.map((x) => recordId(x, pathText));
    const lIds = local.map((x) => recordId(x, pathText));
    const rIds = remote.map((x) => recordId(x, pathText));
    if ([...bIds, ...lIds, ...rIds].every(Boolean)) {
      const bm = new Map(base.map((x) => [recordId(x, pathText), x]));
      const lm = new Map(local.map((x) => [recordId(x, pathText), x]));
      const rm = new Map(remote.map((x) => [recordId(x, pathText), x]));
      const result = [];
      const ids = new Set([...bm.keys(), ...lm.keys(), ...rm.keys()]);
      if (pathText === 'orders') {
        const seenUuids = new Set();
        const usedIds = new Set([...rm.keys(), ...bm.keys(), ...lm.keys()]);
        let maxNum = 0;
        for (const id of usedIds) maxNum = Math.max(maxNum, parseInvoiceNum(id));
        const remoteByUuid = new Map();
        for (const r of remote) if (r && r.uuid) remoteByUuid.set(String(r.uuid), r);
        for (const id of ids) {
          const b = bm.get(id), l = lm.get(id), r = rm.get(id);
          if (b === undefined) {
            if (l === undefined) {
              if (!r.uuid || !seenUuids.has(String(r.uuid))) { if (r.uuid) seenUuids.add(String(r.uuid)); result.push(r); }
              continue;
            }
            if (r === undefined) {
              if (l.uuid && remoteByUuid.has(String(l.uuid))) continue;
              if (!l.uuid || !seenUuids.has(String(l.uuid))) { if (l.uuid) seenUuids.add(String(l.uuid)); result.push(l); }
              continue;
            }
            if (stable(l) === stable(r) || (l.uuid && r.uuid && String(l.uuid) === String(r.uuid))) {
              if (!r.uuid || !seenUuids.has(String(r.uuid))) { if (r.uuid) seenUuids.add(String(r.uuid)); result.push(r); }
              continue;
            }
            // Two offline devices generated colliding #INV-XXXXX for different orders: preserve BOTH!
            if (!r.uuid || !seenUuids.has(String(r.uuid))) { if (r.uuid) seenUuids.add(String(r.uuid)); result.push(r); }
            if (!l.uuid || (!seenUuids.has(String(l.uuid)) && !remoteByUuid.has(String(l.uuid)))) {
              let nextNum = maxNum + 1;
              let cand = '#INV-' + String(nextNum).padStart(5, '0');
              while (usedIds.has(cand)) { nextNum++; cand = '#INV-' + String(nextNum).padStart(5, '0'); }
              maxNum = nextNum;
              usedIds.add(cand);
              const copy = { ...l, originalOrderId: l.originalOrderId || id, orderId: cand, icv: nextNum };
              const tag = `[رقم الفاتورة الأصلي ${id}]`;
              if (!String(copy.orderNotes || '').includes(tag)) copy.orderNotes = (String(copy.orderNotes || '') + ' ' + tag).trim();
              if (copy.uuid) seenUuids.add(String(copy.uuid));
              result.push(copy);
            }
            continue;
          }
          if (l === undefined || r === undefined) {
            if (l === undefined) continue;
            if (r === undefined && stable(l) === stable(b)) continue;
            if (!l.uuid || !seenUuids.has(String(l.uuid))) { if (l.uuid) seenUuids.add(String(l.uuid)); result.push(l); }
            continue;
          }
          const mergedOrder = mergeThreeWay(b, l, r, `${pathText}[${id}]`);
          if (!mergedOrder.uuid || !seenUuids.has(String(mergedOrder.uuid))) {
            if (mergedOrder.uuid) seenUuids.add(String(mergedOrder.uuid));
            result.push(mergedOrder);
          }
        }
        return result;
      }
      for (const id of ids) {
        const b = bm.get(id), l = lm.get(id), r = rm.get(id);
        if (b === undefined) {
          result.push(l === undefined ? r : (r === undefined || stable(l) === stable(r) ? l : mergeThreeWay({}, l, r, `${pathText}[${id}]`)));
          continue;
        }
        if (l === undefined || r === undefined) {
          if (l === undefined) continue;
          if (r === undefined && stable(l) === stable(b)) continue;
          result.push(l);
          continue;
        }
        result.push(mergeThreeWay(b, l, r, `${pathText}[${id}]`));
      }
      return result;
    }
    const mergedMap = new Map();
    for (const item of [...remote, ...local]) mergedMap.set(stable(item), item);
    return [...mergedMap.values()];
  }
  if (
    base && local && remote &&
    [base, local, remote].every((x) => typeof x === 'object' && !Array.isArray(x))
  ) {
    const out = {};
    const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
    for (const key of keys) {
      const merged = mergeThreeWay(base[key], local[key], remote[key], pathText ? `${pathText}.${key}` : key);
      if (merged !== undefined) out[key] = merged;
    }
    return out;
  }
  return local;
}

function preserveExistingCredentials(currentDb, nextDb) {
  const copy = JSON.parse(JSON.stringify(nextDb || {}));
  const currentOwner = currentDb && currentDb.owner_account && typeof currentDb.owner_account === 'object'
    ? currentDb.owner_account
    : null;
  if (currentOwner && currentOwner.passwordHash) {
    if (!copy.owner_account || typeof copy.owner_account !== 'object') {
      copy.owner_account = { ...currentOwner };
    } else if (!copy.owner_account.passwordHash && !copy.owner_account.password) {
      copy.owner_account = { ...copy.owner_account, passwordHash: currentOwner.passwordHash };
    }
  }
  const oldEmpHashes = new Map(
    (Array.isArray(currentDb && currentDb.employees) ? currentDb.employees : [])
      .filter((e) => e && e.id && e.passwordHash)
      .map((e) => [String(e.id), e.passwordHash])
  );
  if (Array.isArray(copy.employees)) {
    copy.employees = copy.employees.map((emp) => {
      if (!emp || typeof emp !== 'object') return emp;
      const clean = { ...emp };
      if (!clean.passwordHash && !clean.password && clean.id && oldEmpHashes.has(String(clean.id))) {
        clean.passwordHash = oldEmpHashes.get(String(clean.id));
      }
      return clean;
    });
  }
  return copy;
}

function applyLanSettingOperation(dbAPI, payload) {
  if (!payload || typeof payload !== 'object') return { success: true, ignored: true };
  const action = String(payload.action || '').trim();
  if (!['setItem', 'removeItem', 'clear'].includes(action)) {
    return { success: false, message: 'invalid_setting_action' };
  }
  if (action === 'clear') {
    if (typeof dbAPI.clearLanSharedSettings === 'function') dbAPI.clearLanSharedSettings();
    return { success: true, cleared: true };
  }
  const key = String(payload.key || '').trim();
  if (isExcludedLanSettingKey(key)) {
    return { success: true, ignored: true };
  }
  if (action === 'removeItem') {
    if (typeof dbAPI.deleteLanSharedSetting === 'function') dbAPI.deleteLanSharedSetting(key);
    return { success: true, changedSetting: { key, value: null } };
  }

  let nextVal = sanitizeLanSettingValue(key, payload.value);
  const currentVal = typeof dbAPI.getLanSharedSetting === 'function' ? dbAPI.getLanSharedSetting(key) : undefined;

  if (STRUCTURED_MERGE_SETTING_KEYS.has(key) && currentVal !== undefined) {
    try {
      const localObj = JSON.parse(nextVal);
      const remoteObj = JSON.parse(currentVal);
      let baseObj = undefined;
      if (payload.before !== undefined && payload.before !== null) {
        try { baseObj = JSON.parse(String(payload.before)); } catch (_) { baseObj = undefined; }
      }
      if (
        (Array.isArray(localObj) && Array.isArray(remoteObj)) ||
        (localObj && remoteObj && typeof localObj === 'object' && typeof remoteObj === 'object' && !Array.isArray(localObj) && !Array.isArray(remoteObj))
      ) {
        const merged = mergeThreeWay(baseObj, localObj, remoteObj, key);
        nextVal = sanitizeLanSettingValue(key, JSON.stringify(merged));
      }
    } catch (_) {
      // Fallback to incoming value if not valid JSON
    }
  }

  if (typeof dbAPI.setLanSharedSetting === 'function') {
    dbAPI.setLanSharedSetting(key, nextVal);
  }
  return { success: true, changedSetting: { key, value: nextVal } };
}

function applyRemoteLanOperation(dbAPI, op, options = {}) {
  if (!op || typeof op !== 'object') return { applied: false, error: 'invalid_operation' };
  const opId = String(op.operation_id || '').trim();
  const originDeviceId = String(op.origin_device_id || '').trim();
  const operation = String(op.operation || '').trim();
  if (!opId || !originDeviceId || !ALLOWED_LAN_OPERATIONS.has(operation)) {
    return { applied: false, error: 'operation_not_allowed' };
  }

  return dbAPI.runInTransaction(() => {
    if (dbAPI.hasLanOperation(opId)) {
      return { applied: false, duplicate: true };
    }

    const payload = op.payload && typeof op.payload === 'object' ? op.payload : {};
    const rawArgs = Array.isArray(payload.args) ? payload.args : [];
    const args = JSON.parse(JSON.stringify(rawArgs));
    const before = payload.before !== undefined ? JSON.parse(JSON.stringify(payload.before)) : undefined;

    let result = { success: true };
    let changedSetting = null;
    let clearedSettings = false;
    let dbDataChanged = operation !== 'setting';
    if (operation === 'setting') {
      result = applyLanSettingOperation(dbAPI, payload);
      if (result && result.changedSetting) changedSetting = result.changedSetting;
      if (result && result.cleared) clearedSettings = true;
    } else if (operation === 'saveOrder') {
      if (!args[0] || typeof args[0] !== 'object') throw new Error('invalid_order_arg');
      result = dbAPI.saveOrder(args[0]);
    } else if (operation === 'updateOrder') {
      if (!args[0] || typeof args[0] !== 'object') throw new Error('invalid_order_arg');
      const local = args[0];
      const remoteRows = dbAPI.getOrders(0);
      const remote = remoteRows.find((x) => {
        if (!x) return false;
        if (local.uuid && x.uuid && String(x.uuid) === String(local.uuid)) return true;
        return String(x.orderId) === String(local.orderId) && (!local.uuid || !x.uuid);
      });
      if (remote) {
        const merged = mergeThreeWay(before || {}, local, remote, `orders[${remote.orderId}]`);
        merged.orderId = remote.orderId;
        result = dbAPI.updateOrder(merged);
      } else {
        result = dbAPI.updateOrder(local);
      }
    } else if (operation === 'saveProduct') {
      result = dbAPI.saveProduct(args[0]);
    } else if (operation === 'saveCategory') {
      result = dbAPI.saveCategory(args[0]);
    } else if (operation === 'saveInventoryItem') {
      if (!args[0] || typeof args[0] !== 'object') throw new Error('invalid_inventory_arg');
      const local = args[0];
      const remoteRows = dbAPI.getInventory();
      const wh = local.warehouseId || 'main';
      const remote = remoteRows.find((x) =>
        (local.id && String(x.id) === String(local.id)) ||
        (local.sku && x.sku === local.sku && (x.warehouseId || 'main') === wh) ||
        (local.name && x.name === local.name && (x.warehouseId || 'main') === wh)
      );
      const target = remote
        ? mergeThreeWay(before || {}, local, remote, `inventory[${local.id || local.sku || local.name}]`)
        : local;
      result = dbAPI.saveInventoryItem(target);
    } else if (operation === 'savePromotion') {
      result = dbAPI.savePromotion(args[0]);
    } else if (operation === 'deletePromotion') {
      result = dbAPI.deletePromotion(args[0]);
    } else if (operation === 'appendDayClosure') {
      const summary = args[0] || {};
      const existing = summary.id ? dbAPI.getDayClosureDetail(summary.id) : null;
      if (existing) {
        result = { success: true, duplicate: true };
      } else {
        result = dbAPI.appendDayClosure(args[0], args[1]);
      }
    } else if (operation === 'mergeSnapshot') {
      let snapData = payload;
      if (snapData && typeof snapData.compressed === 'string') {
        snapData = JSON.parse(
          zlib.inflateRawSync(Buffer.from(snapData.compressed, 'base64'), { maxOutputLength: 256 * 1024 * 1024 }).toString('utf8')
        );
      }
      if (!snapData || !snapData.before || !snapData.after || typeof snapData.before !== 'object' || typeof snapData.after !== 'object') {
        throw new Error('invalid_merge_snapshot_payload');
      }
      const currentDb = dbAPI.readFull();
      const merged = preserveExistingCredentials(currentDb, mergeThreeWay(snapData.before, snapData.after, currentDb, ''));
      const ok = dbAPI.writeFull(merged);
      if (!ok) throw new Error('merge_snapshot_write_failed');
      result = { success: true };
    } else if (operation === 'writeFull') {
      const nextSlice = args[0];
      if (!nextSlice || typeof nextSlice !== 'object') throw new Error('invalid_write_full');
      const currentDb = dbAPI.readFull();
      const merged = preserveExistingCredentials(currentDb, mergeThreeWay({}, nextSlice, currentDb, ''));
      const ok = dbAPI.writeFull(merged);
      if (!ok) throw new Error('write_full_failed');
      result = { success: true };
    }

    if (result === false || (result && result.success === false)) {
      throw new Error((result && result.message) || 'lan_op_rejected');
    }

    dbAPI.recordRemoteLanOperation({
      operation_id: opId,
      origin_device_id: originDeviceId,
      origin_seq: Number(op.origin_seq) || 1,
      created_at: Number(op.created_at) || Date.now(),
      operation,
      payload,
    });

    // If Cloud sync is active on this node (e.g. Hub or Standby Leader), also queue this exact
    // operation_id + verbatim payload into sync_outbox so Cloud receives it even if the origin PC shuts down.
    // Cloud server deduplicates strictly by operation_id + requestHash -> ZERO duplicate invoices!
    if (options.queueForCloud && !dbAPI.hasSyncOutboxOperation(opId)) {
      if (operation === 'setting') {
        if (!result || !result.ignored) {
          const cloudSettingPayload = { action: payload.action };
          if (payload.key != null) cloudSettingPayload.key = String(payload.key);
          if (changedSetting && changedSetting.value !== null && changedSetting.value !== undefined) {
            cloudSettingPayload.value = String(changedSetting.value);
          } else if (payload.value != null) {
            cloudSettingPayload.value = sanitizeLanSettingValue(payload.key, payload.value);
          }
          dbAPI.enqueueSyncOperation('setting', cloudSettingPayload, opId);
        }
      } else {
        dbAPI.enqueueSyncOperation(operation, payload, opId);
      }
    }

    return { applied: true, result, dbDataChanged, changedSetting, clearedSettings };
  });
}

function mergeRemoteDatabaseSnapshot(dbAPI, remoteDb, remoteVector, remoteSharedSettings) {
  if (!remoteDb || typeof remoteDb !== 'object') return false;
  return dbAPI.runInTransaction(() => {
    const currentDb = dbAPI.readFull();
    const merged = preserveExistingCredentials(currentDb, mergeThreeWay({}, remoteDb, currentDb, ''));
    const ok = dbAPI.writeFull(merged);
    if (!ok) throw new Error('snapshot_merge_failed');
    if (remoteSharedSettings && typeof remoteSharedSettings === 'object' && typeof dbAPI.setLanSharedSetting === 'function') {
      for (const [k, v] of Object.entries(remoteSharedSettings)) {
        if (isExcludedLanSettingKey(k) || v == null) continue;
        applyLanSettingOperation(dbAPI, { action: 'setItem', key: k, value: String(v) });
      }
    }
    if (remoteVector && typeof remoteVector === 'object') {
      dbAPI.seedLanOpVector(remoteVector);
    }
    return true;
  });
}

function readJsonRequestBody(req, maxBytes = MAX_LAN_SYNC_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('payload_too_large');
        err.status = 413;
        req.destroy(err);
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch (_) {
        const err = new Error('invalid_json');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function computeLanGroupTag(hubDeviceId) {
  const clean = String(hubDeviceId || '').trim();
  if (!clean) return '';
  return shaHex('mister-smart-lan-group-v1:' + clean).slice(0, 16);
}

function ipv4ToInt(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || '').trim());
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2]), c = Number(m[3]), d = Number(m[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return null;
  return (((a << 24) | (b << 16) | (c << 8) | d) >>> 0);
}

function intToIpv4(num) {
  const n = (Number(num) >>> 0);
  return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

function isPrivateIpv4(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || '').trim());
  if (!m) return false;
  const a = Number(m[1]), b = Number(m[2]), c = Number(m[3]), d = Number(m[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return false;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function isVirtualInterfaceName(name) {
  return /(vethernet|hyper-v|vmware|virtualbox|vbox|wsl|docker|loopback|npcap|bluetooth|tailscale|zerotier|radmin|hamachi|cloudflare|warp|wireguard|openvpn|nord|proton|expressvpn|mullvad|anyconnect|fortinet|fortissl|globalprotect|softether|vpn|ppp|tun|tap|wg\d|utun)/i.test(String(name || ''));
}

function getLocalIpv4Interfaces(osModule = os) {
  const list = [];
  try {
    const raw = osModule.networkInterfaces();
    for (const [name, entries] of Object.entries(raw || {})) {
      for (const iface of (entries || [])) {
        if (!iface || iface.internal) continue;
        const fam = iface.family;
        if (fam !== 'IPv4' && fam !== 4) continue;
        const address = String(iface.address || '').trim();
        const netmask = String(iface.netmask || '').trim();
        if (!isPrivateIpv4(address)) continue;
        const ipInt = ipv4ToInt(address);
        const maskInt = ipv4ToInt(netmask);
        if (ipInt === null || maskInt === null) continue;
        // Skip /32 point-to-point VPN interfaces (e.g. Cloudflare WARP 172.16.0.2/32) which have zero LAN neighbors
        if (maskInt === 0xffffffff) continue;
        const networkInt = ((ipInt & maskInt) >>> 0);
        const broadcastInt = ((networkInt | (~maskInt >>> 0)) >>> 0);
        const parts = address.split('.').map(Number);
        list.push({
          name,
          address,
          netmask,
          cidr: iface.cidr || `${address}/${netmask}`,
          ipInt,
          maskInt,
          networkInt,
          broadcast: intToIpv4(broadcastInt),
          prefix24: `${parts[0]}.${parts[1]}.${parts[2]}`,
          lastOctet: parts[3],
          isVirtual: isVirtualInterfaceName(name),
        });
      }
    }
  } catch (_) { }
  list.sort((a, b) => (Number(a.isVirtual) - Number(b.isVirtual)) || a.address.localeCompare(b.address));
  return list;
}

function isIpInInterfaceSubnet(ip, iface) {
  if (!iface || typeof iface.maskInt !== 'number' || typeof iface.networkInt !== 'number') return false;
  const n = ipv4ToInt(ip);
  if (n === null) return false;
  return ((n & iface.maskInt) >>> 0) === iface.networkInt;
}

function isIpInAnyInterfaceSubnet(ip, ifaces) {
  if (!Array.isArray(ifaces) || ifaces.length === 0) return false;
  return ifaces.some((iface) => isIpInInterfaceSubnet(ip, iface));
}

function computeNetworkFingerprint(ifaces) {
  if (!Array.isArray(ifaces) || ifaces.length === 0) return 'none';
  return ifaces
    .map((i) => `${i.address}/${i.netmask}`)
    .sort()
    .join('|');
}

function parseArpTableOutput(stdout, ifaces) {
  const activeIfaces = Array.isArray(ifaces) ? ifaces : getLocalIpv4Interfaces();
  if (!stdout || activeIfaces.length === 0) return [];
  const ownIps = new Set(activeIfaces.map((i) => i.address));
  const broadcasts = new Set(activeIfaces.map((i) => i.broadcast));
  const entries = [];
  const seenIps = new Set();
  const macCounts = new Map();

  for (const rawLine of String(stdout).split(/\r?\n/)) {
    const ipMatch = rawLine.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/);
    if (!ipMatch) continue;
    const ip = ipMatch[0];
    if (seenIps.has(ip) || ownIps.has(ip) || broadcasts.has(ip)) continue;
    if (!isPrivateIpv4(ip)) continue;
    const last = Number(ip.split('.')[3]);
    if (last === 0 || last === 255) continue;
    if (!isIpInAnyInterfaceSubnet(ip, activeIfaces)) continue;

    const macMatch = rawLine.match(/\b(?:[0-9a-f]{1,2}[:-]){5}[0-9a-f]{1,2}\b/i);
    if (!macMatch) continue;
    const mac = macMatch[0]
      .toLowerCase()
      .split(/[:-]/)
      .map((part) => part.padStart(2, '0'))
      .join('-');
    if (mac === 'ff-ff-ff-ff-ff-ff' || mac === '00-00-00-00-00-00' || mac.startsWith('01-00-5e-')) {
      continue;
    }
    seenIps.add(ip);
    entries.push({ ip, mac });
    macCounts.set(mac, (macCounts.get(mac) || 0) + 1);
  }

  // Filter out Proxy-ARP router MACs (e.g. MikroTik replying with its own MAC for 200+ ghost IPs)
  return entries
    .filter((entry) => (macCounts.get(entry.mac) || 0) < 6)
    .map((entry) => entry.ip);
}

function readArpNeighbors(ifaces) {
  return new Promise((resolve) => {
    const activeIfaces = Array.isArray(ifaces) ? ifaces : getLocalIpv4Interfaces();
    if (activeIfaces.length === 0) return resolve([]);
    try {
      execFile('arp', ['-a'], { timeout: 1500, windowsHide: true, maxBuffer: 512 * 1024 }, (err, stdout) => {
        if (err || !stdout) return resolve([]);
        resolve(parseArpTableOutput(stdout, activeIfaces));
      });
    } catch (_) {
      resolve([]);
    }
  });
}

function buildRadarCandidates({
  ifaces = [],
  ownIps = new Set(),
  rememberedIps = [],
  manualIps = [],
  arpIps = [],
  skipIps = new Set(),
  maxCandidates = 320,
} = {}) {
  const out = [];
  const seen = new Set();
  const broadcasts = new Set(ifaces.map((i) => i.broadcast));
  const ownSet = ownIps instanceof Set ? ownIps : new Set(ownIps || []);
  const skipSet = skipIps instanceof Set ? skipIps : new Set(skipIps || []);
  for (const iface of ifaces) ownSet.add(iface.address);

  const pushIfValid = (rawIp, allowOutsideSubnet = false) => {
    if (out.length >= maxCandidates) return false;
    const ip = String(rawIp || '').replace(/^::ffff:/, '').trim();
    if (!ip || seen.has(ip) || ownSet.has(ip) || skipSet.has(ip) || broadcasts.has(ip)) return false;
    if (!isPrivateIpv4(ip)) return false;
    if (!allowOutsideSubnet && ifaces.length > 0 && !isIpInAnyInterfaceSubnet(ip, ifaces)) return false;
    seen.add(ip);
    out.push(ip);
    return true;
  };

  // Tier 1A: Explicitly configured manual VLAN IPs (allowed across private VLANs)
  for (const ip of (manualIps || [])) pushIfValid(ip, true);

  // Tier 1B: Remembered peer IPs ONLY if inside one of our current active subnets
  for (const ip of (rememberedIps || [])) pushIfValid(ip, false);

  // Choose physical interfaces first; fallback to all interfaces only if none are physical
  const physicalIfaces = ifaces.filter((i) => !i.isVirtual);
  const scanIfaces = physicalIfaces.length > 0 ? physicalIfaces : ifaces.slice(0, 2);

  // Tier 2 (HIGHEST PRIORITY LOCAL SWEEP): Spiral ±24 DHCP neighborhood around our own IP
  // Placed BEFORE bulk ARP lists so adjacent shop PCs (e.g. .133 next to .134) are ALWAYS probed in < 15ms!
  for (const iface of scanIfaces) {
    for (let d = 1; d <= 24; d++) {
      if (iface.lastOctet - d >= 1) pushIfValid(`${iface.prefix24}.${iface.lastOctet - d}`, false);
      if (iface.lastOctet + d <= 254) pushIfValid(`${iface.prefix24}.${iface.lastOctet + d}`, false);
    }
  }

  // Tier 2B: Genuine unique-MAC OS ARP table neighbors inside our current active subnets
  for (const ip of (arpIps || [])) pushIfValid(ip, false);

  // Tier 3A: If subnet is wider than /24 (e.g. /16) and we have remembered/ARP peers in another /24
  // of the same subnet, also check their immediate ±8 DHCP neighborhood
  for (const iface of scanIfaces) {
    if (iface.maskInt !== 0xffffff00) {
      const altPrefixes = new Set();
      for (const ip of [...(rememberedIps || []), ...(arpIps || [])]) {
        const clean = String(ip || '').trim();
        if (!isPrivateIpv4(clean) || !isIpInInterfaceSubnet(clean, iface)) continue;
        const p = clean.split('.');
        const pref = `${p[0]}.${p[1]}.${p[2]}`;
        if (pref !== iface.prefix24) altPrefixes.add(`${pref}|${Number(p[3])}`);
      }
      for (const entry of altPrefixes) {
        const [pref, octStr] = entry.split('|');
        const oct = Number(octStr) || 1;
        for (let d = 1; d <= 8; d++) {
          if (oct - d >= 1) pushIfValid(`${pref}.${oct - d}`, false);
          if (oct + d <= 254) pushIfValid(`${pref}.${oct + d}`, false);
        }
      }
    }
  }

  // Tier 3B: Remaining hosts in each active physical interface's /24 (bounded by maxCandidates)
  for (const iface of scanIfaces) {
    for (let host = 1; host <= 254; host++) {
      if (out.length >= maxCandidates) break;
      pushIfValid(`${iface.prefix24}.${host}`, false);
    }
  }

  return out;
}

function probeHostHttp(ip, port = 41235, timeoutMs = 1400) {
  return new Promise((resolve) => {
    let settled = false;
    let req = null;
    let hardTimer = null;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
      resolve(res);
    };
    const armDeadline = (ms) => {
      if (hardTimer) clearTimeout(hardTimer);
      hardTimer = setTimeout(() => {
        try { if (req) req.destroy(); } catch (_) {}
        finish({ ok: false, ip, error: 'timeout' });
      }, ms);
      if (hardTimer.unref) hardTimer.unref();
    };
    const connectDeadline = Math.max(300, Number(timeoutMs) || 1400);
    armDeadline(connectDeadline);
    try {
      req = http.request({
        hostname: ip,
        port: Number(port) || 41235,
        path: '/',
        method: 'GET',
        timeout: connectDeadline,
        agent: false,
      }, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return finish({ ok: false, ip, error: `http_${res.statusCode}` });
        }
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > 8192) {
            res.destroy();
            return finish({ ok: false, ip, error: 'probe_too_large' });
          }
          chunks.push(c);
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (parsed && typeof parsed === 'object' && parsed.ok === true) {
              return finish({ ok: true, ip, port: Number(port) || 41235, data: parsed });
            }
            finish({ ok: false, ip, error: 'invalid_probe_body' });
          } catch (_) {
            finish({ ok: false, ip, error: 'invalid_probe_json' });
          }
        });
        res.on('error', (err) => finish({ ok: false, ip, error: (err && err.code) || 'res_error' }));
      });
      req.on('socket', (sock) => {
        sock.once('connect', () => {
          if (!settled) {
            const respDeadline = Math.max(connectDeadline, 1800);
            armDeadline(respDeadline);
            try { sock.setTimeout(respDeadline); } catch (_) {}
          }
        });
      });
      req.on('timeout', () => {
        req.destroy();
        finish({ ok: false, ip, error: 'timeout' });
      });
      req.on('error', (err) => finish({ ok: false, ip, error: (err && (err.code || err.message)) || 'connect_error' }));
      req.end();
    } catch (e) {
      finish({ ok: false, ip, error: (e && e.message) || 'request_error' });
    }
  });
}

async function runBoundedPool(items, concurrency, workerFn, shouldAbort = () => false) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const limit = Math.max(1, Math.min(Number(concurrency) || 24, list.length));
  const results = [];
  let cursor = 0;
  const runWorker = async () => {
    while (cursor < list.length && !shouldAbort()) {
      const idx = cursor++;
      try {
        const res = await workerFn(list[idx], idx);
        results.push(res);
      } catch (_) { }
    }
  };
  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}

function createLanMeshCoordinator(deps) {
  const {
    dbAPI,
    getDeviceId,
    getHubDeviceId,
    isThisDeviceHub,
    getHostname = () => 'POS',
    getLanKey,
    getHttpPort = () => 41235,
    getInstanceId = () => '',
    allowPrivateSource = () => true,
    isCloudRelayEnabled = () => false,
    getWaReady = () => false,
    getWaLive = () => false,
    getRememberedIps = () => [],
    getManualPeerIps = () => [],
    getLocalInterfaces = () => getLocalIpv4Interfaces(),
    getArpNeighbors = (ifaces) => readArpNeighbors(ifaces),
    probeHost = (ip, port, timeoutMs) => probeHostHttp(ip, port, timeoutMs),
    sendUdp = () => { },
    buildLanAuthHeaders,
    verifyLanAuthHeaders,
    onDatabaseChanged = () => { },
    onSettingsChanged = () => { },
    onStateChanged = () => { },
    onHubIpDiscovered = () => { },
    onCloudRelayQueued = () => { },
    onNetworkChanged = () => { },
    options = {},
  } = deps;

  const beaconIntervalMs = Number(options.beaconIntervalMs) || 2500;
  const peerTimeoutMs = Number(options.peerTimeoutMs) || 20000;
  const antiEntropyIntervalMs = Number(options.antiEntropyIntervalMs) || 5000;
  const syncBatchLimit = Number(options.syncBatchLimit) || 150;
  const requestTimeoutMs = Number(options.requestTimeoutMs) || 12000;
  const radarCooldownMs = options.radarCooldownMs !== undefined ? Number(options.radarCooldownMs) : 15000;
  const radarProbeTimeoutMs = Number(options.radarProbeTimeoutMs) || 1200;
  const radarConcurrency = Number(options.radarConcurrency) || 20;
  const enableRadar = options.enableRadar !== false;

  const peers = new Map(); // deviceId -> { deviceId, ip, httpPort, isHub, hostname, lastSeen, lastUdpSeen, lastTcpSeen, vectorDigest, totalOps, lastKnownVector, lastSyncAt, waReady, waLive, consecutiveFailures }
  const peerSyncInFlight = new Set();
  const peerSyncPending = new Set();
  const rememberedPeerIps = new Set();
  const foreignHosts = new Map(); // ip -> expiresAt

  let running = false;
  let beaconTimer = null;
  let antiEntropyTimer = null;
  let localPushTimer = null;
  let radarInFlight = null;
  let pendingForceScan = false;
  let pendingForceScanReason = '';
  let scanGeneration = 0;
  let lastScanAt = 0;
  let lastScanProbed = 0;
  let lastScanFound = 0;
  let lastNetworkFingerprint = '';
  let role = 'solo'; // 'hub' | 'standby_leader' | 'follower' | 'solo'
  let leaderDeviceId = '';
  let leaderIp = '';
  let leaderHttpPort = 41235;
  let leaderHostname = '';
  let hubOnline = false;
  let lastSyncAt = 0;
  let lastError = '';
  let lastEmittedSig = '';

  function normalizeIp(ip) {
    const clean = String(ip || '').replace(/^::ffff:/, '').trim();
    return clean;
  }

  function hasValidLanKey() {
    const k = String(getLanKey() || '').trim();
    return /^[0-9a-f]{64}$/i.test(k);
  }

  function getActivePeerIps() {
    const out = new Set();
    for (const p of peers.values()) {
      if (p && p.ip) out.add(p.ip);
    }
    try {
      for (const ip of (getManualPeerIps() || [])) if (ip) out.add(normalizeIp(ip));
      for (const ip of (getRememberedIps() || [])) if (ip) out.add(normalizeIp(ip));
    } catch (_) { }
    return [...out].filter(Boolean);
  }

  function buildGossipPeerList(excludeDeviceId = '') {
    const now = Date.now();
    const maxGossipAge = Math.floor(peerTimeoutMs * 0.85);
    const out = [];
    for (const p of peers.values()) {
      if (!p || !p.deviceId || p.deviceId === excludeDeviceId || !p.ip) continue;
      const ageMs = Math.max(0, now - (p.lastSeen || 0));
      if (ageMs > maxGossipAge) continue;
      out.push({
        deviceId: p.deviceId,
        ip: p.ip,
        httpPort: Number(p.httpPort) || 41235,
        isHub: Boolean(p.isHub),
        hostname: String(p.hostname || p.ip).slice(0, 120),
        waReady: Boolean(p.waReady),
        waLive: Boolean(p.waLive),
        ageMs,
      });
    }
    return out.slice(0, 32);
  }

  function ingestGossipPeers(list, viaPeerId) {
    if (!Array.isArray(list) || list.length === 0) return false;
    const now = Date.now();
    const myId = String(getDeviceId() || '');
    const myHubId = String(getHubDeviceId() || '');
    let changed = false;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const pid = String(item.deviceId || '').trim();
      const pip = normalizeIp(item.ip);
      const pport = Number(item.httpPort) || 41235;
      if (!pid || pid === myId || pid === viaPeerId || !pip) continue;
      if (!allowPrivateSource(pip)) continue;
      const ageMs = Math.max(0, Math.min(peerTimeoutMs, Number(item.ageMs) || 0));
      const inferredSeen = now - ageMs;
      if (now - inferredSeen > peerTimeoutMs) continue;
      rememberedPeerIps.add(pip);
      const isItemHub = Boolean(item.isHub) || (Boolean(myHubId) && pid === myHubId);
      const prev = peers.get(pid);
      if (!prev) {
        peers.set(pid, {
          deviceId: pid,
          ip: pip,
          httpPort: pport,
          isHub: isItemHub,
          hostname: String(item.hostname || pip).slice(0, 120),
          lastSeen: inferredSeen,
          lastUdpSeen: 0,
          lastTcpSeen: 0,
          vectorDigest: '',
          totalOps: 0,
          lastKnownVector: null,
          lastSyncAt: 0,
          waReady: Boolean(item.waReady),
          waLive: Boolean(item.waLive),
          consecutiveFailures: 0,
          learnedViaGossip: true,
        });
        if (isItemHub) {
          try { onHubIpDiscovered(pip); } catch (_) { }
        }
        changed = true;
      } else if (inferredSeen > (prev.lastSeen || 0)) {
        prev.lastSeen = inferredSeen;
        if (pip && pip !== prev.ip) {
          prev.ip = pip;
          prev.httpPort = pport;
          changed = true;
        }
        if (item.hostname && (!prev.hostname || prev.hostname === prev.ip)) {
          prev.hostname = String(item.hostname).slice(0, 120);
        }
        if (prev.waReady !== Boolean(item.waReady) || prev.waLive !== Boolean(item.waLive)) {
          prev.waReady = Boolean(item.waReady);
          prev.waLive = Boolean(item.waLive);
          changed = true;
        }
      }
    }
    return changed;
  }

  function getStatusSnapshot() {
    const now = Date.now();
    const myId = String(getDeviceId() || '');
    const myHubId = String(getHubDeviceId() || '');
    const myIsHub = Boolean(isThisDeviceHub());
    const ready = hasValidLanKey() && Boolean(myHubId);
    const activePeers = [];
    let udpPeersCount = 0;
    let tcpOnlyPeersCount = 0;
    for (const p of peers.values()) {
      if (now - p.lastSeen <= peerTimeoutMs) {
        const hasRecentUdp = Boolean(p.lastUdpSeen && (now - p.lastUdpSeen <= peerTimeoutMs));
        const hasRecentTcp = Boolean(p.lastTcpSeen && (now - p.lastTcpSeen <= peerTimeoutMs));
        const transport = hasRecentUdp && hasRecentTcp
          ? 'udp+tcp'
          : (hasRecentUdp ? 'udp' : (hasRecentTcp ? 'tcp' : 'gossip'));
        if (hasRecentUdp) udpPeersCount++;
        else if (hasRecentTcp) tcpOnlyPeersCount++;
        activePeers.push({
          deviceId: p.deviceId,
          hostname: p.hostname || p.ip,
          ip: p.ip,
          httpPort: p.httpPort,
          isHub: Boolean(p.isHub),
          role: p.isHub ? 'hub' : (p.deviceId === leaderDeviceId ? 'standby_leader' : 'follower'),
          lastSeen: p.lastSeen,
          totalOps: Number(p.totalOps) || 0,
          waReady: Boolean(p.waReady),
          waLive: Boolean(p.waLive),
          transport,
        });
      }
    }
    const ifaces = (() => { try { return getLocalInterfaces() || []; } catch (_) { return []; } })();
    const physical = ifaces.filter((i) => !i.isVirtual);
    const primaryIfaces = physical.length > 0 ? physical : ifaces;
    const localIps = primaryIfaces.map((i) => i.address);
    const subnetInfo = primaryIfaces.map((i) => i.cidr || `${i.address}/${i.netmask}`).join(', ');
    const manualPeerIps = (() => { try { return Array.isArray(getManualPeerIps()) ? getManualPeerIps() : []; } catch (_) { return []; } })();
    let diagnosticHint = '';
    if (ready) {
      if (primaryIfaces.length === 0) {
        diagnosticHint = 'no_network_interface';
      } else if (activePeers.length > 0 && udpPeersCount === 0 && tcpOnlyPeersCount > 0) {
        diagnosticHint = 'tcp_radar_active';
      } else if (activePeers.length === 0 && lastScanAt > 0 && !radarInFlight) {
        diagnosticHint = 'no_peers_check_firewall_or_isolation';
      }
    }
    const stats = dbAPI.getLanOpStats ? dbAPI.getLanOpStats() : { totalOps: 0, maxSeq: 0, vector: {} };
    return {
      ready,
      encrypted: ready,
      deviceId: myId,
      hubDeviceId: myHubId,
      isHub: myIsHub,
      role,
      leaderDeviceId: leaderDeviceId || myId,
      leaderHostname: leaderHostname || getHostname(),
      leaderIp,
      hubOnline: myIsHub ? true : hubOnline,
      peerCount: activePeers.length,
      totalDevices: 1 + activePeers.length,
      peers: activePeers,
      waReadyPeers: activePeers.filter((p) => p.waReady),
      localOpCount: stats.totalOps,
      lastSyncAt,
      lastError,
      localIps,
      subnetInfo,
      udpPeersCount,
      tcpOnlyPeersCount,
      scanning: Boolean(radarInFlight),
      lastScanAt,
      lastScanProbed,
      manualPeerIps,
      diagnosticHint,
    };
  }

  function getWaReadyPeers() {
    const now = Date.now();
    const list = [];
    for (const p of peers.values()) {
      if (now - p.lastSeen <= peerTimeoutMs && p.waReady && p.ip) {
        list.push({
          deviceId: p.deviceId,
          hostname: p.hostname || p.ip,
          ip: p.ip,
          httpPort: p.httpPort || 41235,
          isHub: Boolean(p.isHub),
          waReady: Boolean(p.waReady),
          waLive: Boolean(p.waLive),
          lastSeen: p.lastSeen,
        });
      }
    }
    list.sort((a, b) => (Number(b.waLive) - Number(a.waLive)) || (Number(b.isHub) - Number(a.isHub)) || (b.lastSeen - a.lastSeen));
    return list;
  }

  function getAlivePeers() {
    const now = Date.now();
    const list = [];
    for (const p of peers.values()) {
      if (now - p.lastSeen <= peerTimeoutMs && p.ip) {
        list.push({
          deviceId: p.deviceId,
          hostname: p.hostname || p.ip,
          ip: p.ip,
          httpPort: p.httpPort || 41235,
          isHub: Boolean(p.isHub),
          waReady: Boolean(p.waReady),
          waLive: Boolean(p.waLive),
          lastSeen: p.lastSeen,
        });
      }
    }
    list.sort((a, b) => (Number(b.waLive) - Number(a.waLive)) || (Number(b.waReady) - Number(a.waReady)) || (Number(b.isHub) - Number(a.isHub)) || (b.lastSeen - a.lastSeen));
    return list;
  }

  function emitState(force = false) {
    const snap = getStatusSnapshot();
    const sig = JSON.stringify([
      snap.ready,
      snap.role,
      snap.leaderDeviceId,
      snap.hubOnline,
      snap.peerCount,
      snap.lastError,
      snap.scanning,
      snap.diagnosticHint,
      snap.subnetInfo,
      snap.peers.map((p) => `${p.deviceId}:${p.ip}:${p.role}:${p.transport}:${p.waReady ? 1 : 0}:${p.waLive ? 1 : 0}`).sort(),
    ]);
    if (!force && sig === lastEmittedSig) return;
    lastEmittedSig = sig;
    try { onStateChanged(snap); } catch (_) { }
  }

  function prunePeers() {
    const now = Date.now();
    let changed = false;
    for (const [id, p] of peers) {
      if (now - p.lastSeen > peerTimeoutMs) {
        peers.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  function recomputeLeader() {
    prunePeers();
    const prevRole = role;
    const prevLeader = leaderDeviceId;
    const prevHubOnline = hubOnline;
    const myId = String(getDeviceId() || '');
    const myIsHub = Boolean(isThisDeviceHub());

    if (myIsHub) {
      role = 'hub';
      leaderDeviceId = myId;
      leaderIp = '';
      leaderHttpPort = getHttpPort();
      leaderHostname = getHostname();
      hubOnline = true;
    } else {
      const aliveHub = [...peers.values()].find((p) => p.isHub);
      if (aliveHub) {
        role = 'follower';
        leaderDeviceId = aliveHub.deviceId;
        leaderIp = aliveHub.ip;
        leaderHttpPort = aliveHub.httpPort;
        leaderHostname = aliveHub.hostname || aliveHub.ip;
        hubOnline = true;
      } else {
        hubOnline = false;
        const candidates = [
          { deviceId: myId, ip: '', httpPort: getHttpPort(), hostname: getHostname(), isSelf: true },
          ...[...peers.values()].map((p) => ({
            deviceId: p.deviceId,
            ip: p.ip,
            httpPort: p.httpPort,
            hostname: p.hostname || p.ip,
            isSelf: false,
          })),
        ];
        if (candidates.length <= 1) {
          role = 'solo';
          leaderDeviceId = myId;
          leaderIp = '';
          leaderHttpPort = getHttpPort();
          leaderHostname = getHostname();
        } else {
          candidates.sort((a, b) => a.deviceId.localeCompare(b.deviceId));
          const winner = candidates[0];
          leaderDeviceId = winner.deviceId;
          leaderHostname = winner.hostname;
          leaderHttpPort = winner.httpPort;
          if (winner.isSelf) {
            role = 'standby_leader';
            leaderIp = '';
          } else {
            role = 'follower';
            leaderIp = winner.ip;
          }
        }
      }
    }

    const transitioned = prevRole !== role || prevLeader !== leaderDeviceId || prevHubOnline !== hubOnline;
    emitState(transitioned);
    if (transitioned) {
      // Immediately synchronize after leadership transitions (e.g. Standby elected or Hub returned!)
      setImmediate(() => { syncNow({ force: true }).catch(() => { }); });
    }
    return transitioned;
  }

  function broadcastBeacon() {
    if (!running || !hasValidLanKey()) return;
    const myHubId = String(getHubDeviceId() || '');
    const myId = String(getDeviceId() || '');
    if (!myHubId || !myId) return;
    const stats = dbAPI.getLanOpStats ? dbAPI.getLanOpStats() : { totalOps: 0, vector: {} };
    try {
      sendUdp({
        type: 'lan_mesh_beacon',
        instanceId: getInstanceId(),
        hubDeviceId: myHubId,
        deviceId: myId,
        hostname: getHostname(),
        isHub: Boolean(isThisDeviceHub()),
        httpPort: getHttpPort(),
        role,
        totalOps: stats.totalOps,
        vectorDigest: computeVectorDigest(stats.vector),
        waReady: Boolean(getWaReady()),
        waLive: Boolean(getWaLive()),
      }, getActivePeerIps());
    } catch (_) { }
  }

  function broadcastOpsHint() {
    if (!running || !hasValidLanKey()) return;
    const myHubId = String(getHubDeviceId() || '');
    const myId = String(getDeviceId() || '');
    if (!myHubId || !myId) return;
    const vector = dbAPI.getLanOpVector ? dbAPI.getLanOpVector() : {};
    try {
      sendUdp({
        type: 'lan_ops_hint',
        instanceId: getInstanceId(),
        hubDeviceId: myHubId,
        senderDeviceId: myId,
        httpPort: getHttpPort(),
        vectorDigest: computeVectorDigest(vector),
      }, getActivePeerIps());
    } catch (_) { }
  }

  function notifyPeersOfNewOps(excludeDeviceId = '') {
    if (!running || !hasValidLanKey()) return;
    broadcastOpsHint();
    // Pure-TCP instant fan-out push so MikroTik / UDP-blocked networks STILL sync in ~100ms!
    for (const peer of peers.values()) {
      if (!peer || !peer.deviceId || peer.deviceId === excludeDeviceId || !peer.ip) continue;
      if (Date.now() - (peer.lastSeen || 0) > peerTimeoutMs) continue;
      syncWithPeer(peer).catch(() => { });
    }
  }

  function postEncryptedJson(ip, port, routePath, payloadObj, customTimeoutMs) {
    const lanKey = String(getLanKey() || '').trim();
    if (!/^[0-9a-f]{64}$/i.test(lanKey)) {
      return Promise.reject(new Error('lan_key_unavailable'));
    }
    const envelope = encryptLanEnvelope(lanKey, payloadObj);
    const bodyText = JSON.stringify(envelope);
    const headers = {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(bodyText, 'utf8'),
      ...buildLanAuthHeaders(lanKey, String(getDeviceId() || ''), 'POST', routePath),
    };
    return new Promise((resolve, reject) => {
      const req = http.request({
        hostname: ip,
        port: Number(port) || 41235,
        path: routePath,
        method: 'POST',
        headers,
        timeout: Number(customTimeoutMs) || requestTimeoutMs,
        agent: false,
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let parsed = {};
          try { parsed = raw ? JSON.parse(raw) : {}; } catch (_) { }
          if (res.statusCode !== 200) {
            const err = new Error((parsed && parsed.error) || `http_${res.statusCode}`);
            err.statusCode = res.statusCode;
            return reject(err);
          }
          try {
            const plain = decryptLanEnvelope(lanKey, parsed);
            resolve(plain);
          } catch (decErr) {
            reject(decErr);
          }
        });
      });
      req.on('timeout', () => req.destroy(new Error('lan_sync_timeout')));
      req.on('error', (err) => reject(err));
      req.write(bodyText);
      req.end();
    });
  }

  function shouldRelayToCloud() {
    if (!isCloudRelayEnabled()) return false;
    return Boolean(isThisDeviceHub()) || role === 'standby_leader';
  }

  async function syncWithPeer(peer) {
    if (!peer || !peer.deviceId || !peer.ip || !hasValidLanKey()) return { synced: false };
    const peerId = peer.deviceId;
    if (peerSyncInFlight.has(peerId)) {
      peerSyncPending.add(peerId);
      return { deferred: true };
    }
    peerSyncInFlight.add(peerId);
    let totalApplied = 0;
    let totalDbChanged = 0;
    let totalPushed = 0;
    let relayedToCloud = false;
    let gossipChanged = false;
    const changedSettings = {};
    let settingsCleared = false;

    try {
      const myId = String(getDeviceId() || '');
      const relayCloud = shouldRelayToCloud();
      let round = 0;

      while (round < 12) {
        round++;
        const localVector = dbAPI.getLanOpVector();
        let opsToPush = [];
        let moreToPush = false;
        if (peer.lastKnownVector) {
          const diff = dbAPI.getLanOperationsMissingForVector(peer.lastKnownVector, syncBatchLimit);
          opsToPush = diff.operations;
          moreToPush = diff.hasMore;
        }

        const resp = await postEncryptedJson(peer.ip, peer.httpPort, '/lan/ops/sync', {
          senderDeviceId: myId,
          senderHostname: getHostname(),
          senderIsHub: Boolean(isThisDeviceHub()),
          senderHttpPort: getHttpPort(),
          senderWaReady: Boolean(getWaReady()),
          senderWaLive: Boolean(getWaLive()),
          vector: localVector,
          operations: opsToPush,
          wantOps: true,
          knownPeers: buildGossipPeerList(peerId),
        });

        const nowRound = Date.now();
        peer.lastSeen = nowRound;
        peer.lastTcpSeen = nowRound;
        peer.consecutiveFailures = 0;
        peer.learnedViaGossip = false;
        rememberedPeerIps.add(peer.ip);

        if (resp && typeof resp === 'object') {
          if (resp.responderHostname) peer.hostname = String(resp.responderHostname).slice(0, 120);
          if (resp.responderIsHub !== undefined) peer.isHub = Boolean(resp.responderIsHub);
          if (resp.responderHttpPort) peer.httpPort = Number(resp.responderHttpPort) || peer.httpPort;
          if (resp.responderWaReady !== undefined) peer.waReady = Boolean(resp.responderWaReady);
          if (resp.responderWaLive !== undefined) peer.waLive = Boolean(resp.responderWaLive);
          if (peer.isHub) {
            try { onHubIpDiscovered(peer.ip); } catch (_) { }
          }
          if (Array.isArray(resp.knownPeers) && ingestGossipPeers(resp.knownPeers, peerId)) {
            gossipChanged = true;
          }
        }

        totalPushed += opsToPush.length;
        if (resp && resp.vector && typeof resp.vector === 'object') {
          peer.lastKnownVector = resp.vector;
        }

        const incoming = Array.isArray(resp && resp.operations) ? resp.operations : [];
        for (const op of incoming) {
          try {
            const r = applyRemoteLanOperation(dbAPI, op, { queueForCloud: relayCloud });
            if (r && r.applied) {
              totalApplied++;
              if (r.dbDataChanged !== false) totalDbChanged++;
              if (r.clearedSettings) settingsCleared = true;
              if (r.changedSetting && r.changedSetting.key) {
                changedSettings[r.changedSetting.key] = r.changedSetting.value;
              }
              if (relayCloud) relayedToCloud = true;
            }
          } catch (opErr) {
            console.warn('[LAN Mesh] Failed to apply remote op:', op && op.operation_id, opErr.message);
          }
        }

        if (resp && resp.gapDetected) {
          try {
            const snapResp = await postEncryptedJson(peer.ip, peer.httpPort, '/lan/ops/merge-snapshot', {
              senderDeviceId: myId,
            });
            if (snapResp && snapResp.database) {
              mergeRemoteDatabaseSnapshot(dbAPI, snapResp.database, snapResp.vector, snapResp.sharedSettings);
              totalApplied++;
              totalDbChanged++;
              if (snapResp.sharedSettings && typeof snapResp.sharedSettings === 'object') {
                const mergedAll = typeof dbAPI.getAllLanSharedSettings === 'function' ? dbAPI.getAllLanSharedSettings() : snapResp.sharedSettings;
                Object.assign(changedSettings, mergedAll);
              }
              if (snapResp.vector) peer.lastKnownVector = snapResp.vector;
            }
          } catch (snapErr) {
            console.warn('[LAN Mesh] Snapshot fallback merge failed:', snapErr.message);
            break;
          }
          const stillNeedsPush = peer.lastKnownVector
            ? dbAPI.getLanOperationsMissingForVector(peer.lastKnownVector, 1).operations.length > 0
            : false;
          if (!stillNeedsPush) break;
          continue;
        }

        // Check whether we still have ops that peer is missing (e.g. after learning peer's vector on round 1)
        const remainingPush = peer.lastKnownVector
          ? dbAPI.getLanOperationsMissingForVector(peer.lastKnownVector, 1).operations.length > 0
          : false;
        const peerHasMore = Boolean(resp && resp.hasMore);
        if (!peerHasMore && !moreToPush && !remainingPush) {
          break;
        }
        // Safety break if a round made zero progress on both sides
        if (opsToPush.length === 0 && incoming.length === 0 && !remainingPush) {
          break;
        }
      }

      const nowDone = Date.now();
      peer.lastSeen = nowDone;
      peer.lastTcpSeen = nowDone;
      peer.lastSyncAt = nowDone;
      peer.vectorDigest = computeVectorDigest(peer.lastKnownVector || {});
      lastSyncAt = nowDone;
      lastError = '';

      if (totalApplied > 0) {
        if (totalDbChanged > 0) {
          try { onDatabaseChanged(); } catch (_) { }
        }
        if (settingsCleared || Object.keys(changedSettings).length > 0) {
          try { onSettingsChanged(changedSettings, { cleared: settingsCleared }); } catch (_) { }
        }
        if (role === 'hub' || role === 'standby_leader') {
          notifyPeersOfNewOps(peerId);
        }
        if (relayedToCloud) {
          try { onCloudRelayQueued(); } catch (_) { }
        }
      }

      if (gossipChanged) recomputeLeader();
      emitState(false);
      return { synced: true, applied: totalApplied, pushed: totalPushed };
    } catch (e) {
      lastError = (e && e.message) || 'lan_sync_failed';
      peer.consecutiveFailures = (peer.consecutiveFailures || 0) + 1;
      const errCode = (e && e.code) || '';
      const isHardRefuse = errCode === 'ECONNREFUSED' || errCode === 'EHOSTUNREACH' || errCode === 'ENETUNREACH';
      if (e && e.statusCode === 401) {
        foreignHosts.set(peer.ip, Date.now() + 90_000);
        if (!peer.lastSyncAt) peers.delete(peerId);
        recomputeLeader();
      } else if ((isHardRefuse && peer.consecutiveFailures >= 2) || peer.consecutiveFailures >= 3) {
        peers.delete(peerId);
        recomputeLeader();
        if (running && enableRadar && (peers.size === 0 || (!isThisDeviceHub() && !hubOnline))) {
          setImmediate(() => { triggerRadarScan('peer_lost').catch(() => { }); });
        }
      } else {
        emitState(false);
      }
      return { synced: false, error: lastError };
    } finally {
      peerSyncInFlight.delete(peerId);
      if (peerSyncPending.has(peerId)) {
        peerSyncPending.delete(peerId);
        const latestPeer = peers.get(peerId);
        if (latestPeer && running) {
          setTimeout(() => { syncWithPeer(latestPeer).catch(() => { }); }, 120).unref?.();
        }
      }
    }
  }

  async function probeAndConnectPeer(ip, port = getHttpPort(), opts = {}) {
    const cleanIp = normalizeIp(ip);
    const targetPort = Number(port) || getHttpPort() || 41235;
    if (!cleanIp || !hasValidLanKey()) return { ok: false, reason: 'invalid_state' };
    if (!allowPrivateSource(cleanIp)) return { ok: false, reason: 'not_private' };

    const myId = String(getDeviceId() || '');
    const myHubId = String(getHubDeviceId() || '');
    const myPort = Number(getHttpPort()) || 41235;
    if (!opts.allowLoopback) {
      const ownIfaces = (() => { try { return getLocalInterfaces() || []; } catch (_) { return []; } })();
      const ownSet = new Set(ownIfaces.map((i) => i.address));
      if (ownSet.has(cleanIp) && targetPort === myPort) {
        return { ok: false, reason: 'self' };
      }
    }

    if (!opts.force) {
      const blockedUntil = foreignHosts.get(cleanIp);
      if (blockedUntil && Date.now() < blockedUntil) {
        return { ok: false, reason: 'foreign_cached' };
      }
    }

    // Step 1: Fast lightweight GET / probe + Zero-Trust lanGroup filter
    const probe = await probeHost(cleanIp, targetPort, opts.timeoutMs || radarProbeTimeoutMs);
    if (!probe || !probe.ok || !probe.data) {
      return { ok: false, reason: (probe && probe.error) || 'unreachable' };
    }
    const info = probe.data;
    if (info.instanceId && getInstanceId() && String(info.instanceId) === String(getInstanceId())) {
      return { ok: false, reason: 'self' };
    }
    if (info.app && info.app !== 'mister-smart') {
      foreignHosts.set(cleanIp, Date.now() + 90_000);
      return { ok: false, reason: 'not_mister_smart' };
    }
    const myGroup = computeLanGroupTag(myHubId);
    if (info.lanGroup && myGroup && String(info.lanGroup) !== myGroup) {
      foreignHosts.set(cleanIp, Date.now() + 90_000);
      return { ok: false, reason: 'wrong_restaurant' };
    }

    // Step 2: Authenticated AES-256-GCM + HMAC-SHA256 handshake via /lan/ops/sync
    try {
      const localVector = dbAPI.getLanOpVector();
      const resp = await postEncryptedJson(cleanIp, targetPort, '/lan/ops/sync', {
        senderDeviceId: myId,
        senderHostname: getHostname(),
        senderIsHub: Boolean(isThisDeviceHub()),
        senderHttpPort: myPort,
        senderWaReady: Boolean(getWaReady()),
        senderWaLive: Boolean(getWaLive()),
        vector: localVector,
        operations: [],
        wantOps: true,
        knownPeers: buildGossipPeerList(''),
      }, opts.handshakeTimeoutMs || Math.min(requestTimeoutMs, 6000));

      const peerId = String((resp && resp.responderDeviceId) || '').trim();
      if (!peerId || peerId === myId) return { ok: false, reason: 'self' };

      const now = Date.now();
      const prev = peers.get(peerId) || {};
      const peerIsHub = resp.responderIsHub !== undefined
        ? Boolean(resp.responderIsHub)
        : (Boolean(info.isHub) || (Boolean(myHubId) && peerId === myHubId));

      const peer = {
        deviceId: peerId,
        ip: cleanIp,
        httpPort: Number(resp.responderHttpPort) || targetPort,
        isHub: peerIsHub,
        hostname: String(resp.responderHostname || info.hostname || prev.hostname || cleanIp).slice(0, 120),
        lastSeen: now,
        lastUdpSeen: prev.lastUdpSeen || 0,
        lastTcpSeen: now,
        vectorDigest: computeVectorDigest((resp && resp.vector) || {}),
        totalOps: prev.totalOps || 0,
        lastKnownVector: (resp && resp.vector && typeof resp.vector === 'object') ? resp.vector : (prev.lastKnownVector || null),
        lastSyncAt: now,
        waReady: resp.responderWaReady !== undefined ? Boolean(resp.responderWaReady) : Boolean(info.waReady),
        waLive: resp.responderWaLive !== undefined ? Boolean(resp.responderWaLive) : Boolean(info.waLive),
        consecutiveFailures: 0,
        learnedViaGossip: false,
      };
      peers.set(peerId, peer);
      rememberedPeerIps.add(cleanIp);
      foreignHosts.delete(cleanIp);
      if (peer.isHub) {
        try { onHubIpDiscovered(cleanIp); } catch (_) { }
      }

      // Apply any operations returned immediately in handshake round 1
      const incoming = Array.isArray(resp && resp.operations) ? resp.operations : [];
      const relayCloud = shouldRelayToCloud();
      let applied = 0;
      let dbChanged = 0;
      let relayed = false;
      const changedSettings = {};
      let settingsCleared = false;
      for (const op of incoming) {
        try {
          const r = applyRemoteLanOperation(dbAPI, op, { queueForCloud: relayCloud });
          if (r && r.applied) {
            applied++;
            if (r.dbDataChanged !== false) dbChanged++;
            if (r.clearedSettings) settingsCleared = true;
            if (r.changedSetting && r.changedSetting.key) {
              changedSettings[r.changedSetting.key] = r.changedSetting.value;
            }
            if (relayCloud) relayed = true;
          }
        } catch (opErr) {
          console.warn('[LAN Radar] Apply op error:', op && op.operation_id, opErr.message);
        }
      }

      if (Array.isArray(resp && resp.knownPeers)) {
        ingestGossipPeers(resp.knownPeers, peerId);
      }

      lastSyncAt = now;
      lastError = '';

      if (applied > 0) {
        if (dbChanged > 0) { try { onDatabaseChanged(); } catch (_) { } }
        if (settingsCleared || Object.keys(changedSettings).length > 0) {
          try { onSettingsChanged(changedSettings, { cleared: settingsCleared }); } catch (_) { }
        }
        if (role === 'hub' || role === 'standby_leader') {
          notifyPeersOfNewOps(peerId);
        }
        if (relayed) { try { onCloudRelayQueued(); } catch (_) { } }
      }

      const transitioned = recomputeLeader();
      emitState(true);

      // Push any local ops this peer is missing or pull remaining batches/snapshot
      const needsFollowUp = Boolean(resp && (resp.hasMore || resp.gapDetected)) ||
        (peer.lastKnownVector && dbAPI.getLanOperationsMissingForVector(peer.lastKnownVector, 1).operations.length > 0);
      if (!transitioned && needsFollowUp) {
        syncWithPeer(peer).catch(() => { });
      }

      return {
        ok: true,
        deviceId: peerId,
        hostname: peer.hostname,
        ip: cleanIp,
        httpPort: peer.httpPort,
        isHub: peer.isHub,
        applied,
      };
    } catch (e) {
      if (e && (e.statusCode === 401 || e.message === 'invalid_lan_envelope' || /auth/i.test(e.message || ''))) {
        foreignHosts.set(cleanIp, Date.now() + 90_000);
        return { ok: false, reason: 'wrong_restaurant' };
      }
      return { ok: false, reason: (e && e.message) || 'handshake_failed' };
    }
  }

  async function triggerRadarScan(reason = 'auto', opts = {}) {
    if (!hasValidLanKey()) return { scanned: false, reason: 'lan_key_unavailable', found: 0 };
    if (!enableRadar && !opts.force) return { scanned: false, reason: 'radar_disabled', found: 0 };
    if (radarInFlight) {
      if (opts && opts.force) {
        pendingForceScan = true;
        pendingForceScanReason = reason || 'forced_retry';
      }
      return radarInFlight;
    }
    const now = Date.now();
    if (!opts.force && lastScanAt > 0 && (now - lastScanAt) < radarCooldownMs) {
      return { scanned: false, reason: 'cooldown', found: 0 };
    }

    const gen = scanGeneration;
    radarInFlight = (async () => {
      emitState(true);
      try {
        const ifaces = (() => { try { return getLocalInterfaces() || []; } catch (_) { return []; } })();
        const ownIps = new Set(ifaces.map((i) => i.address));
        const manualIps = (() => { try { return Array.isArray(getManualPeerIps()) ? getManualPeerIps() : []; } catch (_) { return []; } })();
        const extRemembered = (() => { try { return Array.isArray(getRememberedIps()) ? getRememberedIps() : []; } catch (_) { return []; } })();
        const rememberedIps = [...new Set([...extRemembered, ...rememberedPeerIps])];
        const arpIps = await getArpNeighbors(ifaces).catch(() => []);

        // Skip IPs already verified directly over TCP very recently unless forced
        const skipIps = new Set();
        if (!opts.force) {
          const freshThreshold = Date.now() - Math.floor(peerTimeoutMs * 0.5);
          for (const p of peers.values()) {
            if (p && p.ip && p.lastTcpSeen && p.lastTcpSeen > freshThreshold) {
              skipIps.add(p.ip);
            }
          }
        }

        const candidates = buildRadarCandidates({
          ifaces,
          ownIps,
          rememberedIps,
          manualIps,
          arpIps,
          skipIps,
          maxCandidates: Number(options.radarMaxCandidates) || 320,
        });

        let foundCount = 0;
        let probedCount = 0;
        const targetPort = getHttpPort();

        await runBoundedPool(
          candidates,
          radarConcurrency,
          async (candidateIp) => {
            if (!running && !opts.force) return;
            if (gen !== scanGeneration) return;
            probedCount++;
            const res = await probeAndConnectPeer(candidateIp, targetPort, {
              force: Boolean(opts.force),
              timeoutMs: radarProbeTimeoutMs,
            });
            if (res && res.ok) foundCount++;
          },
          () => (!running && !opts.force) || gen !== scanGeneration
        );

        lastScanAt = Date.now();
        lastScanProbed = probedCount;
        lastScanFound = foundCount;
        return { scanned: true, reason, probed: probedCount, found: foundCount };
      } catch (e) {
        return { scanned: false, reason: (e && e.message) || 'scan_error', found: 0 };
      } finally {
        radarInFlight = null;
        emitState(true);
        if (pendingForceScan && running && hasValidLanKey()) {
          const nextReason = pendingForceScanReason || 'queued_force';
          pendingForceScan = false;
          pendingForceScanReason = '';
          setImmediate(() => { triggerRadarScan(nextReason, { force: true }).catch(() => {}); });
        }
      }
    })();
    return radarInFlight;
  }

  function checkNetworkChange() {
    let ifaces = [];
    try { ifaces = getLocalInterfaces() || []; } catch (_) { ifaces = []; }
    const fp = computeNetworkFingerprint(ifaces);
    if (!lastNetworkFingerprint) {
      lastNetworkFingerprint = fp;
      return false;
    }
    if (fp === lastNetworkFingerprint) return false;
    lastNetworkFingerprint = fp;

    try { onNetworkChanged(ifaces); } catch (_) { }
    foreignHosts.clear();

    const manualSet = new Set(
      (() => { try { return (getManualPeerIps() || []).map(normalizeIp); } catch (_) { return []; } })()
    );
    let purged = false;
    for (const [id, p] of peers) {
      if (!p || !p.ip) continue;
      if (manualSet.has(p.ip)) continue;
      if (ifaces.length === 0 || !isIpInAnyInterfaceSubnet(p.ip, ifaces)) {
        peers.delete(id);
        purged = true;
      }
    }
    if (purged) recomputeLeader();
    broadcastBeacon();
    if (running && enableRadar && hasValidLanKey() && ifaces.length > 0) {
      scanGeneration++;
      setImmediate(() => { triggerRadarScan('network_changed', { force: true }).catch(() => { }); });
    } else {
      emitState(true);
    }
    return true;
  }

  async function syncNow(opts = {}) {
    if (!hasValidLanKey()) return { synced: false, error: 'lan_key_unavailable' };
    recomputeLeader();
    const force = Boolean(opts && opts.force);
    const scanIfNeeded = Boolean(opts && opts.scanIfNeeded);
    if (scanIfNeeded && (force || peers.size === 0 || (!isThisDeviceHub() && !hubOnline))) {
      await triggerRadarScan('sync_now', { force: true }).catch(() => { });
      recomputeLeader();
    }
    const myDigest = computeVectorDigest(dbAPI.getLanOpVector());
    const now = Date.now();
    if (role === 'follower') {
      const leaderPeer = peers.get(leaderDeviceId);
      if (leaderPeer) return syncWithPeer(leaderPeer);
      return { synced: false, error: 'leader_not_found' };
    }
    // Hub or Standby Leader: sync with every alive peer whose digest differs, hasn't synced yet, or needs TCP keepalive
    const results = [];
    for (const peer of peers.values()) {
      const keepaliveDue = !peer.lastSyncAt || (now - peer.lastSyncAt >= antiEntropyIntervalMs);
      if (force || !peer.lastKnownVector || peer.vectorDigest !== myDigest || keepaliveDue) {
        results.push(await syncWithPeer(peer));
      }
    }
    return { synced: true, peerResults: results };
  }

  function onLocalOperationRecorded() {
    if (!running || !hasValidLanKey()) return;
    if (localPushTimer) clearTimeout(localPushTimer);
    localPushTimer = setTimeout(() => {
      localPushTimer = null;
      recomputeLeader();
      if (role === 'follower') {
        const leaderPeer = peers.get(leaderDeviceId);
        if (leaderPeer) syncWithPeer(leaderPeer).catch(() => { });
      } else if (role === 'hub' || role === 'standby_leader') {
        notifyPeersOfNewOps();
      }
    }, 60);
    if (localPushTimer.unref) localPushTimer.unref();
  }

  function handleUdpMessage(data, rinfo) {
    if (!running || !data || typeof data !== 'object' || !hasValidLanKey()) return false;
    const myHubId = String(getHubDeviceId() || '');
    const myId = String(getDeviceId() || '');
    if (!myHubId || !myId) return false;
    if (String(data.hubDeviceId || '') !== myHubId) return false;

    const ip = normalizeIp(rinfo && rinfo.address);
    if (!ip) return false;

    if (data.type === 'lan_mesh_beacon') {
      const peerId = String(data.deviceId || '').trim();
      if (!peerId || peerId === myId) return true;
      const now = Date.now();
      const existed = peers.has(peerId);
      const prev = peers.get(peerId) || {};
      const peer = {
        deviceId: peerId,
        ip,
        httpPort: Number(data.httpPort) || 41235,
        isHub: Boolean(data.isHub),
        hostname: String(data.hostname || ip).slice(0, 120),
        lastSeen: now,
        lastUdpSeen: now,
        lastTcpSeen: prev.lastTcpSeen || 0,
        vectorDigest: String(data.vectorDigest || ''),
        totalOps: Number(data.totalOps) || 0,
        lastKnownVector: prev.lastKnownVector || null,
        lastSyncAt: prev.lastSyncAt || 0,
        waReady: Boolean(data.waReady),
        waLive: Boolean(data.waLive),
        consecutiveFailures: 0,
        learnedViaGossip: false,
      };
      peers.set(peerId, peer);
      rememberedPeerIps.add(ip);
      if (peer.isHub) {
        try { onHubIpDiscovered(ip); } catch (_) { }
      }
      const transitioned = recomputeLeader();
      const myDigest = computeVectorDigest(dbAPI.getLanOpVector());
      const digestDiffers = Boolean(peer.vectorDigest && peer.vectorDigest !== myDigest);
      const shouldSyncPeer = (role === 'hub' || role === 'standby_leader' || peerId === leaderDeviceId);
      if (!transitioned && shouldSyncPeer && (!existed || (digestDiffers && (now - (peer.lastSyncAt || 0) > 1500)))) {
        syncWithPeer(peer).catch(() => { });
      }
      return true;
    }

    if (data.type === 'lan_ops_hint') {
      const senderId = String(data.senderDeviceId || '').trim();
      if (!senderId || senderId === myId) return true;
      const now = Date.now();
      let peer = peers.get(senderId);
      if (!peer) {
        peer = {
          deviceId: senderId,
          ip,
          httpPort: Number(data.httpPort) || 41235,
          isHub: senderId === myHubId,
          hostname: ip,
          lastSeen: now,
          lastUdpSeen: now,
          lastTcpSeen: 0,
          vectorDigest: String(data.vectorDigest || ''),
          totalOps: 0,
          lastKnownVector: null,
          lastSyncAt: 0,
          waReady: false,
          waLive: false,
          consecutiveFailures: 0,
          learnedViaGossip: false,
        };
        peers.set(senderId, peer);
        rememberedPeerIps.add(ip);
        recomputeLeader();
      } else {
        peer.ip = ip;
        peer.lastSeen = now;
        peer.lastUdpSeen = now;
        peer.consecutiveFailures = 0;
        if (data.httpPort) peer.httpPort = Number(data.httpPort);
        if (data.vectorDigest) peer.vectorDigest = String(data.vectorDigest);
      }
      const myDigest = computeVectorDigest(dbAPI.getLanOpVector());
      if (!data.vectorDigest || data.vectorDigest !== myDigest) {
        syncWithPeer(peer).catch(() => { });
      }
      return true;
    }

    return false;
  }

  function handleHttpRequest(req, res) {
    if (req.method === 'POST' && req.url === '/lan/ops/sync') {
      const sourceIp = normalizeIp(req.socket && req.socket.remoteAddress);
      if (!allowPrivateSource(sourceIp)) {
        res.writeHead(403); res.end(JSON.stringify({ ok: false, error: 'private_network_only' })); return true;
      }
      const auth = verifyLanAuthHeaders(req, '/lan/ops/sync');
      if (!auth.ok) {
        res.writeHead(401); res.end(JSON.stringify({ ok: false, error: auth.error || 'lan_auth_required' })); return true;
      }
      const lanKey = String(getLanKey() || '').trim();
      if (!/^[0-9a-f]{64}$/i.test(lanKey)) {
        res.writeHead(503); res.end(JSON.stringify({ ok: false, error: 'lan_key_unavailable' })); return true;
      }
      readJsonRequestBody(req).then((envelope) => {
        const plain = decryptLanEnvelope(lanKey, envelope);
        const senderId = String(plain.senderDeviceId || auth.deviceId || '').trim();
        const incomingOps = Array.isArray(plain.operations) ? plain.operations : [];
        const peerVector = (plain.vector && typeof plain.vector === 'object') ? plain.vector : {};
        const relayCloud = shouldRelayToCloud();
        let appliedCount = 0;
        let appliedDbCount = 0;
        let relayedToCloud = false;
        const changedSettings = {};
        let settingsCleared = false;

        for (const op of incomingOps) {
          try {
            const r = applyRemoteLanOperation(dbAPI, op, { queueForCloud: relayCloud });
            if (r && r.applied) {
              appliedCount++;
              if (r.dbDataChanged !== false) appliedDbCount++;
              if (r.clearedSettings) settingsCleared = true;
              if (r.changedSetting && r.changedSetting.key) {
                changedSettings[r.changedSetting.key] = r.changedSetting.value;
              }
              if (relayCloud) relayedToCloud = true;
            }
          } catch (opErr) {
            console.warn('[LAN Mesh] Server apply op error:', op && op.operation_id, opErr.message);
          }
        }

        const missing = plain.wantOps !== false
          ? dbAPI.getLanOperationsMissingForVector(peerVector, syncBatchLimit)
          : { operations: [], hasMore: false, gapDetected: false, localVector: dbAPI.getLanOpVector() };

        const now = Date.now();
        const myHubId = String(getHubDeviceId() || '');
        if (senderId && senderId !== String(getDeviceId() || '')) {
          const existing = peers.get(senderId) || {};
          const senderIsHub = plain.senderIsHub !== undefined
            ? Boolean(plain.senderIsHub)
            : (Boolean(myHubId) && senderId === myHubId);
          peers.set(senderId, {
            deviceId: senderId,
            ip: sourceIp,
            httpPort: Number(plain.senderHttpPort) || existing.httpPort || 41235,
            isHub: senderIsHub,
            hostname: String(plain.senderHostname || existing.hostname || sourceIp).slice(0, 120),
            lastSeen: now,
            lastUdpSeen: existing.lastUdpSeen || 0,
            lastTcpSeen: now,
            vectorDigest: computeVectorDigest(peerVector),
            totalOps: existing.totalOps || 0,
            lastKnownVector: peerVector,
            lastSyncAt: now,
            waReady: plain.senderWaReady !== undefined ? Boolean(plain.senderWaReady) : Boolean(existing.waReady),
            waLive: plain.senderWaLive !== undefined ? Boolean(plain.senderWaLive) : Boolean(existing.waLive),
            consecutiveFailures: 0,
            learnedViaGossip: false,
          });
          rememberedPeerIps.add(sourceIp);
          if (senderIsHub) {
            try { onHubIpDiscovered(sourceIp); } catch (_) { }
          }
        }

        if (Array.isArray(plain.knownPeers)) {
          ingestGossipPeers(plain.knownPeers, senderId);
        }

        lastSyncAt = now;
        lastError = '';

        const responsePlain = {
          ok: true,
          responderDeviceId: String(getDeviceId() || ''),
          responderHostname: getHostname(),
          responderIsHub: Boolean(isThisDeviceHub()),
          responderHttpPort: getHttpPort(),
          responderWaReady: Boolean(getWaReady()),
          responderWaLive: Boolean(getWaLive()),
          appliedCount,
          vector: missing.localVector,
          operations: missing.operations,
          hasMore: missing.hasMore,
          gapDetected: missing.gapDetected,
          knownPeers: buildGossipPeerList(senderId),
        };
        const outEnvelope = JSON.stringify(encryptLanEnvelope(lanKey, responsePlain));
        res.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json' });
        res.end(outEnvelope);

        if (appliedCount > 0) {
          if (appliedDbCount > 0) {
            try { onDatabaseChanged(); } catch (_) { }
          }
          if (settingsCleared || Object.keys(changedSettings).length > 0) {
            try { onSettingsChanged(changedSettings, { cleared: settingsCleared }); } catch (_) { }
          }
          if (role === 'hub' || role === 'standby_leader') {
            notifyPeersOfNewOps(senderId);
          }
          if (relayedToCloud) {
            try { onCloudRelayQueued(); } catch (_) { }
          }
        }
        recomputeLeader();
      }).catch((e) => {
        if (!res.headersSent) {
          res.writeHead(e.status || 400);
          res.end(JSON.stringify({ ok: false, error: (e && e.message) || 'lan_sync_bad_request' }));
        }
      });
      return true;
    }

    if (req.method === 'POST' && req.url === '/lan/ops/merge-snapshot') {
      const sourceIp = normalizeIp(req.socket && req.socket.remoteAddress);
      if (!allowPrivateSource(sourceIp)) {
        res.writeHead(403); res.end(JSON.stringify({ ok: false, error: 'private_network_only' })); return true;
      }
      const auth = verifyLanAuthHeaders(req, '/lan/ops/merge-snapshot');
      if (!auth.ok) {
        res.writeHead(401); res.end(JSON.stringify({ ok: false, error: auth.error || 'lan_auth_required' })); return true;
      }
      const lanKey = String(getLanKey() || '').trim();
      if (!/^[0-9a-f]{64}$/i.test(lanKey)) {
        res.writeHead(503); res.end(JSON.stringify({ ok: false, error: 'lan_key_unavailable' })); return true;
      }
      readJsonRequestBody(req, 1024 * 1024).then((envelope) => {
        decryptLanEnvelope(lanKey, envelope);
        const snapshot = {
          ok: true,
          database: dbAPI.readFull(),
          sharedSettings: typeof dbAPI.getAllLanSharedSettings === 'function' ? dbAPI.getAllLanSharedSettings() : {},
          vector: dbAPI.getLanOpVector(),
        };
        const outEnvelope = JSON.stringify(encryptLanEnvelope(lanKey, snapshot));
        res.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json' });
        res.end(outEnvelope);
      }).catch((e) => {
        if (!res.headersSent) {
          res.writeHead(e.status || 400);
          res.end(JSON.stringify({ ok: false, error: (e && e.message) || 'merge_snapshot_failed' }));
        }
      });
      return true;
    }

    return false;
  }

  function start() {
    if (running) return;
    running = true;
    try { lastNetworkFingerprint = computeNetworkFingerprint(getLocalInterfaces() || []); } catch (_) { }
    recomputeLeader();
    broadcastBeacon();
    // Quick initial Active TCP Radar shortly after startup (after UDP has ~600ms head start)
    if (enableRadar && hasValidLanKey()) {
      const initScan = setTimeout(() => {
        if (!running) return;
        if (peers.size === 0 || (!isThisDeviceHub() && !hubOnline)) {
          triggerRadarScan('startup', { force: true }).catch(() => { });
        }
      }, 650);
      if (initScan.unref) initScan.unref();
    }

    beaconTimer = setInterval(() => {
      if (!running) return;
      checkNetworkChange();
      recomputeLeader();
      broadcastBeacon();
    }, beaconIntervalMs);
    if (beaconTimer.unref) beaconTimer.unref();

    antiEntropyTimer = setInterval(() => {
      if (!running || !hasValidLanKey()) return;
      recomputeLeader();
      if (peers.size > 0) {
        syncNow().catch(() => { });
      }
      if (enableRadar && (peers.size === 0 || (!isThisDeviceHub() && !hubOnline))) {
        triggerRadarScan('periodic').catch(() => { });
      }
      try { if (dbAPI.pruneLanOpLog) dbAPI.pruneLanOpLog(10000); } catch (_) { }
    }, antiEntropyIntervalMs);
    if (antiEntropyTimer.unref) antiEntropyTimer.unref();
  }

  function stop() {
    running = false;
    pendingForceScan = false;
    pendingForceScanReason = '';
    scanGeneration++;
    if (beaconTimer) { clearInterval(beaconTimer); beaconTimer = null; }
    if (antiEntropyTimer) { clearInterval(antiEntropyTimer); antiEntropyTimer = null; }
    if (localPushTimer) { clearTimeout(localPushTimer); localPushTimer = null; }
  }

  return {
    start,
    stop,
    syncNow,
    syncWithPeer,
    probeAndConnectPeer,
    triggerRadarScan,
    checkNetworkChange,
    onLocalOperationRecorded,
    handleUdpMessage,
    handleHttpRequest,
    recomputeLeader,
    getStatusSnapshot,
    getWaReadyPeers,
    getAlivePeers,
    broadcastBeacon,
    hasValidLanKey,
  };
}

module.exports = {
  LAN_MULTICAST_ADDR,
  EXCLUDED_LAN_SETTING_KEYS,
  isExcludedLanSettingKey,
  sanitizeLanSettingValue,
  applyLanSettingOperation,
  encryptLanEnvelope,
  decryptLanEnvelope,
  computeVectorDigest,
  computeLanGroupTag,
  ipv4ToInt,
  intToIpv4,
  isPrivateIpv4,
  isVirtualInterfaceName,
  getLocalIpv4Interfaces,
  isIpInInterfaceSubnet,
  isIpInAnyInterfaceSubnet,
  computeNetworkFingerprint,
  parseArpTableOutput,
  readArpNeighbors,
  buildRadarCandidates,
  probeHostHttp,
  runBoundedPool,
  recordId,
  mergeThreeWay,
  applyRemoteLanOperation,
  mergeRemoteDatabaseSnapshot,
  createLanMeshCoordinator,
};
