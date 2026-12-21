'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const crypto = require('crypto');

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const LONG_TRANSFER_TIMEOUT_MS = 360_000; // 6 minutes — tolerates 5+ min slow uploads/downloads
const SSE_HEARTBEAT_TIMEOUT_MS = 65_000;  // Server heartbeats every 20s

function normalizeEndpoint(value) {
  const url = new URL(String(value || '').trim());
  if (url.hostname.toLowerCase() === 'mr-smart.basmasoft.com' && !url.port) url.port = '8443';
  return url.toString().replace(/\/+$/, '');
}

class CloudClient {
  constructor(app, safeStorage) {
    const userDataDir = app.getPath('userData');
    this.file = path.join(userDataDir, 'cloud-link.json');
    this.fileBackup = path.join(userDataDir, 'cloud-link.json.bak');
    this.credentialsFile = path.join(userDataDir, 'cloud-credentials.json');
    this.credentialsBackupFile = path.join(userDataDir, 'cloud-credentials.json.bak');
    this.safeStorage = safeStorage;
    this._mutationQueue = Promise.resolve();
    this._activeRequests = new Set();
    this._lastGoodCredentials = null;
  }
  _tryReadJson(filePath) {
    try {
      if (!filePath || !fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, 'utf8').replace(/\u0000+$/g, '').trim();
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }
  _decryptSecret(secretB64) {
    if (!secretB64 || typeof secretB64 !== 'string') return '';
    try {
      const buf = Buffer.from(secretB64, 'base64');
      if (!buf.length || !this.safeStorage || !this.safeStorage.isEncryptionAvailable()) return '';
      return this.safeStorage.decryptString(buf);
    } catch (_) {
      return '';
    }
  }
  _durableWriteFile(targetPath, json) {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const buf = Buffer.from(json, 'utf8');
    const temp = `${targetPath}.tmp.${process.pid}`;
    let lastErr = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const fd = fs.openSync(temp, 'w', 0o600);
        try {
          let written = 0;
          while (written < buf.length) {
            written += fs.writeSync(fd, buf, written, buf.length - written);
          }
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
        fs.renameSync(temp, targetPath);
        return;
      } catch (e) {
        lastErr = e;
        try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (_) {}
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(e && e.code)) throw e;
        const until = Date.now() + 20 * (attempt + 1);
        while (Date.now() < until) { /* short synchronous backoff */ }
      }
    }
    try {
      const fd = fs.openSync(targetPath, 'w', 0o600);
      try {
        let written = 0;
        while (written < buf.length) {
          written += fs.writeSync(fd, buf, written, buf.length - written);
        }
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    } catch (_) {
      throw lastErr;
    }
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (_) {}
  }
  load() {
    const primaryState = this._tryReadJson(this.file);
    const backupState = primaryState ? null : this._tryReadJson(this.fileBackup);
    const stateObj = primaryState || backupState || {};

    const primaryCreds = this._tryReadJson(this.credentialsFile);
    const backupCreds = primaryCreds ? null : this._tryReadJson(this.credentialsBackupFile);

    const candidates = [primaryCreds, backupCreds, primaryState, backupState].filter(Boolean);
    let endpoint = '';
    let restaurantId = '';
    let accessToken = '';
    let recoveredFromBackup = false;

    for (const cand of candidates) {
      const tok = this._decryptSecret(cand.secret);
      if (tok) {
        endpoint = cand.endpoint ? normalizeEndpoint(cand.endpoint) : '';
        restaurantId = String(cand.restaurantId || '');
        accessToken = tok;
        if (cand !== primaryState || !primaryCreds) recoveredFromBackup = true;
        break;
      }
    }

    if (!accessToken && this._lastGoodCredentials && this._lastGoodCredentials.accessToken) {
      endpoint = this._lastGoodCredentials.endpoint;
      restaurantId = this._lastGoodCredentials.restaurantId;
      accessToken = this._lastGoodCredentials.accessToken;
      recoveredFromBackup = true;
    }

    if (!accessToken) {
      return { endpoint: '', restaurantId: '', revision: 0, needsPull: false, accessToken: '' };
    }

    const revision = primaryState && primaryState.restaurantId === restaurantId
      ? (Number(primaryState.revision) || 0)
      : (backupState && backupState.restaurantId === restaurantId ? (Number(backupState.revision) || 0) : 0);
    const needsPull = Boolean(
      (primaryState && primaryState.restaurantId === restaurantId ? primaryState.needsPull : false) ||
      (!primaryState && Boolean(accessToken))
    );

    const result = { endpoint, restaurantId, revision, needsPull, accessToken };

    // Auto-migrate legacy cloud-link.json into durable immutable cloud-credentials.json + .bak,
    // or auto-repair a power-loss-corrupted cloud-link.json / cloud-credentials.json without dropping sync.
    const needsCredRepair = !primaryCreds || !this._decryptSecret(primaryCreds.secret) || !fs.existsSync(this.credentialsBackupFile);
    if (recoveredFromBackup || needsCredRepair) {
      try {
        this._persistCredentialsIfNeeded(result, needsCredRepair);
        if (!primaryState || !this._decryptSecret(primaryState.secret)) {
          result.needsPull = true;
          const repairedJson = JSON.stringify({
            endpoint: result.endpoint,
            restaurantId: result.restaurantId,
            revision: result.revision,
            needsPull: true,
            secret: this.safeStorage.encryptString(result.accessToken).toString('base64')
          });
          this._durableWriteFile(this.file, repairedJson);
          try { this._durableWriteFile(this.fileBackup, repairedJson); } catch (_) {}
          console.warn('[CloudClient] Auto-recovered corrupted cloud-link.json from durable credentials backup');
        }
      } catch (_) {}
    }

    this._lastGoodCredentials = { endpoint, restaurantId, accessToken };
    return result;
  }
  _persistCredentialsIfNeeded(state, forceWrite = false) {
    if (!state || !state.accessToken || !state.endpoint || !state.restaurantId) return;
    const prev = this._lastGoodCredentials;
    const credsMissing = !fs.existsSync(this.credentialsFile) || !fs.existsSync(this.credentialsBackupFile);
    const credsChanged = !prev ||
      prev.endpoint !== state.endpoint ||
      prev.restaurantId !== state.restaurantId ||
      prev.accessToken !== state.accessToken;
    if (!forceWrite && !credsMissing && !credsChanged) return;
    const secret = this.safeStorage && this.safeStorage.isEncryptionAvailable()
      ? this.safeStorage.encryptString(state.accessToken).toString('base64') : '';
    if (!secret) throw new Error('تعذر تشفير رمز الاتصال على هذا الجهاز');
    const credJson = JSON.stringify({
      endpoint: normalizeEndpoint(state.endpoint),
      restaurantId: state.restaurantId,
      secret,
      savedAt: Date.now()
    });
    this._durableWriteFile(this.credentialsFile, credJson);
    try { this._durableWriteFile(this.credentialsBackupFile, credJson); } catch (_) {}
  }
  save(state) {
    const normalizedEndpoint = normalizeEndpoint(state.endpoint);
    const secret = state.accessToken && this.safeStorage.isEncryptionAvailable()
      ? this.safeStorage.encryptString(state.accessToken).toString('base64') : '';
    if (state.accessToken && !secret) throw new Error('تعذر تشفير رمز الاتصال على هذا الجهاز');
    const normalizedState = {
      endpoint: normalizedEndpoint,
      restaurantId: state.restaurantId,
      revision: state.revision || 0,
      needsPull: Boolean(state.needsPull),
      accessToken: state.accessToken || ''
    };
    // Persist immutable credentials ONCE (only on enrollment or change) with fsync + .bak mirror.
    this._persistCredentialsIfNeeded(normalizedState);
    this._lastGoodCredentials = normalizedState.accessToken
      ? { endpoint: normalizedEndpoint, restaurantId: normalizedState.restaurantId, accessToken: normalizedState.accessToken }
      : null;

    const safe = {
      endpoint: normalizedEndpoint,
      restaurantId: normalizedState.restaurantId,
      revision: normalizedState.revision,
      needsPull: normalizedState.needsPull,
      secret
    };
    const json = JSON.stringify(safe);
    // Durable fsync write + atomic rename so sudden Windows power loss cannot zero cloud-link.json.
    this._durableWriteFile(this.file, json);
    try { this._durableWriteFile(this.fileBackup, json); } catch (_) {}
  }
  clearLink() {
    this._lastGoodCredentials = null;
    for (const p of [this.file, this.fileBackup, this.credentialsFile, this.credentialsBackupFile]) {
      try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (_) {}
    }
  }
  markNeedsPull() {
    const s = this.load();
    if (!s.accessToken) return;
    if (!s.needsPull) {
      s.needsPull = true;
      this.save(s);
    }
  }
  abortAllRequests(reason) {
    const err = Object.assign(new Error(reason || 'تم إلغاء الطلب المتوقف بواسطة حارس المزامنة'), { code: 'EWATCHDOGABORT' });
    for (const req of [...this._activeRequests]) {
      try { req.destroy(err); } catch (_) {}
    }
    this._activeRequests.clear();
  }
  resetQueue() {
    this._mutationQueue = Promise.resolve();
  }
  request(endpoint, route, method, accessToken, payload, timeoutMs) {
    const url = new URL(route, endpoint);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
      return Promise.reject(new Error('يجب استخدام HTTPS لخادم الإنترنت'));
    }
    const raw = payload === undefined ? null : Buffer.from(JSON.stringify(payload));
    const transport = url.protocol === 'https:' ? https : http;
    const deadlineMs = Math.max(1000, Number(timeoutMs) || DEFAULT_REQUEST_TIMEOUT_MS);
    const socketIdleMs = Math.min(deadlineMs, 120_000);

    return new Promise((resolve, reject) => {
      let settled = false;
      let hardTimer = null;
      let req = null;

      const finish = (err, val) => {
        if (settled) return;
        settled = true;
        if (hardTimer) { clearTimeout(hardTimer); hardTimer = null; }
        if (req) this._activeRequests.delete(req);
        if (err) reject(err);
        else resolve(val);
      };

      req = transport.request(url, {
        method,
        headers: {
          accept: 'application/json',
          ...(raw ? { 'content-type': 'application/json', 'content-length': raw.length } : {}),
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {})
        },
        timeout: socketIdleMs
      }, (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > 160 * 1024 * 1024) {
            const err = Object.assign(new Error('استجابة الخادم كبيرة جداً'), { code: 'ERESPONSETOOLARGE' });
            try { req.destroy(err); } catch (_) {}
            finish(err);
          } else {
            chunks.push(c);
          }
        });
        res.on('aborted', () => {
          finish(Object.assign(new Error('انقطع الاتصال بالخادم أثناء استلام البيانات'), { code: 'ECONNABORTED' }));
        });
        res.on('error', (err) => finish(err));
        res.on('end', () => {
          if (res.complete === false) {
            return finish(Object.assign(new Error('استجابة الخادم غير مكتملة'), { code: 'ECONNRESET' }));
          }
          const rawText = Buffer.concat(chunks).toString('utf8');
          let result = {};
          if (rawText.trim().length > 0) {
            try {
              result = JSON.parse(rawText);
            } catch (_) {
              if (res.statusCode >= 200 && res.statusCode < 300) {
                return finish(Object.assign(new Error('استجابة JSON غير صالحة من الخادم'), { code: 'EINVALIDJSON' }));
              }
            }
          }
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return finish(Object.assign(new Error((result && result.error) || `HTTP ${res.statusCode}`), { statusCode: res.statusCode, details: result }));
          }
          finish(null, result);
        });
        res.on('close', () => {
          if (!settled) {
            finish(Object.assign(new Error('أُغلق الاتصال قبل اكتمال الاستجابة'), { code: 'ECONNRESET' }));
          }
        });
      });

      this._activeRequests.add(req);
      hardTimer = setTimeout(() => {
        const err = Object.assign(new Error('انتهت مهلة الاتصال بالخادم'), { code: 'ETIMEDOUT' });
        try { req.destroy(err); } catch (_) {}
        finish(err);
      }, deadlineMs);
      if (hardTimer.unref) hardTimer.unref();

      req.on('timeout', () => {
        const err = Object.assign(new Error('انتهت مهلة انتظار استجابة الخادم'), { code: 'ETIMEDOUT' });
        try { req.destroy(err); } catch (_) {}
        finish(err);
      });
      req.on('error', (err) => finish(err));
      req.on('close', () => {
        if (!settled) {
          finish(Object.assign(new Error('أُغلق طلب الاتصال بالخادم'), { code: 'ECONNRESET' }));
        }
      });
      if (raw) req.write(raw);
      req.end();
    });
  }
  async enroll(endpoint, licenseKey, deviceId) {
    endpoint = normalizeEndpoint(endpoint);
    const result = await this.request(endpoint, '/v1/devices/enroll', 'POST', '', { licenseKey, deviceId });
    const state = { endpoint, restaurantId: result.restaurantId, revision: 0, accessToken: result.accessToken };
    this.save(state);
    return { restaurantId: result.restaurantId, restaurantName: result.restaurantName, deviceLimit: result.deviceLimit, services: result.services };
  }
  async enrollFirebaseHub(endpoint, deviceId, options = {}) {
    endpoint = normalizeEndpoint(endpoint);
    const prev = this.load();
    const reqBody = { deviceId, hubDeviceId: deviceId };
    if (options && options.lanSharedKey && /^[0-9a-f]{64}$/i.test(String(options.lanSharedKey).trim())) {
      reqBody.lanSharedKey = String(options.lanSharedKey).trim().toLowerCase();
    }
    const result = await this.request(endpoint, '/v1/devices/enroll-firebase-hub', 'POST', prev.accessToken || '', reqBody);
    const serverRevision = Number(result.revision) || 0;
    const localRevision = (prev.restaurantId === result.restaurantId && prev.revision > 0)
      ? prev.revision
      : 0;
    const needsPull = Boolean(prev.needsPull) || (serverRevision > localRevision);
    const state = { endpoint, restaurantId: result.restaurantId, revision: localRevision, needsPull, accessToken: result.accessToken };
    this.save(state);
    return {
      restaurantId: result.restaurantId,
      restaurantName: result.restaurantName,
      revision: serverRevision,
      localRevision,
      deviceLimit: result.deviceLimit,
      services: result.services,
      hubAuthSecret: result.hubAuthSecret || null,
      signedLicense: result.signedLicense || null,
      lanSharedKey: result.lanSharedKey || '',
    };
  }
  async createDevicePairingCode(label, options = {}) {
    const s = this.load();
    if (!s.accessToken) throw new Error('هذا الجهاز غير مسجل في خدمة السحابة');
    const payload = {
      label: String(label || '').trim().slice(0, 100),
    };
    if (options && options.targetDeviceId) {
      payload.targetDeviceId = String(options.targetDeviceId).trim().slice(0, 200);
    }
    if (options && options.autoEnroll) {
      payload.autoEnroll = true;
    }
    return this.request(s.endpoint, '/v1/devices/pairing-codes', 'POST', s.accessToken, payload);
  }
  async claimDevicePairing(endpoint, code, deviceId, deviceName) {
    endpoint = normalizeEndpoint(endpoint);
    const result = await this.request(endpoint, '/v1/devices/claim-pairing', 'POST', '', {
      code: String(code || '').trim(),
      deviceId: String(deviceId || '').trim(),
      deviceName: String(deviceName || '').trim().slice(0, 100),
    });
    const state = { endpoint, restaurantId: result.restaurantId, revision: 0, accessToken: result.accessToken };
    this.save(state);
    return {
      restaurantId: result.restaurantId,
      restaurantName: result.restaurantName,
      revision: state.revision,
      deviceLimit: result.deviceLimit,
      licenseGrant: result.licenseGrant,
      signedLicense: result.signedLicense || null,
      lanSharedKey: result.lanSharedKey || '',
    };
  }
  async createEmployeeInvitation(employeeId) {
    const s = this.load(); if (!s.accessToken) throw new Error('هذا الجهاز غير مسجل في خدمة السحابة');
    return this.request(s.endpoint, '/v1/devices/invitations', 'POST', s.accessToken, { employeeId: String(employeeId || '') });
  }
  async claimEmployee(endpoint, code, deviceId, username, password) {
    endpoint = normalizeEndpoint(endpoint);
    const result = await this.request(endpoint, '/v1/devices/claim-employee', 'POST', '', { code, deviceId, username, password });
    // Start at revision 0 so the first pull after claiming always downloads the
    // tenant snapshot, even if the invitation response itself was interrupted.
    const state = { endpoint, restaurantId: result.restaurantId, revision: 0, accessToken: result.accessToken };
    this.save(state);
    return { restaurantId: result.restaurantId, restaurantName: result.restaurantName, revision: state.revision,
      deviceLimit: result.deviceLimit, licenseGrant: result.licenseGrant, lanSharedKey: result.lanSharedKey || '' };
  }
  async fetchLanSharedKey() {
    const s = this.load();
    if (!s.endpoint || !s.accessToken) return null;
    const data = await this.request(s.endpoint, '/v1/lan-key', 'GET', s.accessToken);
    if (!data || !data.lanSharedKey) return null;
    return {
      lanSharedKey: String(data.lanSharedKey || '').trim().toLowerCase(),
      hubDeviceId: String(data.hubDeviceId || '').trim(),
      restaurantId: String(data.restaurantId || s.restaurantId || '').trim(),
    };
  }
  watchChanges(onRevision, onUnauthorized) {
    let stopped = false; let activeRequest = null; let reconnectTimer = null; let heartbeatTimer = null; let retryMs = 1000;
    let lastRevision = Number(this.load().revision) || 0;
    const clearHeartbeat = () => {
      if (heartbeatTimer) { clearTimeout(heartbeatTimer); heartbeatTimer = null; }
    };
    const schedule = () => {
      clearHeartbeat();
      if (stopped || reconnectTimer) return;
      reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, retryMs);
      if (reconnectTimer.unref) reconnectTimer.unref();
      retryMs = Math.min(15_000, retryMs * 2);
    };
    const resetHeartbeat = (req) => {
      clearHeartbeat();
      heartbeatTimer = setTimeout(() => {
        try { req.destroy(new Error('sse_heartbeat_timeout')); } catch (_) {}
        schedule();
      }, SSE_HEARTBEAT_TIMEOUT_MS);
      if (heartbeatTimer.unref) heartbeatTimer.unref();
    };
    const connect = () => {
      if (stopped) return;
      const state = this.load();
      if (!state.endpoint || !state.accessToken) { schedule(); return; }
      lastRevision = Math.max(lastRevision, Number(state.revision) || 0);
      const url = new URL('/v1/events', state.endpoint); url.searchParams.set('after', String(lastRevision));
      const transport = url.protocol === 'https:' ? https : http;
      let buffer = '';
      const req = transport.request(url, { method: 'GET', headers: { accept: 'text/event-stream', authorization: `Bearer ${state.accessToken}` } }, (res) => {
        if (res.statusCode === 401 || res.statusCode === 403) {
          res.resume(); if (typeof onUnauthorized === 'function') onUnauthorized(res.statusCode); schedule(); return;
        }
        if (res.statusCode !== 200) { res.resume(); schedule(); return; }
        retryMs = 1000; res.setEncoding('utf8');
        resetHeartbeat(req);
        res.on('data', (chunk) => {
          resetHeartbeat(req);
          buffer += chunk;
          if (buffer.length > 128 * 1024) buffer = buffer.slice(-64 * 1024);
          const events = buffer.split(/\r?\n\r?\n/); buffer = events.pop() || '';
          for (const raw of events) {
            const lines = raw.split(/\r?\n/); const eventName = lines.find((line) => line.startsWith('event:'))?.slice(6).trim();
            const dataLine = lines.find((line) => line.startsWith('data:'));
            if (!dataLine) continue;
            if (eventName === 'license') {
              if (typeof onUnauthorized === 'function') onUnauthorized('license_changed');
              continue;
            }
            if (eventName !== 'revision') continue;
            try {
              const message = JSON.parse(dataLine.slice(5).trim());
              const revision = Number(message.revision) || 0;
              const current = this.load();
              if (revision > lastRevision || revision > Number(current.revision || 0) || current.needsPull) {
                lastRevision = Math.max(lastRevision, revision);
                if (typeof onRevision === 'function') onRevision(revision);
              }
            } catch (_) {}
          }
        });
        res.on('end', schedule); res.on('error', schedule); res.on('close', schedule);
      });
      activeRequest = req;
      resetHeartbeat(req);
      req.on('error', schedule); req.end();
    };
    connect();
    return {
      stop: () => {
        stopped = true;
        clearHeartbeat();
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = null;
        if (activeRequest) { try { activeRequest.destroy(); } catch (_) {} }
        activeRequest = null;
      }
    };
  }
  async status() {
    const s = this.load();
    if (!s.endpoint || !s.accessToken) return { configured: false };
    const data = await this.request(s.endpoint, '/v1/revision', 'GET', s.accessToken);
    return { configured: true, restaurantId: s.restaurantId, revision: data.revision, localRevision: s.revision, needsPull: Boolean(s.needsPull), hasSnapshot: data.revision > 0 };
  }
  async checkHeadRevision() {
    const s = this.load();
    if (!s.endpoint || !s.accessToken) return null;
    const head = await this.request(s.endpoint, '/v1/revision', 'GET', s.accessToken);
    return { revision: Number(head.revision) || 0, localRevision: Number(s.revision) || 0, needsPull: Boolean(s.needsPull) };
  }
  async push(payload) {
    return this.enqueueMutation(async () => {
      const s = this.load(); if (!s.accessToken) throw new Error('هذا الجهاز غير مسجل في خدمة السحابة');
      if (s.revision !== 0) throw new Error('الخادم يحتوي بيانات مسبقًا؛ اترك المزامنة تدمج التغييرات');
      const data = await this.request(s.endpoint, '/v1/database/bootstrap', 'PUT', s.accessToken, { payload }, LONG_TRANSFER_TIMEOUT_MS);
      s.revision = data.revision; s.needsPull = false; this.save(s); return data;
    });
  }
  async pull() {
    return this.enqueueMutation(() => this.pullNow());
  }
  async fetchDatabase() {
    return this.enqueueMutation(async () => {
      const s = this.load(); if (!s.accessToken) throw new Error('هذا الجهاز غير مسجل في خدمة السحابة');
      return this.request(s.endpoint, '/v1/database', 'GET', s.accessToken, undefined, LONG_TRANSFER_TIMEOUT_MS);
    });
  }
  commitPulledRevision(revision) {
    const s = this.load();
    if (!s.accessToken) return false;
    s.revision = Math.max(Number(s.revision) || 0, Number(revision) || 0);
    s.needsPull = false;
    this.save(s);
    return true;
  }
  async pullNow() {
    const s = this.load(); if (!s.accessToken) throw new Error('هذا الجهاز غير مسجل في خدمة السحابة');
    const data = await this.request(s.endpoint, '/v1/database', 'GET', s.accessToken, undefined, LONG_TRANSFER_TIMEOUT_MS);
    s.revision = data.revision; s.needsPull = false; this.save(s); return data;
  }
  async mutate(operation, args, operationId, before, lanOrigin) {
    return this.enqueueMutation(async () => {
      const s = this.load(); if (!s.accessToken) throw new Error('هذا الجهاز غير مسجل في خدمة السحابة');
      const prevRevision = Number(s.revision) || 0;
      let data;
      try {
        const bodyPayload = {
          baseRevision: prevRevision,
          operationId: operationId || crypto.randomUUID(),
          operation,
          args,
          before,
          ...(lanOrigin && lanOrigin.deviceId && Number(lanOrigin.seq) > 0 ? { lanOrigin } : {}),
        };
        data = await this.request(s.endpoint, '/v1/operations', 'POST', s.accessToken, bodyPayload, LONG_TRANSFER_TIMEOUT_MS);
      } catch (e) {
        if (e.statusCode === 409 && e.details && Number.isInteger(e.details.revision)) {
          s.revision = Math.max(prevRevision, e.details.revision);
          s.needsPull = true;
          this.save(s);
        }
        throw e;
      }
      const opRevision = Number(data.revision) || 0;
      const currentRevision = Number(data.currentRevision) || opRevision;
      if (opRevision > prevRevision + 1 || currentRevision > opRevision || data.duplicate || (data.result && data.result.reassigned)) {
        s.needsPull = true;
      }
      s.revision = Math.max(prevRevision, opRevision);
      this.save(s);
      return data;
    });
  }
  // Ask the server whether an outbox operation was already applied. A slow
  // upload can time out client-side after the server committed it; resending a
  // large payload forever would block the whole outbox and every pull.
  async operationStatus(operationId) {
    const s = this.load(); if (!s.accessToken) return null;
    const data = await this.request(s.endpoint, '/v1/operations/status?operationId=' + encodeURIComponent(operationId), 'GET', s.accessToken, undefined, 30_000);
    if (data && data.applied) {
      const cur = Number(s.revision) || 0;
      if (Number(data.currentRevision) > Number(data.revision) || Number(data.revision) > cur + 1) s.needsPull = true;
      s.revision = Math.max(cur, Number(data.revision) || 0);
      this.save(s);
    }
    return data;
  }
  async operationStatusBatch(operationIds) {
    const s = this.load(); if (!s.accessToken) return null;
    const ids = [...new Set((operationIds || []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 500);
    if (!ids.length) return { currentRevision: s.revision, statuses: {} };
    try {
      return await this.request(s.endpoint, '/v1/operations/status-batch', 'POST', s.accessToken, { operationIds: ids }, 45_000);
    } catch (e) {
      // Graceful fallback for an older server without /status-batch
      if (e && e.statusCode === 404) {
        const statuses = {};
        let currentRevision = s.revision;
        for (const id of ids.slice(0, 20)) {
          const single = await this.operationStatus(id);
          if (single) {
            currentRevision = Math.max(currentRevision, Number(single.currentRevision) || 0);
            statuses[id] = single.applied ? { applied: true, revision: single.revision, result: single.result } : { applied: false };
          }
        }
        return { currentRevision, statuses };
      }
      throw e;
    }
  }
  async verifySyncState(localReport) {
    const s = this.load(); if (!s.accessToken) return null;
    return this.request(s.endpoint, '/v1/sync/verify', 'POST', s.accessToken, localReport, 60_000);
  }
  async mutateSetting(data) {
    return this.enqueueMutation(async () => {
      const s = this.load(); if (!s.accessToken) return null;
      const prevRevision = Number(s.revision) || 0;
      let response;
      try {
        response = await this.request(s.endpoint, '/v1/settings', 'POST', s.accessToken, { ...data, baseRevision: prevRevision, operationId: data.operationId || crypto.randomUUID() }, 60_000);
      } catch (e) {
        if (e.statusCode !== 409) throw e;
        const head = await this.request(s.endpoint, '/v1/revision', 'GET', s.accessToken);
        s.revision = head.revision;
        s.needsPull = true;
        this.save(s);
        response = await this.request(s.endpoint, '/v1/settings', 'POST', s.accessToken, { ...data, baseRevision: s.revision, operationId: data.operationId || crypto.randomUUID() }, 60_000);
      }
      const nextRevision = Number(response.revision) || 0;
      const currentRevision = Number(response.currentRevision) || nextRevision;
      if (nextRevision > prevRevision + 1 || currentRevision > nextRevision || response.duplicate) {
        s.needsPull = true;
      }
      s.revision = Math.max(prevRevision, nextRevision);
      this.save(s);
      return response;
    });
  }
  enqueueMutation(task) {
    const next = this._mutationQueue.then(task, task);
    this._mutationQueue = next.catch(() => {});
    return next;
  }
  async syncLanPresence(deviceIds) {
    const s = this.load(); if (!s.accessToken) return null;
    return this.request(s.endpoint, '/v1/lan-presence', 'POST', s.accessToken, { deviceIds });
  }
  async getConflicts() {
    const s = this.load(); if (!s.accessToken) throw new Error('هذا الجهاز غير مسجل في خدمة السحابة');
    const result = await this.request(s.endpoint, '/v1/conflicts', 'GET', s.accessToken);
    return result.conflicts || [];
  }
  async resolveConflict(conflictId, choice) {
    const s = this.load(); if (!s.accessToken) throw new Error('هذا الجهاز غير مسجل في خدمة السحابة');
    const result = await this.request(s.endpoint, `/v1/conflicts/${encodeURIComponent(conflictId)}/resolve`, 'POST', s.accessToken, { choice });
    s.revision = Math.max(s.revision, Number(result.revision) || 0); this.save(s); return result;
  }
  async pullIfNewer() {
    return this.enqueueMutation(async () => {
      const s = this.load(); if (!s.accessToken) return null;
      const head = await this.request(s.endpoint, '/v1/revision', 'GET', s.accessToken);
      if (!s.needsPull && head.revision <= s.revision) return null;
      return this.pullNow();
    });
  }
}

module.exports = { CloudClient };
