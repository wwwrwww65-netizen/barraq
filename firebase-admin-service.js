'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const admin = require('firebase-admin');

const PROJECT_ID = 'mister-23108';
const ROOT_ACCOUNT_COLLECTION = 'EmployeeAccounts';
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
  return 'u_' + digest + '@employees.baraaq.invalid';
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
    activeCredentialSource = credentialPath === path.join(options.userDataPath, 'firebase-service-account.json')
      ? 'manager_user_data' : 'development_project_root';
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
  } catch (_) {
    initError = 'admin_initialization_failed';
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

function licenseIsUsable(license) {
  if (!license || !['trial', 'active'].includes(String(license.status || '').toLowerCase())) return false;
  const now = Date.now();
  const trialEnd = license.trialEndsAt && (license.trialEndsAt.toDate
    ? license.trialEndsAt.toDate().getTime() : new Date(license.trialEndsAt).getTime());
  if (String(license.status).toLowerCase() === 'trial' && (!Number.isFinite(trialEnd) || trialEnd <= 0 || now > trialEnd)) return false;
  for (const key of ['expiresAt', 'expiryDate', 'validUntil']) {
    const expiry = license[key];
    if (!expiry) continue;
    const expiryMs = expiry.toDate ? expiry.toDate().getTime() : new Date(expiry).getTime();
    if (!Number.isFinite(expiryMs) || expiryMs <= 0 || now > expiryMs) return false;
  }
  return Number(license.allowedClients) >= 1;
}

async function resolveLicense(db, hubDeviceId) {
  const id = String(hubDeviceId || '').trim();
  if (!id) return null;
  let snap = await db.collection('Licenses').where('hubDeviceId', '==', id).limit(1).get();
  if (snap.empty) snap = await db.collection('Licenses').where('deviceId', '==', id).limit(1).get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  const license = { id: doc.id, ...doc.data() };
  return licenseIsUsable(license) ? license : null;
}

async function ensureManagerDevice(db, license, uid, deviceId) {
  const tenant = db.collection('restaurants').doc(license.id);
  const deviceRef = tenant.collection('devices').doc(deviceId);
  const counterRef = tenant.collection('deviceCounters').doc('registration');
  const licenseRef = db.collection('Licenses').doc(license.id);
  await db.runTransaction(async tx => {
    const [deviceSnap, counterSnap, licenseSnap] = await Promise.all([
      tx.get(deviceRef), tx.get(counterRef), tx.get(licenseRef)
    ]);
    if (!licenseSnap.exists || !licenseIsUsable({ id: licenseSnap.id, ...licenseSnap.data() })) {
      throw new Error('restaurant_license_missing_or_inactive');
    }
    const currentLimit = Number(licenseSnap.data().allowedClients);
    if (deviceSnap.exists) {
      const existing = deviceSnap.data() || {};
      if (existing.registeredByUid && existing.registeredByUid !== uid && existing.uid && existing.uid !== uid) throw new Error('manager_device_conflict');
      if (existing.status !== 'approved' && existing.status !== 'registered') {
        tx.update(deviceRef, { status: 'approved', updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      }
      if (!counterSnap.exists) tx.create(counterRef, { registeredCount: 1, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      return;
    }
    const count = counterSnap.exists ? Number(counterSnap.data().registeredCount || 0) : 0;
    if (count >= currentLimit) throw new Error('device_limit_reached');
    tx.create(deviceRef, {
      registeredByUid: uid, status: 'approved', deviceName: 'Restaurant manager device',
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    tx.set(counterRef, {
      registeredCount: count + 1,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  });
}

async function writeEmployeeMapping(db, uid, license, employee) {
  const account = {
    uid,
    licenseDocId: license.id,
    status: 'active',
    username: employee.username,
    displayName: employee.displayName,
    role: employee.role,
    localRoleName: employee.localRoleName || employee.role,
    permissions: employee.permissions || {},
    localEmployeeId: employee.localEmployeeId,
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  };
  await db.doc(ROOT_ACCOUNT_COLLECTION + '/' + uid).set(account, { merge: true });
}

async function bootstrapOwner(input, options = {}) {
  const app = initialize(options);
  if (!app) return { success: false, code: initError || 'admin_not_configured' };
  const username = normalizeUsername(input && input.username);
  const password = String(input && input.password || '');
  const deviceId = String(input && input.deviceId || '').trim();
  const licenseHubDeviceId = String(input && (input.licenseHubDeviceId || input.managerDeviceId) || deviceId).trim();
  if (!username || !password || password.length < 6 || !deviceId || !licenseHubDeviceId) {
    return { success: false, code: 'manager_credentials_or_device_missing' };
  }
  const db = app.firestore();
  let createdOwner = null;
  let ownerLicenseId = null;
  try {
    const license = await resolveLicense(db, licenseHubDeviceId);
    if (!license) return { success: false, code: 'restaurant_license_missing_or_inactive' };
    ownerLicenseId = license.id;
    const auth = app.auth();
    const email = usernameToAuthEmail(username);
    let user;
    try {
      user = await auth.getUserByEmail(email);
    } catch (error) {
      if (!error || error.code !== 'auth/user-not-found') throw error;
      user = await auth.createUser({ email, password, displayName: String(input.name || 'مدير المطعم'), disabled: false });
      createdOwner = user;
    }
    const memberRef = db.doc('restaurants/' + license.id + '/members/' + user.uid);
    const memberSnap = await memberRef.get();
    if (memberSnap.exists && normalizeUsername(memberSnap.data().username) !== username) {
      return { success: false, code: 'manager_owner_mismatch' };
    }
    const employee = {
      uid: user.uid, licenseDocId: license.id, localEmployeeId: 'system-admin',
      username, displayName: String(input.name || 'مدير المطعم').trim(),
      role: 'owner', localRoleName: 'المدير العام', permissions: {}, status: 'active',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: 'manager-bootstrap'
    };
    await memberRef.set(employee, { merge: true });
    await writeEmployeeMapping(db, user.uid, license, employee);
    await ensureManagerDevice(db, license, user.uid, deviceId);
    return { success: true, uid: user.uid, licenseDocId: license.id, allowedClients: Number(license.allowedClients) };
  } catch (error) {
    if (createdOwner) {
      try { await app.auth().deleteUser(createdOwner.uid); } catch (_) {}
      try { if (ownerLicenseId) await db.doc('restaurants/' + ownerLicenseId + '/members/' + createdOwner.uid).delete(); } catch (_) {}
      try { await db.doc(ROOT_ACCOUNT_COLLECTION + '/' + createdOwner.uid).delete(); } catch (_) {}
    }
    return { success: false, code: error && error.message === 'device_limit_reached'
      ? 'device_limit_reached' : error && error.message === 'restaurant_license_missing_or_inactive'
        ? 'restaurant_license_missing_or_inactive' : error && error.message === 'manager_device_conflict'
          ? 'manager_device_conflict' : 'manager_cloud_bootstrap_failed' };
  }
}

async function provisionEmployee(input, options = {}) {
  const app = initialize(options);
  if (!app) return { success: false, code: initError || 'admin_not_configured' };
  const username = normalizeUsername(input && input.username);
  const password = String(input && input.password || '');
  const name = String(input && input.name || '').trim().slice(0, 120);
  const role = String(input && input.role || '').trim().slice(0, 80);
  const localRoleName = String(input && input.localRoleName || '').trim().slice(0, 120);
  const permissionsInput = input && input.permissions && typeof input.permissions === 'object' && !Array.isArray(input.permissions)
    ? input.permissions : {};
  const permissions = Object.fromEntries(Object.entries(permissionsInput)
    .filter(([key, value]) => /^[a-z0-9_]{1,64}$/i.test(key) && typeof value === 'boolean'));
  const localEmployeeId = String(input && input.localEmployeeId || '').trim().slice(0, 128);
  const licenseHubDeviceId = String(input && (input.licenseHubDeviceId || input.managerDeviceId) || '').trim();
  if (!username || !password || !name || !role || !localEmployeeId || !licenseHubDeviceId ||
      password.length < 6 || password.length > 1024) {
    return { success: false, code: 'invalid_employee_account_data' };
  }
  const db = app.firestore();
  const license = await resolveLicense(db, licenseHubDeviceId);
  if (!license) return { success: false, code: 'restaurant_license_missing_or_inactive' };
  const auth = app.auth();
  const email = usernameToAuthEmail(username);
  let createdUser = null;
  try {
    try {
      await auth.getUserByEmail(email);
      return { success: false, code: 'username_already_exists' };
    } catch (error) {
      if (!error || error.code !== 'auth/user-not-found') throw error;
    }
    createdUser = await auth.createUser({ email, password, displayName: name, disabled: false });
    const member = {
      uid: createdUser.uid,
      licenseDocId: license.id,
      localEmployeeId,
      username,
      displayName: name,
      role,
      localRoleName: localRoleName || role,
      permissions,
      status: 'active',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: 'restaurant-manager'
    };
    await db.doc('restaurants/' + license.id + '/members/' + createdUser.uid).create(member);
    await writeEmployeeMapping(db, createdUser.uid, license, member);
    return { success: true, uid: createdUser.uid, licenseDocId: license.id };
  } catch (error) {
    if (createdUser) {
      try { await auth.deleteUser(createdUser.uid); } catch (_) {}
      try { await db.doc('restaurants/' + license.id + '/members/' + createdUser.uid).delete(); } catch (_) {}
      try { await db.doc(ROOT_ACCOUNT_COLLECTION + '/' + createdUser.uid).delete(); } catch (_) {}
    }
    const code = error && error.code === 'auth/email-already-exists' ? 'username_already_exists'
      : error && error.code === 'permission-denied' ? 'firestore_permission_denied'
      : 'employee_provision_failed';
    return { success: false, code };
  }
}


async function listDeviceRequests(hubDeviceId, options = {}) {
  const app = initialize(options);
  if (!app) return { success: false, code: initError || 'admin_not_configured', requests: [] };
  try {
    const license = await resolveLicense(app.firestore(), hubDeviceId);
    if (!license) return { success: false, code: 'restaurant_license_missing_or_inactive', requests: [] };
    const snap = await app.firestore()
      .collection('restaurants').doc(license.id)
      .collection('deviceRequests')
      .where('status', '==', 'pending')
      .limit(100).get();
    const requests = snap.docs.map(doc => {
      const data = doc.data() || {};
      return {
        requestId: doc.id,
        deviceId: String(data.deviceId || doc.id),
        requestedByUid: String(data.requestedByUid || ''),
        deviceName: String(data.deviceName || 'Unknown device'),
        appVersion: String(data.appVersion || ''),
        requestedAt: data.requestedAt && data.requestedAt.toDate
          ? data.requestedAt.toDate().toISOString() : null
      };
    });
    return { success: true, licenseDocId: license.id, requests };
  } catch (_) {
    return { success: false, code: 'device_request_list_failed', requests: [] };
  }
}

async function approveDeviceRequest(hubDeviceId, requestId, reviewedByUid, options = {}) {
  const app = initialize(options);
  if (!app) return { success: false, code: initError || 'admin_not_configured' };
  const safeRequestId = String(requestId || '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(safeRequestId)) return { success: false, code: 'device_request_id_invalid' };
  try {
    const db = app.firestore();
    const license = await resolveLicense(db, hubDeviceId);
    if (!license) return { success: false, code: 'restaurant_license_missing_or_inactive' };
    const tenant = db.collection('restaurants').doc(license.id);
    const requestRef = tenant.collection('deviceRequests').doc(safeRequestId);
    const deviceRef = tenant.collection('devices').doc(safeRequestId);
    const counterRef = tenant.collection('deviceCounters').doc('registration');
    const licenseRef = db.collection('Licenses').doc(license.id);
    let registeredCount = 0;
    await db.runTransaction(async tx => {
      const [requestSnap, deviceSnap, counterSnap, licenseSnap] = await Promise.all([
        tx.get(requestRef), tx.get(deviceRef), tx.get(counterRef), tx.get(licenseRef)
      ]);
      if (!requestSnap.exists) throw new Error('device_request_not_found');
      const request = requestSnap.data() || {};
      if (request.status !== 'pending' || String(request.deviceId || '') !== safeRequestId) {
        throw new Error('device_request_not_pending');
      }
      if (!licenseSnap.exists || !licenseIsUsable({ id: licenseSnap.id, ...licenseSnap.data() })) {
        throw new Error('restaurant_license_missing_or_inactive');
      }
      const uid = String(request.requestedByUid || '');
      if (!uid) throw new Error('device_request_identity_invalid');
      const accountRef = db.collection(ROOT_ACCOUNT_COLLECTION).doc(uid);
      const memberRef = tenant.collection('members').doc(uid);
      const [accountSnap, memberSnap] = await Promise.all([tx.get(accountRef), tx.get(memberRef)]);
      if (!accountSnap.exists || !memberSnap.exists
        || accountSnap.data().status !== 'active'
        || memberSnap.data().status !== 'active'
        || accountSnap.data().licenseDocId !== license.id
        || memberSnap.data().licenseDocId !== license.id) {
        throw new Error('device_request_employee_inactive');
      }
      if (deviceSnap.exists) {
        const existing = deviceSnap.data() || {};
        if (!['approved', 'registered'].includes(String(existing.status || ''))) {
          throw new Error('device_already_blocked');
        }
      } else {
        const count = counterSnap.exists ? Number(counterSnap.data().registeredCount || 0) : 0;
        const limit = Number(licenseSnap.data().allowedClients || 0);
        if (count >= limit) throw new Error('device_limit_reached');
        tx.create(deviceRef, {
          registeredByUid: uid,
          status: 'approved',
          deviceName: String(request.deviceName || 'Desktop device').slice(0, 100),
          appVersion: String(request.appVersion || '').slice(0, 32),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          approvedAt: admin.firestore.FieldValue.serverTimestamp(),
          approvedByUid: String(reviewedByUid || '')
        });
        registeredCount = count + 1;
        tx.set(counterRef, {
          registeredCount,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          lastDeviceId: safeRequestId
        }, { merge: true });
      }
      tx.update(requestRef, {
        status: 'approved',
        reviewedAt: admin.firestore.FieldValue.serverTimestamp(),
        reviewedByUid: String(reviewedByUid || '')
      });
    });
    return { success: true, deviceId: safeRequestId, registeredCount };
  } catch (error) {
    const code = String(error && error.message || '');
    return { success: false, code: [
      'device_request_not_found', 'device_request_not_pending', 'device_request_identity_invalid',
      'device_request_employee_inactive', 'device_already_blocked', 'device_limit_reached',
      'restaurant_license_missing_or_inactive'
    ].includes(code) ? code : 'device_request_approval_failed' };
  }
}

async function rejectDeviceRequest(hubDeviceId, requestId, reviewedByUid, options = {}) {
  const app = initialize(options);
  if (!app) return { success: false, code: initError || 'admin_not_configured' };
  const safeRequestId = String(requestId || '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(safeRequestId)) return { success: false, code: 'device_request_id_invalid' };
  try {
    const db = app.firestore();
    const license = await resolveLicense(db, hubDeviceId);
    if (!license) return { success: false, code: 'restaurant_license_missing_or_inactive' };
    const tenant = db.collection('restaurants').doc(license.id);
    const requestRef = tenant.collection('deviceRequests').doc(safeRequestId);
    const historyRef = tenant.collection('deviceRequestHistory').doc();
    await db.runTransaction(async tx => {
      const snap = await tx.get(requestRef);
      if (!snap.exists) throw new Error('device_request_not_found');
      const request = snap.data() || {};
      if (request.status !== 'pending') throw new Error('device_request_not_pending');
      tx.create(historyRef, {
        ...request,
        status: 'rejected',
        reviewedAt: admin.firestore.FieldValue.serverTimestamp(),
        reviewedByUid: String(reviewedByUid || '')
      });
      tx.update(requestRef, {
        status: 'rejected',
        reviewedAt: admin.firestore.FieldValue.serverTimestamp(),
        reviewedByUid: String(reviewedByUid || '')
      });
    });
    return { success: true, requestId: safeRequestId };
  } catch (error) {
    const code = String(error && error.message || '');
    return { success: false, code: ['device_request_not_found', 'device_request_not_pending'].includes(code)
      ? code : 'device_request_rejection_failed' };
  }
}


async function validateManagerAccess(username, hubDeviceId, options = {}) {
  const app = initialize(options);
  if (!app) return { success: false, code: initError || 'admin_not_configured' };
  try {
    const license = await resolveLicense(app.firestore(), hubDeviceId);
    if (!license) return { success: false, code: 'restaurant_license_missing_or_inactive' };
    const user = await app.auth().getUserByEmail(usernameToAuthEmail(username));
    const db = app.firestore();
    const [account, member] = await Promise.all([
      db.doc(ROOT_ACCOUNT_COLLECTION + '/' + user.uid).get(),
      db.doc('restaurants/' + license.id + '/members/' + user.uid).get()
    ]);
    if (!account.exists || !member.exists) return { success: false, code: 'manager_membership_missing' };
    const a = account.data() || {};
    const m = member.data() || {};
    if (a.status !== 'active' || m.status !== 'active'
      || a.licenseDocId !== license.id || m.licenseDocId !== license.id
      || !['owner', 'manager'].includes(String(m.role || '').toLowerCase())) {
      return { success: false, code: 'manager_role_required' };
    }
    return { success: true, uid: user.uid, licenseDocId: license.id };
  } catch (error) {
    return { success: false, code: error && error.code === 'auth/user-not-found'
      ? 'manager_firebase_account_missing' : 'manager_uid_lookup_failed' };
  }
}

module.exports = {
  getStatus, bootstrapOwner, provisionEmployee, usernameToAuthEmail, normalizeUsername,
  licenseIsUsable, resolveLicense, listDeviceRequests, approveDeviceRequest, rejectDeviceRequest,
  validateManagerAccess
};
