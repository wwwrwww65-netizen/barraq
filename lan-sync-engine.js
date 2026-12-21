'use strict';

const crypto = require('crypto');
const http = require('http');
const zlib = require('zlib');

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
  'cashier_printer', 'printer_aliases',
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
    } catch (_) {}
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
    sendUdp = () => {},
    buildLanAuthHeaders,
    verifyLanAuthHeaders,
    onDatabaseChanged = () => {},
    onSettingsChanged = () => {},
    onStateChanged = () => {},
    onHubIpDiscovered = () => {},
    onCloudRelayQueued = () => {},
    options = {},
  } = deps;

  const beaconIntervalMs = Number(options.beaconIntervalMs) || 2500;
  const peerTimeoutMs = Number(options.peerTimeoutMs) || 9500;
  const antiEntropyIntervalMs = Number(options.antiEntropyIntervalMs) || 10000;
  const syncBatchLimit = Number(options.syncBatchLimit) || 150;
  const requestTimeoutMs = Number(options.requestTimeoutMs) || 12000;

  const peers = new Map(); // deviceId -> { deviceId, ip, httpPort, isHub, hostname, lastSeen, vectorDigest, totalOps, lastKnownVector, lastSyncAt }
  const peerSyncInFlight = new Set();
  const peerSyncPending = new Set();

  let running = false;
  let beaconTimer = null;
  let antiEntropyTimer = null;
  let localPushTimer = null;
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

  function getStatusSnapshot() {
    const now = Date.now();
    const myId = String(getDeviceId() || '');
    const myHubId = String(getHubDeviceId() || '');
    const myIsHub = Boolean(isThisDeviceHub());
    const ready = hasValidLanKey() && Boolean(myHubId);
    const activePeers = [];
    for (const p of peers.values()) {
      if (now - p.lastSeen <= peerTimeoutMs) {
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
        });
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
      snap.peers.map((p) => `${p.deviceId}:${p.ip}:${p.role}:${p.waReady?1:0}:${p.waLive?1:0}`).sort(),
    ]);
    if (!force && sig === lastEmittedSig) return;
    lastEmittedSig = sig;
    try { onStateChanged(snap); } catch (_) {}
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
      setImmediate(() => { syncNow().catch(() => {}); });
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
      });
    } catch (_) {}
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
      });
    } catch (_) {}
  }

  function postEncryptedJson(ip, port, routePath, payloadObj) {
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
        timeout: requestTimeoutMs,
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let parsed = {};
          try { parsed = raw ? JSON.parse(raw) : {}; } catch (_) {}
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
          senderHttpPort: getHttpPort(),
          vector: localVector,
          operations: opsToPush,
          wantOps: true,
        });

        totalPushed += opsToPush.length;
        if (resp && resp.vector && typeof resp.vector === 'object') {
          peer.lastKnownVector = resp.vector;
        }

        const incoming = Array.isArray(resp && resp.operations) ? resp.operations : [];
        let roundApplied = 0;
        for (const op of incoming) {
          try {
            const r = applyRemoteLanOperation(dbAPI, op, { queueForCloud: relayCloud });
            if (r && r.applied) {
              roundApplied++;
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

      peer.lastSyncAt = Date.now();
      peer.vectorDigest = computeVectorDigest(peer.lastKnownVector || {});
      lastSyncAt = Date.now();
      lastError = '';

      if (totalApplied > 0) {
        if (totalDbChanged > 0) {
          try { onDatabaseChanged(); } catch (_) {}
        }
        if (settingsCleared || Object.keys(changedSettings).length > 0) {
          try { onSettingsChanged(changedSettings, { cleared: settingsCleared }); } catch (_) {}
        }
        if (role === 'hub' || role === 'standby_leader') {
          broadcastOpsHint();
        }
        if (relayedToCloud) {
          try { onCloudRelayQueued(); } catch (_) {}
        }
      }

      emitState(false);
      return { synced: true, applied: totalApplied, pushed: totalPushed };
    } catch (e) {
      lastError = (e && e.message) || 'lan_sync_failed';
      emitState(false);
      return { synced: false, error: lastError };
    } finally {
      peerSyncInFlight.delete(peerId);
      if (peerSyncPending.has(peerId)) {
        peerSyncPending.delete(peerId);
        const latestPeer = peers.get(peerId);
        if (latestPeer && running) {
          setTimeout(() => { syncWithPeer(latestPeer).catch(() => {}); }, 120).unref?.();
        }
      }
    }
  }

  async function syncNow() {
    if (!hasValidLanKey()) return { synced: false, error: 'lan_key_unavailable' };
    recomputeLeader();
    const myDigest = computeVectorDigest(dbAPI.getLanOpVector());
    if (role === 'follower') {
      const leaderPeer = peers.get(leaderDeviceId);
      if (leaderPeer) return syncWithPeer(leaderPeer);
      return { synced: false, error: 'leader_not_found' };
    }
    // Hub or Standby Leader: sync with every alive peer whose digest differs or hasn't synced yet
    const results = [];
    for (const peer of peers.values()) {
      if (!peer.lastKnownVector || peer.vectorDigest !== myDigest || !peer.lastSyncAt) {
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
        if (leaderPeer) syncWithPeer(leaderPeer).catch(() => {});
      } else if (role === 'hub' || role === 'standby_leader') {
        broadcastOpsHint();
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
      const existed = peers.has(peerId);
      const prev = peers.get(peerId) || {};
      const peer = {
        deviceId: peerId,
        ip,
        httpPort: Number(data.httpPort) || 41235,
        isHub: Boolean(data.isHub),
        hostname: String(data.hostname || ip).slice(0, 120),
        lastSeen: Date.now(),
        vectorDigest: String(data.vectorDigest || ''),
        totalOps: Number(data.totalOps) || 0,
        lastKnownVector: prev.lastKnownVector || null,
        lastSyncAt: prev.lastSyncAt || 0,
        waReady: Boolean(data.waReady),
        waLive: Boolean(data.waLive),
      };
      peers.set(peerId, peer);
      if (peer.isHub) {
        try { onHubIpDiscovered(ip); } catch (_) {}
      }
      const transitioned = recomputeLeader();
      const myDigest = computeVectorDigest(dbAPI.getLanOpVector());
      const digestDiffers = Boolean(peer.vectorDigest && peer.vectorDigest !== myDigest);
      const shouldSyncPeer = (role === 'hub' || role === 'standby_leader' || peerId === leaderDeviceId);
      if (!transitioned && shouldSyncPeer && (!existed || (digestDiffers && (Date.now() - (peer.lastSyncAt || 0) > 1500)))) {
        syncWithPeer(peer).catch(() => {});
      }
      return true;
    }

    if (data.type === 'lan_ops_hint') {
      const senderId = String(data.senderDeviceId || '').trim();
      if (!senderId || senderId === myId) return true;
      let peer = peers.get(senderId);
      if (!peer) {
        peer = {
          deviceId: senderId,
          ip,
          httpPort: Number(data.httpPort) || 41235,
          isHub: senderId === myHubId,
          hostname: ip,
          lastSeen: Date.now(),
          vectorDigest: String(data.vectorDigest || ''),
          totalOps: 0,
          lastKnownVector: null,
          lastSyncAt: 0,
        };
        peers.set(senderId, peer);
        recomputeLeader();
      } else {
        peer.ip = ip;
        peer.lastSeen = Date.now();
        if (data.httpPort) peer.httpPort = Number(data.httpPort);
        if (data.vectorDigest) peer.vectorDigest = String(data.vectorDigest);
      }
      const myDigest = computeVectorDigest(dbAPI.getLanOpVector());
      if (!data.vectorDigest || data.vectorDigest !== myDigest) {
        syncWithPeer(peer).catch(() => {});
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

        if (senderId && senderId !== String(getDeviceId() || '')) {
          const existing = peers.get(senderId) || {};
          peers.set(senderId, {
            deviceId: senderId,
            ip: sourceIp,
            httpPort: Number(plain.senderHttpPort) || existing.httpPort || 41235,
            isHub: senderId === String(getHubDeviceId() || ''),
            hostname: existing.hostname || sourceIp,
            lastSeen: Date.now(),
            vectorDigest: computeVectorDigest(peerVector),
            totalOps: existing.totalOps || 0,
            lastKnownVector: peerVector,
            lastSyncAt: Date.now(),
            waReady: Boolean(existing.waReady),
            waLive: Boolean(existing.waLive),
          });
        }

        lastSyncAt = Date.now();
        lastError = '';

        const responsePlain = {
          ok: true,
          responderDeviceId: String(getDeviceId() || ''),
          appliedCount,
          vector: missing.localVector,
          operations: missing.operations,
          hasMore: missing.hasMore,
          gapDetected: missing.gapDetected,
        };
        const outEnvelope = JSON.stringify(encryptLanEnvelope(lanKey, responsePlain));
        res.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json' });
        res.end(outEnvelope);

        if (appliedCount > 0) {
          if (appliedDbCount > 0) {
            try { onDatabaseChanged(); } catch (_) {}
          }
          if (settingsCleared || Object.keys(changedSettings).length > 0) {
            try { onSettingsChanged(changedSettings, { cleared: settingsCleared }); } catch (_) {}
          }
          if (role === 'hub' || role === 'standby_leader') {
            broadcastOpsHint();
          }
          if (relayedToCloud) {
            try { onCloudRelayQueued(); } catch (_) {}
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
    recomputeLeader();
    broadcastBeacon();
    beaconTimer = setInterval(() => {
      recomputeLeader();
      broadcastBeacon();
    }, beaconIntervalMs);
    if (beaconTimer.unref) beaconTimer.unref();

    antiEntropyTimer = setInterval(() => {
      if (!running || !hasValidLanKey()) return;
      recomputeLeader();
      syncNow().catch(() => {});
      try { if (dbAPI.pruneLanOpLog) dbAPI.pruneLanOpLog(10000); } catch (_) {}
    }, antiEntropyIntervalMs);
    if (antiEntropyTimer.unref) antiEntropyTimer.unref();
  }

  function stop() {
    running = false;
    if (beaconTimer) { clearInterval(beaconTimer); beaconTimer = null; }
    if (antiEntropyTimer) { clearInterval(antiEntropyTimer); antiEntropyTimer = null; }
    if (localPushTimer) { clearTimeout(localPushTimer); localPushTimer = null; }
  }

  return {
    start,
    stop,
    syncNow,
    syncWithPeer,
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
  EXCLUDED_LAN_SETTING_KEYS,
  isExcludedLanSettingKey,
  sanitizeLanSettingValue,
  applyLanSettingOperation,
  encryptLanEnvelope,
  decryptLanEnvelope,
  computeVectorDigest,
  recordId,
  mergeThreeWay,
  applyRemoteLanOperation,
  mergeRemoteDatabaseSnapshot,
  createLanMeshCoordinator,
};
