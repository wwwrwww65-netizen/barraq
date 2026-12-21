'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const MANIFEST_CORE_ARRAY_KEYS = ['orders', 'products', 'categories', 'promotions', 'inventory', 'day_closures', 'kitchenTx'];
const DEFAULT_STUCK_PHASE_TIMEOUT_MS = 390_000; // 6.5 min (safely above 6 min slow transfer timeout)
const DEFAULT_VERIFY_INTERVAL_MS = 60_000;      // Full verification & reconciliation every 60s
const DEFAULT_MAX_LOG_BYTES = 5 * 1024 * 1024;  // 5 MB rotating log

function sha(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function canonicalStable(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalStable).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonicalStable(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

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
      const normalized = val.map((item) => canonicalStable(scrubManifestRow(key, item))).sort();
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
            h: sha(canonicalStable(o)).slice(0, 16)
          });
        }
      }
    } else if (typeof val === 'object') {
      const objKeys = Object.keys(val).sort();
      if (objKeys.length === 0 && key !== 'day_closure_details') continue;
      counts[key] = objKeys.length;
      tables[key] = { count: objKeys.length, hash: sha(canonicalStable(val)) };
    } else {
      counts[key] = 1;
      tables[key] = { count: 1, hash: sha(canonicalStable(val)) };
    }
  }
  if (includeOrderFingerprints) {
    orderFingerprints.sort((a, b) => (a.u || a.id).localeCompare(b.u || b.id));
  }
  const overallHash = sha(canonicalStable(tables));
  return includeOrderFingerprints
    ? { overallHash, counts, tables, orderFingerprints }
    : { overallHash, counts, tables };
}

function computeEntryRequestHash(entry) {
  if (!entry || entry.operation === 'setting' || (entry.payload && entry.payload.__corruptPayload)) return '';
  const args = entry.operation === 'mergeSnapshot'
    ? [entry.payload]
    : (entry.payload && Array.isArray(entry.payload.args) ? entry.payload.args : [entry.payload]);
  const before = entry.operation === 'mergeSnapshot' ? undefined : (entry.payload && entry.payload.before);
  return sha(canonicalStable({ operation: entry.operation, args, before }));
}

function isNoOpMergeSnapshot(payload) {
  if (!payload || typeof payload !== 'object' || typeof payload.compressed !== 'string') return false;
  try {
    const raw = zlib.inflateRawSync(Buffer.from(payload.compressed, 'base64'), { maxOutputLength: 256 * 1024 * 1024 }).toString('utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.before || !parsed.after) return false;
    return canonicalStable(parsed.before) === canonicalStable(parsed.after);
  } catch (_) {
    return false;
  }
}

function createCloudSyncManager(deps) {
  const {
    dbAPI,
    getCloudClient,
    sanitizeLocalSettings = (x) => x || {},
    isHubActive = () => false,
    ensureHubEnrollment = async () => false,
    onLicenseAuthError = () => {},
    onDatabaseUpdated = () => {},
    onSettingsUpdated = () => {},
    onStateChanged = () => {},
    logFilePath = '',
    options = {}
  } = deps;

  const stuckPhaseTimeoutMs = Number(options.stuckPhaseTimeoutMs) || DEFAULT_STUCK_PHASE_TIMEOUT_MS;
  const verifyIntervalMs = Number(options.verifyIntervalMs) || DEFAULT_VERIFY_INTERVAL_MS;
  const retryBackoffBaseMs = Number(options.retryBackoffBaseMs) || 2000;
  const retryBackoffCapMs = Number(options.retryBackoffCapMs) || 30_000;
  const batchReceiptMinAgeMs = options.batchReceiptMinAgeMs != null ? Number(options.batchReceiptMinAgeMs) : 10_000;
  const maxPermanent4xxRetries = Number(options.maxPermanent4xxRetries) || 3;

  let flushBusy = false;
  let flushPending = false;
  let flushGen = 0;
  let flushLastProgressAt = 0;

  let refreshBusy = false;
  let refreshPending = false;
  let refreshGen = 0;
  let refreshLastProgressAt = 0;

  let verifyBusy = false;
  let verifyGen = 0;
  let verifyLastProgressAt = 0;

  const recentEvents = [];
  const state = {
    online: true,
    activePhase: 'idle',
    activeOperationId: null,
    localRevision: 0,
    serverRevision: 0,
    verifiedInSync: false,
    allDevicesSynced: false,
    openConflicts: 0,
    serverCounts: {},
    mismatchedTables: [],
    peerDevices: [],
    lastSuccessfulSyncAt: 0,
    lastUploadAt: 0,
    lastPullAt: 0,
    lastVerifiedAt: 0,
    lastError: '',
    lastErrorAt: 0,
    autoHealedCount: 0,
    watchdogRecoveries: 0,
    needsReconcileAfterFlush: false
  };

  function logEvent(level, code, message, extra) {
    const entry = {
      at: Date.now(),
      iso: new Date().toISOString(),
      level,
      code,
      message: String(message || ''),
      ...(extra ? { extra } : {})
    };
    recentEvents.push(entry);
    if (recentEvents.length > 80) recentEvents.splice(0, recentEvents.length - 80);
    if (level === 'error') console.error('[Cloud Sync]', code, message, extra || '');
    else if (level === 'warn') console.warn('[Cloud Sync]', code, message, extra || '');
    else console.info('[Cloud Sync]', code, message);

    if (logFilePath) {
      try {
        fs.mkdirSync(path.dirname(logFilePath), { recursive: true });
        fs.appendFileSync(logFilePath, JSON.stringify(entry) + '\n', 'utf8');
        const st = fs.statSync(logFilePath);
        if (st.size > DEFAULT_MAX_LOG_BYTES) {
          const oldPath = logFilePath + '.old';
          try { if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath); } catch (_) {}
          try { fs.renameSync(logFilePath, oldPath); } catch (_) {}
        }
      } catch (_) {}
    }
  }

  let lastEmittedSig = '';
  function emitState(force = false) {
    const snap = getStatusSnapshot();
    const sig = JSON.stringify([
      snap.configured, snap.online, snap.activePhase, snap.localRevision, snap.serverRevision,
      snap.verifiedInSync, snap.allDevicesSynced, snap.outbox.pending, snap.outbox.failed,
      snap.outbox.conflict, snap.openConflicts, snap.autoHealedCount, snap.watchdogRecoveries,
      snap.lastError
    ]);
    if (!force && sig === lastEmittedSig) return;
    lastEmittedSig = sig;
    try { onStateChanged(snap); } catch (_) {}
  }

  function setPhase(phase, opId = null) {
    state.activePhase = phase;
    state.activeOperationId = opId;
    emitState(false);
  }

  function checkWatchdog() {
    const now = Date.now();
    let recovered = false;
    const stuckPhases = [];
    if (flushBusy && flushLastProgressAt > 0 && (now - flushLastProgressAt) > stuckPhaseTimeoutMs) {
      stuckPhases.push({ phase: 'flush', idleMs: now - flushLastProgressAt });
    }
    if (refreshBusy && refreshLastProgressAt > 0 && (now - refreshLastProgressAt) > stuckPhaseTimeoutMs) {
      stuckPhases.push({ phase: 'refresh', idleMs: now - refreshLastProgressAt });
    }
    if (verifyBusy && verifyLastProgressAt > 0 && (now - verifyLastProgressAt) > stuckPhaseTimeoutMs) {
      stuckPhases.push({ phase: 'verify', idleMs: now - verifyLastProgressAt });
    }
    if (!stuckPhases.length) return false;

    recovered = true;
    state.watchdogRecoveries++;
    logEvent('warn', 'WATCHDOG_RECOVER', 'Force-recovering stalled sync phase', {
      stuckPhases,
      activeOperationId: state.activeOperationId,
      recoveries: state.watchdogRecoveries
    });

    try {
      const client = getCloudClient();
      if (typeof client.abortAllRequests === 'function') client.abortAllRequests('watchdog_timeout');
      if (typeof client.resetQueue === 'function') client.resetQueue();
    } catch (_) {}

    if (flushBusy && (now - flushLastProgressAt) > stuckPhaseTimeoutMs) {
      flushGen++;
      flushBusy = false;
      flushPending = false;
      flushLastProgressAt = 0;
    }
    if (refreshBusy && (now - refreshLastProgressAt) > stuckPhaseTimeoutMs) {
      refreshGen++;
      refreshBusy = false;
      refreshPending = false;
      refreshLastProgressAt = 0;
    }
    if (verifyBusy && (now - verifyLastProgressAt) > stuckPhaseTimeoutMs) {
      verifyGen++;
      verifyBusy = false;
      verifyLastProgressAt = 0;
    }
    state.activePhase = 'idle';
    state.activeOperationId = null;
    state.lastError = 'تم إعادة تنشيط المزامنة تلقائياً بعد توقف الاتصال';
    state.lastErrorAt = now;
    emitState(true);
    return recovered;
  }

  async function preCheckPendingReceipts(pending, ignoreBackoff) {
    const client = getCloudClient();
    if (typeof client.operationStatusBatch !== 'function') return new Set();
    const now = Date.now();
    const candidates = pending.filter((entry) =>
      ignoreBackoff || (Number(entry.retry_count) || 0) > 0 || (now - (Number(entry.created_at) || 0)) >= batchReceiptMinAgeMs
    );
    if (!candidates.length) return new Set();

    const healedIds = new Set();
    try {
      const resp = await client.operationStatusBatch(candidates.map((c) => c.operation_id));
      flushLastProgressAt = Date.now();
      if (!resp || !resp.statuses) return healedIds;
      const serverCurRev = Number(resp.currentRevision) || 0;
      if (serverCurRev > state.serverRevision) state.serverRevision = serverCurRev;

      let maxAppliedRev = 0;
      for (const entry of candidates) {
        const info = resp.statuses[entry.operation_id];
        if (info && info.applied) {
          const expectedHash = computeEntryRequestHash(entry);
          if (info.requestHash && expectedHash && info.requestHash !== expectedHash) {
            // Operation ID collided with a DIFFERENT previously applied payload:
            // auto-heal with a fresh UUID instead of falsely marking synced!
            const freshId = crypto.randomUUID();
            dbAPI.replaceSyncOperationId(entry.operation_id, freshId);
            entry.operation_id = freshId;
            state.autoHealedCount++;
            logEvent('warn', 'AUTO_HEAL_IDEMPOTENCY_KEY', 'Replaced collided operationId detected during batch receipt verification', {
              newId: freshId,
              operation: entry.operation
            });
            continue;
          }
          dbAPI.markSyncOperation(entry.operation_id, 'synced', null);
          healedIds.add(entry.operation_id);
          state.autoHealedCount++;
          maxAppliedRev = Math.max(maxAppliedRev, Number(info.revision) || 0);
          logEvent('info', 'OUTBOX_RECEIPT_HEALED', 'Cleared pending op already committed on server', {
            operationId: entry.operation_id,
            operation: entry.operation,
            revision: info.revision
          });
        }
      }
      if (healedIds.size > 0) {
        const link = client.load();
        if (link.accessToken) {
          const prev = Number(link.revision) || 0;
          if (serverCurRev > maxAppliedRev || maxAppliedRev > prev + 1) link.needsPull = true;
          link.revision = Math.max(prev, maxAppliedRev);
          client.save(link);
          state.localRevision = link.revision;
        }
      }
    } catch (e) {
      logEvent('warn', 'BATCH_RECEIPT_CHECK_SKIPPED', e.message || 'batch status failed');
    }
    return healedIds;
  }

  async function flushOutbox(opts = {}) {
    checkWatchdog();
    const ignoreBackoff = Boolean(opts.ignoreBackoff);
    if (flushBusy) {
      flushPending = true;
      return false;
    }
    const myGen = ++flushGen;
    flushBusy = true;
    flushLastProgressAt = Date.now();
    let uploadedAny = false;
    let allDrained = true;

    try {
      do {
        if (flushGen !== myGen) return false;
        flushPending = false;
        const client = getCloudClient();
        const linkState = client.load();
        state.localRevision = Number(linkState.revision) || 0;
        if (!linkState.accessToken) return false;

        let safetyBatches = 0;
        while (safetyBatches++ < 100) {
          if (flushGen !== myGen) return false;
          flushLastProgressAt = Date.now();
          const pending = dbAPI.getPendingSyncOperations(100);
          if (!pending.length) break;

          setPhase('uploading', pending[0].operation_id);
          const alreadyApplied = await preCheckPendingReceipts(pending, ignoreBackoff);
          if (flushGen !== myGen) return false;

          let hitStopError = false;
          for (const entry of pending) {
            if (flushGen !== myGen) return false;
            if (alreadyApplied.has(entry.operation_id)) {
              uploadedAny = true;
              continue;
            }
            const now = Date.now();
            if (!ignoreBackoff && Number(entry.next_retry_at) > now) {
              allDrained = false;
              hitStopError = true;
              break;
            }

            flushLastProgressAt = now;
            setPhase('uploading', entry.operation_id);

            // Detect corrupt JSON payload or no-op mergeSnapshot before hitting network
            if (entry.payload && entry.payload.__corruptPayload) {
              dbAPI.markSyncOperation(entry.operation_id, 'failed', 'corrupt_outbox_payload');
              state.needsReconcileAfterFlush = true;
              logEvent('error', 'OUTBOX_CORRUPT_PAYLOAD', 'Quarantined corrupt outbox payload and scheduled reconcile', { operationId: entry.operation_id });
              continue;
            }
            if (entry.operation === 'mergeSnapshot' && isNoOpMergeSnapshot(entry.payload)) {
              dbAPI.markSyncOperation(entry.operation_id, 'synced', null);
              state.autoHealedCount++;
              logEvent('info', 'OUTBOX_NOOP_SKIPPED', 'Skipped identical before/after mergeSnapshot', { operationId: entry.operation_id });
              continue;
            }

            try {
              let response = null;
              const lanOrigin = typeof dbAPI.getLanOperationMeta === 'function'
                ? dbAPI.getLanOperationMeta(entry.operation_id)
                : null;
              if (entry.operation === 'setting') {
                const filtered = sanitizeLocalSettings(entry.payload && entry.payload.key ? { [String(entry.payload.key)]: entry.payload.value || '' } : {});
                if (entry.payload && entry.payload.key && !Object.prototype.hasOwnProperty.call(filtered, String(entry.payload.key))) {
                  dbAPI.markSyncOperation(entry.operation_id, 'synced', null);
                  continue;
                }
                const cleanSettingPayload = {
                  action: entry.payload && entry.payload.action,
                  operationId: entry.operation_id,
                  ...(lanOrigin && lanOrigin.deviceId && Number(lanOrigin.seq) > 0 ? { lanOrigin } : {}),
                };
                if (entry.payload && entry.payload.key != null) cleanSettingPayload.key = String(entry.payload.key);
                if (entry.payload && entry.payload.value != null) {
                  cleanSettingPayload.value = filtered[String(entry.payload.key)] ?? String(entry.payload.value);
                }
                response = await client.mutateSetting(cleanSettingPayload);
              } else if (entry.operation === 'mergeSnapshot') {
                response = await client.mutate(entry.operation, [entry.payload], entry.operation_id, undefined, lanOrigin);
              } else {
                const args = entry.payload && Array.isArray(entry.payload.args) ? entry.payload.args : [entry.payload];
                if (entry.operation === 'saveOrder' && args[0] && typeof args[0] === 'object' && !args[0].uuid) {
                  args[0].uuid = crypto.randomUUID();
                  dbAPI.updateSyncOperationPayload(entry.operation_id, entry.operation, { ...entry.payload, args });
                }
                response = await client.mutate(entry.operation, args, entry.operation_id, entry.payload && entry.payload.before, lanOrigin);
              }

              if (flushGen !== myGen) return false;
              dbAPI.markSyncOperation(entry.operation_id, 'synced', null);
              uploadedAny = true;
              state.online = true;
              state.lastError = '';
              state.lastUploadAt = Date.now();
              state.lastSuccessfulSyncAt = state.lastUploadAt;
              const updatedLink = client.load();
              state.localRevision = Number(updatedLink.revision) || state.localRevision;
              if (response && Number(response.revision)) {
                state.serverRevision = Math.max(state.serverRevision, Number(response.currentRevision || response.revision) || 0);
              }
              if (response && response.result && response.result.reassigned) {
                logEvent('info', 'ORDER_RENUMBERED_BY_SERVER', 'Server preserved colliding order under new ID', {
                  originalOrderId: response.result.originalOrderId,
                  serverOrderId: response.result.orderId
                });
                client.markNeedsPull();
              }
              flushLastProgressAt = Date.now();
            } catch (e) {
              if (flushGen !== myGen) return false;
              const status = Number(e && e.statusCode) || 0;
              const msg = String((e && e.message) || 'sync_error');

              // 1. Auth / License errors -> refresh entitlement, retain pending
              if (status === 401 || status === 403) {
                state.online = false;
                state.lastError = msg;
                state.lastErrorAt = Date.now();
                onLicenseAuthError(status, msg);
                dbAPI.recordSyncAttemptFailure(entry.operation_id, msg, Date.now() + 15_000);
                allDrained = false;
                hitStopError = true;
                logEvent('warn', 'OUTBOX_AUTH_DEFERRED', msg, { operationId: entry.operation_id, status });
                break;
              }

              // 2. Network / Timeout / 5xx -> verify receipt before deciding to retry
              if (!status || status >= 500) {
                let confirmedApplied = false;
                try {
                  const st = await client.operationStatus(entry.operation_id);
                  flushLastProgressAt = Date.now();
                  const expectedHash = computeEntryRequestHash(entry);
                  if (st && st.applied && (!st.requestHash || !expectedHash || st.requestHash === expectedHash)) {
                    dbAPI.markSyncOperation(entry.operation_id, 'synced', null);
                    uploadedAny = true;
                    confirmedApplied = true;
                    state.autoHealedCount++;
                    state.online = true;
                    state.lastError = '';
                    logEvent('info', 'OUTBOX_TIMEOUT_CONFIRMED_APPLIED', 'Confirmed operation committed on server after transport error', {
                      operationId: entry.operation_id,
                      revision: st.revision
                    });
                  }
                } catch (_) {}
                if (confirmedApplied) continue;

                const retries = Number(entry.retry_count) || 0;
                const delayMs = ignoreBackoff ? 0 : Math.min(retryBackoffCapMs, retryBackoffBaseMs * Math.pow(2, Math.min(4, retries)));
                dbAPI.recordSyncAttemptFailure(entry.operation_id, msg, Date.now() + delayMs);
                state.online = false;
                state.lastError = msg;
                state.lastErrorAt = Date.now();
                allDrained = false;
                hitStopError = true;
                logEvent('warn', 'OUTBOX_TRANSIENT_RETRY', 'Retaining pending operation for retry', {
                  operationId: entry.operation_id,
                  operation: entry.operation,
                  retries: retries + 1,
                  nextRetryMs: delayMs,
                  error: msg
                });
                break;
              }

              // 3. 409 idempotency_key_reused -> self-heal with a fresh operation UUID and retry
              if (status === 409 && msg === 'idempotency_key_reused') {
                const freshId = crypto.randomUUID();
                dbAPI.replaceSyncOperationId(entry.operation_id, freshId);
                state.autoHealedCount++;
                flushPending = true;
                logEvent('warn', 'AUTO_HEAL_IDEMPOTENCY_KEY', 'Replaced collided operationId and re-queued', {
                  oldId: entry.operation_id,
                  newId: freshId
                });
                continue;
              }

              // 4. 409 revision_conflict on legacy writeFull -> convert to mergeSnapshot and retry
              if (status === 409 && entry.operation === 'writeFull') {
                const rawAfter = entry.payload && Array.isArray(entry.payload.args) ? entry.payload.args[0] : entry.payload;
                if (rawAfter && typeof rawAfter === 'object') {
                  const compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify({ before: {}, after: rawAfter }))).toString('base64');
                  dbAPI.updateSyncOperationPayload(entry.operation_id, 'mergeSnapshot', { compressed });
                  state.autoHealedCount++;
                  flushPending = true;
                  logEvent('warn', 'AUTO_HEAL_WRITEFULL_TO_MERGE', 'Converted conflicting writeFull to mergeSnapshot', { operationId: entry.operation_id });
                  continue;
                }
              }

              // 5. Other 4xx permanent/validation errors -> retry up to maxPermanent4xxRetries, then quarantine so queue never deadlocks
              const retries = Number(entry.retry_count) || 0;
              if (retries + 1 < maxPermanent4xxRetries) {
                dbAPI.recordSyncAttemptFailure(entry.operation_id, `${status}: ${msg}`, Date.now() + retryBackoffBaseMs);
                allDrained = false;
                hitStopError = true;
                state.lastError = msg;
                state.lastErrorAt = Date.now();
                logEvent('warn', 'OUTBOX_4XX_RETRY', 'Retrying 4xx failure before quarantine', {
                  operationId: entry.operation_id,
                  operation: entry.operation,
                  status,
                  retries: retries + 1,
                  error: msg
                });
                break;
              } else {
                dbAPI.markSyncOperation(entry.operation_id, 'failed', `${status}: ${msg}`);
                state.needsReconcileAfterFlush = true;
                state.lastError = msg;
                state.lastErrorAt = Date.now();
                logEvent('error', 'OUTBOX_QUARANTINED_FAILED', 'Quarantined permanently rejected operation to unblock remaining queue', {
                  operationId: entry.operation_id,
                  operation: entry.operation,
                  status,
                  error: msg
                });
                continue;
              }
            }
          }

          if (hitStopError) break;
        }
      } while (flushPending);

      if (uploadedAny) state.verifiedInSync = false;
      return allDrained && dbAPI.getPendingSyncOperations(1).length === 0;
    } finally {
      if (flushGen === myGen) {
        flushBusy = false;
        flushLastProgressAt = 0;
        if (!refreshBusy && !verifyBusy) setPhase('idle');
        else emitState(false);
      }
    }
  }

  async function pullAndVerify(opts = {}) {
    checkWatchdog();
    const forcePull = Boolean(opts.forcePull);
    const ignoreBackoff = Boolean(opts.ignoreBackoff);
    if (refreshBusy) {
      refreshPending = true;
      return false;
    }
    const myGen = ++refreshGen;
    refreshBusy = true;
    refreshLastProgressAt = Date.now();

    try {
      await flushOutbox({ ignoreBackoff });
      if (refreshGen !== myGen) return false;
      if (dbAPI.getPendingSyncOperations(1).length > 0) return false;

      const client = getCloudClient();
      const head = await client.checkHeadRevision();
      if (refreshGen !== myGen) return false;
      if (!head) return false;

      state.online = true;
      state.serverRevision = head.revision;
      state.localRevision = head.localRevision;

      if (!forcePull && !head.needsPull && head.revision <= head.localRevision) {
        return false;
      }

      setPhase('pulling');
      refreshLastProgressAt = Date.now();
      const remote = await client.fetchDatabase();
      if (refreshGen !== myGen) return false;
      refreshLastProgressAt = Date.now();

      if (!remote || !remote.payload || typeof remote.payload !== 'object' || !Number.isInteger(remote.revision)) {
        throw new Error('استجابة قاعدة البيانات غير مكتملة من الخادم');
      }

      // Pre-write verification against server manifest (detects truncation/corruption in transit)
      if (remote.manifest && remote.manifest.overallHash) {
        const downloadedManifest = computeSyncManifest(remote.payload, false);
        if (downloadedManifest.overallHash !== remote.manifest.overallHash) {
          logEvent('error', 'PULL_PRE_WRITE_MISMATCH', 'Downloaded payload hash did not match server manifest', {
            expected: remote.manifest.overallHash,
            actual: downloadedManifest.overallHash,
            expectedCounts: remote.manifest.counts,
            actualCounts: downloadedManifest.counts
          });
          client.markNeedsPull();
          return false;
        }
      }

      // Atomic transaction: abort replaceAll if any local sale/edit arrived during the download
      const applyResult = dbAPI.runInTransaction(() => {
        if (dbAPI.getPendingSyncOperations(1).length > 0) {
          return { deferred: true };
        }
        const ok = dbAPI.writeFull(remote.payload, { replaceAll: true });
        if (!ok) throw new Error('local_write_full_failed');
        if (remote.lanOpVector && typeof dbAPI.seedLanOpVector === 'function') {
          dbAPI.seedLanOpVector(remote.lanOpVector);
        }
        return { deferred: false };
      });

      if (applyResult.deferred) {
        client.markNeedsPull();
        logEvent('info', 'PULL_DEFERRED_NEW_LOCAL_OPS', 'New local mutation arrived during pull; deferring replaceAll until outbox flushes');
        refreshPending = true;
        return false;
      }

      // Post-write SQLite verification: confirm everything written to local SQLite matches server manifest
      if (remote.manifest && remote.manifest.overallHash) {
        const localAfter = computeSyncManifest(dbAPI.readFull(), false);
        if (localAfter.overallHash !== remote.manifest.overallHash) {
          logEvent('error', 'PULL_POST_WRITE_MISMATCH', 'Local SQLite state differed from server manifest after writeFull', {
            expected: remote.manifest.overallHash,
            actual: localAfter.overallHash,
            expectedCounts: remote.manifest.counts,
            actualCounts: localAfter.counts
          });
          client.markNeedsPull();
          return false;
        }
      }

      client.commitPulledRevision(remote.revision);
      state.localRevision = remote.revision;
      state.serverRevision = Math.max(state.serverRevision, remote.revision);
      state.lastPullAt = Date.now();
      state.lastSuccessfulSyncAt = state.lastPullAt;
      state.lastError = '';
      if (remote.manifest && remote.manifest.counts) state.serverCounts = remote.manifest.counts;

      logEvent('info', 'PULL_VERIFIED_OK', 'Pulled and verified complete server database', {
        revision: remote.revision,
        orders: remote.manifest && remote.manifest.counts ? remote.manifest.counts.orders : (Array.isArray(remote.payload.orders) ? remote.payload.orders.length : 0)
      });

      onDatabaseUpdated();
      onSettingsUpdated(remote.localSettings || {});
      return true;
    } catch (e) {
      if (refreshGen !== myGen) return false;
      const status = Number(e && e.statusCode) || 0;
      const msg = String((e && e.message) || 'pull_failed');
      state.lastError = msg;
      state.lastErrorAt = Date.now();
      if (status === 401 || status === 403) {
        state.online = false;
        onLicenseAuthError(status, msg);
      } else if (!status) {
        state.online = false;
      }
      logEvent('warn', 'PULL_SKIPPED', state.lastError, { status });
      return false;
    } finally {
      if (refreshGen === myGen) {
        refreshBusy = false;
        refreshLastProgressAt = 0;
        if (!flushBusy && !verifyBusy) setPhase('idle');
        else emitState(false);
        if (refreshPending) {
          refreshPending = false;
          setImmediate(() => { pullAndVerify().catch(() => {}); });
        }
      }
    }
  }

  async function verifyAndReconcile(opts = {}) {
    checkWatchdog();
    const force = Boolean(opts.force);
    const repairFailed = Boolean(opts.repairFailed);
    if (verifyBusy) return getStatusSnapshot();
    const now = Date.now();
    if (!force && !state.needsReconcileAfterFlush && state.lastVerifiedAt > 0 && (now - state.lastVerifiedAt) < verifyIntervalMs) {
      return getStatusSnapshot();
    }

    const client = getCloudClient();
    const linkCheck = client.load();
    if (!linkCheck.accessToken) return getStatusSnapshot();

    const myGen = ++verifyGen;
    verifyBusy = true;
    verifyLastProgressAt = now;
    state.needsReconcileAfterFlush = false;

    try {
      if (repairFailed) {
        const requeued = dbAPI.requeueFailedSyncOperations();
        if (requeued > 0) {
          state.autoHealedCount += requeued;
          logEvent('info', 'REQUEUE_FAILED_OPS', 'Re-queued failed/conflict outbox entries for repair', { requeued });
        }
      }

      // First try draining any pending outbox entries
      if (dbAPI.getPendingSyncOperations(1).length > 0) {
        await flushOutbox({ ignoreBackoff: force || repairFailed });
        if (verifyGen !== myGen) return getStatusSnapshot();
      }

      for (let round = 0; round < 2; round++) {
        if (verifyGen !== myGen) return getStatusSnapshot();
        verifyLastProgressAt = Date.now();
        setPhase('verifying');

        const link = client.load();
        const localDb = dbAPI.readFull();
        const manifest = computeSyncManifest(localDb, true);
        const outbox = dbAPI.getSyncOutboxSummary();

        const report = await client.verifySyncState({
          revision: Number(link.revision) || 0,
          overallHash: manifest.overallHash,
          tables: manifest.tables,
          orderFingerprints: manifest.orderFingerprints,
          outboxSummary: {
            pending: outbox.pending,
            failed: outbox.failed,
            conflict: outbox.conflict,
            oldestPendingAt: outbox.oldestPendingAt
          },
          syncMeta: {
            autoHealedCount: state.autoHealedCount,
            watchdogRecoveries: state.watchdogRecoveries,
            lastSuccessfulSyncAt: state.lastSuccessfulSyncAt
          }
        });
        if (verifyGen !== myGen) return getStatusSnapshot();
        verifyLastProgressAt = Date.now();

        if (!report) break;

        state.online = true;
        state.localRevision = Number(link.revision) || 0;
        state.serverRevision = Number(report.serverRevision) || 0;
        state.serverCounts = report.serverCounts || {};
        state.mismatchedTables = Array.isArray(report.mismatchedTables) ? report.mismatchedTables : [];
        state.openConflicts = Number(report.openConflicts) || 0;
        state.peerDevices = Array.isArray(report.peerDevices) ? report.peerDevices : [];
        state.allDevicesSynced = Boolean(report.allDevicesSynced);
        state.verifiedInSync = Boolean(report.inSync);
        state.lastVerifiedAt = Date.now();
        state.lastError = '';

        if (report.inSync) {
          state.lastSuccessfulSyncAt = state.lastVerifiedAt;
          if (round > 0) {
            logEvent('info', 'RECONCILE_VERIFIED_IN_SYNC', 'Device verified 100% synchronized after auto-healing', {
              revision: state.serverRevision,
              orders: state.serverCounts.orders || 0,
              allDevicesSynced: state.allDevicesSynced
            });
          }
          break;
        }

        // Round 0: self-heal any divergence detected by the server!
        if (round === 0) {
          let healedSomething = false;

          // A. Re-enqueue any local orders missing on the server
          const missingOnServer = Array.isArray(report.missingOnServerOrders) ? report.missingOnServerOrders : [];
          if (missingOnServer.length > 0) {
            const byId = new Map((localDb.orders || []).map((o) => [String(o.orderId || ''), o]));
            const byUuid = new Map((localDb.orders || []).filter((o) => o && o.uuid).map((o) => [String(o.uuid), o]));
            let enqueuedCount = 0;
            for (const miss of missingOnServer) {
              const orderObj = (miss.uuid && byUuid.get(String(miss.uuid))) || (miss.orderId && byId.get(String(miss.orderId)));
              if (!orderObj) continue;
              if (!orderObj.uuid) orderObj.uuid = crypto.randomUUID();
              if (!dbAPI.hasPendingOrderUpload(orderObj.orderId, orderObj.uuid)) {
                dbAPI.enqueueSyncOperation('saveOrder', { args: [orderObj] });
                enqueuedCount++;
              }
            }
            if (enqueuedCount > 0) {
              state.autoHealedCount += enqueuedCount;
              healedSomething = true;
              logEvent('warn', 'RECONCILE_ENQUEUED_MISSING_ORDERS', 'Detected local orders missing on server and queued them for upload', {
                count: enqueuedCount
              });
            }
            if (dbAPI.getPendingSyncOperations(1).length > 0) {
              await flushOutbox({ ignoreBackoff: true });
              healedSomething = true;
            }
          }

          // A2. If at the SAME revision local somehow has extra financial records missing on server
          //     (e.g. a crashed write before outbox existed), merge them safely BEFORE pulling!
          const APPEND_ONLY_FINANCIAL_TABLES = new Set([
            'expenses', 'hrExpenses', 'purchases', 'returns', 'bankTransfers',
            'otherIncome', 'inventoryTx', 'day_closures'
          ]);
          if (state.serverRevision === state.localRevision && dbAPI.getPendingSyncOperations(1).length === 0) {
            const extraTables = {};
            for (const mt of (report.mismatchedTables || [])) {
              if (mt && APPEND_ONLY_FINANCIAL_TABLES.has(mt.table) && mt.clientCount > mt.serverCount && Array.isArray(localDb[mt.table])) {
                extraTables[mt.table] = localDb[mt.table];
              }
            }
            const extraKeys = Object.keys(extraTables);
            if (extraKeys.length > 0) {
              const compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify({ before: {}, after: extraTables }))).toString('base64');
              dbAPI.enqueueSyncOperation('mergeSnapshot', { compressed });
              state.autoHealedCount += extraKeys.length;
              healedSomething = true;
              logEvent('warn', 'RECONCILE_MERGED_LOCAL_FINANCIAL_TABLES', 'Safely merging local-only financial records before pull', { tables: extraKeys });
              await flushOutbox({ ignoreBackoff: true });
            }
          }

          // B. If outbox is now empty and server has missing/updated orders or mismatched tables -> force verified pull!
          const stillPending = dbAPI.getPendingSyncOperations(1).length;
          const needsServerPull = (
            (Array.isArray(report.missingOnClientOrders) && report.missingOnClientOrders.length > 0) ||
            (Array.isArray(report.mismatchedOrders) && report.mismatchedOrders.length > 0) ||
            (Array.isArray(report.mismatchedTables) && report.mismatchedTables.length > 0) ||
            state.serverRevision > state.localRevision
          );
          if (stillPending === 0 && needsServerPull) {
            client.markNeedsPull();
            logEvent('warn', 'RECONCILE_TRIGGERING_PULL', 'Detected missing/mismatched data vs server; pulling full verified snapshot', {
              missingOnClientOrders: (report.missingOnClientOrders || []).length,
              mismatchedOrders: (report.mismatchedOrders || []).length,
              mismatchedTables: (report.mismatchedTables || []).map((t) => t.table),
              localRev: state.localRevision,
              serverRev: state.serverRevision
            });
            const pulled = await pullAndVerify({ forcePull: true, ignoreBackoff: true });
            if (pulled) {
              state.autoHealedCount++;
              healedSomething = true;
            }
          }

          if (!healedSomething) break;
        }
      }

      emitState(true);
      return getStatusSnapshot();
    } catch (e) {
      if (verifyGen !== myGen) return getStatusSnapshot();
      const status = Number(e && e.statusCode) || 0;
      const msg = String((e && e.message) || 'verify_failed');
      state.lastError = msg;
      state.lastErrorAt = Date.now();
      if (status === 401 || status === 403) {
        state.online = false;
        onLicenseAuthError(status, msg);
      } else if (!status) {
        state.online = false;
      }
      logEvent('warn', 'VERIFY_FAILED', state.lastError, { status });
      emitState(true);
      return getStatusSnapshot();
    } finally {
      if (verifyGen === myGen) {
        verifyBusy = false;
        verifyLastProgressAt = 0;
        if (!flushBusy && !refreshBusy) setPhase('idle');
        else emitState(false);
      }
    }
  }

  async function runFullSyncCycle(opts = {}) {
    const manual = Boolean(opts.manual);
    checkWatchdog();
    if (manual || isHubActive()) {
      try { await ensureHubEnrollment(); } catch (_) {}
    }
    const uploaded = await flushOutbox({ ignoreBackoff: manual });
    const downloaded = await pullAndVerify({ forcePull: manual, ignoreBackoff: manual });
    const verified = await verifyAndReconcile({ force: manual || uploaded || downloaded, repairFailed: manual });
    return { uploaded, downloaded, verified };
  }

  function runPollTick() {
    checkWatchdog();
    ensureHubEnrollment().catch(() => {});
    flushOutbox({ ignoreBackoff: false }).then(() => {
      return pullAndVerify({ forcePull: false, ignoreBackoff: false });
    }).then(() => {
      return verifyAndReconcile({ force: false, repairFailed: false });
    }).catch(() => {});
  }

  function getStatusSnapshot() {
    let link = { endpoint: '', restaurantId: '', revision: 0, needsPull: false, accessToken: '' };
    let outbox = { pending: 0, conflict: 0, failed: 0, synced: 0, oldestPendingAt: 0, totalUnsynced: 0, recentErrors: [] };
    try { link = getCloudClient().load(); } catch (_) {}
    try { outbox = dbAPI.getSyncOutboxSummary(); } catch (_) {}
    const configured = Boolean(link.accessToken);
    const pendingAgeMs = outbox.oldestPendingAt > 0 ? Math.max(0, Date.now() - outbox.oldestPendingAt) : 0;
    return {
      configured,
      restaurantId: link.restaurantId || '',
      online: configured ? state.online : false,
      activePhase: state.activePhase,
      localRevision: Number(link.revision) || 0,
      serverRevision: state.serverRevision || Number(link.revision) || 0,
      needsPull: Boolean(link.needsPull),
      hasSnapshot: (state.serverRevision || Number(link.revision) || 0) > 0,
      verifiedInSync: configured && state.verifiedInSync && outbox.pending === 0 && outbox.failed === 0 && !link.needsPull,
      allDevicesSynced: configured && state.allDevicesSynced,
      outbox,
      pendingAgeMs,
      pendingAlert: pendingAgeMs >= 10 * 60 * 1000 || outbox.failed > 0 || outbox.conflict > 0,
      openConflicts: state.openConflicts,
      serverCounts: state.serverCounts,
      mismatchedTables: state.mismatchedTables,
      peerDevices: state.peerDevices,
      lastSuccessfulSyncAt: state.lastSuccessfulSyncAt,
      lastUploadAt: state.lastUploadAt,
      lastPullAt: state.lastPullAt,
      lastVerifiedAt: state.lastVerifiedAt,
      lastError: state.lastError,
      lastErrorAt: state.lastErrorAt,
      autoHealedCount: state.autoHealedCount,
      watchdogRecoveries: state.watchdogRecoveries
    };
  }

  function getDiagnostics() {
    return {
      ...getStatusSnapshot(),
      logFilePath,
      recentEvents: recentEvents.slice(-50)
    };
  }

  function markRelinked(revision) {
    const rev = Number(revision) || 0;
    state.online = true;
    state.lastError = '';
    state.lastErrorAt = 0;
    if (rev > 0) {
      state.localRevision = rev;
      state.serverRevision = Math.max(state.serverRevision, rev);
    }
    state.lastSuccessfulSyncAt = Date.now();
    emitState(true);
  }

  return {
    flushOutbox,
    pullAndVerify,
    verifyAndReconcile,
    runFullSyncCycle,
    runPollTick,
    checkWatchdog,
    markRelinked,
    getStatusSnapshot,
    getDiagnostics,
    logEvent
  };
}

module.exports = {
  computeSyncManifest,
  canonicalStable,
  createCloudSyncManager
};
