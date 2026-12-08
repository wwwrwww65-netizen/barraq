'use strict';

const fs = require('node:fs');
const path = require('node:path');

let running = false;
let timer = null;
let lastPulledAt = 0;
let tenantId = '';
let deviceUid = '';
let actorUid = '';
let seedCheckedTenant = '';
const seenRemoteEvents = new Set();

function sanitizeEmployeeProfile(source) {
  if (!source || typeof source !== 'object') return {};
  const safe = {};
  for (const key of ['id', 'name', 'role', 'avatar', 'status', 'active', 'startDate', 'branchId']) {
    if (source[key] !== undefined && source[key] !== null) safe[key] = source[key];
  }
  return safe;
}

function decodeField(value) {
  if (!value) return null;
  if (value.stringValue !== undefined) return value.stringValue;
  if (value.integerValue !== undefined) return Number(value.integerValue);
  if (value.doubleValue !== undefined) return Number(value.doubleValue);
  if (value.booleanValue !== undefined) return value.booleanValue;
  if (value.timestampValue !== undefined) return value.timestampValue;
  if (value.nullValue !== undefined) return null;
  if (value.arrayValue) return (value.arrayValue.values || []).map(decodeField);
  if (value.mapValue) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([k,v]) => [k, decodeField(v)]));
  return null;
}

function decodeDoc(doc) {
  const fields = Object.fromEntries(Object.entries(doc.fields || {}).map(([k,v]) => [k, decodeField(v)]));
  return { ...fields, _documentId: String(doc.name || '').split('/').pop() };
}

function applyEvent(dbAPI, event) {
  const payload = event.payload && typeof event.payload === 'object' ? event.payload : {};
  const snapshot = dbAPI.readFull();
  const replace = (key, idKey, value) => {
    const list = Array.isArray(snapshot[key]) ? snapshot[key].slice() : [];
    const index = list.findIndex(item => String(item && item[idKey]) === String(value && value[idKey]));
    if (index >= 0) list[index] = value; else list.push(value);
    return list;
  };
  const remove = (key, idKey, id) => (Array.isArray(snapshot[key]) ? snapshot[key] : []).filter(item => String(item && item[idKey]) !== String(id));
  const deleting = event.operation === 'delete';
  let patch = null;
  switch (event.entityType) {
    case 'order': patch = { orders: deleting ? remove('orders', 'orderId', event.entityId) : replace('orders', 'orderId', payload) }; break;
    case 'product': patch = { products: deleting ? remove('products', 'id', event.entityId) : replace('products', 'id', payload) }; break;
    case 'category': patch = { categories: deleting ? remove('categories', 'id', event.entityId) : replace('categories', 'id', payload) }; break;
    case 'inventory': patch = { inventory: deleting ? remove('inventory', 'id', event.entityId) : replace('inventory', 'id', payload) }; break;
    case 'kitchenTx': patch = { kitchenTx: deleting ? remove('kitchenTx', 'id', event.entityId) : replace('kitchenTx', 'id', payload) }; break;
    case 'employee': {
      const safeEmployee = sanitizeEmployeeProfile(payload);
      if (deleting) {
        patch = { employees: remove('employees', 'id', event.entityId) };
      } else {
        const employees = Array.isArray(snapshot.employees) ? snapshot.employees.slice() : [];
        const index = employees.findIndex(item => String(item && item.id) === String(event.entityId));
        if (index >= 0) employees[index] = { ...employees[index], ...safeEmployee };
        else employees.push(safeEmployee);
        patch = { employees };
      }
      break;
    }
    case 'dayClosure': {
      const id = String(event.entityId || (payload.summary && payload.summary.id) || payload.id || '');
      if (deleting) {
        const details = { ...(snapshot.day_closure_details || {}) }; delete details[id];
        patch = { day_closures: remove('day_closures', 'id', id), day_closure_details: details };
      } else {
        const summary = payload.summary || {};
        patch = {
          day_closures: replace('day_closures', 'id', summary),
          day_closure_details: { ...(snapshot.day_closure_details || {}), [id]: { shifts: Array.isArray(payload.shifts) ? payload.shifts : [] } }
        };
      }
      break;
    }
    case 'systemData':
      if (typeof payload.key !== 'string' || !/^[A-Za-z0-9_]{1,80}$/.test(payload.key)) return false;
      if (deleting) {
        if (typeof dbAPI.deleteSystemDataValue !== 'function') return false;
        return dbAPI.deleteSystemDataValue(payload.key, { suppressSync: true });
      }
      patch = { [payload.key]: payload.value };
      break;
    default: return false;
  }
  return dbAPI.writeFull(patch, { suppressSync: true, broadcast: false });
}

function buildInitialSnapshotEvents(snapshot, isManager, tenantId) {
  const items = [];
  const crypto = require('node:crypto');
  const add = (entityType, entityId, payload) => {
    const id = String(entityId || '').trim();
    if (!id) return;
    const stableKey = [String(tenantId || ''), entityType, id].join('\u0000');
    const eventId = 'seed_' + crypto.createHash('sha256').update(stableKey, 'utf8').digest('hex');
    items.push({
      eventId, entityType, entityId: id, operation: 'upsert',
      payload, createdAt: Date.now() + items.length
    });
  };

  for (const item of snapshot.orders || []) if (item && item.orderId) add('order', item.orderId, item);
  if (isManager) {
    for (const item of snapshot.products || []) if (item && item.id) add('product', item.id, item);
    for (const item of snapshot.categories || []) if (item && item.id) add('category', item.id, item);
  }
  for (const item of snapshot.inventory || []) if (item && item.id) add('inventory', item.id, item);
  for (const item of snapshot.kitchenTx || []) if (item && item.id) add('kitchenTx', item.id, item);

  if (isManager) {
    for (const item of snapshot.day_closures || []) {
      if (!item || !item.id) continue;
      const details = snapshot.day_closure_details && snapshot.day_closure_details[item.id] || { shifts: [] };
      const summary = { ...item };
      delete summary.shifts;
      delete summary.allDayShifts;
      add('dayClosure', item.id, { summary, shifts: Array.isArray(details.shifts) ? details.shifts : [] });
    }
    for (const item of snapshot.employees || []) {
      if (!item || !item.id) continue;
      add('employee', item.id, sanitizeEmployeeProfile(item));
    }
  }

  const sharedKeys = new Set([
    'customers', 'systemNotifications', 'inventoryAlertState', 'kitchenStock', 'issueOrders'
  ]);
  const managerKeys = [
    'purchases', 'suppliers', 'inventoryTx', 'returns', 'expenses', 'bankTransfers',
    'hrExpenses', 'otherIncome', 'attendance', 'penaltyRules', 'chartOfAccounts',
    'journalEntries', 'deliveryCompanies', 'restaurantSettings', 'hrCycle', 'hrMeta',
    'shift_history', 'supplierPayments', 'customer_transactions'
  ];
  for (const key of sharedKeys) {
    if (key === 'systemNotifications' || Object.prototype.hasOwnProperty.call(snapshot, key)) {
      const value = Object.prototype.hasOwnProperty.call(snapshot, key) ? snapshot[key] : [];
      add('systemData', key, { key, value });
    }
  }
  if (isManager) {
    for (const key of managerKeys) {
      if (Object.prototype.hasOwnProperty.call(snapshot, key)) add('systemData', key, { key, value: snapshot[key] });
    }
  }
  return items;
}

async function seedInitialSnapshot(dbAPI, client, id, uid) {
  const identity = client.getSyncIdentity();
  const isManager = !!(identity && ['owner', 'manager'].includes(String(identity.role || '').toLowerCase()));
  const existing = await client.pullSyncEvents(id, 0);
  if (!existing.success) return { success: false, seeded: false, count: 0, code: existing.code };
  if (existing.truncated) return { success: false, seeded: false, count: 0, code: 'cloud_initial_snapshot_too_large' };
  if (!existing.events.length && !isManager) {
    return { success: false, seeded: false, count: 0, code: 'manager_initial_sync_required' };
  }

  const snapshot = dbAPI.readFull();
  const existingKeys = new Set(existing.events.map(event =>
    String(event && event.entityType || '') + '\u0000' + String(event && event.entityId || '')
  ));
  const candidates = buildInitialSnapshotEvents(snapshot, isManager, id);
  const missing = candidates.filter(event =>
    !existingKeys.has(event.entityType + '\u0000' + event.entityId)
  );

  let count = 0;
  for (const event of missing) {
    const result = await client.pushSyncEvent(id, event, uid);
    if (!result.success) {
      return {
        success: false, seeded: true, count,
        code: result.code || 'initial_snapshot_failed',
        remaining: missing.length - count
      };
    }
    count++;
  }
  seedCheckedTenant = id + ':' + (isManager ? 'manager' : 'staff');
  return { success: true, seeded: count > 0, count, remaining: 0 };
}
async function syncOnce(dbAPI, onChanged) {
  if (running) return { success: false, code: 'sync_already_running' };
  const client = require('./firebase-auth-client');
  const identity = client.getSyncIdentity();
  if (!identity || !identity.uid || !identity.licenseDocId) return { success: false, code: 'firebase_session_required' };
  if (tenantId && tenantId !== identity.licenseDocId) {
    lastPulledAt = 0;
  }
  tenantId = identity.licenseDocId;
  actorUid = identity.uid;
  deviceUid = identity.deviceId || identity.uid;
  if (!lastPulledAt && typeof dbAPI.getCloudSyncCursor === 'function') {
    lastPulledAt = dbAPI.getCloudSyncCursor(tenantId) || 0;
  }
  running = true;
  let pushed = 0, pulled = 0, failed = 0;
  try {
    const seedRoleKey = tenantId + ':' + (['owner', 'manager'].includes(String(identity.role || '').toLowerCase()) ? 'manager' : 'staff');
    if (seedCheckedTenant !== seedRoleKey) {
      const seed = await seedInitialSnapshot(dbAPI, client, tenantId, actorUid);
      if (!seed.success) return { success: false, code: seed.code || 'initial_snapshot_failed', seeded: seed.count || 0 };
      pushed += seed.count || 0;
    }
    const pending = dbAPI.getPendingSyncEvents(100);
    for (const event of pending) {
      try {
        const result = await client.pushSyncEvent(tenantId, event, actorUid);
        if (result.success) {
          dbAPI.acknowledgeSyncEvents([event.eventId]);
          pushed++;
        } else {
          dbAPI.retrySyncEvent(event.eventId, result.code || 'cloud_push_failed');
          failed++;
        }
      } catch (error) {
        dbAPI.retrySyncEvent(event.eventId, error.message || 'cloud_push_failed');
        failed++;
      }
    }
    const remote = await client.pullSyncEvents(tenantId, lastPulledAt);
    if (!remote.success) return { success: false, code: remote.code || 'cloud_pull_failed', pushed, pulled, failed };
    const events = remote.events.slice().sort((a,b) => Number(a.createdAtMs || 0) - Number(b.createdAtMs || 0));
    let maxSeen = lastPulledAt;
    for (const event of events) {
      maxSeen = Math.max(maxSeen, Number(event.createdAtMs || 0));
      if (seenRemoteEvents.has(event.eventId)) continue;
      seenRemoteEvents.add(event.eventId);
      if (seenRemoteEvents.size > 10000) seenRemoteEvents.delete(seenRemoteEvents.values().next().value);
      if (event.actorDeviceId && event.actorDeviceId === deviceUid) continue;
      if (Number(event.createdAtMs || 0) < Math.max(0, lastPulledAt - 1000)) continue;
      if (applyEvent(dbAPI, event)) pulled++;
      else failed++;
    }
    if (maxSeen > lastPulledAt && !remote.truncated) {
      lastPulledAt = maxSeen;
      if (typeof dbAPI.setCloudSyncCursor === 'function') dbAPI.setCloudSyncCursor(tenantId, lastPulledAt);
    }
    if (pulled > 0 && typeof onChanged === 'function') onChanged();
    return {
      success: !remote.truncated,
      code: remote.truncated ? 'cloud_pull_page_limit' : null,
      pushed, pulled, failed,
      pending: dbAPI.getSyncOutboxStatus().pending,
      lastPulledAt,
      pages: remote.pages || 1
    };
  } finally {
    running = false;
  }
}

function start(dbAPI, intervalMs = 15000, onChanged) {
  if (timer) return;
  const run = () => syncOnce(dbAPI, onChanged)
    .then(result => { if (result && result.success) console.log('[Cloud Sync]', JSON.stringify(result)); else if (result && result.code !== 'sync_already_running') console.warn('[Cloud Sync]', result && result.code || 'sync_failed'); })
    .catch(error => console.error('[Cloud Sync]', error.message));
  timer = setInterval(run, Math.max(10000, Number(intervalMs) || 15000));
  if (timer && typeof timer.unref === 'function') timer.unref();
  run();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

function status(dbAPI) {
  const client = require('./firebase-auth-client');
  const identity = client.getSyncIdentity();
  return {
    enabled: !!(identity && identity.uid && identity.licenseDocId),
    state: identity ? 'ready' : 'waiting_for_employee_sign_in',
    projectId: 'mister-23108',
    tenantId: identity && identity.licenseDocId || null,
    outbox: dbAPI.getSyncOutboxStatus(),
    lastPulledAt
  };
}

module.exports = { start, stop, syncOnce, status, buildInitialSnapshotEvents, seedInitialSnapshot, applyEvent };
