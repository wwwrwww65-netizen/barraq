'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');
const api = require('../../cloud-server/sql-database');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boxsoft-cloud-idempotency-'));
const dbPath = path.join(dir, 'tenant.db');
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('PASS ' + name); }
try {
  const oldDb = new Database(dbPath);
  oldDb.exec(`CREATE TABLE cloud_applied_operations (
    operation_id TEXT PRIMARY KEY, revision INTEGER NOT NULL,
    result_json TEXT NOT NULL, applied_at INTEGER NOT NULL
  )`);
  oldDb.prepare('INSERT INTO cloud_applied_operations VALUES(?,?,?,?)')
    .run('legacy-op', 1, JSON.stringify({ success: true }), Date.now());
  oldDb.close();
  api.initDb(dbPath);
  check('forward migration adds request_hash to existing receipt table', () => {
    const inspect = new Database(dbPath, { readonly: true });
    try {
      const columns = inspect.pragma('table_info(cloud_applied_operations)');
      assert(columns.some((column) => column.name === 'request_hash'));
    } finally { inspect.close(); }
    const receipt = api.getCloudOperationReceipt('legacy-op');
    assert.equal(receipt.requestHash, null);
    assert.equal(receipt.revision, 1);
  });
  check('business mutation and receipt commit together', () => {
    const product = { id: 'idem-product-1', name: 'Integration Test Product', price: 12 };
    const result = api.runInTransaction(() => {
      const saved = api.saveProduct(product);
      assert.equal(saved.success, true);
      api.recordCloudOperationReceipt('11111111-1111-4111-8111-111111111111', 2, { success: true, productId: product.id }, 'a'.repeat(64));
      return saved;
    });
    assert.equal(result.success, true);
    assert.equal(api.getCloudOperationReceipt('11111111-1111-4111-8111-111111111111').revision, 2);
    assert(api.getProducts().some((row) => row.id === product.id));
  });
  check('duplicate receipt aborts and rolls back business mutation', () => {
    assert.throws(() => api.runInTransaction(() => {
      api.saveProduct({ id: 'must-rollback', name: 'Must Roll Back', price: 1 });
      api.recordCloudOperationReceipt('11111111-1111-4111-8111-111111111111', 3, { success: true }, 'a'.repeat(64));
    }));
    assert.equal(api.getProducts().some((row) => row.id === 'must-rollback'), false);
    assert.equal(api.getMaxCloudOperationRevision(), 2);
  });
  check('receipt survives database close and reopen', () => {
    api.closeDb(); api.initDb(dbPath);
    const receipt = api.getCloudOperationReceipt('11111111-1111-4111-8111-111111111111');
    assert.equal(receipt.revision, 2);
    assert.equal(receipt.requestHash, 'a'.repeat(64));
    assert.equal(api.getMaxCloudOperationRevision(), 2);
  });
  check('bootstrap payload and receipt can be committed atomically', () => {
    api.runInTransaction(() => {
      assert.equal(api.writeFull({ products: [{ id: 'bootstrap-product', name: 'Bootstrap' }] }, { replaceAll: true }), true);
      api.recordCloudOperationReceipt('__bootstrap__', 1, { success: true }, 'b'.repeat(64));
    });
    assert.equal(api.getCloudOperationReceipt('__bootstrap__').revision, 1);
    assert(api.getProducts().some((row) => row.id === 'bootstrap-product'));
  });
  const memory = new Database(':memory:');
  const sqliteVersion = memory.prepare('select sqlite_version() as version').get().version;
  memory.close();
  console.log(JSON.stringify({ runtime: process.version, abi: process.versions.modules, checksPassed: passed, sqliteVersion }));
} finally { try { api.closeDb(); } catch (_) {} fs.rmSync(dir, { recursive: true, force: true }); }
