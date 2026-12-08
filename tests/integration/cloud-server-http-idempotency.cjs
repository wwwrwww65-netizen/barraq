'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const Database = require('better-sqlite3');
const tenantApi = require('../../cloud-server/sql-database');

const root = path.resolve(__dirname, '..', '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boxsoft-cloud-http-'));
const dataDir = path.join(dir, 'data');
const backupDir = path.join(dir, 'backups');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(backupDir, { recursive: true });
const port = 18787 + Math.floor(Math.random() * 500);
const restaurantId = '22222222-2222-4222-8222-222222222222';
const deviceId = '33333333-3333-4333-8333-333333333333';
const accessToken = crypto.randomBytes(32).toString('base64url');
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const controlPath = path.join(dataDir, 'cloud.sqlite');
let child;

async function waitForHealth(base) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) throw new Error('cloud server exited early: ' + child.exitCode);
    try {
      const response = await fetch(base + '/health');
      if (response.ok) return;
    } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('cloud server health timeout');
}
async function post(base, body) {
  return fetch(base + '/v1/operations', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + accessToken, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
}
async function main() {
  const control = new Database(controlPath);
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
  control.prepare('INSERT INTO restaurants(id,name,license_hash,status,plan,device_limit,services_json,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(restaurantId, 'Integration Restaurant', sha('license'), 'active', 'standard', 5, JSON.stringify({ cloud: true, lan: true }), Date.now());
  control.prepare('INSERT INTO devices(id,restaurant_id,device_id,token_hash,active,last_seen) VALUES(?,?,?,?,1,?)')
    .run(crypto.randomUUID(), restaurantId, deviceId, sha(accessToken), Date.now());
  control.close();

  tenantApi.initDb(path.join(dataDir, 'restaurant-' + restaurantId + '.db'));
  tenantApi.closeDb();

  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    PORT: String(port),
    DATA_DIR: dataDir,
    BACKUP_DIR: backupDir,
    CLOUD_ADMIN_KEY: 'test-only-admin-secret-0123456789abcdef',
    CLOUD_DATA_KEY: crypto.randomBytes(32).toString('base64')
  };
  child = spawn(process.execPath, [path.join(root, 'cloud-server', 'server.js')], {
    cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
  });
  let serverOutput = '';
  child.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
  child.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });
  const base = 'http://127.0.0.1:' + port;
  await waitForHealth(base);

  const operationId = '44444444-4444-4444-8444-444444444444';
  const operation = {
    operationId, baseRevision: 0, operation: 'saveProduct',
    args: [{ id: 'http-idem-product', name: 'HTTP Idempotency Product', price: 7 }]
  };
  const first = await post(base, operation);
  const firstBody = await first.json();
  assert.equal(first.status, 200, JSON.stringify(firstBody));
  assert.equal(firstBody.revision, 1);

  const retry = await post(base, operation);
  const retryBody = await retry.json();
  assert.equal(retry.status, 200, JSON.stringify(retryBody));
  assert.equal(retryBody.duplicate, true);
  assert.equal(retryBody.revision, 1);

  const changed = await post(base, { ...operation, args: [{ id: 'different-product', name: 'Changed Payload' }] });
  const changedBody = await changed.json();
  assert.equal(changed.status, 409);
  assert.equal(changedBody.error, 'idempotency_key_reused');

  // Simulate a process crash after the tenant transaction committed but before
  // the control-plane revision and receipt transaction completed.
  const controlAfterCrash = new Database(controlPath);
  controlAfterCrash.prepare('UPDATE tenant_revisions SET revision=0 WHERE restaurant_id=?').run(restaurantId);
  controlAfterCrash.prepare('DELETE FROM applied_operations WHERE restaurant_id=? AND operation_id=?').run(restaurantId, operationId);
  controlAfterCrash.close();

  const recovered = await post(base, operation);
  const recoveredBody = await recovered.json();
  assert.equal(recovered.status, 200, JSON.stringify(recoveredBody));
  assert.equal(recoveredBody.duplicate, true);
  assert.equal(recoveredBody.currentRevision, 1);

  const verify = new Database(controlPath, { readonly: true });
  const repaired = verify.prepare('SELECT revision FROM tenant_revisions WHERE restaurant_id=?').get(restaurantId);
  verify.close();
  assert.equal(repaired.revision, 1);

  console.log('PASS HTTP operation first apply');
  console.log('PASS HTTP retry returns prior result without duplicate apply');
  console.log('PASS same operationId with different payload rejected');
  console.log('PASS crash-window retry repairs control-plane revision from tenant receipt');
  console.log(JSON.stringify({ runtime: process.version, abi: process.versions.modules, httpChecksPassed: 4 }));
}
main().catch((error) => {
  console.error(error && error.stack || error);
  if (child) child.kill();
  process.exitCode = 1;
}).finally(() => {
  if (child && child.exitCode === null) child.kill();
  try { tenantApi.closeDb(); } catch (_) {}
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
});
