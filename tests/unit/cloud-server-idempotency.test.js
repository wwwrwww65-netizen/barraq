import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tenantSql = fs.readFileSync(path.join(root, 'cloud-server', 'sql-database.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'cloud-server', 'server.js'), 'utf8');

describe('Cloud operation idempotency durability contract', () => {
  it('stores operation receipts and request fingerprints in the tenant database', () => {
    expect(tenantSql).toMatch(/CREATE TABLE IF NOT EXISTS cloud_applied_operations\s*\([\s\S]*?operation_id TEXT PRIMARY KEY[\s\S]*?revision INTEGER NOT NULL[\s\S]*?result_json TEXT NOT NULL[\s\S]*?request_hash TEXT NOT NULL/);
    expect(tenantSql).toMatch(/function recordCloudOperationReceipt\(operationId, revision, result, requestHash\)/);
    expect(tenantSql).toMatch(/return db\.transaction\(callback\)\(\);/);
  });

  it('commits the business mutation and idempotency receipt in one tenant transaction', () => {
    const start = server.indexOf("if (req.method === 'POST' && url.pathname === '/v1/operations')");
    const end = server.indexOf("if (req.method === 'POST' && url.pathname === '/v1/settings')", start);
    const handler = server.slice(start, end);
    expect(handler).toMatch(/tenantDbApi\.runInTransaction\(\(\) => \{/);
    expect(handler).toMatch(/operationResult = execute\(data\.args\);[\s\S]*?recordCloudOperationReceipt\(data\.operationId, committedRevision, operationResult, requestHash\)/);
  });

  it('repairs control-plane revision from durable tenant receipts after retry', () => {
    expect(server).toMatch(/function authoritativeRevision\(id\)[\s\S]*?getMaxCloudOperationRevision\(\)[\s\S]*?if \(revision > controlRevision\) setRevision\(id, revision\)/);
    expect(server).toMatch(/if \(tenantPrior\)[\s\S]*?authoritativeRevision\(device\.restaurant_id\)/);
  });

  it('rejects reuse of an operation ID with a different request body', () => {
    expect(server).toMatch(/const requestHash = sha\(stable\(\{ operation: data\.operation, args: data\.args, before: data\.before \}\)\)/);
    expect(server).toMatch(/idempotency_key_reused/);
  });
});
