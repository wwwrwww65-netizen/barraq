const { contextBridge, ipcRenderer: rawIpcRenderer } = require('electron');

const allowedChannels = new Set([
  'apply-cloud-settings','apply-lan-settings','apply-full-sync','apply-full-sync-wizard','app-reload','auth-employee-login','auth-validate-session','auth-get-owner-meta','auth-verify-owner-password','auth-sync-owner-account','auth-change-owner-password',
  'broadcast-full-sync','broadcast-lan-factory-reset','check-should-announce',
  'cloud-create-employee-invitation','cloud-create-pairing-code','cloud-claim-pairing','cloud-relink-merge-pairing','cloud-auto-relink-via-hub','cloud-download-snapshot','cloud-enroll-device','cloud-import-local-settings','cloud-join-employee','cloud-link-status','cloud-sync-now','cloud-sync-diagnostics','cloud-sync-state-changed','cloud-upload-snapshot','cloud-get-conflicts','cloud-resolve-conflict',
  'db-append-day-closure','db-file-updated','db-get-categories','db-get-delivery-orders',
  'db-get-inventory','db-get-last-order-meta','db-get-max-order-number','db-get-orders',
  'db-get-orders-all','db-get-products','db-get-promotions','db-save-promotion','db-delete-promotion','db-read','db-read-day-closure-detail',
  'db-read-day-closures','db-read-full','db-read-slice','db-read-ui','db-save-category',
  'db-save-inventory','db-save-order','db-save-product','db-update-order','db-write-full',
  'display-get-zoom','display-set-zoom','display-zoom-changed',
  'export-pdf','export-html-pdf','get-db-path','get-hostname','get-printers','google-drive-auth-start',
  'google-drive-auto-backup','google-drive-backup','google-drive-disconnect','google-drive-get-auto',
  'google-drive-restore','google-drive-save-auto','google-drive-status','lan-broadcast-presence',
  'lan-factory-reset-clear-localstorage','lan-mesh-add-manual-ip','lan-mesh-remove-manual-ip','lan-mesh-scan-now','lan-mesh-state-changed','lan-mesh-status','lan-mesh-sync-now','lan-peer-seen','lan-sync-bootstrap-settings','lan-sync-hub-ip','license-check-status',
  'license-evaluate-access','license-get-device-id','license-get-info','license-killed',
  'license-mark-setup-complete','license-open-web-portal','license-peer-rejected','license-refresh-manual','lan-join-probe-ip','lan-join-restaurant',
  'license-request-extra-devices','license-request-permanent','license-request-upgrade',
  'license-save-ls-trial-blob','license-start-trial','local-disk-auto-backup',
  'local-disk-backup-execute','local-disk-backup-get-settings','local-disk-backup-open-folder',
  'local-disk-backup-pick-folder','local-disk-backup-save-settings','mc-get-perf-override',
  'mc-save-perf-override','need-to-send-full-data','network-sync-send','network-sync-update',
  'notify-db-changed','open-folder','peer-discovered','print-receipt','print-to-device',
  'restore-backup-execute','restore-backup-get-info','restore-local-storage','update-restaurant-info',
  'wa-authenticated','wa-check-status','wa-debug-log','wa-disconnect','wa-disconnected','wa-get-network-status',
  'wa-qr','wa-ready','wa-refresh','wa-remote-ready','wa-send-message','wa-send-result','wa-show-window',
  'zatca-init','zatca-onboard','safe-app-image-read','shell-open-external'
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
  enrollCloudDevice: (endpoint, licenseKey) => ipcRenderer.invoke('cloud-enroll-device', { endpoint, licenseKey }),
  getCloudLinkStatus: () => ipcRenderer.invoke('cloud-link-status'),
  getCloudSyncDiagnostics: () => ipcRenderer.invoke('cloud-sync-diagnostics'),
  syncCloudNow: () => ipcRenderer.invoke('cloud-sync-now'),
  uploadCloudSnapshot: () => ipcRenderer.invoke('cloud-upload-snapshot'),
  downloadCloudSnapshot: () => ipcRenderer.invoke('cloud-download-snapshot'),
  getCloudConflicts: () => ipcRenderer.invoke('cloud-get-conflicts'),
  resolveCloudConflict: (conflictId, choice) => ipcRenderer.invoke('cloud-resolve-conflict', conflictId, choice),
  saveOrder: (data) => ipcRenderer.invoke('db-save-order', data),
  getOrders: () => ipcRenderer.invoke('db-get-orders'),
  saveProduct: (product) => ipcRenderer.invoke('db-save-product', product),
  getProducts: () => ipcRenderer.invoke('db-get-products'),
  getInventory: () => ipcRenderer.invoke('db-get-inventory'),
  saveInventoryItem: (item) => ipcRenderer.invoke('db-save-inventory', item),
  printReceipt: (html) => ipcRenderer.invoke('print-receipt', html),
  exportHtmlToPdf: (payload) => ipcRenderer.invoke('export-html-pdf', payload),
  readLocalImage: (filePath) => ipcRenderer.invoke('safe-app-image-read', String(filePath || '')),
  joinRestaurantOverLan: (data) => ipcRenderer.invoke('lan-join-restaurant', data)
});

contextBridge.exposeInMainWorld('require', safeRequire);
contextBridge.exposeInMainWorld('api', api);
