/**
 * توثيق التراخيص وطلبات التفعيل عبر الخادم السحابي الخاص بالنظام (mr-smart.basmasoft.com:8443)
 * يدعم Ed25519 Public Key، وروابط الدخول التلقائي للموقع (web-handoff)، ومفاتيح Hub الآمنة.
 */
const http = require('http');
const https = require('https');
const { CLOUD_LICENSE_ENDPOINT } = require('./constants');

function getEndpoint() {
  const raw = process.env.MISTER_CASHER_CLOUD_ENDPOINT || CLOUD_LICENSE_ENDPOINT || 'https://mr-smart.basmasoft.com:8443';
  const url = new URL(String(raw).trim());
  if (url.hostname.toLowerCase() === 'mr-smart.basmasoft.com' && !url.port) url.port = '8443';
  return url.toString().replace(/\/+$/, '');
}

function requestServer(route, method = 'GET', payload = undefined, extraHeaders = {}) {
  let url;
  try {
    url = new URL(route, getEndpoint());
  } catch (e) {
    return Promise.reject(new Error('عنوان خادم التراخيص غير صالح'));
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
    return Promise.reject(new Error('يجب استخدام HTTPS للاتصال بخادم التراخيص'));
  }
  const raw = payload === undefined ? null : Buffer.from(JSON.stringify(payload), 'utf8');
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = transport.request(
      url,
      {
        method,
        headers: {
          accept: 'application/json',
          ...(raw ? { 'content-type': 'application/json', 'content-length': raw.length } : {}),
          ...extraHeaders,
        },
        timeout: 15000,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > 5 * 1024 * 1024) req.destroy(new Error('استجابة خادم التراخيص كبيرة جداً'));
          else chunks.push(c);
        });
        res.on('end', () => {
          let body = {};
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch (_) {}
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(
              Object.assign(new Error(body.error || `HTTP ${res.statusCode}`), {
                statusCode: res.statusCode,
                details: body,
              })
            );
          }
          resolve(body);
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('انتهت مهلة الاتصال بخادم التراخيص')));
    req.on('error', reject);
    if (raw) req.write(raw);
    req.end();
  });
}

function findServiceAccountPath() {
  return null;
}

function initFirebase() {
  return { ok: true, db: null };
}

function serializePatchDates(data) {
  if (!data || typeof data !== 'object') return {};
  const copy = { ...data };
  if (copy.trialStartedAt instanceof Date) copy.trialStartedAt = copy.trialStartedAt.getTime();
  if (copy.trialEndsAt instanceof Date) copy.trialEndsAt = copy.trialEndsAt.getTime();
  if (copy.createdAt instanceof Date) copy.createdAt = copy.createdAt.getTime();
  if (copy.updatedAt instanceof Date) copy.updatedAt = copy.updatedAt.getTime();
  return copy;
}

async function getLicensePublicKey() {
  return requestServer('/v1/public-key', 'GET');
}

async function createActivationRequest(_app, data) {
  const payload = serializePatchDates(data);
  const res = await requestServer('/v1/licenses/activation-requests', 'POST', payload);
  return res.id || '';
}

async function getLicenseByDeviceId(_app, deviceId) {
  const cleanId = String(deviceId || '').trim();
  if (!cleanId) return null;
  const res = await requestServer(`/v1/licenses/by-device?deviceId=${encodeURIComponent(cleanId)}`, 'GET');
  if (!res || !res.found || !res.license) return null;
  return res.license;
}

async function getLicenseByDocId(_app, docId) {
  const cleanId = String(docId || '').trim();
  if (!cleanId) return null;
  const res = await requestServer(`/v1/licenses/${encodeURIComponent(cleanId)}`, 'GET');
  if (!res || !res.found || !res.license) return null;
  return res.license;
}

async function upsertLicenseForHub(_app, hubDeviceId, patch) {
  const payload = { ...serializePatchDates(patch), hubDeviceId: String(hubDeviceId || '').trim() };
  const res = await requestServer('/v1/licenses/hub-upsert', 'POST', payload);
  return {
    id: res.id || (res.license && res.license.id) || '',
    license: res.license || null,
    hubAuthSecret: res.hubAuthSecret || null,
  };
}

async function requestWebHandoff({ intent = 'billing', accessToken = '', hubAuthSecret = '', hubDeviceId = '', locale = 'ar' } = {}) {
  const headers = {};
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  if (hubAuthSecret) headers['x-hub-secret'] = hubAuthSecret;
  return requestServer(
    '/v1/auth/web-handoff',
    'POST',
    { intent, hubDeviceId, locale },
    headers
  );
}

async function syncLinkedDevicesToLicense(_app, hubDeviceId, linkedDevices) {
  const cleanId = String(hubDeviceId || '').trim();
  if (!cleanId) return false;
  try {
    await requestServer('/v1/licenses/linked-devices', 'POST', {
      hubDeviceId: cleanId,
      linkedDevices: Array.isArray(linkedDevices) ? linkedDevices : [],
    });
    return true;
  } catch (e) {
    if (e.statusCode === 404) return false;
    throw e;
  }
}

async function refreshLicenseFromCloud(app, hubDeviceId) {
  return getLicenseByDeviceId(app, hubDeviceId);
}

module.exports = {
  initFirebase,
  findServiceAccountPath,
  getLicensePublicKey,
  createActivationRequest,
  getLicenseByDeviceId,
  getLicenseByDocId,
  upsertLicenseForHub,
  requestWebHandoff,
  syncLinkedDevicesToLicense,
  refreshLicenseFromCloud,
};
