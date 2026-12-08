import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildInitialSnapshotEvents } = require('../../firebase-sync-engine');

const snapshot = {
  orders: [{ orderId: 'O-1', total: 10 }],
  products: [{ id: 'P-1', name: 'Product' }],
  categories: [{ id: 'C-1', name: 'Category' }],
  inventory: [{ id: 'I-1', qty: 4 }],
  kitchenTx: [{ id: 'K-1' }],
  day_closures: [{ id: 'D-1', closedAt: 123, shifts: ['must-not-leak'] }],
  day_closure_details: { 'D-1': { shifts: [{ id: 'S-1' }] } },
  employees: [{ id: 'E-1', name: 'Employee', role: 'cashier', password: 'secret', passwordHash: 'hash' }],
  purchases: [{ id: 'BUY-1' }],
  customers: [{ id: 'CUS-1' }],
  restaurantSettings: { name: 'Restaurant' }
};

describe('Firebase initial snapshot seeding', () => {
  it('builds all supported manager snapshot entities', () => {
    const events = buildInitialSnapshotEvents(snapshot, true, 'tenant-a');
    const keys = new Set(events.map(event => event.entityType + ':' + event.entityId));
    for (const key of [
      'order:O-1', 'product:P-1', 'category:C-1', 'inventory:I-1',
      'kitchenTx:K-1', 'dayClosure:D-1', 'employee:E-1',
      'systemData:purchases', 'systemData:customers', 'systemData:restaurantSettings'
    ]) expect(keys.has(key)).toBe(true);
    const employee = events.find(event => event.entityType === 'employee');
    expect(employee.payload.password).toBeUndefined();
    expect(employee.payload.passwordHash).toBeUndefined();
    expect(events.find(event => event.entityType === 'dayClosure').payload.summary.shifts).toBeUndefined();
  });

  it('does not seed manager-only data from a staff session', () => {
    const events = buildInitialSnapshotEvents(snapshot, false, 'tenant-a');
    const keys = new Set(events.map(event => event.entityType + ':' + event.entityId));
    expect(keys.has('order:O-1')).toBe(true);
    expect(keys.has('inventory:I-1')).toBe(true);
    expect(keys.has('systemData:customers')).toBe(true);
    expect(keys.has('product:P-1')).toBe(false);
    expect(keys.has('category:C-1')).toBe(false);
    expect(keys.has('dayClosure:D-1')).toBe(false);
    expect(keys.has('employee:E-1')).toBe(false);
    expect(keys.has('systemData:purchases')).toBe(false);
  });

  it('uses stable event IDs so interrupted retries do not create duplicate seed events', () => {
    const first = buildInitialSnapshotEvents(snapshot, true, 'tenant-a');
    const second = buildInitialSnapshotEvents(snapshot, true, 'tenant-a');
    const otherTenant = buildInitialSnapshotEvents(snapshot, true, 'tenant-b');
    expect(first.map(event => event.eventId)).toEqual(second.map(event => event.eventId));
    expect(first[0].eventId).not.toBe(otherTenant[0].eventId);
  });
});


describe('resumable initial snapshot upload', () => {
  it('continues with missing entities after an interrupted first upload', async () => {
    const saved = [];
    let failProductOnce = true;
    const client = {
      getSyncIdentity: () => ({ role: 'owner' }),
      pullSyncEvents: async () => ({ success: true, truncated: false, events: saved.slice() }),
      pushSyncEvent: async (_tenantId, event) => {
        if (event.entityType === 'product' && failProductOnce) {
          failProductOnce = false;
          return { success: false, code: 'temporary_network_error' };
        }
        if (!saved.some(existing => existing.eventId === event.eventId)) {
          saved.push({ eventId: event.eventId, entityType: event.entityType, entityId: event.entityId });
        }
        return { success: true };
      }
    };
    const dbAPI = { readFull: () => snapshot };
    const first = await require('../../firebase-sync-engine').seedInitialSnapshot(
      dbAPI, client, 'tenant-resume-test', 'manager-uid'
    );
    expect(first.success).toBe(false);
    expect(first.remaining).toBeGreaterThan(0);

    const second = await require('../../firebase-sync-engine').seedInitialSnapshot(
      dbAPI, client, 'tenant-resume-test', 'manager-uid'
    );
    expect(second.success).toBe(true);
    const expected = buildInitialSnapshotEvents(snapshot, true, 'tenant-resume-test');
    expect(saved).toHaveLength(expected.length);
    expect(new Set(saved.map(event => event.eventId)).size).toBe(saved.length);
  });
});


  it('creates a shared bootstrap event for an otherwise empty restaurant', async () => {
    const saved = [];
    let role = 'owner';
    const client = {
      getSyncIdentity: () => ({ role }),
      pullSyncEvents: async () => ({ success: true, truncated: false, events: saved.slice() }),
      pushSyncEvent: async (_tenantId, event) => {
        saved.push({ eventId: event.eventId, entityType: event.entityType, entityId: event.entityId });
        return { success: true };
      }
    };
    const dbAPI = { readFull: () => ({}) };
    const sync = require('../../firebase-sync-engine');
    const managerResult = await sync.seedInitialSnapshot(dbAPI, client, 'empty-tenant-test', 'owner-uid');
    expect(managerResult.success).toBe(true);
    expect(saved.some(event => event.entityType === 'systemData' && event.entityId === 'systemNotifications')).toBe(true);

    role = 'cashier';
    const staffResult = await sync.seedInitialSnapshot(dbAPI, client, 'empty-tenant-test', 'staff-uid');
    expect(staffResult.success).toBe(true);
  });


describe('additional restaurant data domains and tombstones', () => {
  it('includes HR, kitchen, issue-order, supplier-payment and customer-transaction domains in the correct initial snapshot', () => {
    const expanded = {
      kitchenStock: [{ id: 'KS-1' }],
      issueOrders: [{ id: 'IO-1' }],
      hrCycle: { startDay: 1 },
      hrMeta: { nextVoucherNo: 4 },
      shift_history: [{ id: 'SH-1' }],
      supplierPayments: [{ id: 'SP-1' }],
      customer_transactions: [{ id: 'CT-1' }]
    };
    const manager = buildInitialSnapshotEvents(expanded, true, 'tenant-expanded');
    const staff = buildInitialSnapshotEvents(expanded, false, 'tenant-expanded');
    const managerKeys = new Set(manager.map(event => event.entityId));
    const staffKeys = new Set(staff.map(event => event.entityId));
    for (const key of ['kitchenStock', 'issueOrders', 'hrCycle', 'hrMeta', 'shift_history', 'supplierPayments', 'customer_transactions']) {
      expect(managerKeys.has(key)).toBe(true);
    }
    expect(staffKeys.has('kitchenStock')).toBe(true);
    expect(staffKeys.has('issueOrders')).toBe(true);
    for (const key of ['hrCycle', 'hrMeta', 'shift_history', 'supplierPayments', 'customer_transactions']) {
      expect(staffKeys.has(key)).toBe(false);
    }
  });

  it('applies systemData deletion events through the dedicated tombstone API', () => {
    let deletedKey = null;
    const dbAPI = {
      readFull: () => ({}),
      deleteSystemDataValue: (key, options) => {
        deletedKey = { key, options };
        return true;
      },
      writeFull: () => {
        throw new Error('writeFull must not be used for a delete event');
      }
    };
    const result = require('../../firebase-sync-engine').applyEvent(dbAPI, {
      entityType: 'systemData',
      entityId: 'hrMeta',
      operation: 'delete',
      payload: { key: 'hrMeta', deleted: true }
    });
    expect(result).toBe(true);
    expect(deletedKey).toEqual({ key: 'hrMeta', options: { suppressSync: true } });
  });
});
