import fs from "node:fs";
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import {
  collection, doc, getDoc, getDocs, query, where, setDoc, updateDoc, serverTimestamp
} from "firebase/firestore";

const projectId = "demo-baraaq-test";
const restaurantId = "license-restaurant-001";
const managerUid = "manager-uid";
const staffUid = "staff-uid";
const managerDeviceId = "manager-device";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: fs.readFileSync(new URL("./firestore.rules", import.meta.url), "utf8") }
  });
});

after(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "Licenses", restaurantId), { status: "active", allowedClients: 2 });
    await setDoc(doc(db, "EmployeeAccounts", managerUid), { status: "active", licenseDocId: restaurantId });
    await setDoc(doc(db, "EmployeeAccounts", staffUid), { status: "active", licenseDocId: restaurantId });
    await setDoc(doc(db, "restaurants", restaurantId, "members", managerUid), {
      uid: managerUid, licenseDocId: restaurantId, status: "active", role: "owner"
    });
    await setDoc(doc(db, "restaurants", restaurantId, "members", staffUid), {
      uid: staffUid, licenseDocId: restaurantId, status: "active", role: "cashier"
    });
    await setDoc(doc(db, "restaurants", restaurantId, "devices", managerDeviceId), {
      registeredByUid: managerUid, status: "approved", deviceName: "Manager device"
    });
    await setDoc(doc(db, "restaurants", restaurantId, "deviceCounters", "registration"), {
      registeredCount: 1
    });
    await setDoc(doc(db, "restaurants", restaurantId, "orders", "order-1"), { total: 100 });
    await setDoc(doc(db, "restaurants", restaurantId, "financeEntries", "entry-1"), { amount: 50 });
  });
});

function managerDb() {
  return env.authenticatedContext(managerUid).firestore();
}
function staffDb() {
  return env.authenticatedContext(staffUid).firestore();
}
function requestRef(db, deviceId) {
  return doc(db, "restaurants", restaurantId, "deviceRequests", deviceId);
}
async function requestDevice(db, deviceId, uid = staffUid) {
  return setDoc(requestRef(db, deviceId), {
    deviceId,
    requestedByUid: uid,
    deviceName: "Employee Laptop",
    appVersion: "1.0.0",
    status: "pending",
    requestedAt: serverTimestamp()
  });
}
async function adminApprove(deviceId) {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "restaurants", restaurantId, "devices", deviceId), {
      registeredByUid: staffUid,
      status: "approved",
      deviceName: "Employee Laptop",
      appVersion: "1.0.0"
    });
    await updateDoc(doc(db, "restaurants", restaurantId, "deviceCounters", "registration"), {
      registeredCount: 2
    });
    await updateDoc(requestRef(db, deviceId), { status: "approved" });
  });
}

test("active employee can read own account, membership and restaurant orders", async () => {
  const db = staffDb();
  await assertSucceeds(getDoc(doc(db, "EmployeeAccounts", staffUid)));
  await assertSucceeds(getDoc(doc(db, "restaurants", restaurantId, "members", staffUid)));
  await assertSucceeds(getDoc(doc(db, "restaurants", restaurantId, "orders", "order-1")));
  await assertSucceeds(getDoc(doc(db, "restaurants", restaurantId, "devices", managerDeviceId)));
});

test("employee cannot read another employee account or another restaurant", async () => {
  const db = staffDb();
  await assertFails(getDoc(doc(db, "EmployeeAccounts", managerUid)));
  await assertFails(getDoc(doc(db, "restaurants", "another-license", "orders", "order-1")));
});

test("employee can create a pending device request but cannot approve or list requests", async () => {
  const db = staffDb();
  await assertSucceeds(requestDevice(db, "staff-laptop-1"));
  await assertSucceeds(getDoc(requestRef(db, "staff-laptop-1")));
  await assertFails(getDocs(collection(db, "restaurants", restaurantId, "deviceRequests")));
  await assertFails(updateDoc(requestRef(db, "staff-laptop-1"), { status: "approved" }));
  await assertFails(getDoc(requestRef(db, "another-staff-device")));
});

test("manager can list pending device requests", async () => {
  await requestDevice(staffDb(), "staff-laptop-2");
  const requests = await assertSucceeds(getDocs(query(
    collection(managerDb(), "restaurants", restaurantId, "deviceRequests"),
    where("status", "==", "pending")
  )));
  assert.equal(requests.size, 1);
  assert.equal(requests.docs[0].id, "staff-laptop-2");
});

test("only the trusted Admin SDK can create an approved device and increment its counter", async () => {
  const db = staffDb();
  await assertSucceeds(requestDevice(db, "staff-laptop-3"));
  await assertFails(setDoc(doc(db, "restaurants", restaurantId, "devices", "staff-laptop-3"), {
    registeredByUid: staffUid, status: "registered", deviceName: "Forged device"
  }));
  await assertFails(updateDoc(doc(db, "restaurants", restaurantId, "deviceCounters", "registration"), {
    registeredCount: 2
  }));
  await adminApprove("staff-laptop-3");
  await assertSucceeds(getDoc(doc(db, "restaurants", restaurantId, "devices", "staff-laptop-3")));
});

test("approved device can create sync events; unapproved device cannot", async () => {
  const db = staffDb();
  const event = {
    eventId: "event-approved-device",
    actorUid: staffUid,
    actorDeviceId: "staff-laptop-approved",
    entityType: "order",
    entityId: "order-new",
    operation: "upsert",
    payloadJson: "{\"orderId\":\"order-new\"}",
    createdAt: serverTimestamp()
  };
  await assertFails(setDoc(doc(db, "restaurants", restaurantId, "syncEvents", "event-unapproved"), {
    ...event, actorDeviceId: "not-approved-device"
  }));
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "restaurants", restaurantId, "devices", "staff-laptop-approved"), {
      registeredByUid: staffUid, status: "approved"
    });
  });
  await assertSucceeds(setDoc(doc(db, "restaurants", restaurantId, "syncEvents", event.eventId), event));
});

test("expired trial and blocked licenses prevent device requests and data access", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), "Licenses", restaurantId), {
      status: "trial", trialEndsAt: new Date(Date.now() - 60_000)
    });
  });
  await assertFails(requestDevice(staffDb(), "expired-device"));

  await env.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), "Licenses", restaurantId), { status: "blocked" });
  });
  await assertFails(getDoc(doc(staffDb(), "restaurants", restaurantId, "orders", "order-1")));
  await assertFails(requestDevice(staffDb(), "blocked-device"));
});

test("cashier cannot read finance entries", async () => {
  await assertFails(getDoc(doc(staffDb(), "restaurants", restaurantId, "financeEntries", "entry-1")));
});

test("clients cannot change license, account, membership, device or counter records", async () => {
  const db = staffDb();
  await assertSucceeds(getDoc(doc(db, "Licenses", restaurantId)));
  await assertFails(getDoc(doc(db, "Licenses", "another-license")));
  await assertFails(setDoc(doc(db, "Licenses", "forged"), { status: "active", allowedClients: 100 }));
  await assertFails(updateDoc(doc(db, "Licenses", restaurantId), { allowedClients: 100 }));
  await assertFails(setDoc(doc(db, "EmployeeAccounts", "forged"), { status: "active" }));
  await assertFails(setDoc(doc(db, "restaurants", restaurantId, "members", "forged"), {
    status: "active", role: "manager", licenseDocId: restaurantId
  }));
  await assertFails(updateDoc(doc(db, "restaurants", restaurantId, "devices", managerDeviceId), {
    status: "registered"
  }));
  await assertFails(updateDoc(doc(db, "restaurants", restaurantId, "deviceCounters", "registration"), {
    registeredCount: 99
  }));
});
