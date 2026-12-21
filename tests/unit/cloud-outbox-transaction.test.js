import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sqlSource = fs.readFileSync(path.join(root, 'sql-database.js'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

describe('SQLite mutation/outbox atomicity contract', () => {
  it('exposes a transaction wrapper backed by SQLite transactions', () => {
    expect(sqlSource).toMatch(/function runInTransaction\(callback\)\s*\{[\s\S]*?return db\.transaction\(callback\)\(\);/);
    expect(sqlSource).toMatch(/module\.exports\s*=\s*\{[\s\S]*?runInTransaction,/);
  });

  it('records a cloud outbox operation inside the same transaction as the local write', () => {
    const start = mainSource.indexOf('async function executeDatabaseMutation(');
    const end = mainSource.indexOf('\nasync function flushCloudOutbox()', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const implementation = mainSource.slice(start, end);
    expect(implementation).toMatch(/dbAPI\.runInTransaction\(\(\)\s*=>\s*\{/);
    expect(implementation).toMatch(/const localResult = localWrite\(\);[\s\S]*?dbAPI\.recordLocalLanOperation\(opId,\s*originDeviceId,\s*queuedOperation,\s*payload\);/);
    expect(implementation).toMatch(/const localResult = localWrite\(\);[\s\S]*?dbAPI\.enqueueSyncOperation\(queuedOperation,\s*payload(?:,\s*opId)?\);/);
  });

  it('does not swallow transaction failures as successful local writes', () => {
    const start = mainSource.indexOf('async function executeDatabaseMutation(');
    const end = mainSource.indexOf('\nasync function flushCloudOutbox()', start);
    const implementation = mainSource.slice(start, end);
    expect(implementation).toMatch(/catch \(e\)\s*\{[\s\S]*?throw e;\s*\}/);
  });
});
