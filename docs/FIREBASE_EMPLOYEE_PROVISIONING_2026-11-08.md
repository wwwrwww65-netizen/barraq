# Firebase employee accounts and device approval — 2026-11-08

## Implemented in the local source tree

- Employee creation in the HR form now calls a manager-only main-process IPC operation when both username and password are supplied.
- The manager machine provisions Firebase Authentication users with the same deterministic SHA-256 username alias used by the desktop sign-in client.
- The trusted Admin SDK creates the employee membership document at `restaurants/main/members/{uid}`; the client cannot create or edit memberships.
- On first cloud provisioning, the local System Admin is bootstrapped as the restaurant owner and the current manager device is registered as the initial approved device.
- Remote login fallback verifies Firebase credentials, checks the device enrollment request, and submits a pending request when none exists. It deliberately does not enter the application until remote data synchronization is ready.
- A manager-only control in the Employees view lists pending device requests and lets the manager approve them. Approval writes the approved device record and request status through Admin SDK. It deliberately does not mint a `device_id` token claim yet: Firebase custom claims belong to the user account, not a physical device, so using one as device proof would let another device inherit the same claim. Data access remains disabled until a genuinely device-bound token flow is implemented.
- Emulator rules prototype allows only an active member to create a pending request for their own UID. Clients cannot approve or edit requests.
- Existing local employee authentication, SQLite, LAN, licensing collections, and sync outbox are retained.

## Manager credential placement

The Service Account JSON is never bundled into the installer and must never be committed to Git or copied to employee devices.

- Development/source mode can use the existing root file `E:\barraq\firebase-service-account.json`.
- Packaged manager installation expects the file at `app.getPath('userData')\firebase-service-account.json` (the app's private per-user data folder).
- Employee installations must not contain this file.
- The Admin SDK checks that the credential belongs to project `mister-23108` before using it. It does not print the credential or private key.

The manager-side Admin SDK is a privileged local trust boundary. Protect the manager's Windows account and credential file with NTFS permissions. A local machine administrator can still extract a credential; a hosted trusted backend would provide stronger isolation but is not available on Firebase Spark.

## Important not-yet-enabled items

- No production Firestore rules were deployed. The rules in `firebase-test/firestore.rules` remain an emulator-only prototype.
- No production employee account or device was created during this implementation.
- The current production rules must be reviewed and deployed deliberately before device enrollment can be used securely.
- Cloud data synchronization is still disabled. The local SQLite outbox exists, but a complete upload/download worker, conflict policy, tombstones, and initial remote bootstrap are not yet connected.
- An approved remote device is intentionally shown a waiting message rather than opening an empty or incomplete restaurant database.
- The emulator rules still require a trusted `device_id` custom claim. The current manager approval flow does not issue that claim, intentionally keeping remote data access denied until device-bound token issuance is designed. Supporting multiple simultaneously approved devices also requires a deliberate redesign.

## Validation

- Syntax checks and `git diff --check` passed for the modified JavaScript source at the time of this note.
- Firebase Admin SDK initialization and project-ID validation passed without creating a cloud account. Emulator rule tests remain pending because the isolated test dependencies could not be installed.
- No application restart, live SQLite mutation, production Firestore write, production rules deployment, commit, push, or release build was performed.

## Validation update — 2026-11-08

- The root application already declares `firebase-admin@13.10.0`; the dependency was installed into the root `node_modules` after repairing/verifying the npm cache. No new cloud account was created.
- Admin SDK initialization successfully loaded the existing manager-side credential and verified project ID `mister-23108`. The check did not call createUser or write Firestore data.
- Username alias equality between the Auth client and Admin service passed.
- The invalid-input guard for employee provisioning passed without making a Firebase request.
- Syntax checks for the modified JavaScript files passed; the Firebase Auth bootstrap unit suite passed 4/4; `git diff --check` passed.
- The isolated `firebase-test` dependencies could not be installed (npm registry/cache retrieval stalled and offline cache lacked a required package). Emulator security-rule tests therefore remain unexecuted.
