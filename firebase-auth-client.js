'use strict';

const crypto = require('node:crypto');

const firebaseConfig = Object.freeze({
  apiKey: 'AIzaSyBmH18BLyVZoPhrJJBClF8FUIwUZGAy7js',
  authDomain: 'mister-23108.firebaseapp.com',
  projectId: 'mister-23108',
  appId: '1:130749360567:web:d1bcaff659899dd5226032',
  messagingSenderId: '130749360567'
});
const ROOT_ACCOUNT_COLLECTION = 'EmployeeAccounts';
let currentSession = null;

function normalizeUsername(value) {
  return String(value || '').trim().normalize('NFKC').toLowerCase();
}

function usernameToAuthEmail(username) {
  const normalized = normalizeUsername(username);
  if (!normalized || normalized.length > 80) throw new Error('invalid_username');
  const digest = crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
  return 'u_' + digest + '@employees.baraaq.invalid';
}

function baseUrl() {
  return 'https://firestore.googleapis.com/v1/projects/' + firebaseConfig.projectId + '/databases/(default)/documents';
}
function encodePath(documentPath) {
  return documentPath.split('/').map(encodeURIComponent).join('/');
}
function fieldsOf(doc) {
  return doc && doc.fields || {};
}
function str(fields, key, fallback = '') {
  const v = fields[key];
  if (!v) return fallback;
  return v.stringValue ?? v.integerValue ?? v.doubleValue ?? v.booleanValue ?? fallback;
}
function num(fields, key, fallback = 0) {
  const v = fields[key];
  if (!v) return fallback;
  const n = Number(v.integerValue ?? v.doubleValue);
  return Number.isFinite(n) ? n : fallback;
}
function timestampMs(fields, key) {
  const field = fields[key];
  const value = field && (field.timestampValue || field.stringValue);
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : -1;
}
function firestoreFields(values) {
  const fields = {};
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === 'boolean') fields[key] = { booleanValue: value };
    else if (typeof value === 'number') fields[key] = { integerValue: String(Math.trunc(value)) };
    else if (value instanceof Date) fields[key] = { timestampValue: value.toISOString() };
    else fields[key] = { stringValue: String(value ?? '') };
  }
  return fields;
}

async function authFetch(url, options = {}) {
  if (currentSession && currentSession.refreshToken && currentSession.expiresAt < Date.now() + 60000) {
    try {
      const refreshResponse = await fetch('https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(firebaseConfig.apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(currentSession.refreshToken),
        signal: AbortSignal.timeout(15000)
      });
      const refreshed = await refreshResponse.json().catch(() => ({}));
      if (!refreshResponse.ok || !refreshed.id_token) {
        currentSession = null;
        return { response: refreshResponse, body: { error: { status: 'UNAUTHENTICATED' } } };
      }
      currentSession.idToken = String(refreshed.id_token);
      currentSession.refreshToken = String(refreshed.refresh_token || currentSession.refreshToken);
      currentSession.expiresAt = Date.now() + Math.max(0, Number(refreshed.expires_in || 3600)) * 1000;
    } catch (_) {
      return { response: { ok: false, status: 0 }, body: { error: { status: 'NETWORK_ERROR' } } };
    }
  }
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    signal: AbortSignal.timeout(15000)
  });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

async function signInWithUsername(username, password) {
  const normalized = normalizeUsername(username);
  const secret = String(password || '');
  if (!normalized || !secret || secret.length > 1024) return { success: false, code: 'invalid_credentials' };
  const { response, body } = await authFetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(firebaseConfig.apiKey),
    { method: 'POST', body: JSON.stringify({ email: usernameToAuthEmail(normalized), password: secret, returnSecureToken: true }) }
  );
  if (!response.ok) {
    const raw = String(body && body.error && body.error.message || 'AUTH_ERROR');
    const code = raw.includes('TOO_MANY_ATTEMPTS') ? 'too_many_attempts'
      : raw.includes('NETWORK') ? 'network_error' : 'invalid_credentials';
    return { success: false, code };
  }
  currentSession = {
    uid: String(body.localId || ''),
    idToken: String(body.idToken || ''),
    refreshToken: String(body.refreshToken || ''),
    expiresAt: Date.now() + Math.max(0, Number(body.expiresIn || 0)) * 1000
  };
  if (!currentSession.uid || !currentSession.idToken) {
    currentSession = null;
    return { success: false, code: 'invalid_auth_response' };
  }
  return { success: true, uid: currentSession.uid, expiresAt: currentSession.expiresAt };
}

async function firestoreGet(documentPath, transaction) {
  if (!currentSession || !currentSession.idToken) return { success: false, code: 'firebase_session_required' };
  const query = transaction ? '?transaction=' + encodeURIComponent(transaction) : '';
  const { response, body } = await authFetch(baseUrl() + '/' + encodePath(documentPath) + query, {
    headers: { Authorization: 'Bearer ' + currentSession.idToken }
  });
  if (response.status === 404) return { success: false, code: 'not_found' };
  if (!response.ok) {
    const status = body && body.error && body.error.status;
    return { success: false, code: status === 'PERMISSION_DENIED' ? 'firestore_permission_denied' : 'firestore_read_failed' };
  }
  return { success: true, data: body };
}

function licenseUsable(fields) {
  const status = String(str(fields, 'status')).toLowerCase();
  if (!['active', 'trial'].includes(status)) return false;
  const now = Date.now();
  const trialEnd = timestampMs(fields, 'trialEndsAt');
  if (status === 'trial' && (trialEnd <= 0 || now > trialEnd)) return false;
  for (const key of ['expiresAt', 'expiryDate', 'validUntil']) {
    if (!fields[key]) continue;
    const expiryMs = timestampMs(fields, key);
    if (expiryMs <= 0 || now > expiryMs) return false;
  }
  return num(fields, 'allowedClients', 0) >= 1;
}

async function beginTransaction() {
  const { response, body } = await authFetch(baseUrl() + ':beginTransaction', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + currentSession.idToken },
    body: JSON.stringify({ options: { readWrite: {} } })
  });
  if (!response.ok || !body.transaction) throw new Error('transaction_begin_failed');
  return body.transaction;
}


async function requestDeviceApproval(tenantId, deviceId, details = {}) {
  const requestPath = 'restaurants/' + tenantId + '/deviceRequests/' + deviceId;
  const existing = await firestoreGet(requestPath);
  const fields = {
    deviceId: { stringValue: deviceId },
    requestedByUid: { stringValue: currentSession.uid },
    deviceName: { stringValue: String(details.deviceName || 'Desktop device').slice(0, 100) },
    appVersion: { stringValue: String(details.appVersion || '').slice(0, 32) },
    status: { stringValue: 'pending' },
    requestedAt: { timestampValue: new Date().toISOString() }
  };
  if (existing.success) {
    const status = String(str(fieldsOf(existing.data), 'status') || '');
    if (status === 'pending') return { success: false, code: 'device_approval_pending' };
    if (status !== 'rejected') return { success: false, code: 'device_request_already_exists' };
    const retryUrl = baseUrl() + '/' + encodePath(requestPath)
      + '?updateMask.fieldPaths=deviceId&updateMask.fieldPaths=requestedByUid'
      + '&updateMask.fieldPaths=deviceName&updateMask.fieldPaths=appVersion'
      + '&updateMask.fieldPaths=status&updateMask.fieldPaths=requestedAt';
    const { response, body } = await authFetch(retryUrl, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + currentSession.idToken },
      body: JSON.stringify({ fields })
    });
    if (response.ok) return { success: false, code: 'device_approval_pending' };
    const statusCode = body && body.error && body.error.status;
    return { success: false, code: statusCode === 'PERMISSION_DENIED'
      ? 'device_request_denied' : 'device_request_failed' };
  }
  if (existing.code !== 'not_found') return existing;
  const url = baseUrl() + '/restaurants/' + encodeURIComponent(tenantId)
    + '/deviceRequests?documentId=' + encodeURIComponent(deviceId);
  const { response, body } = await authFetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + currentSession.idToken },
    body: JSON.stringify({ fields })
  });
  if (response.ok) return { success: false, code: 'device_approval_pending' };
  const status = body && body.error && body.error.status;
  if (status === 'ALREADY_EXISTS' || response.status === 409) {
    return { success: false, code: 'device_approval_pending' };
  }
  return { success: false, code: status === 'PERMISSION_DENIED'
    ? 'device_request_denied' : 'device_request_failed' };
}

async function enrollDevice(deviceId, details, accountFields, memberFields, licenseFields) {
  const tenantId = String(str(accountFields, 'licenseDocId') || str(memberFields, 'licenseDocId') || '').trim();
  if (!tenantId || !/^[A-Za-z0-9_-]{1,150}$/.test(tenantId)) return { success: false, code: 'restaurant_binding_invalid' };
  if (String(str(memberFields, 'status') || '') !== 'active') return { success: false, code: 'employee_disabled' };
  if (!licenseUsable(licenseFields)) return { success: false, code: 'restaurant_license_inactive' };

  const devicePath = 'restaurants/' + tenantId + '/devices/' + deviceId;
  const existing = await firestoreGet(devicePath);
  if (existing.success) {
    const fields = fieldsOf(existing.data);
    if (!['approved', 'registered'].includes(String(str(fields, 'status')))) {
      return { success: false, code: 'device_disabled' };
    }
    return { success: true, status: 'approved_device', employee: {
      uid: currentSession.uid,
      id: String(str(memberFields, 'localEmployeeId') || ''),
      name: String(str(memberFields, 'displayName') || ''),
      role: String(str(memberFields, 'role') || 'cashier')
    }, allowedClients: num(licenseFields, 'allowedClients', 1) };
  }
  if (existing.code !== 'not_found') return existing;
  return requestDeviceApproval(tenantId, deviceId, details);
}
async function signInAndEnroll(username, password, details = {}) {
  const auth = await signInWithUsername(username, password);
  if (!auth.success) return auth;
  const account = await firestoreGet(ROOT_ACCOUNT_COLLECTION + '/' + currentSession.uid);
  if (!account.success) {
    clearSession();
    return { success: false, code: account.code === 'not_found' ? 'employee_not_provisioned' : account.code };
  }
  const accountFields = fieldsOf(account.data);
  if (String(str(accountFields, 'status')) !== 'active') {
    clearSession();
    return { success: false, code: 'employee_disabled' };
  }
  const tenantId = String(str(accountFields, 'licenseDocId') || '').trim();
  if (!tenantId || !/^[A-Za-z0-9_-]{1,150}$/.test(tenantId)) {
    clearSession();
    return { success: false, code: 'restaurant_binding_invalid' };
  }
  const [member, license] = await Promise.all([
    firestoreGet('restaurants/' + tenantId + '/members/' + currentSession.uid),
    firestoreGet('Licenses/' + tenantId)
  ]);
  if (!member.success || !license.success) {
    clearSession();
    const failed = !member.success ? member : license;
    const code = failed.code === 'firestore_permission_denied' ? 'firestore_permission_denied'
      : !member.success ? 'employee_membership_missing' : 'restaurant_license_missing';
    return { success: false, code };
  }
  const memberFields = fieldsOf(member.data);
  const licenseFields = fieldsOf(license.data);
  const deviceId = String(details.deviceId || '').trim();
  if (!deviceId || !/^[A-Za-z0-9_-]{1,128}$/.test(deviceId)) {
    clearSession();
    return { success: false, code: 'device_id_invalid' };
  }
  const result = await enrollDevice(deviceId, details, accountFields, memberFields, licenseFields);
  if (!result.success) {
    clearSession();
    return result;
  }
  currentSession.licenseDocId = tenantId;
  currentSession.deviceId = deviceId;
  currentSession.role = String(str(memberFields, 'role') || 'cashier').toLowerCase();
  return { ...result, uid: currentSession.uid, licenseDocId: tenantId, deviceId };
}

function getSyncIdentity() {
  if (!currentSession || !currentSession.idToken || !currentSession.licenseDocId) return null;
  return {
    uid: currentSession.uid,
    licenseDocId: currentSession.licenseDocId,
    deviceId: currentSession.deviceId || '',
    role: String(currentSession.role || 'cashier').toLowerCase()
  };
}

async function pushSyncEvent(tenantId, event, actorUid) {
  if (!currentSession || !currentSession.idToken) return { success: false, code: 'firebase_session_required' };
  const id = String(event.eventId || '');
  if (!/^[A-Za-z0-9_-]{1,180}$/.test(id)) return { success: false, code: 'sync_event_id_invalid' };
  const payloadJson = JSON.stringify(event.payload || {});
  if (Buffer.byteLength(payloadJson, 'utf8') > 850000) return { success: false, code: 'sync_event_too_large' };
  const fields = {
    eventId: { stringValue: id },
    actorUid: { stringValue: String(actorUid || currentSession.uid) },
    actorDeviceId: { stringValue: String(currentSession.deviceId || '') },
    entityType: { stringValue: String(event.entityType || '') },
    entityId: { stringValue: String(event.entityId || '') },
    operation: { stringValue: String(event.operation || 'upsert') },
    payloadJson: { stringValue: payloadJson },
    createdAt: { timestampValue: new Date(Number(event.createdAt) || Date.now()).toISOString() }
  };
  const sharedSystemData = new Set([
    'customers', 'systemNotifications', 'inventoryAlertState', 'kitchenStock', 'issueOrders'
  ]);
  const managerOnly = ['employee', 'dayClosure'].includes(String(event.entityType || ''))
    || (String(event.entityType || '') === 'systemData' && !sharedSystemData.has(String(event.entityId || '')));
  if (managerOnly && !['owner', 'manager'].includes(String(currentSession.role || '').toLowerCase())) {
    return { success: false, code: 'manager_role_required' };
  }
  const collection = managerOnly ? 'managerSyncEvents' : 'syncEvents';
  const url = baseUrl() + '/restaurants/' + encodeURIComponent(tenantId) + '/' + collection + '?documentId=' + encodeURIComponent(id);
  const { response, body } = await authFetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + currentSession.idToken },
    body: JSON.stringify({ fields })
  });
  if (response.ok || (response.status === 409) || String(body && body.error && body.error.status) === 'ALREADY_EXISTS') {
    return { success: true };
  }
  const status = body && body.error && body.error.status;
  return { success: false, code: status === 'PERMISSION_DENIED' ? 'firestore_permission_denied' : 'firestore_sync_push_failed' };
}

async function pullSyncEvents(tenantId, sinceMs = 0) {
  if (!currentSession || !currentSession.idToken) return { success: false, code: 'firebase_session_required', events: [] };
  try {
    async function pullCollection(collectionId) {
      const baseQuery = {
        from: [{ collectionId, allDescendants: false }],
        orderBy: [
          { field: { fieldPath: 'createdAt' }, direction: 'ASCENDING' },
          { field: { fieldPath: '__name__' }, direction: 'ASCENDING' }
        ],
        limit: 1000
      };
      const lowerBoundMs = Math.max(0, Number(sinceMs || 0) - 1000);
      if (lowerBoundMs > 0) {
        baseQuery.where = {
          fieldFilter: {
            field: { fieldPath: 'createdAt' },
            op: 'GREATER_THAN_OR_EQUAL',
            value: { timestampValue: new Date(lowerBoundMs).toISOString() }
          }
        };
      }
      const url = baseUrl() + '/restaurants/' + encodeURIComponent(tenantId) + ':runQuery';
      const all = [];
      let cursor = null;
      let pages = 0;
      while (pages < 1000) {
        const structuredQuery = { ...baseQuery };
        if (cursor) {
          structuredQuery.startAt = {
            values: [
              { timestampValue: cursor.createdAt },
              { referenceValue: cursor.name }
            ],
            before: false
          };
        }
        const { response, body } = await authFetch(url, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + currentSession.idToken },
          body: JSON.stringify({ structuredQuery })
        });
        if (!response.ok) {
          const status = body && body.error && body.error.status;
          return { success: false, code: status === 'PERMISSION_DENIED' ? 'firestore_permission_denied' : 'firestore_sync_pull_failed', events: [], pages };
        }
        const rows = Array.isArray(body) ? body : [];
        const documents = rows.map(row => row && row.document).filter(Boolean);
        for (const doc of documents) {
          const f = fieldsOf(doc);
          const createdAt = String((f.createdAt && f.createdAt.timestampValue) || str(f, 'createdAt') || '');
          const createdAtMs = new Date(createdAt).getTime() || 0;
          if (createdAtMs < lowerBoundMs) continue;
          let payload = {};
          try { payload = JSON.parse(String(str(f, 'payloadJson') || '{}')); } catch (_) {}
          all.push({
            eventId: String(str(f, 'eventId') || doc.name.split('/').pop()),
            actorUid: String(str(f, 'actorUid') || ''),
            actorDeviceId: String(str(f, 'actorDeviceId') || ''),
            entityType: String(str(f, 'entityType') || ''),
            entityId: String(str(f, 'entityId') || ''),
            operation: String(str(f, 'operation') || 'upsert'),
            payload,
            createdAtMs
          });
        }
        pages++;
        if (documents.length < 1000) break;
        const last = documents[documents.length - 1];
        const lastFields = fieldsOf(last);
        const lastCreatedAt = String((lastFields.createdAt && lastFields.createdAt.timestampValue) || '');
        if (!lastCreatedAt || !last.name) return { success: false, code: 'firestore_sync_cursor_invalid', events: [], pages };
        cursor = { createdAt: lastCreatedAt, name: last.name };
      }
      return { success: true, events: all, pages, truncated: pages >= 1000 };
    }

    const collections = ['syncEvents'];
    if (['owner', 'manager'].includes(String(currentSession.role || '').toLowerCase())) {
      collections.push('managerSyncEvents');
    }
    const results = [];
    for (const collectionId of collections) {
      const result = await pullCollection(collectionId);
      if (!result.success) return result;
      results.push(result);
    }
    return {
      success: true,
      events: results.flatMap(result => result.events).sort((a, b) => a.createdAtMs - b.createdAtMs),
      pages: results.reduce((sum, result) => sum + (result.pages || 0), 0),
      truncated: results.some(result => result.truncated)
    };
  } catch (_) {
    return { success: false, code: 'firestore_sync_pull_unavailable', events: [] };
  }
}

async function getDeviceEnrollmentStatus(deviceId) {
  if (!currentSession) return { success: false, code: 'firebase_session_required' };
  return { success: true, status: 'approval_required', deviceId: String(deviceId || '') };
}
function getSessionForMainProcess() {
  return currentSession ? { ...currentSession } : null;
}
function clearSession() {
  currentSession = null;
}
function getStatus() {
  return {
    configured: true, enabled: true, state: 'firebase_auth_device_approval',
    projectId: firebaseConfig.projectId, appId: firebaseConfig.appId,
    reason: null, signedIn: !!currentSession
  };
}

module.exports = {
  getStatus, signInWithUsername, signInAndEnroll, getDeviceEnrollmentStatus,
  usernameToAuthEmail, getSessionForMainProcess, getSyncIdentity,
  pushSyncEvent, pullSyncEvents, clearSession, firebaseConfig
};
