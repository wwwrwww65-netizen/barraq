import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dbApi = require('../../sql-database');

let tempDir;
let dbFile;

function openTempDb() {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baraaq-outbox-'));
  dbFile = path.join(tempDir, 'test.db');
  dbApi.initDb(dbFile);
}

function closeTempDb() {
  try { dbApi.closeDb(); } catch (_) {}
  try { if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) {}
  tempDir = null;
  dbFile = null;
}

afterEach(closeTempDb);

describe('SQLite sync outbox', () => {
  it('adds an order event atomically and exposes it as pending', () => {
    openTempDb();
    const order = { orderId: 'OUTBOX-ORDER-1', timestamp: Date.now(), items: [] };
    expect(dbApi.saveOrder(order).success).toBe(true);

    const status = dbApi.getSyncOutboxStatus();
    expect(status.total).toBe(1);
    expect(status.pending).toBe(1);

    const events = dbApi.getPendingSyncEvents(10);
    expect(events).toHaveLength(1);
    expect(events[0].entityType).toBe('order');
    expect(events[0].entityId).toBe(order.orderId);
    expect(events[0].operation).toBe('upsert');
    expect(events[0].payload.orderId).toBe(order.orderId);
    expect(events[0].eventId).toBeTruthy();
  });

  it('does not enqueue a duplicate order', () => {
    openTempDb();
    const order = { orderId: 'OUTBOX-ORDER-2', timestamp: Date.now(), items: [] };
    expect(dbApi.saveOrder(order).success).toBe(true);
    expect(dbApi.saveOrder(order).duplicate).toBe(true);
    expect(dbApi.getSyncOutboxStatus().total).toBe(1);
  });

  it('enqueues product and category changes', () => {
    openTempDb();
    expect(dbApi.saveProduct({ id: 'P-1', name: 'Product' }).success).toBe(true);
    expect(dbApi.saveCategory({ id: 'C-1', name: 'Category' }).success).toBe(true);

    const events = dbApi.getPendingSyncEvents(10);
    expect(events.map(e => e.entityType).sort()).toEqual(['category', 'product']);
  });

  it('enqueues inventory changes after persistence', () => {
    openTempDb();
    expect(dbApi.saveInventoryItem({ id: 'I-1', name: 'Rice', qty: 25, warehouseId: 'main' }).success).toBe(true);
    const events = dbApi.getPendingSyncEvents(10);
    expect(events).toHaveLength(1);
    expect(events[0].entityType).toBe('inventory');
    expect(events[0].payload.qty).toBe(25);
    expect(dbApi.getInventory()).toHaveLength(1);
  });

  it('acknowledges events only when explicit event IDs are supplied', () => {
    openTempDb();
    dbApi.saveProduct({ id: 'P-2', name: 'Product 2' });
    const [event] = dbApi.getPendingSyncEvents(10);
    expect(dbApi.acknowledgeSyncEvents([event.eventId])).toBe(1);
    expect(dbApi.getSyncOutboxStatus().total).toBe(0);
  });

  it('persists cloud pull cursors separately for each restaurant', () => {
    openTempDb();
    expect(dbApi.getCloudSyncCursor('restaurant-a')).toBe(0);
    expect(dbApi.setCloudSyncCursor('restaurant-a', 123456789)).toBe(true);
    expect(dbApi.getCloudSyncCursor('restaurant-a')).toBe(123456789);
    expect(dbApi.getCloudSyncCursor('restaurant-b')).toBe(0);
  });

  it('schedules retry with increasing attempts and preserves the event', () => {
    openTempDb();
    dbApi.saveProduct({ id: 'P-3', name: 'Product 3' });
    const [event] = dbApi.getPendingSyncEvents(10);
    expect(dbApi.retrySyncEvent(event.eventId, 'temporary network error')).toBe(true);
    expect(dbApi.getSyncOutboxStatus().failed).toBe(1);
    expect(dbApi.getSyncOutboxStatus().total).toBe(1);
  });

  it('queues approved business system_data keys changed through writeFull', () => {
    openTempDb();
    expect(dbApi.writeFull({ purchases: [{ id: 'PUR-1', total: 500 }] })).toBe(true);
    const events = dbApi.getPendingSyncEvents(10);
    expect(events).toHaveLength(1);
    expect(events[0].entityType).toBe('systemData');
    expect(events[0].entityId).toBe('purchases');
    expect(events[0].payload.value[0].id).toBe('PUR-1');
  });

  it('queues compressed restaurant branding settings for cloud sync', () => {
    openTempDb();
    const settings = { name: 'Restaurant One', logo: 'data:image/jpeg;base64,compressed-logo', taxRate: 15 };
    expect(dbApi.writeFull({ restaurantSettings: settings })).toBe(true);
    const [event] = dbApi.getPendingSyncEvents(10);
    expect(event.entityType).toBe('systemData');
    expect(event.entityId).toBe('restaurantSettings');
    expect(event.payload.value).toEqual(settings);
  });

  it('queues writeFull upserts and tombstones for deleted business records', () => {
    openTempDb();
    expect(dbApi.writeFull({
      orders: [{ orderId: 'WF-O1', items: [] }],
      products: [{ id: 'WF-P1', name: 'Menu item' }],
      categories: [{ id: 'WF-C1', name: 'Menu category' }],
      inventory: [{ id: 'WF-I1', name: 'Stock', warehouseId: 'main', qty: 4 }]
    })).toBe(true);
    const first = dbApi.getPendingSyncEvents(20);
    expect(first.map(e => e.entityType).sort()).toEqual(['category', 'inventory', 'order', 'product']);
    dbApi.acknowledgeSyncEvents(first.map(e => e.eventId));

    expect(dbApi.writeFull({ orders: [], products: [], categories: [], inventory: [] })).toBe(true);
    const deleted = dbApi.getPendingSyncEvents(20);
    expect(deleted).toHaveLength(4);
    expect(deleted.every(e => e.operation === 'delete')).toBe(true);
  });

  it('syncs employee profile fields without transmitting credentials', () => {
    openTempDb();
    expect(dbApi.writeFull({
      employees: [{ id: 'EMP-CLOUD-1', name: 'Cashier One', role: 'cashier', avatar: 'data:image/jpeg;base64,abc', username: 'cashier1', password: 'local-secret', salary: 5000, iqama: 'private-id' }]
    })).toBe(true);
    const [event] = dbApi.getPendingSyncEvents(10);
    expect(event.entityType).toBe('employee');
    expect(event.operation).toBe('upsert');
    expect(event.payload.name).toBe('Cashier One');
    expect(event.payload.avatar).toContain('data:image/jpeg;base64');
    expect(event.payload.password).toBeUndefined();
    expect(event.payload.passwordHash).toBeUndefined();
    expect(event.payload.username).toBeUndefined();
    expect(event.payload.salary).toBeUndefined();
    expect(event.payload.iqama).toBeUndefined();
  });

  it('queues employee profile deletion without credentials', () => {
    openTempDb();
    expect(dbApi.writeFull({ employees: [{ id: 'EMP-CLOUD-2', name: 'Cashier Two' }] })).toBe(true);
    const [created] = dbApi.getPendingSyncEvents(10);
    dbApi.acknowledgeSyncEvents([created.eventId]);
    expect(dbApi.writeFull({ employees: [] })).toBe(true);
    const [deleted] = dbApi.getPendingSyncEvents(10);
    expect(deleted.entityType).toBe('employee');
    expect(deleted.operation).toBe('delete');
    expect(deleted.entityId).toBe('EMP-CLOUD-2');
  });

  it('never queues system roles or their credentials from writeFull', () => {
    openTempDb();
    expect(dbApi.writeFull({
      system_roles: [{ id: 'ROLE-1', name: 'Cashier', passwordHash: 'secret-hash' }]
    })).toBe(true);
    expect(dbApi.getSyncOutboxStatus().total).toBe(0);
  });
});
