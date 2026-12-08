'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const admin = require('firebase-admin');

const PROJECT_ID = 'mister-23108';
const RESTAURANT_ID = 'main';
let appInstance = null;
let initError = null;
let activeCredentialSource = null;

function normalizeUsername(value) {
  return String(value || '').trim().normalize('NFKC').toLowerCase();
}

function usernameToAuthEmail(username) {
  const normalized = normalizeUsername(username);
  if (!normalized || normalized.length > 80) throw new Error('invalid_username');
  const digest = crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
  return `u_${digest}@employees.baraaq.invalid`;
}

function getCredentialPath(userDataPath, projectRoot, isPackaged) {
  const managedPath = path.join(userDataPath, 'firebase-service-account.json');
  if (fs.existsSync(managedPath)) return managedPath;
  if (!isPackaged) {
    const developmentPath = path.join(projectRoot, 'firebase-service-account.json');
    if (fs.existsSync(developmentPath)) return developmentPath;
  }
  return null;
}

function initialize(options = {}) {
  if (appInstance) return appInstance;
  try {
    const credentialPath = getCredentialPath(options.userDataPath, options.projectRoot, !!options.isPackaged);
    if (!credentialPath) {
      initError = 'service_account_not_installed_on_manager_device';
      return null;
    }
    activeCredentialSource = credentialPath === path.join(options.userDataPath, 'firebase-service-account.json') ? 'manager_user_data' : 'development_project_root';
    const serviceAccount = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
    if (serviceAccount.project_id !== PROJECT_ID) {
      initError = 'service_account_project_mismatch';
      return null;
    }
    appInstance = admin.apps.find(a => a.name === 'baraaq-manager-admin') || admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      projectId: PROJECT_ID
    }, 'baraaq-manager-admin');
    initError = null;
    return appInstance;
  } catch (error) {
    initError = error && error.code === 'app/duplicate-app' ? null : 'admin_initialization_failed';
    return null;
  }
}

function getStatus(options = {}) {
  const app = initialize(options);
  return {
    configured: !!app,
    projectId: PROJECT_ID,
    credentialLocation: app ? activeCredentialSource : null,
    expectedCredentialPath: options.userDataPath ? path.join(options.userDataPath, 'firebase-service-account.json') : null,
    reason: initError || null
  };
}

async function provisionEmployee(input, options = {}) {
  const app = initialize(options);
  if (!app) return { success: false, code: initError || 'admin_not_configured' };
  const username = normalizeUsername(input && input.username);
  const password = String(input && input.password || '');
  const name = String(input && input.name || '').trim().slice(0, 120);
  const role = String(input && input.role || '').trim().slice(0, 80);
  const localEmployeeId = String(input && input.localEmployeeId || '').trim().slice(0, 128);
  if (!username || !password || !name || !role || !localEmployeeId || password.length < 6 || password.length > 1024) {
    return { success: false, code: 'invalid_employee_account_data' };
  }
  const auth = app.auth();
  const db = app.firestore();
  const email = usernameToAuthEmail(username);
  let createdUser = null;
  try {
    try {
      await auth.getUserByEmail(email);
      return { success: false, code: 'username_already_exists' };
    } catch (error) {
      if (error && error.code !== 'auth/user-not-found') throw error;
    }
    createdUser = await auth.createUser({
      email,
      password,
      displayName: name,
      disabled: false
    });
    await db.doc(`restaurants/${RESTAURANT_ID}/members/${createdUser.uid}`).create({
      uid: createdUser.uid,
      localEmployeeId,
      username,
      displayName: name,
      role,
      status: 'active',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: 'manager-desktop'
    });
    return { success: true, uid: createdUser.uid };
  } catch (error) {
    if (createdUser) {
      try { await auth.deleteUser(createdUser.uid); } catch (_) {}
    }
    const code = error && error.code === 'auth/email-already-exists' ? 'username_already_exists'
      : error && error.code === 'permission-denied' ? 'firestore_permission_denied'
      : 'employee_provision_failed';
    return { success: false, code };
  }
}

async function bootstrapOwner(input, options = {}) {
  const app = initialize(options);
  if (!app) return { success: false, code: initError || 'admin_not_configured' };
  const db = app.firestore();
  const existing = await db.collection(`restaurants/${RESTAURANT_ID}/members`).where('role', '==', 'owner').limit(1).get();
  if (!existing.empty) {
    const ownerDoc = existing.docs[0];
    const expectedUsername = normalizeUsername(input && input.username);
    if (normalizeUsername(ownerDoc.data().username) !== expectedUsername) {
      return { success: false, code: 'manager_owner_mismatch' };
    }
    const currentDeviceId = String(input && input.deviceId || '').trim();
    if (!currentDeviceId) return { success: false, code: 'manager_device_id_required' };
    await db.doc(`restaurants/${RESTAURANT_ID}/devices/${currentDeviceId}`).set({
      uid: ownerDoc.id,
      status: 'approved',
      approvedAt: admin.firestore.FieldValue.serverTimestamp(),
      bootstrapDevice: true
    });
    return { success: true, alreadyExists: true, uid: ownerDoc.id };
  }
  const result = await provisionEmployee({
    username: input && input.username,
    password: input && input.password,
    name: input && input.name || 'مدير النظام',
    role: 'owner',
    localEmployeeId: 'system-admin'
  }, options);
  if (!result.success) return result;
  const deviceId = String(input && input.deviceId || '').trim();
  if (!deviceId) {
    try { await app.auth().deleteUser(result.uid); } catch (_) {}
    try { await db.doc(`restaurants/${RESTAURANT_ID}/members/${result.uid}`).delete(); } catch (_) {}
    return { success: false, code: 'manager_device_id_required' };
  }
  try {
    await db.doc(`restaurants/${RESTAURANT_ID}/devices/${deviceId}`).set({
      uid: result.uid,
      status: 'approved',
      approvedAt: admin.firestore.FieldValue.serverTimestamp(),
      bootstrapDevice: true
    });
    return { success: true, uid: result.uid, bootstrapped: true };
  } catch (_) {
    try { await app.auth().deleteUser(result.uid); } catch (_) {}
    try { await db.doc(`restaurants/${RESTAURANT_ID}/members/${result.uid}`).delete(); } catch (_) {}
    try { await db.doc(`restaurants/${RESTAURANT_ID}/devices/${deviceId}`).delete(); } catch (_) {}
    return { success: false, code: 'manager_cloud_bootstrap_failed' };
  }
}

async function listPendingDeviceRequests(options = {}) {
  const app = initialize(options);
  if (!app) return { success: false, code: initError || 'admin_not_configured', requests: [] };
  try {
    const snap = await app.firestore().collection(`restaurants/${RESTAURANT_ID}/deviceEnrollmentRequests`)
      .where('status', '==', 'pending').limit(100).get();
    return { success: true, requests: snap.docs.map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt && d.data().createdAt.toMillis ? d.data().createdAt.toMillis() : null })) };
  } catch (_) {
    return { success: false, code: 'device_requests_read_failed', requests: [] };
  }
}

async function approveDeviceRequest(input, options = {}) {
  const app = initialize(options);
  if (!app) return { success: false, code: initError || 'admin_not_configured' };
  const uid = String(input && input.uid || '').trim();
  const deviceId = String(input && input.deviceId || '').trim();
  const requestId = String(input && input.requestId || '').trim();
  if (!uid || !deviceId || !requestId) return { success: false, code: 'invalid_device_request' };
  const auth = app.auth();
  const db = app.firestore();
  try {
    const requestRef = db.doc(`restaurants/${RESTAURANT_ID}/deviceEnrollmentRequests/${requestId}`);
    const requestSnap = await requestRef.get();
    if (!requestSnap.exists) return { success: false, code: 'device_request_not_found' };
    const request = requestSnap.data() || {};
    if (request.status !== 'pending' || request.uid !== uid || request.deviceId !== deviceId) {
      return { success: false, code: 'device_request_mismatch' };
    }
    await auth.getUser(uid);
    await db.doc(`restaurants/${RESTAURANT_ID}/devices/${deviceId}`).set({
      uid, status: 'approved', approvedAt: admin.firestore.FieldValue.serverTimestamp()
    });
    await requestRef.update({
      status: 'approved', approvedAt: admin.firestore.FieldValue.serverTimestamp()
    });
    return { success: true, approved: true, remoteAccessEnabled: false };
  } catch (_) {
    return { success: false, code: 'device_approval_failed' };
  }
}

module.exports = {
  getStatus,
  provisionEmployee,
  bootstrapOwner,
  listPendingDeviceRequests,
  approveDeviceRequest,
  usernameToAuthEmail,
  normalizeUsername
};
