#!/usr/local/bin/node
'use strict';

const fs = require('fs');

const envPath = '/etc/mister-casher-cloud/.env';
const env = Object.fromEntries(fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
  .filter((line) => line && !line.trim().startsWith('#'))
  .map((line) => {
    const i = line.indexOf('=');
    return i < 0 ? [line.trim(), ''] : [line.slice(0, i).trim(), line.slice(i + 1).trim()];
  }));
const [name, limitRaw, statusRaw = 'active', trialDaysRaw = '7', plan = 'standard'] = process.argv.slice(2);
const deviceLimit = Number(limitRaw);
const status = statusRaw === 'trial' ? 'trial' : 'active';
const trialDays = Number(trialDaysRaw);

if (!name || !Number.isInteger(deviceLimit) || deviceLimit < 1 || deviceLimit > 500 ||
    (status === 'trial' && (!Number.isInteger(trialDays) || trialDays < 1 || trialDays > 60))) {
  process.stderr.write('Usage: sudo node create-license.js "Restaurant name" <device-limit> [active|trial] [trial-days] [plan]\n');
  process.exit(2);
}
if (!env.CLOUD_ADMIN_KEY) throw new Error('CLOUD_ADMIN_KEY is not configured on this server');

fetch('http://127.0.0.1:8787/admin/restaurants', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-admin-key': env.CLOUD_ADMIN_KEY },
  body: JSON.stringify({ name, deviceLimit, status, trialDays, plan, services: { lan: true, cloud: true } }),
}).then(async (response) => {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
  process.stdout.write(JSON.stringify(body, null, 2) + '\n');
}).catch((error) => {
  process.stderr.write(`License creation failed: ${error.message}\n`);
  process.exitCode = 1;
});
