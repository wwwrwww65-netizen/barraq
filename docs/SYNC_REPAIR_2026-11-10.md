# Baraaq cloud sync repair — 2026-11-10

## Completed in this repair
- Made initial snapshot upload resumable per entity. If upload stops partway through, the next attempt compares existing cloud events with the local snapshot and uploads only missing entities.
- Seed event IDs are deterministic per restaurant, entity type, and entity ID to make retries idempotent.
- Manager and staff seed progress are tracked separately, so a staff login cannot mark manager-only snapshot data as complete.
- Staff initial sync still requires the manager to initialize a completely empty restaurant first.
- Added a shared systemNotifications bootstrap event so an otherwise empty restaurant can be recognized by staff after manager initialization.
- Manager-only entities (products, categories, employees, day closures, and manager system data) are not seeded by a staff session.

## Verification
- node --check firebase-sync-engine.js passed.
- node --check tests/unit/firebase-sync-seed.test.js passed.
- npx vitest run tests/unit/firebase-sync-seed.test.js: 5 passed.
- Full unit suite: 192 passed, 13 failed. All 13 failures are in tests/unit/sync-outbox.test.js because the installed better-sqlite3 native binary uses NODE_MODULE_VERSION 145 while the Node test runner requires 137. No native rebuild was performed because it could break the Electron runtime binary.

## Not yet completed
- Manual device approval: current enrollment still automatically registers devices; main-process IPC handlers are stubs and the settings UI has no approval list.
- Full coverage of all local system_data domains and deletion events.
- Inventory/financial conflict resolution across offline devices.
- Image and attachment inventory, compression, and cloud size verification.
- Published Firestore rules verification and safe deployment.
- Full two-device acceptance test across separate networks.
- Full backup and restore verification.

## Safety
- A source backup of the six touched/audited files is in backups/sync-resume-repair-20261110/.
- No SQLite data, Local Storage, images, invoices, Firebase project data, or published Firestore rules were changed.
