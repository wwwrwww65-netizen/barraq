'use strict';
const fs = require('node:fs');
const file = 'E:\\barraq\\main.js';
let source = fs.readFileSync(file, 'utf8');
const oldText = "  const managerAuth = await service.getAuthUidForUsername(manager.username, options);";
if (!source.includes(oldText)) throw new Error('Expected manager lookup line not found.');
source = source.replace(oldText, "  const managerAuth = await service.validateManagerAccess(manager.username, hubDeviceId, options);");
fs.writeFileSync(file, source, 'utf8');
console.log('Bound device approvals to an active owner/manager membership in this restaurant.');
