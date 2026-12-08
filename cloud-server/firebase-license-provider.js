'use strict';

const fs = require('fs');
const crypto = require('crypto');

let firestore = null;
let admin = null;

function getFirebase() {
  if (firestore) return { admin, firestore };
  const keyPath = String(process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '').trim();
  if (!keyPath) throw Object.assign(new Error('firebase_license_provider_not_configured'), { status: 503 });
  if (!fs.existsSync(keyPath)) throw Object.assign(new Error('firebase_service_account_missing'), { status: 503 });
  try {
    admin = require('firebase-admin');
    const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
    const app = admin.apps[0] || admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    firestore = admin.firestore(app);
    return { admin, firestore };
  } catch (error) {
    throw Object.assign(new Error('firebase_license_provider_unavailable'), { status: 503, cause: error });
  }
}

function timestampMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  const number = Number(value);
  if (Number.isFinite(number) && number > 0) return number;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

async function findLicenseByHubDeviceId(hubDeviceId) {
  const { firestore: db } = getFirebase();
  const collection = db.collection(process.env.FIREBASE_LICENSES_COLLECTION || 'Licenses');
  let result = await collection.where('hubDeviceId', '==', String(hubDeviceId)).limit(2).get();
  if (result.empty) result = await collection.where('deviceId', '==', String(hubDeviceId)).limit(2).get();
  if (result.empty) throw Object.assign(new Error('license_not_found'), { status: 403 });
  if (result.size !== 1) throw Object.assign(new Error('license_ambiguous'), { status: 409 });
  const doc = result.docs[0];
  return { ref: doc.ref, id: doc.id, data: doc.data() || {} };
}

function readEntitlement(license, hubDeviceId) {
  const data = license.data;
  const status = String(data.status || 'trial').toLowerCase();
  const trialEndsAt = timestampMillis(data.trialEndsAt);
  const cloudEnabled = !!(data.services && data.services.cloud === true) || data.cloudEnabled === true;
  const deviceLimit = Number(data.allowedClients);
  if (!Number.isInteger(deviceLimit) || deviceLimit < 1 || deviceLimit > 500) {
    throw Object.assign(new Error('invalid_license_device_limit'), { status: 403 });
  }
  if (String(data.hubDeviceId || data.deviceId || '') !== String(hubDeviceId)) {
    throw Object.assign(new Error('license_hub_mismatch'), { status: 403 });
  }
  return {
    firebaseLicenseId: license.id,
    hubDeviceId: String(hubDeviceId),
    name: String(data.restaurantName || data.name || 'مطعم Mister Casher'),
    status: ['active', 'trial', 'blocked', 'expired'].includes(status) ? status : 'blocked',
    plan: String(data.plan || 'standard'),
    trialEndsAt: trialEndsAt || null,
    trialStartedAt: timestampMillis(data.trialStartedAt) || timestampMillis(data.trialStartedAtMs) || timestampMillis(data.createdAt) || null,
    deviceLimit,
    services: { lan: !(data.services && data.services.lan === false), cloud: cloudEnabled },
    eligible: ['active', 'trial'].includes(status) && !(status === 'trial' && (!trialEndsAt || trialEndsAt <= Date.now())) && cloudEnabled,
    createdAt: timestampMillis(data.createdAt) || Date.now(),
  };
}

async function getCloudHubEntitlement(hubDeviceId) {
  const license = await findLicenseByHubDeviceId(hubDeviceId);
  const entitlement = readEntitlement(license, hubDeviceId);
  if (String(license.data.hubDeviceId || license.data.deviceId || '') !== String(hubDeviceId)) {
    throw Object.assign(new Error('license_hub_mismatch'), { status: 403 });
  }
  return { license, entitlement };
}

function tenantIdForFirebaseLicense(firebaseLicenseId) {
  const hex = crypto.createHash('sha256').update(`mister-casher-tenant:${firebaseLicenseId}`).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

module.exports = { getCloudHubEntitlement, tenantIdForFirebaseLicense };
