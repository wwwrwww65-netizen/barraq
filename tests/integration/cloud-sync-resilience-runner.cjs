'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');
const Database = require('better-sqlite3');

const root = path.resolve(__dirname, '..', '..');
const { CloudClient } = require(path.join(root, 'cloud-client.js'));
const { computeSyncManifest, createCloudSyncManager } = require(path.join(root, 'cloud-sync-manager.js'));

// Load an isolated copy of sql-database.js per simulated device (since sql-database.js holds a module-level `db` handle)
function loadIsolatedLocalDb(dbFilePath) {
  const modPath = require.resolve(path.join(root, 'sql-database.js'));
  const saved = require.cache[modPath];
  delete require.cache[modPath];
  const api = require(modPath);
  if (saved) require.cache[modPath] = saved;
  else delete require.cache[modPath];
  api.initDb(dbFilePath);
  return api;
}

function makeMockAppAndStorage(userDataDir) {
  return {
    app: { getPath: () => userDataDir },
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(String(s), 'utf8'),
      decryptString: (b) => Buffer.from(b).toString('utf8')
    }
  };
}

async function waitForHealth(base, child) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) throw new Error('cloud server exited early: ' + child.exitCode);
    try {
      const r = await fetch(base + '/health');
      if (r.ok) return;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('cloud server health timeout');
}

function enqueueLocalOrder(dbAPI, order) {
  if (!order.uuid) order.uuid = crypto.randomUUID();
  if (!order.timestamp) order.timestamp = Date.now();
  if (!order.updatedAt) order.updatedAt = order.timestamp;
  return dbAPI.runInTransaction(() => {
    const res = dbAPI.saveOrder(order);
    assert.equal(res.success, true, 'local saveOrder failed');
    dbAPI.enqueueSyncOperation('saveOrder', { args: [order] });
    return res;
  });
}

function enqueueLocalWriteFullSlice(dbAPI, slice) {
  const keys = Object.keys(slice);
  const before = dbAPI.readSlice(keys);
  return dbAPI.runInTransaction(() => {
    const ok = dbAPI.writeFull(slice);
    assert.equal(ok, true, 'local writeFull failed');
    const after = dbAPI.readSlice(keys);
    const compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify({ before, after }))).toString('base64');
    dbAPI.enqueueSyncOperation('mergeSnapshot', { compressed });
    return ok;
  });
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boxsoft-sync-resilience-'));
  const dataDir = path.join(tmpDir, 'server-data');
  const backupDir = path.join(tmpDir, 'server-backups');
  const hubDir = path.join(tmpDir, 'hub-userData');
  const subDir = path.join(tmpDir, 'sub-userData');
  for (const d of [dataDir, backupDir, hubDir, subDir]) fs.mkdirSync(d, { recursive: true });

  const port = 19700 + Math.floor(Math.random() * 500);
  const base = `http://127.0.0.1:${port}`;
  const adminKey = 'test-sync-resilience-admin-key-0123456789abcdef';
  const restaurantId = '77777777-7777-4777-8777-777777777777';
  const hubDeviceId = 'HUB-DEV-0001';
  const subDeviceId = 'SUB-DEV-0002';
  const hubToken = crypto.randomBytes(32).toString('base64url');
  const subToken = crypto.randomBytes(32).toString('base64url');
  const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

  // Seed control plane with 1 active restaurant + Hub & Sub devices
  const control = new Database(path.join(dataDir, 'cloud.sqlite'));
  control.exec(`
    CREATE TABLE restaurants (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, license_hash TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL, plan TEXT NOT NULL, device_limit INTEGER NOT NULL,
      services_json TEXT NOT NULL, created_at INTEGER NOT NULL, trial_ends_at INTEGER,
      trial_started_at INTEGER, firebase_license_id TEXT UNIQUE, hub_device_id TEXT
    );
    CREATE TABLE devices (
      id TEXT PRIMARY KEY, restaurant_id TEXT NOT NULL, device_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1,
      last_seen INTEGER NOT NULL, UNIQUE(restaurant_id, device_id)
    );
    CREATE TABLE tenant_revisions (restaurant_id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE applied_operations (
      restaurant_id TEXT NOT NULL, operation_id TEXT NOT NULL, revision INTEGER NOT NULL,
      result_json TEXT NOT NULL, PRIMARY KEY(restaurant_id,operation_id)
    );
  `);
  const now = Date.now();
  control.prepare('INSERT INTO restaurants(id,name,license_hash,status,plan,device_limit,services_json,created_at,hub_device_id) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(restaurantId, 'Resilience Test Restaurant', sha('lic-resilience'), 'active', 'permanent', 5, JSON.stringify({ cloud: true, lan: true }), now, hubDeviceId);
  control.prepare('INSERT INTO devices(id,restaurant_id,device_id,token_hash,active,last_seen) VALUES(?,?,?,?,1,?)')
    .run(crypto.randomUUID(), restaurantId, hubDeviceId, sha(hubToken), now);
  control.prepare('INSERT INTO devices(id,restaurant_id,device_id,token_hash,active,last_seen) VALUES(?,?,?,?,1,?)')
    .run(crypto.randomUUID(), restaurantId, subDeviceId, sha(subToken), now);
  control.close();

  const child = spawn(process.execPath, [path.join(root, 'cloud-server', 'server.js')], {
    cwd: root,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(port),
      DATA_DIR: dataDir,
      BACKUP_DIR: backupDir,
      CLOUD_ADMIN_KEY: adminKey,
      CLOUD_DATA_KEY: crypto.randomBytes(32).toString('base64')
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  let serverLogs = '';
  child.stdout.on('data', (c) => { serverLogs += c.toString(); });
  child.stderr.on('data', (c) => { serverLogs += c.toString(); });

  let hubDb, subDb;
  let faultProxy = null;

  try {
    await waitForHealth(base, child);

    hubDb = loadIsolatedLocalDb(path.join(hubDir, 'pos_database.db'));
    subDb = loadIsolatedLocalDb(path.join(subDir, 'pos_database.db'));

    const hubMock = makeMockAppAndStorage(hubDir);
    const subMock = makeMockAppAndStorage(subDir);
    const hubClient = new CloudClient(hubMock.app, hubMock.safeStorage);
    const subClient = new CloudClient(subMock.app, subMock.safeStorage);

    hubClient.save({ endpoint: base, restaurantId, revision: 0, needsPull: false, accessToken: hubToken });
    subClient.save({ endpoint: base, restaurantId, revision: 0, needsPull: true, accessToken: subToken });

    const hubMgr = createCloudSyncManager({
      dbAPI: hubDb,
      getCloudClient: () => hubClient,
      logFilePath: path.join(hubDir, 'cloud_sync.log'),
      options: { stuckPhaseTimeoutMs: 300, verifyIntervalMs: 100, retryBackoffBaseMs: 50, batchReceiptMinAgeMs: 0 }
    });
    const subMgr = createCloudSyncManager({
      dbAPI: subDb,
      getCloudClient: () => subClient,
      logFilePath: path.join(subDir, 'cloud_sync.log'),
      options: { stuckPhaseTimeoutMs: 300, verifyIntervalMs: 100, retryBackoffBaseMs: 50, batchReceiptMinAgeMs: 0 }
    });

    // Bootstrap Hub with initial menu + inventory
    hubDb.saveCategory({ id: 'cat-1', nameAr: 'مشويات', order: 1 });
    hubDb.saveProduct({ id: 'prod-1', nameAr: 'مندي دجاج', price: 25, categoryId: 'cat-1', isActive: true });
    hubDb.saveInventoryItem({ id: 'inv-1', sku: 'SKU-CHICK', name: 'مندي دجاج', warehouseId: 'main', qty: 1000, minQty: 10 });
    await hubClient.push({ database: hubDb.readFull(), localSettings: { restaurant_name: 'مندي وشعبيات نهم' } });

    // Sub pulls initial state
    const initPull = await subMgr.runFullSyncCycle({ manual: true });
    assert.equal(initPull.verified.verifiedInSync, true, 'Initial Sub pull must be verified in sync');
    assert.equal(subDb.getProducts().length, 1);

    // =========================================================================
    // TEST 1: 2-day offline burst on BOTH devices (120 colliding orders each +
    //         expenses on both + products + promotions) -> 0 losses, 100% match
    // =========================================================================
    const baseTs = Date.now() - 2 * 86400_000;
    let expectedTotalSales = 0;
    for (let i = 1; i <= 120; i++) {
      const invId = '#INV-' + String(i).padStart(5, '0');
      const hubTotal = 20 + (i % 7);
      const subTotal = 35 + (i % 5);
      expectedTotalSales += hubTotal + subTotal;
      enqueueLocalOrder(hubDb, {
        orderId: invId,
        uuid: crypto.randomUUID(),
        timestamp: baseTs + i * 1000,
        cashier: 'Hub Cashier',
        total: hubTotal,
        paymentMethod: 'كاش',
        items: [{ id: 'prod-1', name: 'مندي دجاج', qty: 1, price: hubTotal }]
      });
      enqueueLocalOrder(subDb, {
        orderId: invId, // DELIBERATE 100% INVOICE COLLISION!
        uuid: crypto.randomUUID(),
        timestamp: baseTs + i * 1000 + 500,
        cashier: 'Sub Cashier',
        total: subTotal,
        paymentMethod: 'شبكة',
        items: [{ id: 'prod-1', name: 'مندي دجاج', qty: 1, price: subTotal }]
      });
    }
    // Both devices also add brand-new expenses when before.expenses was empty/missing!
    enqueueLocalWriteFullSlice(hubDb, {
      expenses: [
        { id: 'exp-hub-1', title: 'غاز', amount: 150, date: '2026-12-02' },
        { id: 'exp-hub-2', title: 'فحم', amount: 220, date: '2026-12-03' },
        { id: 'exp-hub-3', title: 'بهارات', amount: 95, date: '2026-12-03' }
      ]
    });
    enqueueLocalWriteFullSlice(subDb, {
      expenses: [
        { id: 'exp-sub-1', title: 'أكياس تغليف', amount: 80, date: '2026-12-02' },
        { id: 'exp-sub-2', title: 'مياه', amount: 60, date: '2026-12-03' }
      ]
    });
    // Hub adds a product, Sub adds a promotion
    hubDb.runInTransaction(() => {
      const p = { id: 'prod-2', nameAr: 'مضغوط لحم', price: 65, categoryId: 'cat-1', isActive: true };
      hubDb.saveProduct(p);
      hubDb.enqueueSyncOperation('saveProduct', { args: [p] });
    });
    subDb.runInTransaction(() => {
      const promo = { id: 'PROMO-1', name: 'خصم الغداء', scope: 'all', discountType: 'percentage', discountValue: 10, isActive: true };
      const pr = subDb.savePromotion(promo);
      assert.equal(pr.success, true, 'local savePromotion failed: ' + JSON.stringify(pr));
      subDb.enqueueSyncOperation('savePromotion', { args: [promo] });
    });

    // Reconnect both devices (upload all 240+ ops, pull, reconcile)
    await hubMgr.runFullSyncCycle({ manual: true });
    await subMgr.runFullSyncCycle({ manual: true });
    const hubAfter = await hubMgr.runFullSyncCycle({ manual: true });
    const subAfter = await subMgr.runFullSyncCycle({ manual: true });

    const hubFull = hubDb.readFull();
    const subFull = subDb.readFull();
    const hubManifest = computeSyncManifest(hubFull, false);
    const subManifest = computeSyncManifest(subFull, false);

    assert.equal(hubFull.orders.length, 240, 'Hub must have all 240 orders');
    assert.equal(subFull.orders.length, 240, 'Sub must have all 240 orders');
    const hubSum = hubFull.orders.reduce((s, o) => s + Number(o.total || 0), 0);
    const subSum = subFull.orders.reduce((s, o) => s + Number(o.total || 0), 0);
    assert.equal(hubSum, expectedTotalSales, 'Hub total sales sum must match exact expected sum');
    assert.equal(subSum, expectedTotalSales, 'Sub total sales sum must match exact expected sum');
    assert.equal(hubFull.expenses.length, 5, 'All 5 expenses (3 Hub + 2 Sub) must survive without clobbering');
    assert.equal(subFull.expenses.length, 5, 'Sub must have all 5 expenses');
    assert.equal(hubFull.products.length, 2, 'Hub must have 2 products');
    assert.equal(subFull.products.length, 2, 'Sub must have 2 products');
    assert.equal(hubFull.promotions.length, 1, 'Hub must have Sub promotion');
    assert.equal(subFull.promotions.length, 1, 'Sub must have promotion');
    assert.equal(hubManifest.overallHash, subManifest.overallHash, 'Hub and Sub overallHash MUST be 100% identical');
    assert.equal(hubAfter.verified.verifiedInSync, true);
    assert.equal(subAfter.verified.verifiedInSync, true);
    assert.equal(subAfter.verified.allDevicesSynced, true, 'Server must confirm BOTH devices are 100% synced');
    assert.equal(hubDb.getSyncOutboxSummary().pending, 0);
    assert.equal(subDb.getSyncOutboxSummary().pending, 0);
    console.log('PASS Test 1: 2-day offline burst (240 colliding orders + 5 expenses + products + promos) converged 100% with zero loss');

    // =========================================================================
    // TEST 2: Drop TCP response AFTER server commits -> client does not hang,
    //         confirms receipt via /v1/operations/status, clears outbox cleanly
    // =========================================================================
    let dropNextOpResponse = true;
    const proxyPort = port + 50;
    faultProxy = http.createServer((clientReq, clientRes) => {
      const chunks = [];
      clientReq.on('data', (c) => chunks.push(c));
      clientReq.on('end', () => {
        const bodyBuf = Buffer.concat(chunks);
        const upstream = http.request({
          hostname: '127.0.0.1',
          port,
          path: clientReq.url,
          method: clientReq.method,
          headers: clientReq.headers
        }, (upRes) => {
          const upChunks = [];
          upRes.on('data', (c) => upChunks.push(c));
          upRes.on('end', () => {
            if (dropNextOpResponse && clientReq.method === 'POST' && clientReq.url === '/v1/operations') {
              dropNextOpResponse = false;
              // Server already committed! Now abruptly destroy socket mid-response to simulate Cloudflare/WiFi drop
              clientRes.writeHead(200, { 'content-type': 'application/json', 'content-length': '99999' });
              clientRes.write('{"partial":');
              clientRes.destroy();
              return;
            }
            clientRes.writeHead(upRes.statusCode, upRes.headers);
            clientRes.end(Buffer.concat(upChunks));
          });
        });
        upstream.on('error', () => clientRes.destroy());
        if (bodyBuf.length) upstream.write(bodyBuf);
        upstream.end();
      });
    });
    await new Promise((r) => faultProxy.listen(proxyPort, '127.0.0.1', r));

    const savedSubLink = subClient.load();
    subClient.save({ ...savedSubLink, endpoint: `http://127.0.0.1:${proxyPort}` });

    const droppedOrderUuid = crypto.randomUUID();
    enqueueLocalOrder(subDb, {
      orderId: '#INV-00241',
      uuid: droppedOrderUuid,
      timestamp: Date.now(),
      cashier: 'Sub Cashier',
      total: 88,
      paymentMethod: 'كاش',
      items: [{ id: 'prod-1', name: 'مندي دجاج', qty: 2, price: 44 }]
    });

    const healedBefore = subMgr.getStatusSnapshot().autoHealedCount;
    const drainedAfterDrop = await subMgr.flushOutbox({ ignoreBackoff: true });
    assert.equal(drainedAfterDrop, true, 'Outbox must drain cleanly via receipt confirmation after dropped TCP response');
    assert.equal(subDb.getSyncOutboxSummary().pending, 0);
    assert.ok(subMgr.getStatusSnapshot().autoHealedCount > healedBefore, 'autoHealedCount must increment on receipt recovery');

    // Restore direct endpoint and verify no duplicate order was created (total should be 241, NOT 242!)
    subClient.save({ ...subClient.load(), endpoint: base });
    await hubMgr.runFullSyncCycle({ manual: true });
    await subMgr.runFullSyncCycle({ manual: true });
    assert.equal(hubDb.readFull().orders.length, 241, 'Exactly 241 orders (no duplicate from dropped response)');
    assert.equal(subDb.readFull().orders.length, 241);
    console.log('PASS Test 2: Mid-response TCP drop handled without hang, auto-healed via receipt check, zero duplicates');

    // =========================================================================
    // TEST 3: Watchdog force-recovers a permanently hung sync promise!
    // =========================================================================
    const origMutate = subClient.mutate.bind(subClient);
    let hangOnce = true;
    subClient.mutate = function(...args) {
      if (hangOnce) {
        hangOnce = false;
        return new Promise(() => {}); // NEVER settles!
      }
      return origMutate(...args);
    };

    enqueueLocalOrder(subDb, {
      orderId: '#INV-00242',
      uuid: crypto.randomUUID(),
      timestamp: Date.now(),
      cashier: 'Sub Cashier',
      total: 42,
      paymentMethod: 'كاش',
      items: [{ id: 'prod-1', name: 'مندي دجاج', qty: 1, price: 42 }]
    });

    // Launch flush (it will hang on our injected never-settling promise)
    subMgr.flushOutbox({ ignoreBackoff: true });
    await new Promise((r) => setTimeout(r, 400)); // > stuckPhaseTimeoutMs (300ms)

    const wdRecovered = subMgr.checkWatchdog();
    assert.equal(wdRecovered, true, 'Watchdog must detect and recover stuck sync phase');
    assert.ok(subMgr.getStatusSnapshot().watchdogRecoveries >= 1);

    // Next sync cycle must succeed immediately and upload #INV-00242
    await subMgr.runFullSyncCycle({ manual: true });
    await hubMgr.runFullSyncCycle({ manual: true });
    assert.equal(hubDb.readFull().orders.length, 242, 'Order queued before hang must reach Hub after watchdog recovery');
    assert.equal(subDb.getSyncOutboxSummary().pending, 0);
    console.log('PASS Test 3: Watchdog detected hung sync phase, recovered lock/queue, and delivered pending order');

    // =========================================================================
    // TEST 4: Missing order NOT in sync_outbox -> detected & auto-healed by
    //         POST /v1/sync/verify full reconciliation!
    // =========================================================================
    const orphanUuid = crypto.randomUUID();
    // Save directly to Hub SQLite WITHOUT enqueueing in sync_outbox!
    hubDb.saveOrder({
      orderId: '#INV-00243',
      uuid: orphanUuid,
      timestamp: Date.now(),
      updatedAt: Date.now(),
      cashier: 'Hub Cashier',
      total: 99,
      paymentMethod: 'كاش',
      items: [{ id: 'prod-2', name: 'مضغوط لحم', qty: 1, price: 99 }]
    });
    assert.equal(hubDb.getSyncOutboxSummary().pending, 0, 'Precondition: orphan order is NOT in outbox');

    const reconHub = await hubMgr.verifyAndReconcile({ force: true });
    assert.equal(reconHub.verifiedInSync, true, 'Hub must auto-detect orphan order, upload it, and verify inSync');
    await subMgr.runFullSyncCycle({ manual: true });
    assert.equal(subDb.readFull().orders.length, 243, 'Sub must receive the auto-reconciled orphan order');
    assert.ok(subDb.readFull().orders.some((o) => o.uuid === orphanUuid), 'Orphan order UUID present on Sub');
    console.log('PASS Test 4: Orphan order missing from outbox detected by /v1/sync/verify, uploaded, and synced to peer');

    // =========================================================================
    // TEST 5: idempotency_key_reused (409) auto-heals + corrupt outbox entry
    //         quarantined without blocking subsequent sales!
    // =========================================================================
    // Grab an already-applied operation_id from hub's synced outbox
    const hubRaw = new Database(path.join(hubDir, 'pos_database.db'));
    const usedOp = hubRaw.prepare("SELECT operation_id FROM sync_outbox WHERE state='synced' AND operation='saveOrder' LIMIT 1").get();
    assert.ok(usedOp && usedOp.operation_id);

    // 5a: Enqueue a brand-new order reusing that old operation_id (triggers 409 idempotency_key_reused!)
    const healedOrder = {
      orderId: '#INV-00244',
      uuid: crypto.randomUUID(),
      timestamp: Date.now(),
      updatedAt: Date.now(),
      cashier: 'Hub Cashier',
      total: 55,
      paymentMethod: 'كاش',
      items: [{ id: 'prod-1', name: 'مندي دجاج', qty: 1, price: 55 }]
    };
    hubDb.saveOrder(healedOrder);
    hubRaw.prepare("INSERT INTO sync_outbox(operation_id,created_at,operation,payload,state) VALUES(?,?,?,?,?)")
      .run(crypto.randomUUID(), Date.now() - 5000, 'saveOrder', '{CORRUPT_JSON', 'pending');
    // Re-insert the collided op ID by temporarily deleting its synced row locally (server still has the receipt!)
    hubRaw.prepare('DELETE FROM sync_outbox WHERE operation_id=?').run(usedOp.operation_id);
    hubRaw.prepare("INSERT INTO sync_outbox(operation_id,created_at,operation,payload,state) VALUES(?,?,?,?,?)")
      .run(usedOp.operation_id, Date.now() - 2000, 'saveOrder', JSON.stringify({ args: [healedOrder] }), 'pending');
    hubRaw.close();

    // Also add another normal order right behind them!
    enqueueLocalOrder(hubDb, {
      orderId: '#INV-00245',
      uuid: crypto.randomUUID(),
      timestamp: Date.now(),
      cashier: 'Hub Cashier',
      total: 33,
      paymentMethod: 'كاش',
      items: [{ id: 'prod-1', name: 'مندي دجاج', qty: 1, price: 33 }]
    });

    await hubMgr.flushOutbox({ ignoreBackoff: true });
    const hubOutboxAfter5 = hubDb.getSyncOutboxSummary();
    assert.equal(hubOutboxAfter5.pending, 0, 'All valid ops behind corrupt/collided rows must drain completely');
    assert.equal(hubOutboxAfter5.failed, 1, 'Corrupt payload quarantined as failed without blocking valid sales');

    await subMgr.runFullSyncCycle({ manual: true });
    assert.equal(subDb.readFull().orders.length, 245, 'Both #INV-00244 (auto-healed idempotency) and #INV-00245 synced to Sub');
    console.log('PASS Test 5: Collided operation_id auto-healed + corrupt outbox entry quarantined without blocking sales');

    // =========================================================================
    // TEST 6: Cashier completes a new sale MID-PULL -> atomic guard aborts
    //         replaceAll so the brand-new local sale is NEVER wiped!
    // =========================================================================
    // Hub pushes #INV-00246 so Sub has a newer revision to pull
    enqueueLocalOrder(hubDb, {
      orderId: '#INV-00246',
      uuid: crypto.randomUUID(),
      timestamp: Date.now(),
      cashier: 'Hub Cashier',
      total: 70,
      paymentMethod: 'كاش',
      items: [{ id: 'prod-2', name: 'مضغوط لحم', qty: 1, price: 70 }]
    });
    await hubMgr.flushOutbox({ ignoreBackoff: true });

    const origFetchDb = subClient.fetchDatabase.bind(subClient);
    let injectMidPullSale = true;
    const midPullUuid = crypto.randomUUID();
    subClient.fetchDatabase = async function() {
      const data = await origFetchDb();
      if (injectMidPullSale) {
        injectMidPullSale = false;
        // Cashier saves a sale RIGHT BEFORE writeFull(replaceAll) runs!
        enqueueLocalOrder(subDb, {
          orderId: '#INV-00246', // even collides with Hub's #INV-00246!
          uuid: midPullUuid,
          timestamp: Date.now(),
          cashier: 'Sub Cashier',
          total: 111,
          paymentMethod: 'كاش',
          items: [{ id: 'prod-2', name: 'مضغوط لحم', qty: 1, price: 111 }]
        });
      }
      return data;
    };

    const pulledDuringRace = await subMgr.pullAndVerify({ forcePull: true, ignoreBackoff: true });
    assert.equal(pulledDuringRace, false, 'Pull MUST defer replaceAll when a new local sale arrives mid-download');
    assert.ok(subDb.readFull().orders.some((o) => o.uuid === midPullUuid), 'Mid-pull sale MUST remain intact locally');

    // Restore fetchDatabase and finish syncing both sides
    subClient.fetchDatabase = origFetchDb;
    await subMgr.runFullSyncCycle({ manual: true });
    await hubMgr.runFullSyncCycle({ manual: true });
    await subMgr.runFullSyncCycle({ manual: true });

    assert.equal(hubDb.readFull().orders.length, 247, 'Both Hub #INV-00246 and Sub mid-pull sale MUST exist (247 total)');
    assert.equal(subDb.readFull().orders.length, 247);
    assert.ok(hubDb.readFull().orders.some((o) => o.uuid === midPullUuid), 'Hub received Sub mid-pull sale');
    assert.equal(computeSyncManifest(hubDb.readFull(), false).overallHash, computeSyncManifest(subDb.readFull(), false).overallHash);
    console.log('PASS Test 6: Mid-pull sale protected by atomic SQLite guard, uploaded, and converged 100%');

    // =========================================================================
    // TEST 7: Corrupted/truncated pull payload rejected by manifest verification
    // =========================================================================
    subClient.fetchDatabase = async function() {
      const data = await origFetchDb();
      // Drop 5 orders in transit without changing server manifest!
      data.payload.orders = data.payload.orders.slice(5);
      return data;
    };
    subClient.markNeedsPull();
    const corruptedAccepted = await subMgr.pullAndVerify({ forcePull: true, ignoreBackoff: true });
    assert.equal(corruptedAccepted, false, 'Corrupted/truncated pull payload MUST be rejected');
    assert.equal(subDb.readFull().orders.length, 247, 'Local DB must remain completely untouched after rejected corrupt pull');
    subClient.fetchDatabase = origFetchDb;

    // Verify persistent sync log was written!
    assert.ok(fs.existsSync(path.join(subDir, 'cloud_sync.log')), 'Persistent cloud_sync.log must exist');
    const logContent = fs.readFileSync(path.join(subDir, 'cloud_sync.log'), 'utf8');
    assert.ok(logContent.includes('WATCHDOG_RECOVER'), 'Log must record watchdog recovery');
    assert.ok(logContent.includes('PULL_PRE_WRITE_MISMATCH'), 'Log must record rejected corrupt pull');
    console.log('PASS Test 7: Corrupted pull rejected before write; persistent diagnostics log verified');

    console.log(JSON.stringify({ allResilienceChecksPassed: 7, totalOrdersVerified: 247 }));
  } finally {
    if (faultProxy) { try { faultProxy.close(); } catch (_) {} }
    if (child && child.exitCode === null) child.kill();
    try { if (hubDb) hubDb.closeDb(); } catch (_) {}
    try { if (subDb) subDb.closeDb(); } catch (_) {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error(err && err.stack || err);
  process.exitCode = 1;
});
