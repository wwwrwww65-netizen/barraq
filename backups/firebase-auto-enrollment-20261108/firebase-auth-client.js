'use strict';

const crypto = require('node:crypto');

const firebaseConfig = Object.freeze({
  apiKey: 'AIzaSyBmH18BLyVZoPhrJJBClF8FUIwUZGAy7js',
  authDomain: 'mister-23108.firebaseapp.com',
  projectId: 'mister-23108',
  appId: '1:130749360567:web:d1bcaff659899dd5226032',
  messagingSenderId: '130749360567'
});

const RESTAURANT_ID = 'main';
let currentSession = null;

function normalizeUsername(value) {
  return String(value || '').trim().normalize('NFKC').toLowerCase();
}

function usernameToAuthEmail(username) {
  const normalized = normalizeUsername(username);
  if (!normalized || normalized.length > 80) throw new Error('invalid_username');
  const digest = crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
  return `u_${digest}@employees.baraaq.invalid`;
}

async function signInWithUsername(username, password) {
  const normalized = normalizeUsername(username);
  const secret = String(password || '');
  if (!normalized || !secret || secret.length > 1024) return { success: false, code: 'invalid_credentials' };
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: usernameToAuthEmail(normalized), password: secret, returnSecureToken: true }),
    signal: AbortSignal.timeout(12000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const rawCode = String(body && body.error && body.error.message || 'AUTH_ERROR');
    const code = rawCode.includes('TOO_MANY_ATTEMPTS') ? 'too_many_attempts'
      : rawCode.includes('NETWORK') ? 'network_error' : 'invalid_credentials';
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

async function firestoreRequest(documentPath, options = {}) {
  if (!currentSession || !currentSession.idToken) return { success: false, code: 'firebase_session_required' };
  const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/${documentPath}`;
  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${currentSession.idToken}`
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(12000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const status = response.status;
    return { success: false, httpStatus: status, code: status === 404 ? 'not_found' : status === 409 ? 'already_exists' : 'firestore_request_failed' };
  }
  return { success: true, data: body };
}

function firestoreFields(values) {
  const fields = {};
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === 'boolean') fields[key] = { booleanValue: value };
    else if (typeof value === 'number') fields[key] = { integerValue: String(value) };
    else fields[key] = { stringValue: String(value ?? '') };
  }
  return fields;
}

async function requestDeviceEnrollment(details = {}) {
  if (!currentSession) return { success: false, code: 'firebase_session_required' };
  const deviceId = String(details.deviceId || '').trim().slice(0, 128);
  if (!deviceId) return { success: false, code: 'device_id_required' };
  const requestId = `${currentSession.uid}_${deviceId}`;
  const documentPath = `restaurants/${RESTAURANT_ID}/deviceEnrollmentRequests`;
  const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/${documentPath}?documentId=${encodeURIComponent(requestId)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentSession.idToken}` },
    body: JSON.stringify({ fields: firestoreFields({
      uid: currentSession.uid,
      deviceId,
      deviceName: String(details.deviceName || '').slice(0, 100),
      appVersion: String(details.appVersion || '').slice(0, 32),
      status: 'pending',
      createdAt: new Date().toISOString()
    }) }),
    signal: AbortSignal.timeout(12000)
  });
  const body = await response.json().catch(() => ({}));
  if (response.ok) return { success: true, status: 'pending', requestId };
  if (response.status === 409) return getDeviceEnrollmentStatus(deviceId);
  const raw = String(body && body.error && body.error.status || '');
  return { success: false, code: raw === 'PERMISSION_DENIED' ? 'enrollment_permission_denied' : 'enrollment_request_failed' };
}

async function getDeviceEnrollmentStatus(deviceId) {
  if (!currentSession) return { success: false, code: 'firebase_session_required' };
  const requestId = `${currentSession.uid}_${String(deviceId || '').trim()}`;
  const result = await firestoreRequest(`restaurants/${RESTAURANT_ID}/deviceEnrollmentRequests/${encodeURIComponent(requestId)}`);
  if (!result.success) {
    if (result.code === 'not_found') return { success: true, status: 'not_requested' };
    return result;
  }
  const fields = result.data.fields || {};
  const status = fields.status && fields.status.stringValue || 'pending';
  return { success: true, status, requestId, requiresReSignIn: status === 'approved' };
}

function getSessionForMainProcess() {
  return currentSession ? { ...currentSession } : null;
}

function clearSession() {
  currentSession = null;
}

function getStatus() {
  return {
    configured: true,
    enabled: true,
    state: 'firebase_auth_configured_username_provisioning_required',
    projectId: firebaseConfig.projectId,
    appId: firebaseConfig.appId,
    reason: null,
    signedIn: !!currentSession
  };
}

module.exports = {
  getStatus,
  signInWithUsername,
  requestDeviceEnrollment,
  getDeviceEnrollmentStatus,
  usernameToAuthEmail,
  getSessionForMainProcess,
  clearSession,
  firebaseConfig
};
