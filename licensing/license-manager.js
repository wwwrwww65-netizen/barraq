/**
 * مدير الترخيص — تجربة 7 أيام، مهلة أوفلاين 3 أيام، Kill Switch، مزامنة LAN
 */
const fs = require('fs');
const path = require('path');
const { BrowserWindow } = require('electron');
const { getDeviceId, setCachedDeviceId } = require('./device-id');
const { invalidateRegCache } = require('./registry-win');
const { encryptTrialPayload, decryptTrialPayload } = require('./trial-crypto');
const { regSet, regGet } = require('./registry-win');
const firebase = require('./firebase-licensing');
const { recordDeviceTrial, checkMachineLock } = require('./machine-lock');
const {
  TRIAL_DAYS,
  OFFLINE_GRACE_DAYS,
  LOCAL_CACHE_FILE,
  SETUP_STATE_FILE,
  DB_HIDDEN_KEY,
  TIME_TAMPER_TOLERANCE_MS,
  BACKGROUND_SYNC_INTERVAL_MS,
  LICENSE_KICK_UDP_TYPE,
} = require('./constants');

const MS_DAY = 24 * 60 * 60 * 1000;

class LicenseManager {
  constructor() {
    this.app = null;
    this.getDbPath = null;
    this.cachePath = null;
    this.setupPath = null;
    this.cache = {};
    this.lanClients = new Map();
    this.backgroundTimer = null;
    this.localExpiryTimer = null;
    this.killed = false;
    this._trialReadCache = null;
    this._trialReadCacheAt = 0;
    this._setupCompleteCache = null;
    this._httpServerRef = null;
    this._udpSend = null;
    this._udpPort = 41234;
    this._broadcastAddr = '255.255.255.255';
  }

  init(app, getDbPathFn) {
    this.app = app;
    this.getDbPath = getDbPathFn;
    this.cachePath = path.join(app.getPath('userData'), LOCAL_CACHE_FILE);
    this.setupPath = path.join(app.getPath('userData'), SETUP_STATE_FILE);
    this.loadCache();
    if (this.cache.deviceId) {
      setCachedDeviceId(this.cache.deviceId);
    } else {
      const deviceId = getDeviceId();
      this.cache.deviceId = deviceId;
    }
    this.recordBootTime();
    this.saveCache();
  }

  invalidateTrialCache() {
    this._trialReadCache = null;
    this._trialReadCacheAt = 0;
    invalidateRegCache();
  }

  setNetworkRefs(udpSendFn, port, broadcastAddr) {
    this._udpSend = udpSendFn;
    this._udpPort = port;
    this._broadcastAddr = broadcastAddr;
  }

  setHttpServer(server) {
    this._httpServerRef = server;
  }

  loadCache() {
    try {
      if (fs.existsSync(this.cachePath)) {
        this.cache = JSON.parse(fs.readFileSync(this.cachePath, 'utf8'));
      }
    } catch (_) {
      this.cache = {};
    }
    if (!this.cache || typeof this.cache !== 'object') this.cache = {};
  }

  saveCache() {
    try {
      fs.writeFileSync(this.cachePath, JSON.stringify(this.cache, null, 2), 'utf8');
    } catch (e) {
      console.error('[License] saveCache:', e.message);
    }
  }

  markSetupComplete(meta) {
    this._setupCompleteCache = true;
    try {
      const at = Date.now();
      fs.writeFileSync(
        this.setupPath,
        JSON.stringify({ setupComplete: true, at, ...meta }, null, 2),
        'utf8'
      );
      this.cache.setupCompletedAt = at;
      this.saveCache();
    } catch (e) {
      console.warn('[License] markSetupComplete:', e.message);
    }
  }

  isSetupComplete() {
    if (this._setupCompleteCache !== null) return this._setupCompleteCache;
    try {
      if (fs.existsSync(this.setupPath)) {
        const j = JSON.parse(fs.readFileSync(this.setupPath, 'utf8'));
        this._setupCompleteCache = !!j.setupComplete;
        return this._setupCompleteCache;
      }
    } catch (_) {}
    this._setupCompleteCache = false;
    return false;
  }

  getSetupData() {
    try {
      if (fs.existsSync(this.setupPath)) {
        return JSON.parse(fs.readFileSync(this.setupPath, 'utf8'));
      }
    } catch (_) {}
    return null;
  }

  getDeviceId() {
    return getDeviceId();
  }

  buildTrialPayload(startedAt, endsAtOverride, extra = {}) {
    const endsAt = Number.isFinite(Number(endsAtOverride)) && Number(endsAtOverride) > 0
      ? Number(endsAtOverride)
      : startedAt + TRIAL_DAYS * MS_DAY;
    return {
      startedAt,
      trialEndsAt: endsAt,
      ...extra,
      v: 2,
    };
  }

  writeTrialTriple(deviceId, startedAt, endsAtOverride, extra = {}) {
    this.invalidateTrialCache();
    const payload = this.buildTrialPayload(startedAt, endsAtOverride, extra);
    const blob = encryptTrialPayload(deviceId, payload);

    this.cache.trialBlob = blob;
    this.cache.trialStartedAt = startedAt;
    this.cache.trialEndsAt = payload.trialEndsAt;
    this.cache.status = extra.status || 'trial';
    this.cache.plan = extra.plan || 'trial';
    if (this.cache.isHub === undefined) this.cache.isHub = true;
    if (!this.cache.hubDeviceId) this.cache.hubDeviceId = deviceId;
    this.saveCache();

    regSet(blob);
    this.writeTrialToDatabase(blob);
    try {
      const lsPath = path.join(this.app.getPath('userData'), 'license-ls-trial.json');
      fs.writeFileSync(lsPath, JSON.stringify({ blob }), 'utf8');
    } catch (_) {}
    try {
      recordDeviceTrial(deviceId, payload.trialEndsAt);
    } catch (_) {}
    this.invalidateTrialCache();
  }

  writeSubscriptionQuadruple(deviceId, subInfo = {}) {
    this.invalidateTrialCache();
    const now = Date.now();
    const startedAt = Number(subInfo.licenseStartedAt) || this.cache.licenseStartedAt || this.cache.firstActivationAt || now;
    const rawEndsAt = subInfo.licenseEndsAt != null && Number(subInfo.licenseEndsAt) > 0 ? Number(subInfo.licenseEndsAt) : null;
    const plan = String(subInfo.plan || (rawEndsAt ? 'custom' : 'permanent')).trim().toLowerCase();
    const effectiveEndsAt = plan === 'permanent' ? null : rawEndsAt;

    this.cache.status = 'active';
    this.cache.plan = plan;
    this.cache.licenseStartedAt = startedAt;
    this.cache.licenseEndsAt = effectiveEndsAt;
    this.cache.firstActivationAt = this.cache.firstActivationAt || startedAt;

    const trialStartAnchor = this.cache.trialStartedAt || startedAt;
    const trialEndAnchor = effectiveEndsAt || this.cache.trialEndsAt || (trialStartAnchor + TRIAL_DAYS * MS_DAY);
    const payload = this.buildTrialPayload(trialStartAnchor, trialEndAnchor, {
      status: 'active',
      plan,
      licenseStartedAt: startedAt,
      licenseEndsAt: effectiveEndsAt,
    });
    const blob = encryptTrialPayload(deviceId, payload);
    this.cache.trialBlob = blob;
    this.saveCache();

    regSet(blob);
    this.writeTrialToDatabase(blob);
    try {
      const lsPath = path.join(this.app.getPath('userData'), 'license-ls-trial.json');
      fs.writeFileSync(lsPath, JSON.stringify({ blob }), 'utf8');
    } catch (_) {}
    if (effectiveEndsAt) {
      try { recordDeviceTrial(deviceId, effectiveEndsAt); } catch (_) {}
    }
    this.invalidateTrialCache();
  }

  async updateRestaurantInfo(info) {
    if (!info) return;
    let changed = false;
    // نقبل أي قيمة حتى لو كانت فارغة (ما عدا undefined)
    if (info.restaurantName !== undefined && this.cache.restaurantName !== info.restaurantName) {
      this.cache.restaurantName = info.restaurantName; changed = true;
    }
    if (info.phone !== undefined && this.cache.phone !== info.phone) {
      this.cache.phone = info.phone; changed = true;
    }
    if (info.adminUsername !== undefined && this.cache.adminUsername !== info.adminUsername) {
      this.cache.adminUsername = info.adminUsername; changed = true;
    }

    if (changed) {
      this.saveCache();
    }
    // نرسل للفايربيس دائماً إذا كان Hub (حتى لو لم يتغير الكاش)
    // لأن السبب قد يكون أن الفايربيس ليس فيه البيانات بعد
    if (this.isThisDeviceHub()) {
      const hubId = this.cache.hubDeviceId || getDeviceId();
      const patch = {};
      if (this.cache.restaurantName) patch.restaurantName = this.cache.restaurantName;
      if (this.cache.phone) patch.phone = this.cache.phone;
      if (this.cache.adminUsername) patch.adminUsername = this.cache.adminUsername;
      if (Object.keys(patch).length > 0) {
        try {
          await firebase.upsertLicenseForHub(this.app, hubId, patch);
        } catch (_) {}
      }
    }
  }

  writeTrialToDatabase(blob) {
    try {
      const dbPath = this.getDbPath();
      let db = {};
      if (fs.existsSync(dbPath)) {
        const stats = fs.statSync(dbPath);
        // لا تقرأ/تكتب في الملف إذا كان ضخماً جداً (أكبر من 3 ميجابايت) لتجنب تجميد المعالج
        if (stats.size > 3 * 1024 * 1024) return;
        db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      }
      if (!db[DB_HIDDEN_KEY]) db[DB_HIDDEN_KEY] = {};
      db[DB_HIDDEN_KEY].trialBlob = blob;
      db[DB_HIDDEN_KEY].deviceId = getDeviceId();
      fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), 'utf8');
    } catch (e) {
      console.warn('[License] writeTrialToDatabase:', e.message);
    }
  }

  readTrialFromDatabase(deviceId) {
    try {
      const dbPath = this.getDbPath();
      if (!fs.existsSync(dbPath)) return null;
      const stats = fs.statSync(dbPath);
      // إذا كان الملف ضخماً جداً (قاعدة بيانات عملاقة)، نتخطى قراءته لتفادي تجميد النظام لثوانٍ طويلة
      // الترخيص سيعتمد على الأماكن الأخرى المشفرة كالـ Registry والملفات المخفية
      if (stats.size > 3 * 1024 * 1024) return null;

      const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      const blob = db[DB_HIDDEN_KEY] && db[DB_HIDDEN_KEY].trialBlob;
      return decryptTrialPayload(deviceId, blob);
    } catch (_) {
      return null;
    }
  }

  readTrialStartedAt(deviceId) {
    const dev = deviceId || getDeviceId();
    if (
      this._trialReadCache &&
      this._trialReadCache.deviceId === dev &&
      Date.now() - this._trialReadCacheAt < 15000
    ) {
      return this._trialReadCache.result;
    }

    const payloads = [];
    if (this.cache.trialBlob) {
      const p = decryptTrialPayload(dev, this.cache.trialBlob);
      if (p && p.startedAt) payloads.push(p);
    }
    const reg = regGet();
    if (reg) {
      const p = decryptTrialPayload(dev, reg);
      if (p && p.startedAt) payloads.push(p);
    }
    try {
      const cachePath = path.join(this.app.getPath('userData'), 'license-ls-trial.json');
      if (fs.existsSync(cachePath)) {
        const lsBlob = JSON.parse(fs.readFileSync(cachePath, 'utf8')).blob;
        const p = decryptTrialPayload(dev, lsBlob);
        if (p && p.startedAt) payloads.push(p);
      }
    } catch (_) {}
    const dbp = this.readTrialFromDatabase(dev);
    if (dbp && dbp.startedAt) payloads.push(dbp);

    const sources = payloads.map((p) => Number(p.startedAt)).filter((n) => Number.isFinite(n) && n > 0);
    let result = null;
    if (sources.length === 0) {
      result = null;
    } else {
      const min = Math.min(...sources);
      const max = Math.max(...sources);
      const endsCandidates = payloads.map((p) => Number(p.trialEndsAt)).filter((n) => Number.isFinite(n) && n > 0);
      const bestEndsAt = endsCandidates.length > 0 ? Math.max(...endsCandidates) : (min + TRIAL_DAYS * MS_DAY);
      const latestPayload = payloads[0] || {};
      if (max - min > MS_DAY) {
        result = { tamper: true, startedAt: max, trialEndsAt: bestEndsAt };
      } else {
        result = {
          tamper: false,
          startedAt: min,
          trialEndsAt: bestEndsAt,
          plan: latestPayload.plan || null,
          status: latestPayload.status || null,
          licenseStartedAt: latestPayload.licenseStartedAt || null,
          licenseEndsAt: latestPayload.licenseEndsAt !== undefined ? latestPayload.licenseEndsAt : null,
        };
      }
    }
    this._trialReadCache = { deviceId: dev, result };
    this._trialReadCacheAt = Date.now();
    return result;
  }

  recordBootTime() {
    const now = Date.now();
    const maxAnchor = Math.max(
      Number(this.cache.maxSeenTimeAt) || 0,
      Number(this.cache.lastShutdownAt) || 0,
      Number(this.cache.lastBootAt) || 0,
      Number(this.cache.lastFirebaseSyncAt) || 0
    );
    if (maxAnchor > 0 && now + TIME_TAMPER_TOLERANCE_MS < maxAnchor) {
      this.cache.timeTamperDetected = true;
    }
    this.cache.lastBootAt = now;
    this.cache.maxSeenTimeAt = Math.max(maxAnchor, now);
    this.saveCache();
  }

  recordHeartbeatTime() {
    const now = Date.now();
    const maxAnchor = Math.max(
      Number(this.cache.maxSeenTimeAt) || 0,
      Number(this.cache.lastShutdownAt) || 0,
      Number(this.cache.lastBootAt) || 0,
      Number(this.cache.lastFirebaseSyncAt) || 0
    );
    if (maxAnchor > 0 && now + TIME_TAMPER_TOLERANCE_MS < maxAnchor) {
      this.cache.timeTamperDetected = true;
      this.saveCache();
      return false;
    }
    if (!this.cache.maxSeenTimeAt || now - this.cache.maxSeenTimeAt > 60 * 1000) {
      this.cache.maxSeenTimeAt = Math.max(maxAnchor, now);
      this.saveCache();
    }
    return true;
  }

  recordShutdown() {
    const now = Date.now();
    this.cache.lastShutdownAt = now;
    this.cache.maxSeenTimeAt = Math.max(Number(this.cache.maxSeenTimeAt) || 0, now);
    this.saveCache();
  }

  markFirebaseSyncOk(patch) {
    const now = Date.now();
    this.cache.lastFirebaseSyncAt = now;
    this.cache.maxSeenTimeAt = Math.max(Number(this.cache.maxSeenTimeAt) || 0, now);
    if (patch) Object.assign(this.cache, patch);
    this.saveCache();
  }

  getEffectiveLicenseEndsAt(precomputedTrial) {
    const deviceId = getDeviceId();
    const trial = precomputedTrial !== undefined ? precomputedTrial : this.readTrialStartedAt(deviceId);
    if (this.cache.status === 'active') {
      const blobPlan = trial && trial.status === 'active' ? trial.plan : null;
      const blobEnds = trial && trial.status === 'active' && trial.licenseEndsAt ? Number(trial.licenseEndsAt) : null;
      const cacheEnds = this.cache.licenseEndsAt ? Number(this.cache.licenseEndsAt) : null;
      if (this.cache.plan === 'permanent' && !cacheEnds && (!blobEnds || blobPlan === 'permanent')) {
        return null;
      }
      return cacheEnds || blobEnds || null;
    }
    if (this.cache.status === 'trial') {
      return (trial && trial.trialEndsAt) || Number(this.cache.trialEndsAt) || null;
    }
    return null;
  }

  isTrialActive() {
    if (this.cache.status === 'active') return this.isLicenseActive();
    const deviceId = getDeviceId();
    const trial = this.readTrialStartedAt(deviceId);
    if (!trial || trial.tamper) return false;
    if (Date.now() > trial.trialEndsAt) return false;
    return this.cache.status === 'trial' || !!trial.startedAt;
  }

  isLicenseActive() {
    if (this.killed) return false;
    if (this.cache.timeTamperDetected) return false;
    const st = this.cache.status;
    if (st === 'blocked' || st === 'expired') return false;
    if (st === 'active') {
      const endsAt = this.getEffectiveLicenseEndsAt();
      if (endsAt && Date.now() > endsAt) return false;
      return true;
    }
    return this.isTrialActive();
  }

  offlineGraceExceeded() {
    // إذا كان الترخيص مفعلاً (دائم أو باشتراك زمني محدد) أو تجربة موثقة، يعمل عبر الشبكة المحلية بدون إنترنت حتى تاريخ انتهاء المدة المحدد
    if (this.cache.status === 'active') return false;
    if (this.cache.lastFirebaseSyncAt) return false;
    const anchor =
      this.cache.trialStartedAt ||
      this.cache.firstActivationAt ||
      this.cache.setupCompletedAt;
    if (!anchor) return false;
    return Date.now() - anchor > OFFLINE_GRACE_DAYS * MS_DAY;
  }

  evaluateAccess(precomputedTrial) {
    const deviceId = getDeviceId();
    this.recordHeartbeatTime();
    if (this.cache.timeTamperDetected) {
      return { ok: false, page: 'activation.html', lock: 'time_tamper', message: 'تم اكتشاف تلاعب بساعة النظام.' };
    }
    const trial = precomputedTrial !== undefined ? precomputedTrial : this.readTrialStartedAt(deviceId);
    if (this.cache.status === 'active') {
      const activeEndsAt = this.getEffectiveLicenseEndsAt(trial);
      if (activeEndsAt && Date.now() > activeEndsAt) {
        this.cache.status = 'expired';
        this.saveCache();
        return {
          ok: false,
          page: 'activation.html',
          lock: 'expired',
          message: 'انتهت مدة اشتراك الترخيص المحددة. يرجى التواصل مع الإدارة لتجديد الاشتراك.',
        };
      }
      if (!this.killed) {
        return { ok: true, page: 'login.html' };
      }
    }
    if (this.offlineGraceExceeded()) {
      return {
        ok: false,
        page: 'activation.html',
        lock: 'offline',
        message: 'يجب الاتصال بالإنترنت لتوثيق الجهاز (مرت أكثر من 3 أيام دون مزامنة).',
      };
    }
    if (this.cache.status === 'expired' || this.cache.status === 'blocked') {
      return {
        ok: false,
        page: 'activation.html',
        lock: this.cache.status,
        message: 'انتهى الترخيص أو تم إيقافه من الإدارة.',
      };
    }
    if (trial && trial.tamper) {
      return { ok: false, page: 'activation.html', lock: 'trial_tamper', message: 'بيانات التجربة غير متطابقة.' };
    }
    if (trial && Date.now() > trial.trialEndsAt && this.cache.status !== 'active') {
      this.cache.status = 'expired';
      this.saveCache();
      return { ok: false, page: 'activation.html', lock: 'expired', message: 'انتهت الفترة التجريبية المحددة للنظام.' };
    }
    if (this.isLicenseActive()) {
      return { ok: true, page: 'login.html' };
    }
    if (this.isSetupComplete()) {
      return { ok: false, page: 'activation.html', lock: null, message: null };
    }
    // لا يوجد إعداد ولا ترخيص → التحقق من مصادر متعددة قبل الذهاب لـ setup.html
    // المشكلة: عند تحديث التطبيق قد يكون كاش الترخيص فارغاً مؤقتاً
    // لكن الـ Registry وقاعدة البيانات لا تزال تحتوي على بيانات العميل القديم
    const hasAnyLicenseData = !!(
      this.cache.trialBlob ||
      this.cache.trialStartedAt ||
      this.cache.status
    );

    if (!hasAnyLicenseData) {
      // 🔒 التحقق من السجل (Registry) — لا يتأثر بتغيير مسار التثبيت عند التحديث
      const regBlob = regGet();
      if (regBlob) {
        console.log('[License] ⚠️ Cache empty but Registry has trial data — existing customer installing update');
        // استعادة البيانات من Registry إلى الكاش
        this.cache.trialBlob = regBlob;
        this.cache.status = 'trial';
        this.saveCache();
        // إعادة التقييم بعد استعادة البيانات
        if (this.isLicenseActive()) {
          return { ok: true, page: 'login.html' };
        }
        return { ok: false, page: 'activation.html', lock: null, message: null };
      }

      // 🔒 التحقق من قاعدة البيانات — مخبأة في مجلد userData
      try {
        const dbTrialData = this.readTrialFromDatabase(getDeviceId());
        if (dbTrialData && dbTrialData.startedAt) {
          console.log('[License] ⚠️ Cache empty but DB has trial data — existing customer installing update');
          this.writeTrialTriple(getDeviceId(), dbTrialData.startedAt);
          this.cache.status = 'trial';
          this.saveCache();
          if (this.isLicenseActive()) {
            return { ok: true, page: 'login.html' };
          }
          return { ok: false, page: 'activation.html', lock: null, message: null };
        }
      } catch (_) {}

      // لا توجد بيانات في أي مصدر → جهاز جديد فعلاً → صفحة الإعداد
      return { ok: true, page: 'welcome.html' };
    }
    return { ok: false, page: 'activation.html', lock: null, message: null };
  }

  async resolveStartupPage() {
    return new Promise((resolve) => {
      setImmediate(() => {
        try {
          const access = this.evaluateAccess();
          if (access.lock) {
            resolve(`activation.html?lock=${encodeURIComponent(access.lock)}`);
            return;
          }
          resolve(access.page);
        } catch (e) {
          resolve('login.html');
        }
      });
    });
  }

  packRestaurantFromRenderer(lsSnapshot) {
    let settings = {};
    try {
      settings = JSON.parse(lsSnapshot.restaurant_settings || '{}');
    } catch (_) {}
    return {
      restaurantName: settings.name || lsSnapshot.restaurantName || '',
      branch: settings.branch || '',
      phone: settings.phone || '',
      tax: settings.tax || '',
      adminUsername: lsSnapshot.admin_username || '',
      adminFullName: lsSnapshot.admin_fullname || lsSnapshot.setup_admin || '',
      restaurantSettings: lsSnapshot.restaurant_settings || '',
    };
  }

  async startTrial(restaurantPackage) {
    const deviceId = getDeviceId();
    const startedAt = Date.now();

    // ─── 1. فحص machine-lock المحلي (يعمل بدون إنترنت) ───────────
    const localLock = checkMachineLock(deviceId);
    if (localLock.expired) {
      return { success: false, error: localLock.reason };
    }

    // ─── 2. فحص Firebase (إذا توفر إنترنت) ───────────────────────
    try {
      const existingLic = await firebase.refreshLicenseFromCloud(this.app, deviceId);
      if (existingLic) {
        const st = existingLic.status;
        if (st === 'expired' || st === 'blocked') {
          return { success: false, error: 'هذا الجهاز استنفذ الفترة التجريبية أو تم حظره. تواصل مع الدعم للتفعيل الدائم.' };
        }
        if (st === 'trial' && existingLic.trialEndsAt) {
          const endsAt = existingLic.trialEndsAt.toDate ? existingLic.trialEndsAt.toDate() : new Date(existingLic.trialEndsAt);
          if (Date.now() > endsAt.getTime()) {
            return { success: false, error: 'انتهت الفترة التجريبية لهذا الجهاز. تواصل مع الدعم للتفعيل الدائم.' };
          }
        }
      }
    } catch (_) {
      // بدون إنترنت → نكمل، المراقبة المحلية تكفي
    }

    this.writeTrialTriple(deviceId, startedAt);
    this.cache.firstActivationAt = startedAt;
    this.saveCache();

    // ─── 3. تسجيل بصمة الجهاز في مواقع النظام ────────────────────
    const trialEndsAt = startedAt + TRIAL_DAYS * MS_DAY;
    recordDeviceTrial(deviceId, trialEndsAt);

    const req = {
      type: 'trial_start',
      deviceId,
      hubDeviceId: deviceId,
      clientDeviceId: deviceId,
      status: 'pending',
      ...restaurantPackage,
    };

    try {
      await firebase.upsertLicenseForHub(this.app, deviceId, {
        status: 'trial',
        allowedClients: 2,
        services: { lan: true, cloud: true },
        trialStartedAt: new Date(startedAt),
        trialEndsAt: new Date(trialEndsAt),
        restaurantName: restaurantPackage.restaurantName || '',
        adminUsername: restaurantPackage.adminUsername || '',
      });
      await firebase.createActivationRequest(this.app, req);
      this.markFirebaseSyncOk({
        licenseDocId: this.cache.licenseDocId,
        allowedClients: 2,
        status: 'trial',
        hubDeviceId: deviceId,
        isHub: true,
      });
      return { success: true };
    } catch (e) {
      this.markFirebaseSyncOk({ status: 'trial', allowedClients: 2, hubDeviceId: deviceId, isHub: true });
      return { success: true, offline: true, warning: e.message };
    }
  }

  async requestPermanentActivation(restaurantPackage) {
    const deviceId = getDeviceId();
    const req = {
      type: 'permanent_activate',
      deviceId,
      hubDeviceId: this.cache.hubDeviceId || deviceId,
      clientDeviceId: deviceId,
      status: 'pending',
      ...restaurantPackage,
    };
    try {
      await firebase.createActivationRequest(this.app, req);
      this.markFirebaseSyncOk();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async requestExtraDevices(restaurantPackage) {
    const deviceId = getDeviceId();
    const req = {
      type: 'extra_devices',
      deviceId,
      hubDeviceId: this.cache.hubDeviceId || deviceId,
      clientDeviceId: deviceId,
      status: 'pending',
      currentAllowed: this.cache.allowedClients || 1,
      ...restaurantPackage, // contains requestedDevicesCount
    };
    try {
      await firebase.createActivationRequest(this.app, req);
      this.markFirebaseSyncOk();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  applyCloudLicenseRecord(lic, deviceId) {
    const now = Date.now();
    const allowed = Number(lic.allowedClients) || Number(lic.deviceLimit) || 1;
    let status = lic.status || 'trial';
    const rawPlan = String(lic.plan || '').trim().toLowerCase();
    const licenseStartedAt = Number(lic.licenseStartedAt) || Number(lic.createdAt) || now;
    const licenseEndsAt = lic.licenseEndsAt != null && Number(lic.licenseEndsAt) > 0 ? Number(lic.licenseEndsAt) : null;
    const trialStartedAt = Number(lic.trialStartedAt) || Number(lic.createdAt) || now;
    const trialEndsAt = lic.trialEndsAt != null && Number(lic.trialEndsAt) > 0 ? Number(lic.trialEndsAt) : (trialStartedAt + TRIAL_DAYS * MS_DAY);
    const plan = status === 'trial'
      ? 'trial'
      : (['permanent', '1m', '3m', '6m', '1y', 'custom'].includes(rawPlan)
        ? rawPlan
        : (licenseEndsAt ? 'custom' : 'permanent'));

    if (status === 'active' && plan !== 'permanent' && licenseEndsAt && licenseEndsAt <= now) {
      status = 'expired';
    } else if (status === 'trial' && trialEndsAt && trialEndsAt <= now) {
      status = 'expired';
    }

    const prevStatus = this.cache.status;
    const prevPlan = this.cache.plan;
    const prevEndsAt = this.getEffectiveLicenseEndsAt();
    const wasKilled = this.killed;
    const localDevId = getDeviceId();

    if (status === 'active') {
      this.killed = false;
      this.cache.timeTamperDetected = false;
      this.writeSubscriptionQuadruple(localDevId, {
        plan,
        licenseStartedAt,
        licenseEndsAt: plan === 'permanent' ? null : licenseEndsAt,
      });
    } else if (status === 'trial') {
      this.killed = false;
      this.cache.timeTamperDetected = false;
      const localTrial = this.readTrialStartedAt(localDevId);
      if (
        !localTrial ||
        localTrial.tamper ||
        Math.abs((localTrial.startedAt || 0) - trialStartedAt) > MS_DAY ||
        Math.abs((localTrial.trialEndsAt || 0) - trialEndsAt) > 60 * 1000
      ) {
        this.writeTrialTriple(localDevId, trialStartedAt, trialEndsAt, { status: 'trial', plan: 'trial' });
      }
      this.invalidateTrialCache();
    }

    this.markFirebaseSyncOk({
      licenseDocId: lic.id,
      allowedClients: allowed,
      status,
      plan,
      licenseStartedAt,
      licenseEndsAt: status === 'active' && plan !== 'permanent' ? licenseEndsAt : null,
      trialStartedAt,
      trialEndsAt,
      hubDeviceId: lic.hubDeviceId || deviceId,
      services: lic.services || { lan: true, cloud: true },
    });

    const nextEndsAt = this.getEffectiveLicenseEndsAt();
    if (status === 'expired' || status === 'blocked') {
      this.executeKillSwitch(status);
    } else if (wasKilled || prevStatus === 'blocked' || prevStatus === 'expired' || prevStatus !== status || prevPlan !== plan || prevEndsAt !== nextEndsAt) {
      this.broadcastLanRestore(status, plan, nextEndsAt);
      this.broadcastToRenderers('license-killed', { reason: status, restored: true, plan, endsAt: nextEndsAt });
    }
    return { success: true, found: true, status, plan, allowedClients: allowed, endsAt: nextEndsAt };
  }

  async checkStatusFromCloud() {
    const deviceId = this.cache.hubDeviceId || getDeviceId();
    try {
      let lic = await firebase.refreshLicenseFromCloud(this.app, deviceId);
      
      // ─── رفع الأجهزة القديمة (Migration) ───
      if (!lic && (this.cache.status === 'active' || this.cache.status === 'trial')) {
        const setupData = this.getSetupData() || {};
        await firebase.upsertLicenseForHub(this.app, deviceId, {
          status: this.cache.status,
          allowedClients: this.cache.allowedClients || 1,
          restaurantName: this.cache.restaurantName || setupData.restaurantName || 'عميل قديم',
          adminUsername: setupData.adminUsername || '',
          phone: setupData.phone || '',
          createdAt: new Date(),
          updatedAt: new Date()
        });
        lic = await firebase.refreshLicenseFromCloud(this.app, deviceId);
      }

      if (!lic) {
        return { success: true, found: false };
      }
      return this.applyCloudLicenseRecord(lic, deviceId);
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async refreshLicenseManual() {
    return this.checkStatusFromCloud();
  }

  async requestUpgrade(clientDeviceId, hubDeviceId) {
    try {
      await firebase.createActivationRequest(this.app, {
        type: 'upgrade_request',
        deviceId: clientDeviceId,
        hubDeviceId: hubDeviceId || this.cache.hubDeviceId || getDeviceId(),
        clientDeviceId,
        status: 'pending',
        message: 'طلب ترقية عدد الأجهزة',
      });
      this.markFirebaseSyncOk();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  isThisDeviceHub() {
    const id = getDeviceId();
    return (
      this.cache.isHub === true ||
      this.cache.hubDeviceId === id ||
      (this.isSetupComplete() && !this.cache.hubDeviceId)
    );
  }

  isLanClientAdmitted(deviceId, ip) {
    const entry = this.lanClients.get(String(deviceId || ''));
    if (!entry || entry.admitted !== true || Date.now() - entry.lastSeen > 90_000) return false;
    return !ip || String(entry.ip || '').replace(/^::ffff:/, '') === String(ip).replace(/^::ffff:/, '');
  }

  touchLanClient(deviceId, ip) {
    const entry = this.lanClients.get(String(deviceId || ''));
    const cleanIp = String(ip || '').replace(/^::ffff:/, '');
    if (!entry || entry.admitted !== true || !cleanIp || entry.ip !== cleanIp) return false;
    entry.lastSeen = Date.now();
    return true;
  }

  getLanJoinGrant() {
    if (!this.isThisDeviceHub() || !this.isLicenseActive()) return null;
    const setup = this.getSetupData() || {};
    const trial = this.readTrialStartedAt(getDeviceId());
    return {
      hubDeviceId: this.cache.hubDeviceId || getDeviceId(),
      status: this.cache.status || (trial ? 'trial' : 'active'),
      plan: this.cache.plan || (this.cache.status === 'trial' ? 'trial' : 'permanent'),
      allowedClients: Number(this.cache.allowedClients) || 1,
      trialStartedAt: (trial && trial.startedAt) || this.cache.trialStartedAt || null,
      trialEndsAt: (trial && trial.trialEndsAt) || this.cache.trialEndsAt || null,
      licenseStartedAt: this.cache.licenseStartedAt || null,
      licenseEndsAt: this.getEffectiveLicenseEndsAt(trial),
      restaurantName: this.cache.restaurantName || setup.restaurantName || '',
    };
  }

  adoptLanJoinGrant(grant) {
    if (!grant || !['active', 'trial'].includes(grant.status)) throw new Error('invalid_restaurant_license');
    const ownId = getDeviceId();
    const hubId = String(grant.hubDeviceId || '');
    const allowed = Number(grant.allowedClients);
    if (!hubId || hubId === ownId || !Number.isInteger(allowed) || allowed < 1) throw new Error('invalid_restaurant_license');
    if (grant.status === 'trial') {
      const startedAt = Number(grant.trialStartedAt);
      const endsAt = Number(grant.trialEndsAt);
      if (!Number.isFinite(startedAt) || startedAt <= 0 || !Number.isFinite(endsAt) || endsAt <= Date.now()) throw new Error('restaurant_trial_expired');
      this.writeTrialTriple(ownId, startedAt, endsAt, { status: 'trial', plan: 'trial' });
      this.cache.status = 'trial';
      this.cache.plan = 'trial';
      this.cache.trialEndsAt = endsAt;
    } else {
      const licEndsAt = grant.licenseEndsAt != null && Number(grant.licenseEndsAt) > 0 ? Number(grant.licenseEndsAt) : null;
      if (licEndsAt && licEndsAt <= Date.now()) throw new Error('restaurant_license_expired');
      const plan = grant.plan || (licEndsAt ? 'custom' : 'permanent');
      this.writeSubscriptionQuadruple(ownId, {
        plan,
        licenseStartedAt: Number(grant.licenseStartedAt) || Date.now(),
        licenseEndsAt: licEndsAt,
      });
    }
    this.cache.deviceId = ownId;
    this.cache.hubDeviceId = hubId;
    this.cache.isHub = false;
    this.cache.allowedClients = allowed;
    this.cache.restaurantName = String(grant.restaurantName || '');
    this.cache.lastFirebaseSyncAt = Date.now();
    this.saveCache();
    this.invalidateTrialCache();
    return { success: true, restaurantName: this.cache.restaurantName, status: this.cache.status };
  }

  countLanClients() {
    const now = Date.now();
    const windowMs = 30 * 60 * 1000;
    let n = 0;
    for (const [, v] of this.lanClients) {
      if (now - v.lastSeen < windowMs) n++;
    }
    return n;
  }

  handlePeerPingLicense(data, rinfo, instanceId, server) {
    if (!this.isThisDeviceHub() || !this.isLicenseActive()) return null;

    const clientDeviceId = data.deviceId;
    if (!clientDeviceId) return null;

    const allowed = Number(this.cache.allowedClients) || 1;
    const hubId = getDeviceId();

    const previousClient = this.lanClients.get(clientDeviceId);
    this.lanClients.set(clientDeviceId, {
      ip: rinfo.address,
      lastSeen: Date.now(),
      hostname: data.hostname || '',
      admitted: true,
    });

    const activeIds = new Set([hubId]);
    const now = Date.now();
    for (const [id, v] of this.lanClients) {
      if (v.admitted && now - v.lastSeen < 30 * 60 * 1000) activeIds.add(id);
    }

    const total = activeIds.size;
    const send = (payload) => {
      try {
        const msg = Buffer.from(JSON.stringify({ ...payload, instanceId }));
        server.send(msg, 0, msg.length, this._udpPort, this._broadcastAddr);
      } catch (e) {
        console.error('[License] UDP send:', e.message);
      }
    };

    if (total > allowed) {
      if (!previousClient) this.lanClients.delete(clientDeviceId);
      send({
        type: 'peer_rejected',
        hubDeviceId: hubId,
        clientDeviceId,
        reason: 'max_clients',
        allowedClients: allowed,
      });
      return { rejected: true };
    }

    send({
      type: 'peer_pong',
      hostname: require('os').hostname(),
      hasData: true,
      hubDeviceId: hubId,
      accepted: true,
      allowedClients: allowed,
    });
    return { accepted: true };
  }

  getLinkedDevicesList() {
    const list = [];
    const hubId = getDeviceId();
    list.push({ deviceId: hubId, role: 'hub', lastSeen: Date.now() });
    const now = Date.now();
    for (const [id, v] of this.lanClients) {
      if (now - v.lastSeen < 30 * 60 * 1000) {
        list.push({ deviceId: id, ip: v.ip, hostname: v.hostname, lastSeen: v.lastSeen });
      }
    }
    return list;
  }

  checkLocalExpirationTick() {
    try {
      const timeOk = this.recordHeartbeatTime();
      if (!timeOk || this.cache.timeTamperDetected) {
        if (!this.killed) this.executeKillSwitch('time_tamper');
        return;
      }
      const st = this.cache.status;
      if (st === 'active' || st === 'trial') {
        const endsAt = this.getEffectiveLicenseEndsAt();
        if (endsAt && Date.now() > endsAt) {
          console.warn('[License] Local subscription/trial period ended — locking immediately');
          this.executeKillSwitch('expired');
        }
      }
    } catch (_) {}
  }

  async backgroundSyncTick() {
    // فحص محلي فوري لانتهاء المدة حتى بدون إنترنت
    this.checkLocalExpirationTick();

    const isHub = this.isThisDeviceHub();
    try {
      const hubId = this.cache.hubDeviceId || getDeviceId();
      if (isHub && this.isLicenseActive()) {
        const linked = this.getLinkedDevicesList();
        await firebase.syncLinkedDevicesToLicense(this.app, hubId, linked);
      }
      let lic = await firebase.refreshLicenseFromCloud(this.app, hubId);
      
      // ─── رفع الأجهزة القديمة (Migration) ───
      const isExistingCustomer = this.isSetupComplete() && !this.cache.status;
      const hasLocalStatus = this.cache.status === 'active' || this.cache.status === 'trial';

      if (!lic && (hasLocalStatus || isExistingCustomer)) {
        const uploadStatus = this.cache.status || 'trial';
        const setupData = this.getSetupData() || {};
        await firebase.upsertLicenseForHub(this.app, hubId, {
          status: uploadStatus,
          allowedClients: this.cache.allowedClients || 1,
          restaurantName: this.cache.restaurantName || setupData.restaurantName || '',
          adminUsername: this.cache.adminUsername || setupData.adminUsername || '',
          phone: this.cache.phone || setupData.phone || '',
          createdAt: new Date(),
          updatedAt: new Date()
        });
        lic = await firebase.refreshLicenseFromCloud(this.app, hubId);
      } else if (lic) {
        const patch = {};
        if (!lic.phone && this.cache.phone) patch.phone = this.cache.phone;
        if (!lic.restaurantName && this.cache.restaurantName) patch.restaurantName = this.cache.restaurantName;
        if (!lic.adminUsername && this.cache.adminUsername) patch.adminUsername = this.cache.adminUsername;
        if (Object.keys(patch).length > 0) {
          await firebase.upsertLicenseForHub(this.app, hubId, patch);
        }
      }

      if (lic) {
        this.applyCloudLicenseRecord(lic, hubId);
      }
    } catch (e) {
      console.warn('[License] backgroundSync:', e.message);
    }
  }

  startBackgroundWorker() {
    if (this.backgroundTimer) clearInterval(this.backgroundTimer);
    if (this.localExpiryTimer) clearInterval(this.localExpiryTimer);
    // مؤقت فحص محلي كل 5 ثوانٍ يعمل 100% أوفلاين لقفل النظام فور انتهاء المدة المحددة
    this.localExpiryTimer = setInterval(() => {
      this.checkLocalExpirationTick();
    }, 5000);
    this.backgroundTimer = setInterval(() => {
      this.backgroundSyncTick().catch(() => {});
    }, BACKGROUND_SYNC_INTERVAL_MS);
    const firstDelay = global._mcWeakHost ? 8000 : 3000;
    setTimeout(() => this.backgroundSyncTick().catch(() => {}), firstDelay);
  }

  stopBackgroundWorker() {
    if (this.backgroundTimer) clearInterval(this.backgroundTimer);
    if (this.localExpiryTimer) clearInterval(this.localExpiryTimer);
    this.backgroundTimer = null;
    this.localExpiryTimer = null;
  }

  broadcastLanRestore(status = 'active', plan = null, endsAt = null) {
    try {
      if (this._udpSend && this.isThisDeviceHub()) {
        const msg = Buffer.from(
          JSON.stringify({
            type: LICENSE_KICK_UDP_TYPE,
            restored: true,
            reason: status,
            plan: plan || this.cache.plan || (status === 'trial' ? 'trial' : 'permanent'),
            endsAt: endsAt !== undefined ? endsAt : this.getEffectiveLicenseEndsAt(),
            hubDeviceId: this.cache.hubDeviceId || getDeviceId(),
            senderDeviceId: getDeviceId(),
          })
        );
        this._udpSend(msg, 0, msg.length, this._udpPort, this._broadcastAddr);
      }
    } catch (_) {}
  }

  restoreFromHubLan(status = 'active', plan = null, endsAt = null) {
    const nextStatus = status === 'trial' ? 'trial' : 'active';
    const localDevId = getDeviceId();
    this.killed = false;
    this.cache.timeTamperDetected = false;
    this.cache.status = nextStatus;
    if (nextStatus === 'active') {
      this.writeSubscriptionQuadruple(localDevId, {
        plan: plan || this.cache.plan || (endsAt ? 'custom' : 'permanent'),
        licenseStartedAt: this.cache.licenseStartedAt || Date.now(),
        licenseEndsAt: endsAt || null,
      });
    } else if (endsAt && Number(endsAt) > Date.now()) {
      this.writeTrialTriple(localDevId, this.cache.trialStartedAt || Date.now(), Number(endsAt), { status: 'trial', plan: 'trial' });
    }
    this.cache.lastFirebaseSyncAt = Date.now();
    this.saveCache();
    this.invalidateTrialCache();
    this.broadcastToRenderers('license-killed', { reason: nextStatus, restored: true });
  }

  executeKillSwitch(reason, options = {}) {
    const lockReason = reason === 'blocked' ? 'blocked' : (reason === 'time_tamper' ? 'time_tamper' : 'expired');
    const alreadyKilledSameReason = this.killed && this.cache.status === lockReason;
    this.killed = true;
    if (lockReason !== 'time_tamper') {
      this.cache.status = lockReason;
    }
    this.saveCache();

    if (!options.fromUdp && !alreadyKilledSameReason && this.isThisDeviceHub()) {
      try {
        if (this._udpSend) {
          const msg = Buffer.from(
            JSON.stringify({
              type: LICENSE_KICK_UDP_TYPE,
              reason: lockReason,
              hubDeviceId: this.cache.hubDeviceId || getDeviceId(),
              senderDeviceId: getDeviceId(),
            })
          );
          this._udpSend(msg, 0, msg.length, this._udpPort, this._broadcastAddr);
        }
      } catch (_) {}
    }

    const activationFilePath = path.join(__dirname, '..', 'activation.html');
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        try {
          win.webContents.send('license-killed', { reason: lockReason });
          const currentUrl = String(win.webContents.getURL() || '');
          if (!currentUrl.includes('activation.html')) {
            win.loadFile(activationFilePath, { query: { lock: lockReason } }).catch(() => {});
          }
        } catch (_) {}
      }
    });
  }

  broadcastToRenderers(channel, payload) {
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) win.webContents.send(channel, payload);
    });
  }

  formatRemainingDuration(endsAt, status, isPermanent) {
    if (status === 'blocked') return { remainingDays: 0, remainingText: 'موقوف من الإدارة' };
    if (status === 'expired') return { remainingDays: 0, remainingText: 'منتهي الصلاحية' };
    if (status === 'active' && isPermanent) {
      return { remainingDays: null, remainingText: 'تفعيل دائم مدى الحياة ♾️' };
    }
    if (!endsAt || !Number.isFinite(Number(endsAt))) {
      return { remainingDays: null, remainingText: '—' };
    }
    const diffMs = Number(endsAt) - Date.now();
    if (diffMs <= 0) {
      return { remainingDays: 0, remainingText: 'منتهي الصلاحية' };
    }
    const days = Math.floor(diffMs / MS_DAY);
    const hours = Math.floor((diffMs % MS_DAY) / (60 * 60 * 1000));
    const minutes = Math.floor((diffMs % (60 * 60 * 1000)) / (60 * 1000));
    if (days > 0) {
      return {
        remainingDays: days,
        remainingText: `متبقي ${days} يوم${hours > 0 ? ` و ${hours} ساعة` : ''}`,
      };
    }
    if (hours > 0) {
      return {
        remainingDays: 0,
        remainingText: `متبقي ${hours} ساعة و ${minutes} دقيقة`,
      };
    }
    return {
      remainingDays: 0,
      remainingText: `متبقي ${Math.max(1, minutes)} دقيقة`,
    };
  }

  getPublicInfo() {
    const deviceId = this.cache.deviceId || getDeviceId();
    const trial = this.readTrialStartedAt(deviceId);
    const access = this.evaluateAccess(trial);
    const status = this.cache.status || 'none';
    const rawPlan = String(this.cache.plan || (trial && trial.plan) || '').trim().toLowerCase();
    const effectiveEndsAt = this.getEffectiveLicenseEndsAt(trial);
    const isPermanent = status === 'active' && !effectiveEndsAt;
    const plan = status === 'trial'
      ? 'trial'
      : (status === 'active'
        ? (isPermanent ? 'permanent' : (['1m', '3m', '6m', '1y', 'custom'].includes(rawPlan) ? rawPlan : 'custom'))
        : (rawPlan || 'none'));

    const planLabels = {
      none: 'غير مفعّل',
      trial: 'فترة تجريبية مجانية',
      permanent: 'نسخة دائمة (مدى الحياة)',
      '1m': 'اشتراك شهري (شهر واحد)',
      '3m': 'اشتراك ربع سنوي (3 أشهر)',
      '6m': 'اشتراك نصف سنوي (6 أشهر)',
      '1y': 'اشتراك سنوي (سنة كاملة)',
      custom: 'اشتراك بمدة محددة',
    };
    const statusLabels = {
      none: 'غير مفعّل',
      trial: 'تجربة مجانية',
      active: planLabels[plan] || 'نسخة مفعّلة',
      expired: 'منتهي الصلاحية',
      blocked: 'موقوف من الإدارة',
    };

    const riyadhFmt = (ms) => {
      if (!ms || !Number.isFinite(Number(ms))) return '—';
      try {
        return new Date(Number(ms)).toLocaleString('ar-SA', {
          timeZone: 'Asia/Riyadh',
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      } catch (_) {
        return new Date(Number(ms)).toLocaleString('ar-SA');
      }
    };

    const startsAt = status === 'active'
      ? (this.cache.licenseStartedAt || this.cache.firstActivationAt || (trial && trial.startedAt) || null)
      : ((trial && trial.startedAt) || this.cache.trialStartedAt || null);
    const startsAtLabel = startsAt ? riyadhFmt(startsAt) : '—';

    let endsAtLabel = '—';
    if (status === 'active' && isPermanent) {
      endsAtLabel = 'مفتوح — مدى الحياة ♾️';
    } else if (effectiveEndsAt) {
      endsAtLabel = riyadhFmt(effectiveEndsAt);
    } else if (trial && !trial.tamper && trial.trialEndsAt) {
      endsAtLabel = riyadhFmt(trial.trialEndsAt);
    }

    const { remainingDays, remainingText } = this.formatRemainingDuration(effectiveEndsAt, status, isPermanent);

    return {
      deviceId,
      status,
      plan,
      planLabel: planLabels[plan] || statusLabels[status] || status,
      statusLabel: statusLabels[status] || status,
      allowedClients: this.cache.allowedClients ?? 1,
      startsAt,
      startsAtLabel,
      endsAt: effectiveEndsAt,
      endsAtLabel,
      trialEndsAt: effectiveEndsAt || (trial ? trial.trialEndsAt : null),
      trialEndsAtLabel: endsAtLabel,
      isPermanent,
      remainingDays,
      remainingText,
      canLogin: access.ok,
      lastFirebaseSyncAt: this.cache.lastFirebaseSyncAt || null,
    };
  }
}

module.exports = new LicenseManager();
