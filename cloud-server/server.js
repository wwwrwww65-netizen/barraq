'use strict';

// Minimal, self-hosted control plane for restaurant licensing and versioned cloud snapshots.
// Run behind a TLS reverse proxy. Never expose this process directly to the public internet.
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const Database = require('better-sqlite3');

const PORT = Number(process.env.PORT || 8787);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR || path.join(DATA_DIR, 'backups'));
const backupHours = Number(process.env.BACKUP_INTERVAL_HOURS || 6);
const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS || 14);
const BACKUP_INTERVAL_MS = (Number.isFinite(backupHours) ? Math.max(1, backupHours) : 6) * 60 * 60 * 1000;
const BACKUP_RETENTION_DAYS = Number.isFinite(retentionDays) ? Math.max(1, retentionDays) : 14;
const ADMIN_KEY = String(process.env.CLOUD_ADMIN_KEY || '');
if (ADMIN_KEY.length < 32) throw new Error('Set CLOUD_ADMIN_KEY to a random secret of at least 32 characters');
const DATA_KEY = Buffer.from(String(process.env.CLOUD_DATA_KEY || ''), 'base64');
if (DATA_KEY.length !== 32) throw new Error('Set CLOUD_DATA_KEY to a base64-encoded 32-byte random key');
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
const db = new Database(path.join(DATA_DIR, 'cloud.sqlite'));
const tenantDbApi = require('./sql-database');
let openTenantId = null;
const tenantEventClients = new Map();
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS restaurants (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, license_hash TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL, plan TEXT NOT NULL, device_limit INTEGER NOT NULL,
 services_json TEXT NOT NULL, created_at INTEGER NOT NULL, trial_ends_at INTEGER,
 trial_started_at INTEGER, firebase_license_id TEXT UNIQUE, hub_device_id TEXT
);
CREATE TABLE IF NOT EXISTS devices (
 id TEXT PRIMARY KEY, restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
 device_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1,
 last_seen INTEGER NOT NULL, UNIQUE(restaurant_id, device_id)
);
CREATE TABLE IF NOT EXISTS lan_devices (
 restaurant_id TEXT NOT NULL REFERENCES restaurants(id), device_id TEXT NOT NULL,
 last_seen INTEGER NOT NULL, PRIMARY KEY(restaurant_id,device_id)
);
CREATE TABLE IF NOT EXISTS device_invitations (
 invitation_id TEXT PRIMARY KEY, restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
 employee_id TEXT NOT NULL, code_hash TEXT NOT NULL UNIQUE, created_by_device TEXT NOT NULL,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, consumed_at INTEGER
);
CREATE TABLE IF NOT EXISTS snapshots (
 restaurant_id TEXT PRIMARY KEY REFERENCES restaurants(id), revision INTEGER NOT NULL,
 payload TEXT NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tenant_revisions (
 restaurant_id TEXT PRIMARY KEY REFERENCES restaurants(id), revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS applied_operations (
 restaurant_id TEXT NOT NULL REFERENCES restaurants(id), operation_id TEXT NOT NULL,
 revision INTEGER NOT NULL, result_json TEXT NOT NULL, PRIMARY KEY(restaurant_id,operation_id)
);
CREATE TABLE IF NOT EXISTS sync_conflicts (
 conflict_id TEXT PRIMARY KEY, restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
 operation_id TEXT NOT NULL, conflict_type TEXT NOT NULL, payload TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL, resolved_at INTEGER
);
CREATE TABLE IF NOT EXISTS tenant_settings (
 restaurant_id TEXT NOT NULL REFERENCES restaurants(id), setting_key TEXT NOT NULL,
 encrypted_value TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(restaurant_id,setting_key)
);
CREATE TABLE IF NOT EXISTS activation_requests (
 id TEXT PRIMARY KEY, type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
 device_id TEXT NOT NULL, hub_device_id TEXT NOT NULL, client_device_id TEXT,
 restaurant_name TEXT, branch TEXT, phone TEXT, tax TEXT,
 admin_username TEXT, admin_full_name TEXT, current_allowed INTEGER,
 requested_devices_count INTEGER, message TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
`);
try { db.exec('ALTER TABLE restaurants ADD COLUMN trial_ends_at INTEGER'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN trial_started_at INTEGER'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN firebase_license_id TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN hub_device_id TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN phone TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN branch TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN tax TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN admin_username TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN admin_full_name TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN updated_at INTEGER'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN linked_devices_json TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN last_devices_sync_at INTEGER'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN license_started_at INTEGER'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN license_ends_at INTEGER'); } catch (_) {}
try { db.exec('ALTER TABLE restaurants ADD COLUMN notes TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE activation_requests ADD COLUMN requested_plan TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE activation_requests ADD COLUMN requested_days INTEGER'); } catch (_) {}
try { db.exec('ALTER TABLE devices ADD COLUMN sync_revision INTEGER DEFAULT 0'); } catch (_) {}
try { db.exec('ALTER TABLE devices ADD COLUMN sync_hash TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE devices ADD COLUMN sync_pending_count INTEGER DEFAULT 0'); } catch (_) {}
try { db.exec('ALTER TABLE devices ADD COLUMN sync_failed_count INTEGER DEFAULT 0'); } catch (_) {}
try { db.exec('ALTER TABLE devices ADD COLUMN sync_oldest_pending_at INTEGER DEFAULT 0'); } catch (_) {}
try { db.exec('ALTER TABLE devices ADD COLUMN sync_verified_at INTEGER DEFAULT 0'); } catch (_) {}
try { db.exec('ALTER TABLE devices ADD COLUMN sync_in_sync INTEGER DEFAULT 0'); } catch (_) {}
try { db.exec('ALTER TABLE devices ADD COLUMN sync_meta_json TEXT'); } catch (_) {}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurants_firebase_license ON restaurants(firebase_license_id) WHERE firebase_license_id IS NOT NULL');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurants_hub_device ON restaurants(hub_device_id) WHERE hub_device_id IS NOT NULL');

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');
const employeeJoinAttempts = new Map();
function encryptPayload(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', DATA_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64') });
}
function decryptPayload(raw) {
  const box = JSON.parse(raw); if (!box || box.v !== 1) throw new Error('unsupported encrypted snapshot');
  const decipher = crypto.createDecipheriv('aes-256-gcm', DATA_KEY, Buffer.from(box.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8'));
}
const equal = (a, b) => {
  const x = Buffer.from(sha(a), 'hex'); const y = Buffer.from(sha(b), 'hex');
  return crypto.timingSafeEqual(x, y);
};
const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': 'content-type, authorization, x-admin-key',
};
function send(res, code, body) {
  const raw = JSON.stringify(body);
  res.writeHead(code, { ...CORS_HEADERS, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(raw), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(raw);
}
function parseJsonSafe(raw, fallback) {
  try { return raw ? JSON.parse(raw) : fallback; } catch (_) { return fallback; }
}
function normalizeServices(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return { lan: s.lan !== false, cloud: s.cloud === true };
}
const PLAN_PRESET_DAYS = {
  '1m': 30,
  '3m': 90,
  '6m': 180,
  '1y': 365,
};
function enforceRestaurantExpiration(row) {
  if (!row) return null;
  const now = Date.now();
  const activeExpired = row.status === 'active' && row.license_ends_at != null && Number(row.license_ends_at) > 0 && Number(row.license_ends_at) <= now;
  const trialExpired = row.status === 'trial' && row.trial_ends_at != null && Number(row.trial_ends_at) > 0 && Number(row.trial_ends_at) <= now;
  if (activeExpired || trialExpired) {
    try {
      db.prepare("UPDATE restaurants SET status='expired', updated_at=? WHERE id=?").run(now, row.id);
      db.prepare('UPDATE devices SET active=0 WHERE restaurant_id=?').run(row.id);
      row = { ...row, status: 'expired', updated_at: now };
      publishTenantLicenseChange(row.id, { status: 'expired' });
      closeTenantEventClients(row.id);
    } catch (_) {}
  }
  return row;
}
function applyAdminSubscriptionFields(updates, data = {}, existing = {}, now = Date.now()) {
  const extendFromCurrent = data.extendFromCurrent !== false;
  if (data.extraTrialDays != null && Number(data.extraTrialDays) > 0) {
    const extraDays = Math.max(1, Math.min(3650, Math.round(Number(data.extraTrialDays))));
    const currentEnd = Number(existing.trial_ends_at || existing.license_ends_at || 0);
    const baseTime = extendFromCurrent && currentEnd > now ? currentEnd : now;
    updates.status = 'trial';
    updates.plan = 'trial';
    updates.trial_started_at = extendFromCurrent && existing.trial_started_at && currentEnd > now ? existing.trial_started_at : now;
    updates.trial_ends_at = baseTime + extraDays * 86400000;
    return;
  }
  const reqPlan = String(data.plan || '').trim().toLowerCase();
  const reqStatus = String(data.status || '').trim().toLowerCase();
  if (reqStatus === 'blocked' || reqStatus === 'expired') {
    updates.status = reqStatus;
    return;
  }
  if (reqStatus === 'trial' || reqPlan === 'trial') {
    const trialDays = Math.max(1, Math.min(3650, Math.round(Number(data.durationDays || data.trialDays) || 7)));
    const customEndsAt = toEpochMillis(data.trialEndsAt || data.licenseEndsAt, null);
    updates.status = 'trial';
    updates.plan = 'trial';
    if (customEndsAt && customEndsAt > now) {
      updates.trial_started_at = now;
      updates.trial_ends_at = customEndsAt;
    } else if (data.durationDays != null || data.trialDays != null || !existing.trial_ends_at || existing.trial_ends_at <= now) {
      const baseTime = data.extendFromCurrent === true && existing.trial_ends_at && existing.trial_ends_at > now ? existing.trial_ends_at : now;
      updates.trial_started_at = baseTime === now ? now : (existing.trial_started_at || now);
      updates.trial_ends_at = baseTime + trialDays * 86400000;
    }
    return;
  }
  if (reqPlan === 'permanent') {
    updates.status = 'active';
    updates.plan = 'permanent';
    updates.license_started_at = existing.license_started_at || now;
    updates.license_ends_at = null;
    return;
  }
  if (['1m', '3m', '6m', '1y', 'custom'].includes(reqPlan) || (reqStatus === 'active' && (data.durationDays != null || data.licenseEndsAt != null))) {
    const presetDays = PLAN_PRESET_DAYS[reqPlan] || 0;
    const days = Math.max(1, Math.min(36500, Math.round(Number(data.durationDays) || presetDays || 30)));
    const explicitEndsAt = toEpochMillis(data.licenseEndsAt, null);
    const currentEnd = Number(existing.license_ends_at || 0);
    const baseTime = data.extendFromCurrent === true && currentEnd > now ? currentEnd : now;
    updates.status = 'active';
    updates.plan = ['1m', '3m', '6m', '1y', 'custom'].includes(reqPlan) ? reqPlan : 'custom';
    updates.license_started_at = baseTime === now ? now : (existing.license_started_at || now);
    updates.license_ends_at = explicitEndsAt && explicitEndsAt > 0 ? explicitEndsAt : (baseTime + days * 86400000);
    return;
  }
  if (reqStatus === 'active') {
    updates.status = 'active';
    if (!existing.plan || existing.plan === 'trial' || existing.plan === 'standard') {
      updates.plan = existing.license_ends_at && existing.license_ends_at > now ? 'custom' : 'permanent';
    }
    if (!existing.license_started_at) updates.license_started_at = now;
    if (existing.license_ends_at && existing.license_ends_at <= now) {
      updates.license_ends_at = null;
      updates.plan = 'permanent';
    }
  }
}
function formatRestaurantLicense(row) {
  if (!row) return null;
  row = enforceRestaurantExpiration(row);
  const services = normalizeServices(parseJsonSafe(row.services_json, { lan: true, cloud: true }));
  const reportedLan = parseJsonSafe(row.linked_devices_json, []);
  const deviceMap = new Map();
  if (Array.isArray(reportedLan)) {
    for (const d of reportedLan) {
      if (d && d.deviceId) {
        deviceMap.set(String(d.deviceId), {
          deviceId: String(d.deviceId),
          role: d.role || (String(d.deviceId) === String(row.hub_device_id) ? 'hub' : 'lan'),
          ip: d.ip || '',
          hostname: d.hostname || '',
          lastSeen: Number(d.lastSeen) || 0,
          source: 'lan',
        });
      }
    }
  }
  const cloudDevices = db.prepare('SELECT device_id, last_seen, sync_revision, sync_hash, sync_pending_count, sync_failed_count, sync_oldest_pending_at, sync_verified_at, sync_in_sync FROM devices WHERE restaurant_id=? AND active=1').all(row.id);
  const currentRev = revisionFor(row.id);
  for (const cd of cloudDevices) {
    const existing = deviceMap.get(String(cd.device_id));
    const syncHealth = {
      localRevision: Number(cd.sync_revision) || 0,
      serverRevision: currentRev,
      pendingCount: Number(cd.sync_pending_count) || 0,
      failedCount: Number(cd.sync_failed_count) || 0,
      oldestPendingAt: Number(cd.sync_oldest_pending_at) || 0,
      verifiedAt: Number(cd.sync_verified_at) || 0,
      inSync: Boolean(cd.sync_in_sync) && (Number(cd.sync_revision) || 0) === currentRev && (Number(cd.sync_pending_count) || 0) === 0
    };
    if (!existing || Number(cd.last_seen) >= existing.lastSeen) {
      deviceMap.set(String(cd.device_id), {
        deviceId: String(cd.device_id),
        role: String(cd.device_id) === String(row.hub_device_id) ? 'hub' : (existing?.role || 'cloud'),
        ip: existing?.ip || 'سحابي',
        hostname: existing?.hostname || (String(cd.device_id) === String(row.hub_device_id) ? 'الجهاز الرئيسي' : 'جهاز سحابي'),
        lastSeen: Math.max(Number(cd.last_seen) || 0, existing?.lastSeen || 0),
        source: existing ? 'both' : 'cloud',
        syncHealth,
      });
    } else if (existing) {
      existing.syncHealth = syncHealth;
    }
  }
  const rawPlan = String(row.plan || '').trim().toLowerCase();
  const resolvedPlan = row.status === 'trial'
    ? 'trial'
    : (['permanent', '1m', '3m', '6m', '1y', 'custom'].includes(rawPlan)
      ? rawPlan
      : (row.license_ends_at ? 'custom' : 'permanent'));
  return {
    id: row.id,
    hubDeviceId: row.hub_device_id || '',
    deviceId: row.hub_device_id || '',
    restaurantName: row.name || '',
    name: row.name || '',
    branch: row.branch || '',
    phone: row.phone || '',
    tax: row.tax || '',
    adminUsername: row.admin_username || '',
    adminFullName: row.admin_full_name || '',
    notes: row.notes || '',
    status: row.status,
    plan: resolvedPlan,
    allowedClients: Number(row.device_limit) || 1,
    deviceLimit: Number(row.device_limit) || 1,
    services,
    trialStartedAt: row.trial_started_at || row.created_at || null,
    trialEndsAt: row.trial_ends_at || null,
    licenseStartedAt: row.license_started_at || row.created_at || null,
    licenseEndsAt: row.license_ends_at || null,
    effectiveEndsAt: row.status === 'trial' ? (row.trial_ends_at || null) : (row.license_ends_at || null),
    linkedDevices: [...deviceMap.values()].sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0)),
    lastDevicesSyncAt: row.last_devices_sync_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}
function formatActivationRequest(row) {
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    deviceId: row.device_id,
    hubDeviceId: row.hub_device_id,
    clientDeviceId: row.client_device_id || row.device_id,
    restaurantName: row.restaurant_name || '',
    branch: row.branch || '',
    phone: row.phone || '',
    tax: row.tax || '',
    adminUsername: row.admin_username || '',
    adminFullName: row.admin_full_name || '',
    currentAllowed: row.current_allowed != null ? Number(row.current_allowed) : 1,
    requestedDevicesCount: row.requested_devices_count != null ? Number(row.requested_devices_count) : 0,
    requestedPlan: row.requested_plan || '',
    requestedDays: row.requested_days != null ? Number(row.requested_days) : null,
    message: row.message || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
function toEpochMillis(val, fallback) {
  if (val == null || val === '') return fallback;
  if (typeof val === 'number' && Number.isFinite(val)) return Math.trunc(val);
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : fallback;
}
function upsertHubLicenseRecord(hubDeviceId, patch = {}, isAdmin = false) {
  const cleanHubId = String(hubDeviceId || '').trim().slice(0, 200);
  if (!cleanHubId) throw Object.assign(new Error('hub_device_required'), { status: 400 });
  const now = Date.now();
  const existing = db.prepare('SELECT * FROM restaurants WHERE hub_device_id=?').get(cleanHubId);
  if (!existing) {
    const id = crypto.randomUUID();
    const licenseHash = sha(`hub-license:${cleanHubId}`);
    const status = isAdmin && ['active', 'trial', 'blocked', 'expired'].includes(patch.status) ? patch.status : 'trial';
    const rawLimit = Number(patch.allowedClients ?? patch.deviceLimit);
    const deviceLimit = isAdmin && Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 500 ? rawLimit : 2;
    const services = isAdmin && patch.services ? normalizeServices(patch.services) : { lan: true, cloud: true };
    const trialStartedAt = toEpochMillis(patch.trialStartedAt, now);
    const trialEndsAt = status === 'trial' ? toEpochMillis(patch.trialEndsAt, trialStartedAt + 7 * 86400000) : null;
    const name = String(patch.restaurantName || patch.name || 'مطعم غير مسمى').trim().slice(0, 200) || 'مطعم غير مسمى';
    const branch = String(patch.branch || '').trim().slice(0, 200);
    const phone = String(patch.phone || '').trim().slice(0, 100);
    const tax = String(patch.tax || '').trim().slice(0, 100);
    const adminUsername = String(patch.adminUsername || '').trim().slice(0, 200);
    const adminFullName = String(patch.adminFullName || '').trim().slice(0, 200);
    db.prepare(`INSERT INTO restaurants(
      id, name, license_hash, status, plan, device_limit, services_json, created_at,
      trial_ends_at, trial_started_at, hub_device_id, phone, branch, tax,
      admin_username, admin_full_name, updated_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, name, licenseHash, status, String(patch.plan || 'standard'), deviceLimit,
      JSON.stringify(services), now, trialEndsAt, trialStartedAt, cleanHubId,
      phone, branch, tax, adminUsername, adminFullName, now
    );
    return db.prepare('SELECT * FROM restaurants WHERE id=?').get(id);
  }
  const updates = { updated_at: now };
  const nameVal = String(patch.restaurantName ?? patch.name ?? '').trim().slice(0, 200);
  if (nameVal && (isAdmin || existing.name === 'مطعم غير مسمى' || nameVal !== existing.name)) updates.name = nameVal;
  if (patch.branch !== undefined && String(patch.branch).trim()) updates.branch = String(patch.branch).trim().slice(0, 200);
  if (patch.phone !== undefined && String(patch.phone).trim()) updates.phone = String(patch.phone).trim().slice(0, 100);
  if (patch.tax !== undefined && String(patch.tax).trim()) updates.tax = String(patch.tax).trim().slice(0, 100);
  if (patch.adminUsername !== undefined && String(patch.adminUsername).trim()) updates.admin_username = String(patch.adminUsername).trim().slice(0, 200);
  if (patch.adminFullName !== undefined && String(patch.adminFullName).trim()) updates.admin_full_name = String(patch.adminFullName).trim().slice(0, 200);
  if (isAdmin) {
    if (['active', 'trial', 'blocked', 'expired'].includes(patch.status)) {
      updates.status = patch.status;
      if (patch.status === 'trial' && (!existing.trial_ends_at || existing.trial_ends_at <= now)) {
        updates.trial_started_at = now;
        updates.trial_ends_at = now + 7 * 86400000;
      }
    }
    const rawLimit = Number(patch.allowedClients ?? patch.deviceLimit);
    if (Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 500) updates.device_limit = rawLimit;
    if (patch.services && typeof patch.services === 'object') updates.services_json = JSON.stringify(normalizeServices(patch.services));
  }
  const keys = Object.keys(updates);
  if (keys.length) {
    db.prepare('UPDATE restaurants SET ' + keys.map((k) => `${k}=?`).join(',') + ' WHERE id=?')
      .run(...keys.map((k) => updates[k]), existing.id);
  }
  return db.prepare('SELECT * FROM restaurants WHERE id=?').get(existing.id);
}
async function body(req, max = 20 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > max) throw Object.assign(new Error('payload too large'), { status: 413 }); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch (_) { throw Object.assign(new Error('invalid JSON'), { status: 400 }); }
}
function authDevice(req) {
  const value = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (value.length < 30) return null;
  const row = db.prepare('SELECT d.id, d.restaurant_id, d.device_id, r.status, r.plan, r.device_limit, r.services_json, r.trial_ends_at, r.license_ends_at, r.hub_device_id FROM devices d JOIN restaurants r ON r.id=d.restaurant_id WHERE d.token_hash=? AND d.active=1').get(sha(value));
  if (!row) return null;
  const now = Date.now();
  if (!['active', 'trial'].includes(row.status)) return null;
  if (row.status === 'trial' && (!row.trial_ends_at || row.trial_ends_at <= now)) {
    enforceRestaurantExpiration({ id: row.restaurant_id, status: row.status, trial_ends_at: row.trial_ends_at });
    return null;
  }
  if (row.status === 'active' && row.license_ends_at != null && Number(row.license_ends_at) > 0 && Number(row.license_ends_at) <= now) {
    enforceRestaurantExpiration({ id: row.restaurant_id, status: row.status, license_ends_at: row.license_ends_at });
    return null;
  }
  db.prepare('UPDATE devices SET last_seen=? WHERE id=?').run(now, row.id);
  return row;
}
function assertCloudEnabled(device) {
  if (JSON.parse(device.services_json).cloud !== true) throw Object.assign(new Error('cloud_not_licensed'), { status: 403 });
}
function openTenant(restaurantId) {
  if (openTenantId === restaurantId) return;
  if (openTenantId) tenantDbApi.closeDb();
  tenantDbApi.initDb(path.join(DATA_DIR, `restaurant-${restaurantId}.db`));
  openTenantId = restaurantId;
}
const ENCRYPTED_TENANT_VALUE = '__mcCloudEncryptedTenantValueV1';
const SENSITIVE_TENANT_KEYS = new Set(['zatca_keys', 'zatca_csid']);
function protectTenantSecrets(data) {
  const copy = JSON.parse(JSON.stringify(data || {}));
  for (const key of SENSITIVE_TENANT_KEYS) {
    if (copy[key] == null) continue;
    const current = copy[key];
    if (current && current[ENCRYPTED_TENANT_VALUE] === true) continue;
    copy[key] = { [ENCRYPTED_TENANT_VALUE]: true, box: encryptPayload(current) };
  }
  return copy;
}
function revealTenantSecrets(data) {
  const copy = JSON.parse(JSON.stringify(data || {}));
  for (const key of SENSITIVE_TENANT_KEYS) {
    const value = copy[key];
    if (value && value[ENCRYPTED_TENANT_VALUE] === true && typeof value.box === 'string') {
      copy[key] = decryptPayload(value.box);
    }
  }
  return copy;
}
function readTenantFull() {
  return revealTenantSecrets(tenantDbApi.readFull());
}
function revisionFor(id) {
  return db.prepare('SELECT revision FROM tenant_revisions WHERE restaurant_id=?').get(id)?.revision || 0;
}
// The tenant database is the durable source of truth for applied operation receipts.
// Repair the control-plane revision after a crash between the tenant and control DB commits.
function authoritativeRevision(id) {
  openTenant(id);
  const controlRevision = revisionFor(id);
  const tenantRevision = tenantDbApi.getMaxCloudOperationRevision();
  const revision = Math.max(controlRevision, tenantRevision);
  if (revision > controlRevision) setRevision(id, revision);
  return revision;
}
function setRevision(id, revision) {
  db.prepare('INSERT INTO tenant_revisions(restaurant_id,revision) VALUES(?,?) ON CONFLICT(restaurant_id) DO UPDATE SET revision=excluded.revision').run(id, revision);
}
function publishTenantRevision(restaurantId, revision) {
  const clients = tenantEventClients.get(restaurantId);
  if (!clients) return;
  const payload = `event: revision\ndata: ${JSON.stringify({ revision })}\n\n`;
  for (const client of [...clients]) {
    try { client.res.write(payload); } catch (_) { clients.delete(client); }
  }
  if (!clients.size) tenantEventClients.delete(restaurantId);
}
function publishTenantLicenseChange(restaurantId, info) {
  const clients = tenantEventClients.get(restaurantId);
  if (!clients) return;
  const payload = `event: license\ndata: ${JSON.stringify(info || {})}\n\n`;
  for (const client of [...clients]) {
    try { client.res.write(payload); } catch (_) { clients.delete(client); }
  }
  if (!clients.size) tenantEventClients.delete(restaurantId);
}
function closeTenantEventClients(restaurantId, deviceId) {
  const clients = tenantEventClients.get(restaurantId);
  if (!clients) return;
  for (const client of [...clients]) {
    if (deviceId && client.deviceId !== deviceId) continue;
    clients.delete(client);
    try { client.res.end(); } catch (_) {}
  }
  if (!clients.size) tenantEventClients.delete(restaurantId);
}
const EXCLUDED_SETTING_KEYS = new Set([
  'currentUser', 'admin_username', 'admin_pwd', 'admin_fullname', 'setup_admin', 'setup_complete',
  'employees_data', '_cloud_sync_keys', 'pos_database',
  // SQLite-backed mirror keys
  'pos_products', 'pos_categories', 'pos_orders',
  'erp_inventory_items', 'erp_inventory_tx', 'erp_purchases', 'erp_expenses', 'erp_suppliers',
  'hr_expenses', 'day_history', 'shift_history', 'day_closures_migrated_v1',
  // Per-device transient/cache keys
  '_dashboard_kpi_snap', 'login_timestamp', 'mc_device_id', 'mc_trial_blob_mirror',
  'last_lan_sync_hub_ip', 'wa_connected', 'alerted_inv_items', 'mc_perf_override', 'mc_fast_nav'
]);
try {
  const delExcluded = db.prepare('DELETE FROM tenant_settings WHERE setting_key=?');
  for (const k of EXCLUDED_SETTING_KEYS) delExcluded.run(k);
} catch (_) {}

function readTenantSettings(id) {
  const result = {};
  const rows = db.prepare('SELECT setting_key,encrypted_value FROM tenant_settings WHERE restaurant_id=?').all(id);
  for (const row of rows) {
    if (!protectedSettingKey(row.setting_key)) {
      result[row.setting_key] = decryptPayload(row.encrypted_value);
    }
  }
  return result;
}
function protectedSettingKey(key) {
  return !key || EXCLUDED_SETTING_KEYS.has(key) || /password|secret|token|credential|license/i.test(key);
}
function writeTenantSettings(id, settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return;
  const stmt = db.prepare('INSERT INTO tenant_settings(restaurant_id,setting_key,encrypted_value,updated_at) VALUES(?,?,?,?) ON CONFLICT(restaurant_id,setting_key) DO UPDATE SET encrypted_value=excluded.encrypted_value,updated_at=excluded.updated_at');
  const now = Date.now();
  const tx = db.transaction(() => { for (const [key, value] of Object.entries(settings)) if (!protectedSettingKey(key)) stmt.run(id, key, encryptPayload(value), now); });
  tx();
}
function writeTenantFull(data, options) {
  const current = readTenantFull();
  const employeeHashes = new Map((Array.isArray(current.employees) ? current.employees : []).filter((x) => x && x.id && x.passwordHash).map((x) => [String(x.id), x.passwordHash]));
  const copy = JSON.parse(JSON.stringify(data));
  for (const key of ['employees', 'system_roles']) {
    if (!Array.isArray(copy[key])) continue;
    copy[key] = copy[key].map((row) => {
      if (!row || typeof row !== 'object') return row;
      const clean = { ...row };
      if (key === 'system_roles') {
        delete clean.password;
        delete clean.passwordHash;
      }
      if (!clean.passwordHash && !clean.password && key === 'employees' && clean.id && employeeHashes.has(String(clean.id))) {
        clean.passwordHash = employeeHashes.get(String(clean.id));
      }
      return clean;
    });
  }
  return tenantDbApi.writeFull(protectTenantSecrets(copy), options);
}
function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
const MANIFEST_CORE_ARRAY_KEYS = ['orders', 'products', 'categories', 'promotions', 'inventory', 'day_closures', 'kitchenTx'];
function scrubManifestRow(tableKey, row) {
  if (!row || typeof row !== 'object') return row;
  if (tableKey === 'employees' || tableKey === 'system_roles') {
    const clean = { ...row };
    delete clean.password;
    delete clean.passwordHash;
    return clean;
  }
  return row;
}
function computeSyncManifest(snapshot, includeOrderFingerprints = false) {
  const data = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const tables = {};
  const counts = {};
  const orderFingerprints = [];
  const keySet = new Set([
    ...MANIFEST_CORE_ARRAY_KEYS,
    'day_closure_details',
    ...Object.keys(data)
  ]);
  keySet.delete('migration_done');
  const allKeys = [...keySet].sort();

  for (const key of allKeys) {
    let val = data[key];
    if (val === undefined || val === null) {
      if (MANIFEST_CORE_ARRAY_KEYS.includes(key)) val = [];
      else if (key === 'day_closure_details') val = {};
      else continue;
    }
    if (Array.isArray(val)) {
      if (val.length === 0 && !MANIFEST_CORE_ARRAY_KEYS.includes(key)) continue;
      const normalized = val.map((item) => stable(scrubManifestRow(key, item))).sort();
      counts[key] = normalized.length;
      tables[key] = { count: normalized.length, hash: sha(normalized.join('\n')) };
      if (includeOrderFingerprints && key === 'orders') {
        for (const o of val) {
          if (!o || typeof o !== 'object') continue;
          orderFingerprints.push({
            id: String(o.orderId || ''),
            u: String(o.uuid || ''),
            orig: String(o.originalOrderId || ''),
            ts: Number(o.timestamp) || 0,
            ev: Number(o.editVersion) || 0,
            h: sha(stable(o)).slice(0, 16)
          });
        }
      }
    } else if (typeof val === 'object') {
      const objKeys = Object.keys(val).sort();
      if (objKeys.length === 0 && key !== 'day_closure_details') continue;
      counts[key] = objKeys.length;
      tables[key] = { count: objKeys.length, hash: sha(stable(val)) };
    } else {
      counts[key] = 1;
      tables[key] = { count: 1, hash: sha(stable(val)) };
    }
  }
  if (includeOrderFingerprints) {
    orderFingerprints.sort((a, b) => (a.u || a.id).localeCompare(b.u || b.id));
  }
  const overallHash = sha(stable(tables));
  return includeOrderFingerprints
    ? { overallHash, counts, tables, orderFingerprints }
    : { overallHash, counts, tables };
}
function recordId(row) {
  if (!row || typeof row !== 'object') return null;
  for (const key of ['id', 'orderId', 'transactionId', 'txId', 'invoiceId', 'invoiceNo', 'voucherNo', 'purchaseId', 'returnId', 'expenseId', 'transferId', 'entryId', 'journalEntryId', 'closureId', 'shiftId', 'paymentId', 'receiptId', 'adjustmentId']) if (row[key] != null && String(row[key])) return String(row[key]);
  return null;
}
function parseInvoiceNum(orderId) {
  const m = String(orderId || '').match(/^#INV-(\d+)$/);
  return m ? Number(m[1]) : 0;
}
function mergeThreeWay(base, local, remote, path, conflicts) {
  if (stable(local) === stable(base)) return remote;
  if (stable(remote) === stable(base) || stable(local) === stable(remote)) return local;
  if (base === undefined && Array.isArray(local) && Array.isArray(remote)) base = [];
  if (base === undefined && local && remote && typeof local === 'object' && typeof remote === 'object' && !Array.isArray(local) && !Array.isArray(remote)) base = {};
  if (typeof base === 'number' && typeof local === 'number' && typeof remote === 'number' && /\.(qty|physicalQty|stock)$/.test(path)) {
    return remote + (local - base);
  }
  if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
    const bIds = base.map(recordId); const lIds = local.map(recordId); const rIds = remote.map(recordId);
    if ([...bIds, ...lIds, ...rIds].every(Boolean)) {
      const bm = new Map(base.map(x => [recordId(x), x])); const lm = new Map(local.map(x => [recordId(x), x])); const rm = new Map(remote.map(x => [recordId(x), x]));
      const result = []; const ids = new Set([...bm.keys(), ...lm.keys(), ...rm.keys()]);
      if (path === 'orders') {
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
            // Both offline devices created a different order with the same orderId: preserve BOTH.
            if (!r.uuid || !seenUuids.has(String(r.uuid))) { if (r.uuid) seenUuids.add(String(r.uuid)); result.push(r); }
            if (!l.uuid || (!seenUuids.has(String(l.uuid)) && !remoteByUuid.has(String(l.uuid)))) {
              let nextNum = maxNum + 1;
              let cand = '#INV-' + String(nextNum).padStart(5, '0');
              while (usedIds.has(cand)) { nextNum++; cand = '#INV-' + String(nextNum).padStart(5, '0'); }
              maxNum = nextNum; usedIds.add(cand);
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
          const mergedOrder = mergeThreeWay(b, l, r, `${path}[${id}]`, conflicts);
          if (!mergedOrder.uuid || !seenUuids.has(String(mergedOrder.uuid))) {
            if (mergedOrder.uuid) seenUuids.add(String(mergedOrder.uuid));
            result.push(mergedOrder);
          }
        }
        return result;
      }
      for (const id of ids) {
        const b = bm.get(id), l = lm.get(id), r = rm.get(id);
        if (b === undefined) { result.push(l === undefined ? r : (r === undefined || stable(l) === stable(r) ? l : mergeThreeWay({}, l, r, `${path}[${id}]`, conflicts))); continue; }
        if (l === undefined || r === undefined) {
          if (l === undefined) continue;
          if (r === undefined && stable(l) === stable(b)) continue;
          result.push(l);
          continue;
        }
        result.push(mergeThreeWay(b, l, r, `${path}[${id}]`, conflicts));
      }
      return result;
    }
    // Unkeyed financial/event arrays are append-only sets; never replace a peer's entries.
    const merged = new Map();
    for (const item of [...remote, ...local]) merged.set(stable(item), item);
    return [...merged.values()];
  }
  if (base && local && remote && [base, local, remote].every(x => typeof x === 'object' && !Array.isArray(x))) {
    const out = {}; const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
    for (const key of keys) {
      const merged = mergeThreeWay(base[key], local[key], remote[key], path ? `${path}.${key}` : key, conflicts);
      if (merged !== undefined) out[key] = merged;
    }
    return out;
  }
  return local;
}
function mergeTenantSnapshot(data, restaurantId, operationId) {
  if (data && data.compressed) data = JSON.parse(zlib.inflateRawSync(Buffer.from(data.compressed, 'base64'), { maxOutputLength: 512 * 1024 * 1024 }).toString('utf8'));
  if (!data || !data.before || !data.after || typeof data.before !== 'object' || typeof data.after !== 'object') throw new Error('invalid_merge_payload');
  const remote = readTenantFull(); const conflicts = [];
  const merged = mergeThreeWay(data.before, data.after, remote, '', conflicts);
  if (!writeTenantFull(merged)) throw new Error('merge_write_failed');
  const now = Date.now();
  saveConflictRows(conflicts, restaurantId, operationId, 'snapshot', now);
  return { success: true, conflictCount: conflicts.length };
}
function saveConflictRows(conflicts, restaurantId, operationId, type, now = Date.now()) {
  const insert = db.prepare('INSERT OR IGNORE INTO sync_conflicts(conflict_id,restaurant_id,operation_id,conflict_type,payload,state,created_at) VALUES(?,?,?,?,?,?,?)');
  for (const item of conflicts) {
    const id = crypto.createHash('sha256').update(`${operationId}:${item.path}`).digest('hex');
    insert.run(id, restaurantId, operationId, type, encryptPayload(item), 'open', now);
  }
}
function assignConflictPath(root, pathText, value) {
  const tokens = [...String(pathText).matchAll(/([^.[\]]+)|\[([^\]]+)\]/g)].map((m) => m[1] !== undefined ? m[1] : m[2]);
  if (!tokens.length) throw new Error('invalid_conflict_path');
  let cursor = root;
  for (let i = 0; i < tokens.length - 1; i++) {
    const token = tokens[i], next = tokens[i + 1];
    if (Array.isArray(cursor)) {
      let index = cursor.findIndex((row) => recordId(row) === token);
      if (index < 0) {
        const idField = tokens[0] === 'orders' ? 'orderId' : 'id';
        cursor.push({ [idField]: token }); index = cursor.length - 1;
      }
      cursor = cursor[index];
    } else {
      if (!cursor[token] || typeof cursor[token] !== 'object') cursor[token] = next.startsWith('#') ? [] : {};
      cursor = cursor[token];
    }
  }
  const last = tokens[tokens.length - 1];
  if (Array.isArray(cursor)) {
    const index = cursor.findIndex((row) => recordId(row) === last);
    if (tokens.length === 1) throw new Error('invalid_conflict_path');
    if (value === undefined) { if (index >= 0) cursor.splice(index, 1); }
    else if (index >= 0) cursor[index] = value;
    else cursor.push(value);
  } else if (value === undefined) delete cursor[last];
  else cursor[last] = value;
}
let backupRunning = false;
async function backupServerData() {
  if (backupRunning) return;
  backupRunning = true;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  try {
    const sources = [path.join(DATA_DIR, 'cloud.sqlite'), ...fs.readdirSync(DATA_DIR).filter((name) => /^restaurant-[a-f0-9-]+\.db$/i.test(name)).map((name) => path.join(DATA_DIR, name))];
    for (const source of sources) {
      if (!fs.existsSync(source)) continue;
      const backupDb = new Database(source, { readonly: true, fileMustExist: true });
      try { await backupDb.backup(path.join(BACKUP_DIR, `${path.basename(source)}.${stamp}.bak`)); }
      finally { backupDb.close(); }
    }
    const cutoff = Date.now() - BACKUP_RETENTION_DAYS * 86400000;
    for (const name of fs.readdirSync(BACKUP_DIR)) {
      const full = path.join(BACKUP_DIR, name);
      try { if (fs.statSync(full).mtimeMs < cutoff) fs.unlinkSync(full); } catch (_) {}
    }
    console.log('[Cloud Backup] server databases backed up');
  } catch (e) { console.error('[Cloud Backup] failed:', e.message); }
  finally { backupRunning = false; }
}
function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'restaurant-cloud', time: Date.now() });
  if (req.method === 'GET' && (url.pathname === '/admin' || url.pathname === '/admin-dashboard.html')) {
    const candidates = [path.join(__dirname, 'admin-dashboard.html'), path.join(__dirname, '..', 'admin-dashboard.html')];
    const htmlPath = candidates.find((p) => fs.existsSync(p));
    if (!htmlPath) return send(res, 404, { error: 'admin_dashboard_not_found' });
    const html = fs.readFileSync(htmlPath, 'utf8');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(html);
    return;
  }
  if (req.method === 'GET' && url.pathname === '/v1/licenses/by-device') {
    const deviceId = String(url.searchParams.get('deviceId') || '').trim().slice(0, 200);
    if (!deviceId) return send(res, 400, { error: 'device_id_required' });
    const row = db.prepare('SELECT * FROM restaurants WHERE hub_device_id=?').get(deviceId);
    if (!row) return send(res, 200, { found: false, license: null });
    return send(res, 200, { found: true, license: formatRestaurantLicense(row) });
  }
  const licenseGetMatch = url.pathname.match(/^\/v1\/licenses\/([a-f0-9-]+)$/i);
  if (req.method === 'GET' && licenseGetMatch) {
    const row = db.prepare('SELECT * FROM restaurants WHERE id=?').get(licenseGetMatch[1]);
    if (!row) return send(res, 200, { found: false, license: null });
    return send(res, 200, { found: true, license: formatRestaurantLicense(row) });
  }
  if (req.method === 'POST' && url.pathname === '/v1/licenses/hub-upsert') {
    return body(req, 64 * 1024).then((data) => {
      const hubDeviceId = String(data && (data.hubDeviceId || data.deviceId) || '').trim().slice(0, 200);
      if (!hubDeviceId) return send(res, 400, { error: 'hub_device_required' });
      const row = upsertHubLicenseRecord(hubDeviceId, data || {}, false);
      return send(res, 200, { ok: true, id: row.id, license: formatRestaurantLicense(row) });
    }).catch((e) => send(res, e.status || 400, { error: e.message || 'license_upsert_failed' }));
  }
  if (req.method === 'POST' && url.pathname === '/v1/licenses/activation-requests') {
    return body(req, 64 * 1024).then((data) => {
      const hubDeviceId = String(data && (data.hubDeviceId || data.deviceId) || '').trim().slice(0, 200);
      const deviceId = String(data && (data.deviceId || data.hubDeviceId) || '').trim().slice(0, 200);
      const type = String(data && data.type || 'permanent_activate').trim().slice(0, 64);
      if (!hubDeviceId || !deviceId) return send(res, 400, { error: 'device_id_required' });
      const now = Date.now();
      const resultId = db.transaction(() => {
        upsertHubLicenseRecord(hubDeviceId, data || {}, false);
        const existingPending = db.prepare("SELECT id FROM activation_requests WHERE hub_device_id=? AND type=? AND status='pending' ORDER BY created_at DESC LIMIT 1").get(hubDeviceId, type);
        const id = existingPending ? existingPending.id : crypto.randomUUID();
        const restaurantName = String(data.restaurantName || '').trim().slice(0, 200);
        const branch = String(data.branch || '').trim().slice(0, 200);
        const phone = String(data.phone || '').trim().slice(0, 100);
        const tax = String(data.tax || '').trim().slice(0, 100);
        const adminUsername = String(data.adminUsername || '').trim().slice(0, 200);
        const adminFullName = String(data.adminFullName || '').trim().slice(0, 200);
        const currentAllowed = data.currentAllowed != null ? Math.max(1, Number(data.currentAllowed) || 1) : null;
        const requestedDevicesCount = data.requestedDevicesCount != null ? Math.max(1, Number(data.requestedDevicesCount) || 1) : null;
        const message = String(data.message || '').trim().slice(0, 500);
        if (existingPending) {
          db.prepare(`UPDATE activation_requests SET
            device_id=?, client_device_id=?, restaurant_name=COALESCE(NULLIF(?,''), restaurant_name),
            branch=COALESCE(NULLIF(?,''), branch), phone=COALESCE(NULLIF(?,''), phone),
            tax=COALESCE(NULLIF(?,''), tax), admin_username=COALESCE(NULLIF(?,''), admin_username),
            admin_full_name=COALESCE(NULLIF(?,''), admin_full_name), current_allowed=COALESCE(?, current_allowed),
            requested_devices_count=COALESCE(?, requested_devices_count), message=COALESCE(NULLIF(?,''), message),
            updated_at=? WHERE id=?`).run(
            deviceId, String(data.clientDeviceId || deviceId).slice(0, 200),
            restaurantName, branch, phone, tax, adminUsername, adminFullName,
            currentAllowed, requestedDevicesCount, message, now, id
          );
        } else {
          db.prepare(`INSERT INTO activation_requests(
            id, type, status, device_id, hub_device_id, client_device_id,
            restaurant_name, branch, phone, tax, admin_username, admin_full_name,
            current_allowed, requested_devices_count, message, created_at, updated_at
          ) VALUES(?,?,'pending',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
            id, type, deviceId, hubDeviceId, String(data.clientDeviceId || deviceId).slice(0, 200),
            restaurantName, branch, phone, tax, adminUsername, adminFullName,
            currentAllowed, requestedDevicesCount, message, now, now
          );
        }
        return id;
      })();
      return send(res, 201, { ok: true, id: resultId });
    }).catch((e) => send(res, e.status || 400, { error: e.message || 'activation_request_failed' }));
  }
  if (req.method === 'POST' && url.pathname === '/v1/licenses/linked-devices') {
    return body(req, 128 * 1024).then((data) => {
      const hubDeviceId = String(data && data.hubDeviceId || '').trim().slice(0, 200);
      if (!hubDeviceId || !Array.isArray(data.linkedDevices)) return send(res, 400, { error: 'invalid_linked_devices' });
      const restaurant = db.prepare('SELECT * FROM restaurants WHERE hub_device_id=?').get(hubDeviceId);
      if (!restaurant) return send(res, 404, { error: 'license_not_found' });
      const now = Date.now();
      const cleanList = data.linkedDevices.slice(0, 500).map((d) => ({
        deviceId: String(d && d.deviceId || '').trim().slice(0, 200),
        role: String(d && d.role || '').trim().slice(0, 40),
        ip: String(d && d.ip || '').trim().slice(0, 80),
        hostname: String(d && d.hostname || '').trim().slice(0, 120),
        lastSeen: Number(d && d.lastSeen) || now,
      })).filter((d) => d.deviceId);
      const lanStmt = db.prepare('INSERT INTO lan_devices(restaurant_id,device_id,last_seen) VALUES(?,?,?) ON CONFLICT(restaurant_id,device_id) DO UPDATE SET last_seen=excluded.last_seen');
      db.transaction(() => {
        db.prepare('UPDATE restaurants SET linked_devices_json=?, last_devices_sync_at=?, updated_at=? WHERE id=?')
          .run(JSON.stringify(cleanList), now, now, restaurant.id);
        for (const item of cleanList.slice(0, restaurant.device_limit)) {
          lanStmt.run(restaurant.id, item.deviceId, item.lastSeen);
        }
      })();
      return send(res, 200, { ok: true });
    }).catch((e) => send(res, e.status || 400, { error: e.message || 'sync_linked_devices_failed' }));
  }
  if (req.method === 'POST' && url.pathname === '/v1/devices/claim-employee') {
    const ip = String(req.headers['x-real-ip'] || req.socket && req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
    const now = Date.now();
    const attempt = employeeJoinAttempts.get(ip) || { count: 0, resetAt: now + 15 * 60 * 1000 };
    if (now >= attempt.resetAt) { attempt.count = 0; attempt.resetAt = now + 15 * 60 * 1000; }
    if (attempt.count >= 50) return send(res, 429, { error: 'too_many_join_attempts' });
    return body(req, 32 * 1024).then((data) => {
      const code = String(data.code || '').trim().toUpperCase();
      const deviceId = String(data.deviceId || '').trim().slice(0, 200);
      const username = String(data.username || '').trim().slice(0, 200);
      const password = String(data.password || '');
      if (!/^[A-Z0-9_-]{10,24}$/.test(code) || !deviceId || !username || password.length < 1 || password.length > 1024) {
        attempt.count++; employeeJoinAttempts.set(ip, attempt);
        return send(res, 400, { error: 'invalid_join_request' });
      }
      const invite = db.prepare('SELECT * FROM device_invitations WHERE code_hash=? AND consumed_at IS NULL AND expires_at>?').get(sha(code), now);
      if (!invite) {
        attempt.count++; employeeJoinAttempts.set(ip, attempt);
        return send(res, 401, { error: 'invalid_or_expired_invitation' });
      }
      const restaurant = enforceRestaurantExpiration(db.prepare('SELECT * FROM restaurants WHERE id=?').get(invite.restaurant_id));
      const activeValid = restaurant && restaurant.status === 'active' && (!restaurant.license_ends_at || Number(restaurant.license_ends_at) > now);
      const trialValid = restaurant && restaurant.status === 'trial' && restaurant.trial_ends_at && Number(restaurant.trial_ends_at) > now;
      if (!restaurant || (!activeValid && !trialValid)) return send(res, 403, { error: 'license_inactive' });
      if (JSON.parse(restaurant.services_json).cloud !== true) return send(res, 403, { error: 'cloud_not_licensed' });
      openTenant(restaurant.id);
      const auth = tenantDbApi.authenticateEmployee(username, password);
      if (!auth || !auth.success || String(auth.employee.id) !== String(invite.employee_id)) {
        attempt.count++; employeeJoinAttempts.set(ip, attempt);
        return send(res, 401, { error: 'employee_credentials_invalid' });
      }
      const accessToken = token(); const existing = db.prepare('SELECT id FROM devices WHERE restaurant_id=? AND device_id=?').get(restaurant.id, deviceId);
      const deviceRowId = existing ? existing.id : crypto.randomUUID();
      const claim = db.transaction(() => {
        const currentInvite = db.prepare('SELECT invitation_id FROM device_invitations WHERE invitation_id=? AND consumed_at IS NULL AND expires_at>?').get(invite.invitation_id, Date.now());
        if (!currentInvite) return false;
        const used = db.prepare(`SELECT device_id FROM devices WHERE restaurant_id=? AND active=1
          UNION SELECT device_id FROM lan_devices WHERE restaurant_id=? AND last_seen>?
          UNION SELECT 'invite:' || employee_id FROM device_invitations WHERE restaurant_id=? AND consumed_at IS NULL AND expires_at>? AND invitation_id<>?`)
          .all(restaurant.id, restaurant.id, Date.now() - 30 * 60 * 1000, restaurant.id, Date.now(), invite.invitation_id);
        const seats = new Set(used.map((row) => row.device_id)); seats.add(deviceId);
        if (seats.size > restaurant.device_limit) return false;
        db.prepare('UPDATE device_invitations SET consumed_at=? WHERE invitation_id=? AND consumed_at IS NULL').run(Date.now(), invite.invitation_id);
        db.prepare(`INSERT INTO devices(id,restaurant_id,device_id,token_hash,active,last_seen) VALUES(?,?,?,?,1,?)
          ON CONFLICT(restaurant_id,device_id) DO UPDATE SET token_hash=excluded.token_hash,active=1,last_seen=excluded.last_seen`)
          .run(deviceRowId, restaurant.id, deviceId, sha(accessToken), Date.now());
        return true;
      });
      if (!claim()) return send(res, 409, { error: 'device_limit_reached', deviceLimit: restaurant.device_limit });
      employeeJoinAttempts.delete(ip);
      const formattedLic = formatRestaurantLicense(restaurant);
      return send(res, 200, { accessToken, restaurantId: restaurant.id, restaurantName: restaurant.name,
        revision: revisionFor(restaurant.id), deviceLimit: restaurant.device_limit,
        licenseGrant: { hubDeviceId: restaurant.hub_device_id, status: formattedLic.status, plan: formattedLic.plan, allowedClients: restaurant.device_limit,
          trialStartedAt: formattedLic.trialStartedAt, trialEndsAt: formattedLic.trialEndsAt,
          licenseStartedAt: formattedLic.licenseStartedAt, licenseEndsAt: formattedLic.licenseEndsAt, restaurantName: restaurant.name } });
    }).catch((e) => send(res, e.status || 400, { error: e.message || 'employee_join_failed' }));
  }
  if (req.method === 'POST' && url.pathname === '/admin/restaurants') {
    if (!equal(req.headers['x-admin-key'] || '', ADMIN_KEY)) return send(res, 401, { error: 'unauthorized' });
    return body(req, 256 * 1024).then((data) => {
      const name = String(data.name || data.restaurantName || '').trim();
      const deviceLimit = Number(data.deviceLimit ?? data.allowedClients ?? 2);
      if (!name || !Number.isInteger(deviceLimit) || deviceLimit < 1 || deviceLimit > 500) return send(res, 400, { error: 'invalid_input' });
      const now = Date.now();
      const licenseKey = token(); const id = crypto.randomUUID();
      const services = normalizeServices(data.services || { lan: true, cloud: true });
      const hubDeviceId = String(data.hubDeviceId || '').trim().slice(0, 200) || null;
      const phone = String(data.phone || '').trim().slice(0, 100);
      const branch = String(data.branch || '').trim().slice(0, 200);
      const tax = String(data.tax || '').trim().slice(0, 100);
      const adminUsername = String(data.adminUsername || '').trim().slice(0, 200);
      const adminFullName = String(data.adminFullName || '').trim().slice(0, 200);
      const notes = String(data.notes || '').trim().slice(0, 1000);
      const subUpdates = {};
      applyAdminSubscriptionFields(subUpdates, { status: data.status || 'active', plan: data.plan || (data.status === 'trial' ? 'trial' : 'permanent'), durationDays: data.durationDays ?? data.trialDays, licenseEndsAt: data.licenseEndsAt }, {}, now);
      const status = subUpdates.status || 'active';
      const plan = subUpdates.plan || (status === 'trial' ? 'trial' : 'permanent');
      const trialStartedAt = subUpdates.trial_started_at || (status === 'trial' ? now : null);
      const trialEndsAt = subUpdates.trial_ends_at || (status === 'trial' ? now + (Number(data.trialDays || data.durationDays) || 7) * 86400000 : null);
      const licenseStartedAt = subUpdates.license_started_at || (status === 'active' ? now : null);
      const licenseEndsAt = subUpdates.license_ends_at !== undefined ? subUpdates.license_ends_at : null;
      db.prepare(`INSERT INTO restaurants(
        id,name,license_hash,status,plan,device_limit,services_json,created_at,updated_at,
        trial_started_at,trial_ends_at,license_started_at,license_ends_at,
        hub_device_id,phone,branch,tax,admin_username,admin_full_name,notes
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, name, sha(licenseKey), status, plan, deviceLimit, JSON.stringify(services), now, now,
          trialStartedAt, trialEndsAt, licenseStartedAt, licenseEndsAt,
          hubDeviceId, phone, branch, tax, adminUsername, adminFullName, notes);
      const createdRow = db.prepare('SELECT * FROM restaurants WHERE id=?').get(id);
      return send(res, 201, { restaurantId: id, licenseKey, status, plan, trialEndsAt, licenseEndsAt, deviceLimit, services, license: formatRestaurantLicense(createdRow) });
    }).catch((e) => send(res, e.status || 400, { error: e.message }));
  }
  if (req.method === 'POST' && url.pathname === '/v1/devices/enroll') {
    return body(req, 32 * 1024).then((data) => {
      const deviceId = String(data.deviceId || '').slice(0, 200);
      const licenseKey = String(data.licenseKey || '');
      if (!deviceId || licenseKey.length < 30) return send(res, 400, { error: 'invalid_input' });
      const restaurant = enforceRestaurantExpiration(db.prepare('SELECT * FROM restaurants WHERE license_hash=?').get(sha(licenseKey)));
      const now = Date.now();
      const activeValid = restaurant && restaurant.status === 'active' && (!restaurant.license_ends_at || Number(restaurant.license_ends_at) > now);
      const trialValid = restaurant && restaurant.status === 'trial' && restaurant.trial_ends_at && Number(restaurant.trial_ends_at) > now;
      if (!restaurant || (!activeValid && !trialValid)) return send(res, 403, { error: 'license_invalid_or_expired' });
      const existing = db.prepare('SELECT id FROM devices WHERE restaurant_id=? AND device_id=? AND active=1').get(restaurant.id, deviceId);
      if (!existing) {
        const occupied = db.prepare(`SELECT device_id FROM devices WHERE restaurant_id=? AND active=1
          UNION SELECT device_id FROM lan_devices WHERE restaurant_id=? AND last_seen>?`).all(restaurant.id, restaurant.id, Date.now() - 30 * 60 * 1000);
        const ids = new Set(occupied.map((x) => x.device_id)); ids.add(deviceId);
        if (ids.size > restaurant.device_limit) return send(res, 409, { error: 'device_limit_reached', deviceLimit: restaurant.device_limit });
      }
      const accessToken = token(); const rowId = existing ? existing.id : crypto.randomUUID();
      if (existing) closeTenantEventClients(restaurant.id, deviceId);
      db.prepare(`INSERT INTO devices(id,restaurant_id,device_id,token_hash,active,last_seen) VALUES(?,?,?,?,1,?)
        ON CONFLICT(restaurant_id,device_id) DO UPDATE SET token_hash=excluded.token_hash,active=1,last_seen=excluded.last_seen`)
        .run(rowId, restaurant.id, deviceId, sha(accessToken), Date.now());
      return send(res, 200, { accessToken, restaurantId: restaurant.id, restaurantName: restaurant.name, status: restaurant.status, plan: restaurant.plan, trialEndsAt: restaurant.trial_ends_at || null, licenseEndsAt: restaurant.license_ends_at || null, deviceLimit: restaurant.device_limit, services: JSON.parse(restaurant.services_json) });
    }).catch((e) => send(res, e.status || 400, { error: e.message }));
  }
  if (req.method === 'POST' && (url.pathname === '/v1/devices/enroll-firebase-hub' || url.pathname === '/v1/devices/enroll-hub')) {
    return body(req, 32 * 1024).then(async (data) => {
      const deviceId = String(data.deviceId || '').slice(0, 200);
      const hubDeviceId = String(data.hubDeviceId || '').slice(0, 200);
      if (!deviceId || !hubDeviceId || deviceId !== hubDeviceId) return send(res, 400, { error: 'hub_device_required' });
      const restaurant = enforceRestaurantExpiration(db.prepare('SELECT * FROM restaurants WHERE hub_device_id=?').get(hubDeviceId));
      if (!restaurant) return send(res, 403, { error: 'license_inactive' });
      const now = Date.now();
      const services = normalizeServices(parseJsonSafe(restaurant.services_json, { lan: true, cloud: true }));
      const trialValid = restaurant.status === 'trial' && restaurant.trial_ends_at && Number(restaurant.trial_ends_at) > now;
      const activeValid = restaurant.status === 'active' && (!restaurant.license_ends_at || Number(restaurant.license_ends_at) > now);
      const statusValid = activeValid || trialValid;
      const eligible = statusValid && services.cloud === true && Number(restaurant.device_limit) >= 1;
      if (!eligible) {
        db.prepare('UPDATE devices SET active=0 WHERE restaurant_id=?').run(restaurant.id);
        closeTenantEventClients(restaurant.id);
        const reason = restaurant.status === 'expired'
          ? 'license_expired' : (!services.cloud ? 'cloud_not_licensed' : 'license_inactive');
        return send(res, 403, { error: reason });
      }
      const existing = db.prepare('SELECT id, token_hash FROM devices WHERE restaurant_id=? AND device_id=? AND active=1').get(restaurant.id, deviceId);
      if (!existing) {
        const occupied = db.prepare(`SELECT device_id FROM devices WHERE restaurant_id=? AND active=1
          UNION SELECT device_id FROM lan_devices WHERE restaurant_id=? AND last_seen>?`).all(restaurant.id, restaurant.id, Date.now() - 30 * 60 * 1000);
        const ids = new Set(occupied.map((x) => x.device_id)); ids.add(deviceId);
        if (ids.size > restaurant.device_limit) return send(res, 409, { error: 'device_limit_reached', deviceLimit: restaurant.device_limit });
      }
      const suppliedBearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const reuseExistingToken = !!(existing && suppliedBearer.length >= 30 && equal(existing.token_hash, sha(suppliedBearer)));
      const accessToken = reuseExistingToken ? suppliedBearer : token();
      const rowId = existing ? existing.id : crypto.randomUUID();
      if (existing && !reuseExistingToken) closeTenantEventClients(restaurant.id, deviceId);
      db.prepare(`INSERT INTO devices(id,restaurant_id,device_id,token_hash,active,last_seen) VALUES(?,?,?,?,1,?)
        ON CONFLICT(restaurant_id,device_id) DO UPDATE SET token_hash=excluded.token_hash,active=1,last_seen=excluded.last_seen`)
        .run(rowId, restaurant.id, deviceId, sha(accessToken), Date.now());
      const revision = authoritativeRevision(restaurant.id);
      return send(res, 200, { accessToken, restaurantId: restaurant.id, restaurantName: restaurant.name, status: restaurant.status,
        plan: restaurant.plan, trialEndsAt: restaurant.trial_ends_at || null, licenseEndsAt: restaurant.license_ends_at || null,
        deviceLimit: restaurant.device_limit, services, revision });
    }).catch((e) => send(res, e.status || 503, { error: e.message || 'hub_license_check_failed' }));
  }
  if (req.method === 'GET' && url.pathname === '/admin/overview') {
    if (!equal(req.headers['x-admin-key'] || '', ADMIN_KEY)) return send(res, 401, { error: 'unauthorized' });
    const restaurants = db.prepare('SELECT * FROM restaurants ORDER BY COALESCE(updated_at, created_at) DESC').all();
    const requests = db.prepare('SELECT * FROM activation_requests ORDER BY created_at DESC LIMIT 500').all();
    return send(res, 200, {
      ok: true,
      serverTime: Date.now(),
      licenses: restaurants.map(formatRestaurantLicense),
      requests: requests.map(formatActivationRequest),
    });
  }
  const requestApproveMatch = url.pathname.match(/^\/admin\/requests\/([a-f0-9-]+)\/approve$/i);
  if (req.method === 'POST' && requestApproveMatch) {
    if (!equal(req.headers['x-admin-key'] || '', ADMIN_KEY)) return send(res, 401, { error: 'unauthorized' });
    return body(req, 32 * 1024).then((data) => {
      const reqRow = db.prepare('SELECT * FROM activation_requests WHERE id=?').get(requestApproveMatch[1]);
      if (!reqRow) return send(res, 404, { error: 'request_not_found' });
      const now = Date.now();
      const updatedLicense = db.transaction(() => {
        const hubId = reqRow.hub_device_id || reqRow.device_id;
        let restaurant = upsertHubLicenseRecord(hubId, {
          restaurantName: reqRow.restaurant_name,
          branch: reqRow.branch,
          phone: reqRow.phone,
          tax: reqRow.tax,
          adminUsername: reqRow.admin_username,
          adminFullName: reqRow.admin_full_name,
        }, false);
        if (reqRow.type === 'extra_devices') {
          const baseAllowed = Number(restaurant.device_limit) || Number(reqRow.current_allowed) || 1;
          const extra = Number(reqRow.requested_devices_count) || 1;
          const newTotal = Math.max(1, Math.min(500, Number(data && data.allowedClients) || (baseAllowed + extra)));
          db.prepare('UPDATE restaurants SET device_limit=?, updated_at=? WHERE id=?').run(newTotal, now, restaurant.id);
        } else {
          const curServices = normalizeServices(parseJsonSafe(restaurant.services_json, { lan: true, cloud: true }));
          const nextLimit = Math.max(1, Math.min(500, Number(data && (data.allowedClients ?? data.deviceLimit)) || Number(restaurant.device_limit) || 1));
          const subUpdates = {
            device_limit: nextLimit,
            services_json: JSON.stringify(data && data.services ? normalizeServices(data.services) : { lan: curServices.lan !== false, cloud: true }),
            updated_at: now,
          };
          applyAdminSubscriptionFields(
            subUpdates,
            {
              status: (data && data.status) || 'active',
              plan: (data && data.plan) || (reqRow.type === 'trial_start' && data && data.plan === 'trial' ? 'trial' : 'permanent'),
              durationDays: data && data.durationDays,
              licenseEndsAt: data && data.licenseEndsAt,
              extraTrialDays: data && data.extraTrialDays,
              extendFromCurrent: data && data.extendFromCurrent,
            },
            restaurant,
            now
          );
          if (data && data.notes !== undefined) subUpdates.notes = String(data.notes || '').trim().slice(0, 1000);
          const keys = Object.keys(subUpdates);
          db.prepare('UPDATE restaurants SET ' + keys.map((k) => `${k}=?`).join(',') + ' WHERE id=?')
            .run(...keys.map((k) => subUpdates[k]), restaurant.id);
        }
        db.prepare("UPDATE activation_requests SET status='approved', updated_at=? WHERE id=?").run(now, reqRow.id);
        return db.prepare('SELECT * FROM restaurants WHERE id=?').get(restaurant.id);
      })();
      const formatted = formatRestaurantLicense(updatedLicense);
      publishTenantLicenseChange(updatedLicense.id, formatted);
      return send(res, 200, { ok: true, license: formatted });
    }).catch((e) => send(res, e.status || 400, { error: e.message }));
  }
  const requestDeleteMatch = url.pathname.match(/^\/admin\/requests\/([a-f0-9-]+)$/i);
  if (req.method === 'DELETE' && requestDeleteMatch) {
    if (!equal(req.headers['x-admin-key'] || '', ADMIN_KEY)) return send(res, 401, { error: 'unauthorized' });
    const deleted = db.prepare('DELETE FROM activation_requests WHERE id=?').run(requestDeleteMatch[1]);
    return send(res, deleted.changes ? 200 : 404, { ok: deleted.changes > 0 });
  }
  const deviceAdminMatch = url.pathname.match(/^\/admin\/restaurants\/([a-f0-9-]+)\/devices\/([^/]+)$/i);
  if (req.method === 'DELETE' && deviceAdminMatch) {
    if (!equal(req.headers['x-admin-key'] || '', ADMIN_KEY)) return send(res, 401, { error: 'unauthorized' });
    const targetDeviceId = decodeURIComponent(deviceAdminMatch[2]);
    const changed = db.prepare('UPDATE devices SET active=0 WHERE restaurant_id=? AND device_id=?').run(deviceAdminMatch[1], targetDeviceId);
    db.prepare('DELETE FROM lan_devices WHERE restaurant_id=? AND device_id=?').run(deviceAdminMatch[1], targetDeviceId);
    closeTenantEventClients(deviceAdminMatch[1], targetDeviceId);
    return send(res, 200, { success: true, removed: changed.changes > 0 });
  }
  const licenseAdminMatch = url.pathname.match(/^\/admin\/restaurants\/([a-f0-9-]+)$/i);
  if (req.method === 'GET' && licenseAdminMatch) {
    if (!equal(req.headers['x-admin-key'] || '', ADMIN_KEY)) return send(res, 401, { error: 'unauthorized' });
    const restaurant = db.prepare('SELECT * FROM restaurants WHERE id=?').get(licenseAdminMatch[1]);
    if (!restaurant) return send(res, 404, { error: 'not_found' });
    const devices = db.prepare('SELECT device_id,active,last_seen,\'cloud\' AS source FROM devices WHERE restaurant_id=? UNION ALL SELECT device_id,1,last_seen,\'lan\' FROM lan_devices WHERE restaurant_id=? ORDER BY last_seen DESC').all(restaurant.id, restaurant.id);
    return send(res, 200, { ...formatRestaurantLicense(restaurant), devices });
  }
  if (req.method === 'PATCH' && licenseAdminMatch) {
    if (!equal(req.headers['x-admin-key'] || '', ADMIN_KEY)) return send(res, 401, { error: 'unauthorized' });
    return body(req, 64 * 1024).then((data) => {
      const existing = db.prepare('SELECT * FROM restaurants WHERE id=?').get(licenseAdminMatch[1]);
      if (!existing) return send(res, 404, { error: 'not_found' });
      const now = Date.now();
      const updates = { updated_at: now };
      applyAdminSubscriptionFields(updates, data || {}, existing, now);
      const nextLimit = Number(data.deviceLimit ?? data.allowedClients);
      if (Number.isInteger(nextLimit) && nextLimit > 0 && nextLimit <= 500) updates.device_limit = nextLimit;
      if (data.services && typeof data.services === 'object') updates.services_json = JSON.stringify(normalizeServices(data.services));
      const nextName = String(data.name ?? data.restaurantName ?? '').trim();
      if (nextName) updates.name = nextName.slice(0, 200);
      if (data.branch !== undefined) updates.branch = String(data.branch || '').trim().slice(0, 200);
      if (data.phone !== undefined) updates.phone = String(data.phone || '').trim().slice(0, 100);
      if (data.tax !== undefined) updates.tax = String(data.tax || '').trim().slice(0, 100);
      if (data.adminUsername !== undefined) updates.admin_username = String(data.adminUsername || '').trim().slice(0, 200);
      if (data.adminFullName !== undefined) updates.admin_full_name = String(data.adminFullName || '').trim().slice(0, 200);
      if (data.notes !== undefined) updates.notes = String(data.notes || '').trim().slice(0, 1000);
      if (data.hubDeviceId !== undefined && String(data.hubDeviceId).trim()) updates.hub_device_id = String(data.hubDeviceId).trim().slice(0, 200);
      const keys = Object.keys(updates);
      if (keys.length <= 1) return send(res, 400, { error: 'no_valid_fields' });
      const sql = 'UPDATE restaurants SET ' + keys.map((k) => `${k}=?`).join(',') + ' WHERE id=?';
      const result = db.prepare(sql).run(...keys.map((k) => updates[k]), licenseAdminMatch[1]);
      const updated = db.prepare('SELECT * FROM restaurants WHERE id=?').get(licenseAdminMatch[1]);
      const formatted = formatRestaurantLicense(updated);
      publishTenantLicenseChange(updated.id, formatted);
      if (['blocked', 'expired'].includes(formatted.status) || !formatted.services.cloud) {
        closeTenantEventClients(updated.id);
      }
      return send(res, result.changes ? 200 : 404, { success: result.changes > 0, license: formatted });
    }).catch((e) => send(res, e.status || 400, { error: e.message }));
  }
  if (req.method === 'DELETE' && licenseAdminMatch) {
    if (!equal(req.headers['x-admin-key'] || '', ADMIN_KEY)) return send(res, 401, { error: 'unauthorized' });
    const restaurant = db.prepare('SELECT * FROM restaurants WHERE id=?').get(licenseAdminMatch[1]);
    if (!restaurant) return send(res, 404, { error: 'not_found' });
    publishTenantLicenseChange(restaurant.id, { status: 'blocked', deleted: true });
    closeTenantEventClients(restaurant.id);
    db.transaction(() => {
      db.prepare('DELETE FROM devices WHERE restaurant_id=?').run(restaurant.id);
      db.prepare('DELETE FROM lan_devices WHERE restaurant_id=?').run(restaurant.id);
      db.prepare('DELETE FROM device_invitations WHERE restaurant_id=?').run(restaurant.id);
      db.prepare('DELETE FROM applied_operations WHERE restaurant_id=?').run(restaurant.id);
      db.prepare('DELETE FROM sync_conflicts WHERE restaurant_id=?').run(restaurant.id);
      db.prepare('DELETE FROM tenant_settings WHERE restaurant_id=?').run(restaurant.id);
      db.prepare('DELETE FROM snapshots WHERE restaurant_id=?').run(restaurant.id);
      db.prepare('DELETE FROM tenant_revisions WHERE restaurant_id=?').run(restaurant.id);
      if (restaurant.hub_device_id) db.prepare('DELETE FROM activation_requests WHERE hub_device_id=?').run(restaurant.hub_device_id);
      db.prepare('DELETE FROM restaurants WHERE id=?').run(restaurant.id);
    })();
    return send(res, 200, { ok: true, success: true });
  }
  if (url.pathname.startsWith('/v1/')) {
    const device = authDevice(req);
    if (!device) return send(res, 401, { error: 'device_auth_required' });
    try { assertCloudEnabled(device); }
    catch (e) { return send(res, e.status || 403, { error: e.message }); }
    if (req.method === 'GET' && url.pathname === '/v1/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      res.write('retry: 2000\n\n');
      let clients = tenantEventClients.get(device.restaurant_id);
      if (!clients) tenantEventClients.set(device.restaurant_id, clients = new Set());
      const entry = { res, deviceId: device.device_id };
      clients.add(entry);
      const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
      const current = authoritativeRevision(device.restaurant_id);
      if (current > after) res.write(`event: revision\ndata: ${JSON.stringify({ revision: current })}\n\n`);
      const heartbeat = setInterval(() => { try { res.write(': heartbeat\n\n'); } catch (_) {} }, 20_000);
      const cleanup = () => {
        clearInterval(heartbeat);
        clients.delete(entry);
        if (!clients.size) tenantEventClients.delete(device.restaurant_id);
      };
      req.on('aborted', cleanup); res.on('close', cleanup);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/v1/revision') {
      try { return send(res, 200, { revision: authoritativeRevision(device.restaurant_id) }); }
      catch (e) { console.error('[Cloud revision]', e); return send(res, 500, { error: 'revision_read_failed' }); }
    }
    if (req.method === 'POST' && url.pathname === '/v1/devices/invitations') {
      if (String(device.device_id) !== String(device.hub_device_id || '')) return send(res, 403, { error: 'hub_device_required' });
      return body(req, 32 * 1024).then((data) => {
        const employeeId = String(data.employeeId || '').trim();
        if (!employeeId) return send(res, 400, { error: 'employee_required' });
        openTenant(device.restaurant_id);
        const employee = (tenantDbApi.readFull().employees || []).find((row) => row && String(row.id) === employeeId && row.status !== 'end');
        if (!employee || !tenantDbApi.getEmployeeJoinChallenge(employee.username)) return send(res, 404, { error: 'employee_not_joinable' });
        const now = Date.now();
        const code = crypto.randomBytes(9).toString('base64url').toUpperCase();
        const invitationId = crypto.randomUUID();
        const invite = db.transaction(() => {
          const occupied = db.prepare(`SELECT device_id FROM devices WHERE restaurant_id=? AND active=1
            UNION SELECT device_id FROM lan_devices WHERE restaurant_id=? AND last_seen>?
            UNION SELECT 'invite:' || employee_id FROM device_invitations WHERE restaurant_id=? AND consumed_at IS NULL AND expires_at>? AND employee_id<>?`)
            .all(device.restaurant_id, device.restaurant_id, now - 30 * 60 * 1000, device.restaurant_id, now, employeeId);
          const seats = new Set(occupied.map((row) => row.device_id));
          if (seats.size >= device.device_limit) return false;
          db.prepare('UPDATE device_invitations SET consumed_at=? WHERE restaurant_id=? AND employee_id=? AND consumed_at IS NULL').run(now, device.restaurant_id, employeeId);
          db.prepare('INSERT INTO device_invitations(invitation_id,restaurant_id,employee_id,code_hash,created_by_device,created_at,expires_at) VALUES(?,?,?,?,?,?,?)')
            .run(invitationId, device.restaurant_id, employeeId, sha(code), device.device_id, now, now + 20 * 60 * 1000);
          return true;
        });
        if (!invite()) return send(res, 409, { error: 'device_limit_reached', deviceLimit: device.device_limit });
        return send(res, 201, { code, employeeName: employee.name || employee.username, expiresAt: now + 20 * 60 * 1000 });
      }).catch((e) => send(res, e.status || 400, { error: e.message }));
    }
    if (req.method === 'GET' && url.pathname === '/v1/conflicts') {
      const rows = db.prepare("SELECT conflict_id,operation_id,conflict_type,payload,created_at FROM sync_conflicts WHERE restaurant_id=? AND state='open' ORDER BY created_at LIMIT 200").all(device.restaurant_id);
      return send(res, 200, { conflicts: rows.map((row) => ({ id: row.conflict_id, operationId: row.operation_id, type: row.conflict_type, createdAt: row.created_at, ...decryptPayload(row.payload) })) });
    }
    const resolveMatch = url.pathname.match(/^\/v1\/conflicts\/([a-f0-9]{64})\/resolve$/i);
    if (req.method === 'POST' && resolveMatch) {
      return body(req, 32 * 1024).then((data) => {
        if (!['keep_local', 'keep_server'].includes(data.choice)) return send(res, 400, { error: 'invalid_choice' });
        const conflict = db.prepare("SELECT payload,conflict_type FROM sync_conflicts WHERE restaurant_id=? AND conflict_id=? AND state='open'").get(device.restaurant_id, resolveMatch[1]);
        if (!conflict) return send(res, 404, { error: 'conflict_not_found' });
        // A colliding sale ID also represents a stock deduction. Replacing only its invoice
        // would corrupt inventory, so keep the server sale unless an explicit stock-ledger
        // reconciliation is performed outside this two-choice resolver.
        if (conflict.conflict_type === 'duplicateOrder' && data.choice === 'keep_local') return send(res, 409, { error: 'sale_collision_requires_stock_reconciliation' });
        if (data.choice === 'keep_local') {
          openTenant(device.restaurant_id);
          const payload = decryptPayload(conflict.payload);
          const snapshot = readTenantFull();
          assignConflictPath(snapshot, payload.path, payload.local);
          if (!writeTenantFull(snapshot, { replaceAll: true })) return send(res, 500, { error: 'resolution_failed' });
        }
        const now = Date.now();
        db.prepare("UPDATE sync_conflicts SET state=?,resolved_at=? WHERE restaurant_id=? AND conflict_id=?").run(data.choice, now, device.restaurant_id, resolveMatch[1]);
        const next = revisionFor(device.restaurant_id) + 1; setRevision(device.restaurant_id, next); publishTenantRevision(device.restaurant_id, next);
        return send(res, 200, { success: true, revision: next });
      }).catch((e) => send(res, e.status || 400, { error: e.message }));
    }
    if (req.method === 'POST' && url.pathname === '/v1/lan-presence') {
      return body(req, 64 * 1024).then((data) => {
        if (!Array.isArray(data.deviceIds) || data.deviceIds.length > 500) return send(res, 400, { error: 'invalid_devices' });
        const ids = [...new Set(data.deviceIds.map((x) => String(x || '').slice(0, 200)).filter(Boolean))];
        const activeCloud = db.prepare('SELECT device_id FROM devices WHERE restaurant_id=? AND active=1 UNION SELECT device_id FROM lan_devices WHERE restaurant_id=? AND last_seen>?').all(device.restaurant_id, device.restaurant_id, Date.now() - 30 * 60 * 1000);
        const allIds = new Set(activeCloud.map((x) => x.device_id));
        ids.forEach((x) => allIds.add(x));
        if (allIds.size > device.device_limit) return send(res, 409, { error: 'device_limit_reached', deviceLimit: device.device_limit });
        const now = Date.now();
        const statement = db.prepare('INSERT INTO lan_devices(restaurant_id,device_id,last_seen) VALUES(?,?,?) ON CONFLICT(restaurant_id,device_id) DO UPDATE SET last_seen=excluded.last_seen');
        const tx = db.transaction(() => { for (const id of ids) statement.run(device.restaurant_id, id, now); });
        tx();
        return send(res, 200, { accepted: true, activeDevices: allIds.size, deviceLimit: device.device_limit });
      }).catch((e) => send(res, e.status || 400, { error: e.message }));
    }
    if (req.method === 'GET' && url.pathname === '/v1/database') {
      try {
        openTenant(device.restaurant_id);
        const payload = readTenantFull();
        const revision = authoritativeRevision(device.restaurant_id);
        const manifest = computeSyncManifest(payload, false);
        return send(res, 200, { revision, payload, localSettings: readTenantSettings(device.restaurant_id), manifest });
      } catch (e) { console.error(e); return send(res, 500, { error: 'database_read_failed' }); }
    }
    if (req.method === 'PUT' && url.pathname === '/v1/database/bootstrap') {
      return body(req, 150 * 1024 * 1024).then((data) => {
        if (!data || !data.payload || typeof data.payload !== 'object') return send(res, 400, { error: 'invalid_snapshot' });
        openTenant(device.restaurant_id);
        const existingRevision = authoritativeRevision(device.restaurant_id);
        if (existingRevision !== 0) return send(res, 409, { error: 'database_already_initialized', revision: existingRevision });
        const initialDb = data.payload.database || data.payload;
        let imported = false;
        try {
          imported = tenantDbApi.runInTransaction(() => {
            if (tenantDbApi.getMaxCloudOperationRevision() !== 0) return false;
            const ok = writeTenantFull(initialDb, { replaceAll: true });
            if (!ok) throw new Error('database_import_failed');
            if (data.payload.database && data.payload.localSettings) writeTenantSettings(device.restaurant_id, data.payload.localSettings);
            tenantDbApi.recordCloudOperationReceipt('__bootstrap__', 1, { success: true }, sha(stable({ kind: 'bootstrap', restaurantId: device.restaurant_id })));
            return true;
          });
        } catch (e) { return send(res, 500, { error: e.message || 'database_import_failed' }); }
        if (!imported) return send(res, 409, { error: 'database_already_initialized', revision: authoritativeRevision(device.restaurant_id) });
        setRevision(device.restaurant_id, 1);
        publishTenantRevision(device.restaurant_id, 1);
        return send(res, 200, { revision: 1 });
      }).catch((e) => send(res, e.status || 400, { error: e.message }));
    }
    if (req.method === 'GET' && url.pathname === '/v1/operations/status') {
      const opId = String(url.searchParams.get('operationId') || '');
      if (!/^[a-f0-9-]{36}$/i.test(opId)) return send(res, 400, { error: 'invalid_operation' });
      openTenant(device.restaurant_id);
      const receipt = tenantDbApi.getCloudOperationReceipt(opId);
      const currentRevision = authoritativeRevision(device.restaurant_id);
      if (receipt) {
        return send(res, 200, { applied: true, result: receipt.result, revision: receipt.revision, requestHash: receipt.requestHash || '', currentRevision });
      }
      const ctrl = db.prepare('SELECT revision,result_json FROM applied_operations WHERE restaurant_id=? AND operation_id=?').get(device.restaurant_id, opId);
      if (ctrl) {
        let parsed = { success: true };
        try { parsed = JSON.parse(ctrl.result_json); } catch (_) {}
        return send(res, 200, { applied: true, result: parsed, revision: ctrl.revision, requestHash: '', currentRevision });
      }
      return send(res, 200, { applied: false, currentRevision });
    }
    if (req.method === 'POST' && url.pathname === '/v1/operations/status-batch') {
      return body(req, 512 * 1024).then((data) => {
        const rawIds = Array.isArray(data && data.operationIds) ? data.operationIds : [];
        const ids = [...new Set(rawIds.map((x) => String(x || '').trim()).filter((x) => /^[a-f0-9-]{36}$/i.test(x)))].slice(0, 500);
        openTenant(device.restaurant_id);
        const currentRevision = authoritativeRevision(device.restaurant_id);
        const tenantReceipts = ids.length ? tenantDbApi.getCloudOperationReceiptsBatch(ids) : {};
        const statuses = {};
        const missingIds = [];
        for (const id of ids) {
          if (tenantReceipts[id]) {
            statuses[id] = { applied: true, revision: tenantReceipts[id].revision, result: tenantReceipts[id].result, requestHash: tenantReceipts[id].requestHash || '' };
          } else {
            missingIds.push(id);
          }
        }
        if (missingIds.length) {
          const placeholders = missingIds.map(() => '?').join(',');
          const ctrlRows = db.prepare(`SELECT operation_id,revision,result_json FROM applied_operations WHERE restaurant_id=? AND operation_id IN (${placeholders})`).all(device.restaurant_id, ...missingIds);
          const ctrlMap = new Map();
          for (const row of ctrlRows) {
            let parsed = { success: true };
            try { parsed = JSON.parse(row.result_json); } catch (_) {}
            ctrlMap.set(row.operation_id, { applied: true, revision: row.revision, result: parsed, requestHash: '' });
          }
          for (const id of missingIds) {
            statuses[id] = ctrlMap.get(id) || { applied: false };
          }
        }
        return send(res, 200, { currentRevision, statuses });
      }).catch((e) => send(res, e.status || 400, { error: e.message }));
    }
    if (req.method === 'POST' && url.pathname === '/v1/sync/verify') {
      return body(req, 10 * 1024 * 1024).then((data) => {
        openTenant(device.restaurant_id);
        const serverRevision = authoritativeRevision(device.restaurant_id);
        const serverData = readTenantFull();
        const serverManifest = computeSyncManifest(serverData, true);
        const now = Date.now();

        const clientRevision = Number(data && data.revision) || 0;
        const clientOverallHash = String((data && data.overallHash) || '');
        const clientTables = (data && data.tables && typeof data.tables === 'object') ? data.tables : {};
        const clientOrders = Array.isArray(data && data.orderFingerprints) ? data.orderFingerprints : [];
        const outbox = (data && data.outboxSummary && typeof data.outboxSummary === 'object') ? data.outboxSummary : {};

        const serverByUuid = new Map();
        const serverById = new Map();
        for (const o of serverManifest.orderFingerprints) {
          if (o.u) serverByUuid.set(o.u, o);
          if (o.id) serverById.set(o.id, o);
          if (o.orig && !serverById.has(o.orig)) serverById.set(o.orig, o);
        }
        const clientByUuid = new Map();
        const clientById = new Map();
        const missingOnServerOrders = [];
        const mismatchedOrders = [];
        for (const co of clientOrders) {
          if (!co || typeof co !== 'object') continue;
          const cu = String(co.u || '');
          const cid = String(co.id || '');
          if (cu) clientByUuid.set(cu, co);
          if (cid) clientById.set(cid, co);
          const match = (cu && serverByUuid.get(cu)) || (cid && serverById.get(cid));
          if (!match) {
            missingOnServerOrders.push({ orderId: cid, uuid: cu });
          } else if (co.h && match.h && co.h !== match.h) {
            mismatchedOrders.push({
              orderId: match.id,
              clientOrderId: cid,
              uuid: cu || match.u,
              clientEditVersion: Number(co.ev) || 0,
              serverEditVersion: Number(match.ev) || 0
            });
          }
        }
        const missingOnClientOrders = [];
        for (const so of serverManifest.orderFingerprints) {
          const matched = (so.u && clientByUuid.has(so.u)) || (so.id && clientById.has(so.id)) || (so.orig && clientById.has(so.orig));
          if (!matched) missingOnClientOrders.push({ orderId: so.id, uuid: so.u });
        }

        const mismatchedTables = [];
        const tableNames = new Set([...Object.keys(serverManifest.tables), ...Object.keys(clientTables)]);
        for (const tbl of [...tableNames].sort()) {
          const sInfo = serverManifest.tables[tbl] || { count: 0, hash: '' };
          const cInfo = clientTables[tbl] || { count: 0, hash: '' };
          if (Number(sInfo.count) !== Number(cInfo.count) || String(sInfo.hash) !== String(cInfo.hash)) {
            mismatchedTables.push({
              table: tbl,
              clientCount: Number(cInfo.count) || 0,
              serverCount: Number(sInfo.count) || 0,
              clientHash: String(cInfo.hash || ''),
              serverHash: String(sInfo.hash || '')
            });
          }
        }

        const pendingCount = Number(outbox.pending) || 0;
        const failedCount = Number(outbox.failed) || 0;
        const oldestPendingAt = Number(outbox.oldestPendingAt) || 0;
        const inSync = clientRevision === serverRevision
          && clientOverallHash === serverManifest.overallHash
          && missingOnServerOrders.length === 0
          && missingOnClientOrders.length === 0
          && mismatchedOrders.length === 0
          && mismatchedTables.length === 0
          && pendingCount === 0;

        try {
          db.prepare(`UPDATE devices
            SET sync_revision=?, sync_hash=?, sync_pending_count=?, sync_failed_count=?,
                sync_oldest_pending_at=?, sync_verified_at=?, sync_in_sync=?, sync_meta_json=?
            WHERE id=?`)
            .run(
              clientRevision, clientOverallHash, pendingCount, failedCount,
              oldestPendingAt, now, inSync ? 1 : 0,
              JSON.stringify(data && data.syncMeta ? data.syncMeta : {}),
              device.id
            );
        } catch (_) {}

        const openConflicts = db.prepare("SELECT count(*) AS n FROM sync_conflicts WHERE restaurant_id=? AND state='open'").get(device.restaurant_id)?.n || 0;
        const allDevices = db.prepare(`SELECT device_id, last_seen, sync_revision, sync_hash, sync_pending_count, sync_failed_count, sync_oldest_pending_at, sync_verified_at, sync_in_sync
          FROM devices WHERE restaurant_id=? AND active=1`).all(device.restaurant_id);
        const peerDevices = allDevices.map((d) => {
          const isSelf = String(d.device_id) === String(device.device_id);
          const dRev = Number(d.sync_revision) || 0;
          const dHash = String(d.sync_hash || '');
          const dPending = Number(d.sync_pending_count) || 0;
          const dFailed = Number(d.sync_failed_count) || 0;
          const dVerified = Boolean(d.sync_in_sync) && dRev === serverRevision && dHash === serverManifest.overallHash && dPending === 0;
          return {
            deviceId: String(d.device_id),
            isSelf,
            isHub: String(d.device_id) === String(device.hub_device_id || ''),
            lastSeen: Number(d.last_seen) || 0,
            online: (now - (Number(d.last_seen) || 0)) < 2 * 60 * 1000,
            localRevision: dRev,
            pendingCount: dPending,
            failedCount: dFailed,
            oldestPendingAt: Number(d.sync_oldest_pending_at) || 0,
            verifiedSynced: dVerified,
            hashMatchesServer: dHash === serverManifest.overallHash,
            lastVerifiedAt: Number(d.sync_verified_at) || 0
          };
        });
        const allDevicesSynced = peerDevices.length > 0 && peerDevices.every((p) => p.verifiedSynced);

        return send(res, 200, {
          inSync,
          serverRevision,
          clientRevision,
          serverOverallHash: serverManifest.overallHash,
          clientOverallHash,
          serverCounts: serverManifest.counts,
          missingOnServerOrders,
          missingOnClientOrders,
          mismatchedOrders,
          mismatchedTables,
          openConflicts,
          peerDevices,
          allDevicesSynced,
          checkedAt: now
        });
      }).catch((e) => send(res, e.status || 400, { error: e.message }));
    }
    if (req.method === 'POST' && url.pathname === '/v1/operations') {
      const opReqStart = Date.now();
      return body(req, 150 * 1024 * 1024).then((data) => {
        if (!data || !Number.isInteger(data.baseRevision) || !Array.isArray(data.args) || !/^[a-f0-9-]{36}$/i.test(String(data.operationId || ''))) return send(res, 400, { error: 'invalid_operation' });
        openTenant(device.restaurant_id);
        const requestHash = sha(stable({ operation: data.operation, args: data.args, before: data.before }));
        const tenantPrior = tenantDbApi.getCloudOperationReceipt(data.operationId);
        if (tenantPrior) {
          if (tenantPrior.requestHash && tenantPrior.requestHash !== requestHash) return send(res, 409, { error: 'idempotency_key_reused' });
          const repairedRevision = authoritativeRevision(device.restaurant_id);
          db.prepare('INSERT OR IGNORE INTO applied_operations(restaurant_id,operation_id,revision,result_json) VALUES(?,?,?,?)')
            .run(device.restaurant_id, data.operationId, tenantPrior.revision, JSON.stringify(tenantPrior.result));
          return send(res, 200, { result: tenantPrior.result, revision: tenantPrior.revision, currentRevision: repairedRevision, duplicate: true });
        }
        const prior = db.prepare('SELECT revision,result_json FROM applied_operations WHERE restaurant_id=? AND operation_id=?').get(device.restaurant_id, data.operationId);
        if (prior) return send(res, 200, { result: JSON.parse(prior.result_json), revision: prior.revision, currentRevision: authoritativeRevision(device.restaurant_id), duplicate: true });
        const current = authoritativeRevision(device.restaurant_id);
        const autoMergeOperations = new Set(['saveOrder', 'saveProduct', 'saveCategory', 'savePromotion', 'deletePromotion', 'mergeSnapshot', 'updateOrder', 'saveInventoryItem', 'appendDayClosure']);
        if (current !== data.baseRevision && !autoMergeOperations.has(data.operation)) return send(res, 409, { error: 'revision_conflict', revision: current });
        const operations = {
          saveOrder: (a) => tenantDbApi.saveOrder(a[0]),
          updateOrder: (a) => tenantDbApi.updateOrder(a[0]),
          saveProduct: (a) => tenantDbApi.saveProduct(a[0]),
          saveCategory: (a) => tenantDbApi.saveCategory(a[0]),
          saveInventoryItem: (a) => tenantDbApi.saveInventoryItem(a[0]),
          savePromotion: (a) => tenantDbApi.savePromotion(a[0]),
          deletePromotion: (a) => tenantDbApi.deletePromotion(a[0]),
          appendDayClosure: (a) => tenantDbApi.appendDayClosure(a[0], a[1]),
          writeFull: (a) => writeTenantFull(a[0]),
          mergeSnapshot: (a) => mergeTenantSnapshot(a[0], device.restaurant_id, data.operationId),
        };
        let execute = operations[data.operation];
        if (!execute) return send(res, 400, { error: 'operation_not_allowed' });
        let result;
        let next;
        try {
          const applied = tenantDbApi.runInTransaction(() => {
            const retryReceipt = tenantDbApi.getCloudOperationReceipt(data.operationId);
            if (retryReceipt) {
              if (retryReceipt.requestHash && retryReceipt.requestHash !== requestHash) return { idempotencyMismatch: true };
              return { duplicate: true, result: retryReceipt.result, revision: retryReceipt.revision };
            }
            const transactionCurrent = authoritativeRevision(device.restaurant_id);
            if (transactionCurrent !== data.baseRevision && !autoMergeOperations.has(data.operation)) {
              return { conflict: true, revision: transactionCurrent };
            }

            let operationResult;
            if (transactionCurrent !== data.baseRevision && data.operation === 'appendDayClosure') {
              const summary = data.args[0] || {};
              const remote = tenantDbApi.getDayClosureDetail(summary.id);
              if (remote) {
                const different = stable(remote.shifts || []) !== stable(data.args[1] || []);
                if (different) saveConflictRows([{ path: `day_closure_details[${summary.id}].shifts`, base: null, local: data.args[1] || [], remote: remote.shifts || [] }], device.restaurant_id, data.operationId, 'dayClosure');
                operationResult = { success: true, duplicate: true, conflictCount: different ? 1 : 0 };
              } else operationResult = execute(data.args);
            } else if (transactionCurrent !== data.baseRevision && ['updateOrder', 'saveInventoryItem'].includes(data.operation)) {
              const local = data.args[0]; const remoteRows = data.operation === 'updateOrder' ? tenantDbApi.getOrders(0) : tenantDbApi.getInventory();
              const remote = remoteRows.find((x) => {
                if (data.operation === 'updateOrder') {
                  if (local.uuid && x.uuid && String(x.uuid) === String(local.uuid)) return true;
                  return String(x.orderId) === String(local.orderId) && (!local.uuid || !x.uuid);
                }
                return ((local.id && String(x.id) === String(local.id)) || (local.sku && x.sku === local.sku && (x.warehouseId || 'main') === (local.warehouseId || 'main')) || (local.name && x.name === local.name && (x.warehouseId || 'main') === (local.warehouseId || 'main')));
              });
              const conflicts = [];
              const rowPath = data.operation === 'updateOrder' ? `orders[${(remote && remote.orderId) || local.orderId}]` : `inventory[${local.id || local.sku || local.name}]`;
              if (data.before && !remote) {
                conflicts.push({ path: rowPath, base: data.before, local, remote: undefined });
                saveConflictRows(conflicts, device.restaurant_id, data.operationId, data.operation);
                operationResult = { success: true, conflictCount: 1, serverDeletionPreserved: true };
              } else {
                const merged = mergeThreeWay(data.before || {}, local, remote || {}, rowPath, conflicts);
                if (data.operation === 'updateOrder' && remote && remote.orderId) merged.orderId = remote.orderId;
                saveConflictRows(conflicts, device.restaurant_id, data.operationId, data.operation);
                data.args[0] = merged;
                operationResult = execute(data.args);
              }
            } else operationResult = execute(data.args);

            if (typeof operationResult === 'undefined') operationResult = execute(data.args);
            if (data.operation === 'saveOrder' && operationResult && operationResult.duplicate) {
              if (operationResult.idempotent) {
                operationResult = {
                  success: true,
                  duplicate: true,
                  idempotent: true,
                  orderId: operationResult.orderId || (data.args[0] && data.args[0].orderId),
                  ...(operationResult.reassigned ? { reassigned: true, originalOrderId: operationResult.originalOrderId } : {})
                };
              } else {
                const submitted = data.args[0] || {};
                const saved = tenantDbApi.getOrders(0).find((x) => String(x.orderId) === String(submitted.orderId));
                const sameSubmittedFields = saved && Object.keys(submitted).every((key) => stable(saved[key]) === stable(submitted[key]));
                if (saved && !sameSubmittedFields) {
                  saveConflictRows([{ path: `orders[${submitted.orderId}]`, base: null, local: submitted, remote: saved }], device.restaurant_id, data.operationId, 'duplicateOrder');
                }
                operationResult = { success: true, duplicate: true, orderId: submitted.orderId };
              }
            }
            if (operationResult === false || (operationResult && operationResult.success === false)) return { rejected: true, result: operationResult };

            const committedRevision = transactionCurrent + 1;
            tenantDbApi.recordCloudOperationReceipt(data.operationId, committedRevision, operationResult, requestHash);
            return { result: operationResult, revision: committedRevision };
          });

          if (applied.duplicate) return send(res, 200, { result: applied.result, revision: applied.revision, currentRevision: authoritativeRevision(device.restaurant_id), duplicate: true });
          if (applied.idempotencyMismatch) return send(res, 409, { error: 'idempotency_key_reused' });
          if (applied.conflict) return send(res, 409, { error: 'revision_conflict', revision: applied.revision });
          if (applied.rejected) return send(res, 409, { error: 'operation_rejected', result: applied.result });
          result = applied.result;
          next = applied.revision;
        } catch (e) {
          console.error('[Cloud operation]', data.operation, e);
          return send(res, 400, { error: 'operation_failed' });
        }

        const commit = db.transaction(() => {
          setRevision(device.restaurant_id, Math.max(revisionFor(device.restaurant_id), next));
          db.prepare('INSERT OR IGNORE INTO applied_operations(restaurant_id,operation_id,revision,result_json) VALUES(?,?,?,?)').run(device.restaurant_id, data.operationId, next, JSON.stringify(result));
        });
        commit();
        publishTenantRevision(device.restaurant_id, next);
        console.log('[SERVER op]', device.device_id, data.operation, data.operationId, 'rev:', next, 'ms:', Date.now() - opReqStart);
        return send(res, 200, { result, revision: next });
      }).catch((e) => send(res, e.status || 400, { error: e.message }));
    }
    if (req.method === 'POST' && url.pathname === '/v1/settings') {
      return body(req, 150 * 1024 * 1024).then((data) => {
        const current = authoritativeRevision(device.restaurant_id);
        if (!data || !Number.isInteger(data.baseRevision) || !['setItem', 'removeItem', 'clear'].includes(data.action) || !/^[a-f0-9-]{36}$/i.test(String(data.operationId || ''))) return send(res, 400, { error: 'invalid_setting_operation' });
        const prior = db.prepare('SELECT revision FROM applied_operations WHERE restaurant_id=? AND operation_id=?').get(device.restaurant_id, data.operationId);
        if (prior) return send(res, 200, { revision: prior.revision, currentRevision: current, duplicate: true });
        const now = Date.now(); const next = current + 1;
        const commit = db.transaction(() => {
          if (data.action === 'setItem') {
            const key = String(data.key || '');
            if (key.length > 256 || protectedSettingKey(key) || typeof data.value !== 'string') throw Object.assign(new Error('invalid_setting'), { status: 400 });
            db.prepare('INSERT INTO tenant_settings(restaurant_id,setting_key,encrypted_value,updated_at) VALUES(?,?,?,?) ON CONFLICT(restaurant_id,setting_key) DO UPDATE SET encrypted_value=excluded.encrypted_value,updated_at=excluded.updated_at').run(device.restaurant_id, key, encryptPayload(data.value), now);
          } else if (data.action === 'removeItem') {
            const key = String(data.key || '');
            if (!protectedSettingKey(key)) db.prepare('DELETE FROM tenant_settings WHERE restaurant_id=? AND setting_key=?').run(device.restaurant_id, key);
          } else db.prepare('DELETE FROM tenant_settings WHERE restaurant_id=?').run(device.restaurant_id);
          setRevision(device.restaurant_id, next);
          db.prepare('INSERT INTO applied_operations(restaurant_id,operation_id,revision,result_json) VALUES(?,?,?,?)').run(device.restaurant_id, data.operationId, next, JSON.stringify({ success: true }));
        });
        try { commit(); } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        publishTenantRevision(device.restaurant_id, next);
        return send(res, 200, { revision: next });
      }).catch((e) => send(res, e.status || 400, { error: e.message }));
    }
    if (req.method === 'GET' && url.pathname === '/v1/snapshot') {
      const row = db.prepare('SELECT revision,payload,updated_at FROM snapshots WHERE restaurant_id=?').get(device.restaurant_id);
      try { return send(res, 200, row ? { revision: row.revision, payload: decryptPayload(row.payload), updatedAt: row.updated_at } : { revision: 0, payload: null }); }
      catch (_) { return send(res, 500, { error: 'snapshot_decryption_failed' }); }
    }
    if (req.method === 'PUT' && url.pathname === '/v1/snapshot') {
      if (JSON.parse(device.services_json).cloud !== true) return send(res, 403, { error: 'cloud_not_licensed' });
      return body(req, 150 * 1024 * 1024).then((data) => {
        if (!data || !Number.isInteger(data.baseRevision) || !data.payload || typeof data.payload !== 'object') return send(res, 400, { error: 'invalid_snapshot' });
        const current = db.prepare('SELECT revision FROM snapshots WHERE restaurant_id=?').get(device.restaurant_id);
        const revision = current ? current.revision : 0;
        if (revision !== data.baseRevision) return send(res, 409, { error: 'revision_conflict', revision });
        const next = revision + 1; const now = Date.now();
        db.prepare(`INSERT INTO snapshots(restaurant_id,revision,payload,updated_at) VALUES(?,?,?,?)
          ON CONFLICT(restaurant_id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated_at=excluded.updated_at`)
          .run(device.restaurant_id, next, encryptPayload(data.payload), now);
        return send(res, 200, { revision: next, updatedAt: now });
      }).catch((e) => send(res, e.status || 400, { error: e.message }));
    }
    return send(res, 404, { error: 'not_found' });
  }
  return send(res, 404, { error: 'not_found' });
}
function sweepExpiredRestaurants() {
  try {
    const now = Date.now();
    const expiredRows = db.prepare(`
      SELECT * FROM restaurants
      WHERE (status='active' AND license_ends_at IS NOT NULL AND license_ends_at > 0 AND license_ends_at <= ?)
         OR (status='trial' AND trial_ends_at IS NOT NULL AND trial_ends_at > 0 AND trial_ends_at <= ?)
    `).all(now, now);
    for (const row of expiredRows) {
      enforceRestaurantExpiration(row);
    }
  } catch (_) {}
}
http.createServer((req, res) => {
  Promise.resolve().then(() => route(req, res)).catch((e) => { console.error(e); if (!res.headersSent) send(res, 500, { error: 'internal_error' }); });
}).listen(PORT, '127.0.0.1', () => console.log(`Cloud API listening on 127.0.0.1:${PORT}`));
setInterval(() => sweepExpiredRestaurants(), 15 * 1000).unref();
setTimeout(() => backupServerData(), 60 * 1000).unref();
setInterval(() => backupServerData(), BACKUP_INTERVAL_MS).unref();
