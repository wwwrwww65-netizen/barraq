'use strict';
const fs = require('node:fs');
const file = 'E:\\barraq\\firebase-auth-client.js';
const source = fs.readFileSync(file, 'utf8');
const helper = fs.readFileSync('E:\\barraq\\scratch\\device-request-client.txt', 'utf8');
const replacement = fs.readFileSync('E:\\barraq\\scratch\\enroll-device-function.txt', 'utf8').trimEnd();
const start = source.indexOf('async function enrollDevice(');
const end = source.indexOf('\nasync function signInAndEnroll(', start);
if (start < 0 || end < 0) throw new Error('Enrollment function boundaries not found; no changes made.');
if (!source.includes('async function requestDeviceApproval(')) {
  const next = source.slice(0, start) + helper + source.slice(start);
  const adjustedStart = next.indexOf('async function enrollDevice(');
  const adjustedEnd = next.indexOf('\nasync function signInAndEnroll(', adjustedStart);
  fs.writeFileSync(file, next.slice(0, adjustedStart) + replacement + next.slice(adjustedEnd), 'utf8');
} else {
  fs.writeFileSync(file, source.slice(0, start) + replacement + source.slice(end), 'utf8');
}
console.log('Changed new-device enrollment to request manager approval instead of auto-registration.');
