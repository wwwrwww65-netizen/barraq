 # Baraaq Firebase manual device approval

This folder is an isolated, local-only Firestore rules test project.

## Identity and tenant model

- A restaurant tenant ID is the Firestore document ID in Licenses/{licenseDocId}.
- EmployeeAccounts/{uid} binds each Firebase Auth employee account to one license.
- restaurants/{licenseDocId}/members/{uid} contains the employee's active status and role.
- restaurants/{licenseDocId}/devices/{deviceId} contains only trusted, manager-approved devices.
- restaurants/{licenseDocId}/deviceCounters/registration tracks approved devices against allowedClients.
- restaurants/{licenseDocId}/deviceRequests/{deviceId} contains pending employee requests.
- Rejected requests are copied to deviceRequestHistory by the trusted manager Admin SDK.

## Device approval flow

1. An employee signs in with username and password.
2. The app validates the employee account, restaurant membership, and license.
3. An already approved device is accepted.
4. A new device creates a pending request. It cannot create its own device document or increment the device counter.
5. The restaurant owner/manager reviews requests in Settings on the trusted manager device.
6. The manager-side Admin SDK validates the manager's active Firebase membership, checks the license and device limit, then atomically creates the approved device and increments the counter.
7. The employee signs in again after approval. Only approved devices can write cloud sync events.

The manager/hub device is provisioned by the trusted bootstrap process. A service-account JSON must remain on the manager machine only; never copy it to employee devices or package it in the installer.

## Test isolation and deployment safety

- Firebase project ID: demo-baraaq-test (demo project only).
- Firestore emulator binds to 127.0.0.1:8080.
- No production service account or live project credentials are used.
- Production Firestore Rules have not been deployed.
- No production license, employee, or device document is modified by these tests.

## Run tests

Install this folder's dev dependencies, then run:

firebase emulators:exec --only firestore --project demo-baraaq-test --config firebase.json "npm test"

The emulator suite must pass before anyone copies these rules to production. The current machine previously failed to download @firebase/rules-unit-testing because the package registry connection returned ECONNRESET; if the dependency is still missing, install it before attempting emulator validation.

The local SQLite database and LAN sync remain the local source of operation. Cloud sync is not considered fully production-ready until conflict handling, image/multidevice acceptance, backup restore, and two-network testing are complete.
