const { contextBridge, ipcRenderer: rawIpcRenderer } = require('electron');

const allowedChannels = new Set([
  'apply-full-sync','apply-full-sync-wizard','app-reload','auth-employee-login',
  'broadcast-full-sync','broadcast-lan-factory-reset','check-should-announce',
  'db-append-day-closure','db-file-updated','db-get-categories','db-get-delivery-orders',
  'db-get-inventory','db-get-last-order-meta','db-get-max-order-number','db-get-orders',
  'db-get-orders-all','db-get-products','db-read','db-read-restaurant-settings','db-read-day-closure-detail',
  'db-read-day-closures','db-read-full','db-read-slice','db-read-ui','db-save-category',
  'db-save-inventory','db-save-order','db-save-product','db-update-order','db-write-full',
  'export-pdf','get-db-path','get-hostname','get-printers','google-drive-auth-start',
  'google-drive-auto-backup','google-drive-backup','google-drive-disconnect','google-drive-get-auto',
  'google-drive-restore','google-drive-save-auto','google-drive-status','lan-broadcast-presence',
  'lan-factory-reset-clear-localstorage','lan-peer-seen','lan-sync-hub-ip','license-check-status',
  'license-evaluate-access','license-get-device-id','license-get-info','license-killed',
  'license-mark-setup-complete','license-peer-rejected','license-refresh-manual',
  'license-request-extra-devices','license-request-permanent','license-request-upgrade',
  'license-save-ls-trial-blob','license-start-trial','local-disk-auto-backup',
  'local-disk-backup-execute','local-disk-backup-get-settings','local-disk-backup-open-folder',
  'local-disk-backup-pick-folder','local-disk-backup-save-settings','mc-get-perf-override',
  'mc-save-perf-override','need-to-send-full-data','network-sync-send','network-sync-update',
  'notify-db-changed','open-folder','peer-discovered','print-receipt','print-to-device',
  'restore-backup-execute','restore-backup-get-info','restore-local-storage','update-restaurant-info',
  'wa-authenticated','wa-check-status','wa-debug-log','wa-disconnect','wa-disconnected',
  'wa-qr','wa-ready','wa-refresh','wa-send-message','wa-send-result','wa-show-window',
  'zatca-init','zatca-onboard','safe-app-image-read','shell-open-external',
  'sync-outbox-status','sync-outbox-pending','sync-outbox-ack','sync-outbox-retry','sync-cloud-status','sync-cloud-now',
  'firebase-auth-status','firebase-admin-status','firebase-admin-provision-employee','firebase-admin-list-device-requests','firebase-admin-approve-device','firebase-admin-reject-device','firebase-employee-sign-in','firebase-device-enrollment-status','firebase-device-enrollment-request','firebase-sync-restaurant-settings'
]);

function assertChannel(channel) {
  if (typeof channel !== 'string' || !allowedChannels.has(channel)) {
    throw new Error('IPC channel is not available to the renderer');
  }
}

const callbacks = new Map();
function wrapListener(channel, listener, once) {
  let channelMap = callbacks.get(channel);
  if (!channelMap) callbacks.set(channel, channelMap = new Map());
  if (channelMap.has(listener)) return channelMap.get(listener);
  const wrapped = (_event, ...args) => {
    if (once) channelMap.delete(listener);
    listener(Object.freeze({}), ...args);
  };
  channelMap.set(listener, wrapped);
  return wrapped;
}

const ipcRenderer = Object.freeze({
  invoke(channel, ...args) { assertChannel(channel); return rawIpcRenderer.invoke(channel, ...args); },
  send(channel, ...args) { assertChannel(channel); rawIpcRenderer.send(channel, ...args); },
  sendSync(channel, ...args) { if (channel !== 'get-db-path') throw new Error('Synchronous IPC is limited'); return rawIpcRenderer.sendSync(channel, ...args); },
  on(channel, listener) { assertChannel(channel); rawIpcRenderer.on(channel, wrapListener(channel, listener, false)); return ipcRenderer; },
  once(channel, listener) { assertChannel(channel); rawIpcRenderer.once(channel, wrapListener(channel, listener, true)); return ipcRenderer; },
  removeListener(channel, listener) {
    assertChannel(channel);
    const wrapped = callbacks.get(channel)?.get(listener);
    if (wrapped) rawIpcRenderer.removeListener(channel, wrapped);
    callbacks.get(channel)?.delete(listener);
    return ipcRenderer;
  },
  removeAllListeners(channel) {
    if (channel !== undefined) { assertChannel(channel); rawIpcRenderer.removeAllListeners(channel); callbacks.delete(channel); }
    else { for (const name of allowedChannels) rawIpcRenderer.removeAllListeners(name); callbacks.clear(); }
    return ipcRenderer;
  }
});

const electronFacade = Object.freeze({
  ipcRenderer,
  shell: Object.freeze({
    openExternal: (url) => ipcRenderer.invoke('shell-open-external', String(url || ''))
  })
});

function safeRequire(moduleName) {
  if (moduleName === 'electron') return electronFacade;
  throw new Error('Only the approved Electron bridge is available in renderer pages');
}

const api = Object.freeze({
  saveOrder: (data) => ipcRenderer.invoke('db-save-order', data),
  getOrders: () => ipcRenderer.invoke('db-get-orders'),
  saveProduct: (product) => ipcRenderer.invoke('db-save-product', product),
  getProducts: () => ipcRenderer.invoke('db-get-products'),
  getInventory: () => ipcRenderer.invoke('db-get-inventory'),
  saveInventoryItem: (item) => ipcRenderer.invoke('db-save-inventory', item),
  printReceipt: (html) => ipcRenderer.invoke('print-receipt', html),
  readLocalImage: (filePath) => ipcRenderer.invoke('safe-app-image-read', String(filePath || '')),
  getSyncOutboxStatus: () => ipcRenderer.invoke('sync-outbox-status'),
  getPendingSyncEvents: (limit) => ipcRenderer.invoke('sync-outbox-pending', limit),
  acknowledgeSyncEvents: (eventIds) => ipcRenderer.invoke('sync-outbox-ack', eventIds),
  retrySyncEvent: (eventId, reason) => ipcRenderer.invoke('sync-outbox-retry', eventId, reason),
  getCloudSyncStatus: () => ipcRenderer.invoke('sync-cloud-status'),
  syncCloudNow: () => ipcRenderer.invoke('sync-cloud-now'),
  getFirebaseAuthStatus: () => ipcRenderer.invoke('firebase-auth-status'),
  getFirebaseAdminStatus: () => ipcRenderer.invoke('firebase-admin-status'),
  provisionFirebaseEmployee: (employee) => ipcRenderer.invoke('firebase-admin-provision-employee', employee),
  listFirebaseDeviceRequests: () => ipcRenderer.invoke('firebase-admin-list-device-requests'),
  approveFirebaseDevice: (requestId) => ipcRenderer.invoke('firebase-admin-approve-device', requestId),
  rejectFirebaseDevice: (requestId) => ipcRenderer.invoke('firebase-admin-reject-device', requestId),
  signInFirebaseEmployee: (credentials) => ipcRenderer.invoke('firebase-employee-sign-in', credentials)
});

contextBridge.exposeInMainWorld('require', safeRequire);
contextBridge.exposeInMainWorld('api', api);