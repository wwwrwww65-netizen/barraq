const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  screen,
  globalShortcut,
  Menu,
  safeStorage,
} = require('electron');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { pathToFileURL, fileURLToPath } = require('url');

// ══════════════════════════════════════════════════════════════════════
// الرسوميات والأداء (يجب قبل app.whenReady())
// • الافتراضي: تسريع العتاد مفعّل — أخف على المعالج وأسلس على الأجهزة الضعيفة.
// • إن ظهرت شاشة سوداء: شغّل التطبيق مع المتغير البيئي MISTER_CASHER_SAFE_GRAPHICS=1
//   (يعيد وضع «إيقاف GPU بالكامل» السابق).
// ══════════════════════════════════════════════════════════════════════
function isWeakHostMachine() {
  try {
    const cpus = require('os').cpus();
    if (!cpus || !cpus.length) return false;
    const cores = cpus.length;
    const maxMhz = Math.max(...cpus.map((c) => c.speed || 0));
    return cores <= 4 && maxMhz > 0 && maxMhz < 2400;
  } catch (_) {
    return false;
  }
}

const weakHostMachine = isWeakHostMachine();

function _mcPerfSettingsPath() {
  return path.join(app.getPath('userData'), 'mc_perf_settings.json');
}

function readMcPerfOverrideSync() {
  try {
    const raw = fs.readFileSync(_mcPerfSettingsPath(), 'utf8');
    const j = JSON.parse(raw);
    const mode = j && j.override;
    if (mode === 'weak' || mode === 'strong' || mode === 'auto') return mode;
  } catch (_) {}
  return 'auto';
}

function writeMcPerfOverrideSync(mode) {
  try {
    fs.writeFileSync(_mcPerfSettingsPath(), JSON.stringify({ override: mode }), 'utf8');
  } catch (e) {
    console.warn('[MC_PERF] Could not write perf settings:', e.message);
  }
}

function resolveEffectiveWeakHost(override) {
  const mode = override != null ? override : readMcPerfOverrideSync();
  if (mode === 'weak') return true;
  if (mode === 'strong') return false;
  return weakHostMachine;
}

let effectiveWeakHost = resolveEffectiveWeakHost();
global._mcCompactDbWrites = effectiveWeakHost;
global._mcWeakHost = effectiveWeakHost;

function applyMcPerfOverride(mode) {
  writeMcPerfOverrideSync(mode);
  effectiveWeakHost = resolveEffectiveWeakHost(mode);
  global._mcCompactDbWrites = effectiveWeakHost;
  global._mcWeakHost = effectiveWeakHost;
}

const useSafeGraphics =
  process.env.MISTER_CASHER_SAFE_GRAPHICS === '1' ||
  process.env.MISTER_CASHER_SAFE_GRAPHICS === 'true' ||
  (effectiveWeakHost && process.env.MISTER_CASHER_SAFE_GRAPHICS !== '0');

if (useSafeGraphics) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-software-rasterizer');
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-compositing');
} else {
  // تقليل مشاكل بعض تعريفات Vulkan دون إجبار الرسم على المعالج فقط
  try {
    app.commandLine.appendSwitch('disable-features', 'Vulkan');
  } catch (_) {}
  // رسم النصوص/الطبقات عبر GPU عند توفره — يخفف الحمل عن المعالج في الواجهات المعقدة
  try {
    app.commandLine.appendSwitch('enable-gpu-rasterization');
  } catch (_) {}
}

app.commandLine.appendSwitch('js-flags', '--max-old-space-size=4096');

// 🔒 Single Instance Lock - منع تشغيل أكثر من نسخة واحدة في نفس الوقت
// (نفس النهج المستخدم في VS Code و Slack و Discord)
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  // النسخة الأولى ستستقبل حدث second-instance وتُحضر نافذتها للواجهة
  console.log('[MisterCasherPOS] ⚠️ Another instance is already running — focusing existing window.');
  app.quit();
} else {
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    // تركيز النافذة الموجودة عند محاولة تشغيل البرنامج مرة أخرى
    const allWindows = BrowserWindow.getAllWindows();
    if (allWindows.length > 0) {
      const win = allWindows[0];
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

app.on('web-contents-created', (e, webContents) => {
  webContents.on('context-menu', (event, params) => {
    const { Menu, MenuItem } = require('electron');
    const menu = new Menu();
    let hasItems = false;
    if (params.isEditable) {
      menu.append(new MenuItem({ label: 'قص', role: 'cut' }));
      menu.append(new MenuItem({ label: 'نسخ', role: 'copy' }));
      menu.append(new MenuItem({ label: 'لصق', role: 'paste' }));
      menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({ label: 'تحديد الكل', role: 'selectAll' }));
      hasItems = true;
    } else if (params.selectionText && params.selectionText.trim() !== '') {
      menu.append(new MenuItem({ label: 'نسخ', role: 'copy' }));
      hasItems = true;
    }
    if (hasItems) {
      menu.popup();
    }
  });
});

const {
  setupGoogleDriveIpc,
  startGoogleDriveAutoScheduler,
  stopGoogleDriveAutoScheduler,
  collectLocalStorageSnapshot,
} = require('./google-drive-main');
const dgram = require('dgram');
const http = require('http');
const os = require('os');
const licenseManager = require('./licensing/license-manager');
const { LICENSE_KICK_UDP_TYPE } = require('./licensing/constants');
const { CloudClient } = require('./cloud-client');
const { createCloudSyncManager, canonicalStable } = require('./cloud-sync-manager');
const {
  LAN_MULTICAST_ADDR,
  computeLanGroupTag,
  getLocalIpv4Interfaces,
  isPrivateIpv4,
  readArpNeighbors,
  buildRadarCandidates,
  probeHostHttp,
  runBoundedPool,
  createLanMeshCoordinator,
} = require('./lan-sync-engine');

const PORT = 41234;
const HTTP_PORT = 41235;
const CLOUD_API_ENDPOINT = process.env.MISTER_CASHER_CLOUD_ENDPOINT || 'https://mr-smart.basmasoft.com:8443';
const BROADCAST_ADDR = '255.255.255.255';
const myInstanceId = Math.random().toString(36).substring(7);

/**
 * محاكاة طابعة حرارية: لا يُرسل إلى الطابعة؛ يُصدَّر PDF بنفس HTML وبـ @page 80mm (preferCSSPageSize).
 * تشغيل: متغير بيئة MISTER_CASHER_SIMULATE_PRINT=1 أو وسيط --simulate-thermal-print
 * فتح الملف تلقائياً: MISTER_CASHER_SIMULATE_PRINT_OPEN=1 أو --simulate-thermal-print-open
 */
function isSimulateThermalPrint() {
  if (process.argv.includes('--simulate-thermal-print')) return true;
  const v = process.env.MISTER_CASHER_SIMULATE_PRINT;
  return v === '1' || v === 'true' || v === 'yes';
}

function shouldOpenSimulatedPrintPdf() {
  if (process.argv.includes('--simulate-thermal-print-open')) return true;
  const v = process.env.MISTER_CASHER_SIMULATE_PRINT_OPEN;
  return v === '1' || v === 'true';
}

/** سجلات الطباعة — تظهر في طرفية التشغيل؛ واجهة الصفحة: Ctrl+Shift+I (أدوات المطوّر) */
function logPrint(...args) {
  console.log('[MisterCasherPOS.print]', new Date().toISOString(), ...args);
}

function placePrintWindowOnPrimaryDisplay(win) {
  try {
    const display = screen.getPrimaryDisplay();
    const { x, y, width, height } = display.workArea;
    const w = 320;
    const h = 400;
    // Move to corner but keep on-screen as Chromium sometimes fails to render off-screen
    win.setBounds({
      x: x + width - w - 8,
      y: y + height - h - 8,
      width: w,
      height: h,
    });
    // Set low opacity and show without stealing focus
    win.setOpacity(0.02);
    win.showInactive();
  } catch (e) {
    logPrint('placePrintWindowOnPrimaryDisplay', e && e.message);
    win.showInactive();
  }
}

let server;
let httpServer;
let peerPresenceInterval = null;
let mainWindow = null;
let shutdownDone = false;
let cloudClient = null;
let cloudSyncManager = null;
let lanMeshCoordinator = null;
let lastLanKeyCloudSyncAt = 0;
const cloudSettingsChunkBuffers = new Map();
let cloudRefreshBusy = false;
let cloudEventWatcher = null;
let cloudHubEnrollBusy = false;
let cloudHubEnrollRetryAt = 0;

/** حد آمن لحجم JSON في حزمة UDP واحدة (restaurant_settings + شعار base64 يتجاوز الحد بسهولة) */
const FULL_SYNC_UDP_SAFE_CHARS = 10000;
/** تجميع أجزاء المزامنة الكاملة الواردة من أجهزة أخرى */
const fullSyncChunkBuffers = new Map();

function tryApplyAssembledFullSync(assembledStr, lanSourceIp) {
  let parsed;
  try {
    parsed = JSON.parse(assembledStr);
  } catch (e) {
    console.error('[Sync] assembled full sync JSON parse failed:', e.message);
    return;
  }
  if (parsed.type !== 'sync_response' || !parsed.payload || typeof parsed.payload !== 'object') return;
  const sourceIp = normalizeLanIp(lanSourceIp || '');
  const send = (waHubCapable) => {
    const envelope = { ...parsed, _lanSourceIp: sourceIp, _waHubCapable: !!waHubCapable };
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) win.webContents.send('apply-full-sync', envelope);
    });
    console.log('[Sync] Full sync applied from chunks, localStorage keys:', Object.keys(parsed.payload).length);
  };
  if (!sourceIp) {
    send(false);
    return;
  }
  probePeerWaReady(sourceIp, (ready) => send(ready));
}

function handleSyncResponsePart(data, sourceIp) {
  const chunkId = data.chunkId;
  const totalParts = Number(data.totalParts);
  const partIndex = Number(data.partIndex);
  const part = data.part;
  if (!chunkId || !Number.isFinite(totalParts) || totalParts < 1) return;
  if (!Number.isFinite(partIndex) || partIndex < 0 || partIndex >= totalParts) return;
  if (typeof part !== 'string') return;

  let buf = fullSyncChunkBuffers.get(chunkId);
  if (!buf) {
    buf = {
      parts: new Array(totalParts),
      totalParts,
      arrived: 0,
      timer: null,
      sourceIp: normalizeLanIp(sourceIp || ''),
    };
    buf.timer = setTimeout(() => {
      fullSyncChunkBuffers.delete(chunkId);
      console.warn('[Sync] full sync chunk timeout:', chunkId);
    }, 120000);
    fullSyncChunkBuffers.set(chunkId, buf);
  } else if (buf.sourceIp === '' && sourceIp) {
    buf.sourceIp = normalizeLanIp(sourceIp);
  }
  if (buf.totalParts !== totalParts) return;
  if (buf.parts[partIndex] != null) return;
  buf.parts[partIndex] = part;
  buf.arrived++;
  if (buf.arrived !== totalParts) return;
  if (buf.timer) clearTimeout(buf.timer);
  fullSyncChunkBuffers.delete(chunkId);
  tryApplyAssembledFullSync(buf.parts.join(''), buf.sourceIp || '');
}

// === Get LAN IP (always prefers physical Wi-Fi/Ethernet over virtual WSL/Hyper-V adapters) ===
function getLocalIP() {
  try {
    const ranked = getLocalIpv4Interfaces();
    if (ranked.length > 0 && ranked[0].address) return ranked[0].address;
  } catch (_) {}
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return '127.0.0.1';
}

let cachedFirewallDiag = { blockedOnPublic: false, blockedOnPrivate: false, checkedAt: 0 };
let firewallDiagInFlight = null;

function parseNetshFirewallBlocks(stdout) {
  let blockedOnPublic = false;
  let blockedOnPrivate = false;
  if (!stdout) return { blockedOnPublic, blockedOnPrivate };
  const blocks = String(stdout).split(/\r?\n\s*\r?\n/);
  for (const block of blocks) {
    if (!block || !block.trim()) continue;
    const enabledYes = /^\s*(?:Enabled|مُمكّن|ممكّن|ممكن)\s*:\s*(?:Yes|نعم)\b/im.test(block);
    const dirIn = /^\s*(?:Direction|الاتجاه)\s*:\s*(?:In|داخلي|وارد)\b/im.test(block);
    const actionBlock = /^\s*(?:Action|الإجراء|الاجراء)\s*:\s*(?:Block|حظر)\b/im.test(block);
    if (!enabledYes || !dirIn || !actionBlock) continue;
    const profMatch = block.match(/^\s*(?:Profiles|ملفات التعريف)\s*:\s*(.+)$/im);
    const prof = profMatch ? profMatch[1] : '';
    if (/\bPublic\b|عام|عامة/i.test(prof)) blockedOnPublic = true;
    if (/\bPrivate\b|خاص|خاصة/i.test(prof)) blockedOnPrivate = true;
  }
  return { blockedOnPublic, blockedOnPrivate };
}

function checkWindowsFirewallLanBlock(force = false) {
  if (process.platform !== 'win32') return Promise.resolve(cachedFirewallDiag);
  const now = Date.now();
  if (!force && cachedFirewallDiag.checkedAt > 0 && (now - cachedFirewallDiag.checkedAt) < 30_000) {
    return Promise.resolve(cachedFirewallDiag);
  }
  if (firewallDiagInFlight) return firewallDiagInFlight;
  const { execFile } = require('child_process');
  firewallDiagInFlight = new Promise((resolve) => {
    execFile(
      'netsh',
      ['advfirewall', 'firewall', 'show', 'rule', 'name=Mister Smart', 'verbose'],
      { timeout: 2500, windowsHide: true, maxBuffer: 256 * 1024 },
      (err, stdout) => {
        if (!err && stdout) {
          const parsed = parseNetshFirewallBlocks(stdout);
          cachedFirewallDiag = { ...parsed, checkedAt: Date.now() };
        } else {
          cachedFirewallDiag = { blockedOnPublic: false, blockedOnPrivate: false, checkedAt: Date.now() };
        }
        firewallDiagInFlight = null;
        resolve(cachedFirewallDiag);
      }
    );
  });
  return firewallDiagInFlight;
}

function enrichLanMeshSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  return {
    ...snap,
    firewallBlockWarning: (cachedFirewallDiag.blockedOnPublic || cachedFirewallDiag.blockedOnPrivate)
      ? { blockedOnPublic: cachedFirewallDiag.blockedOnPublic, blockedOnPrivate: cachedFirewallDiag.blockedOnPrivate }
      : null,
  };
}

function normalizeLanIp(ip) {
  if (!ip) return '';
  const clean = String(ip).replace(/^::ffff:/, '').trim();
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean) || clean === '127.0.0.1') return '';
  return clean;
}

function notifyLanSyncHubCandidate(ip) {
  const clean = normalizeLanIp(ip);
  if (!clean) return;
  BrowserWindow.getAllWindows().forEach((win) => {
    if (!win.isDestroyed()) win.webContents.send('lan-sync-hub-ip', clean);
  });
}

/** يتحقق عبر HTTP إن كان الجهاز يملك واتساب جاهزاً (لتجنب جعل الفرعي «مركزاً» على الرئيسي عند سحب DB من الفرعي). */
function probePeerWaReady(ip, done) {
  const clean = normalizeLanIp(ip);
  if (!clean) return done(false);
  http.get(`http://${clean}:${HTTP_PORT}/`, (res) => {
    let b = '';
    res.on('data', (d) => {
      b += d;
    });
    res.on('end', () => {
      try {
        done(!!JSON.parse(b).waReady);
      } catch (_) {
        done(false);
      }
    });
  }).on('error', () => done(false));
}

// ── Cached embedded Cairo Arabic/Latin fonts for pixel-perfect offline print & PDF exports ──
let cachedCairoSharedFontCss = null;
function getEmbeddedCairoPdfFontCss() {
  if (cachedCairoSharedFontCss !== null) return cachedCairoSharedFontCss;
  const weights = [400, 600, 700, 800];
  const subsets = [
    {
      key: 'arabic',
      range: 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC',
    },
    {
      key: 'latin',
      range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
    },
  ];
  const fontsDir = path.join(__dirname, 'node_modules', '@fontsource', 'cairo', 'files');
  const rules = [];
  for (const weight of weights) {
    for (const subset of subsets) {
      const fontFile = path.join(fontsDir, `cairo-${subset.key}-${weight}-normal.woff2`);
      try {
        if (fs.existsSync(fontFile)) {
          const b64 = fs.readFileSync(fontFile).toString('base64');
          rules.push(
            `@font-face{font-family:'Cairo';font-style:normal;font-weight:${weight};font-display:block;src:url('data:font/woff2;base64,${b64}') format('woff2');unicode-range:${subset.range};}`
          );
        }
      } catch (fontErr) {
        console.warn('[Print/PDF] Could not embed font file:', fontFile, fontErr.message);
      }
    }
  }
  cachedCairoSharedFontCss = rules.join('\n');
  return cachedCairoSharedFontCss;
}

function injectEmbeddedCairoFonts(html) {
  const raw = html && String(html).length > 0
    ? String(html)
    : '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>';
  if (/id=["']embedded-cairo-fonts["']/i.test(raw)) return raw;
  const fontCss = getEmbeddedCairoPdfFontCss();
  if (!fontCss) return raw;
  const fontStyleTag = `<style id="embedded-cairo-fonts">${fontCss}</style>`;
  if (/<\/head>/i.test(raw)) {
    return raw.replace(/<\/head>/i, `${fontStyleTag}\n</head>`);
  }
  return `${fontStyleTag}\n${raw}`;
}

function resolvePrintPaperProfile(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const rawSize = String(opts.paperSize || '80mm').trim();
  const norm = rawSize.toLowerCase();
  const isLandscape = opts.orientation === 'landscape' || opts.landscape === true;
  const copies = Math.max(1, Math.min(20, parseInt(opts.copies, 10) || 1));
  const silent = opts.silent !== false;

  if (norm === '58mm') {
    return {
      paperSize: '58mm',
      isThermal: true,
      isLandscape: false,
      copies,
      silent,
      winWidth: 260,
      winHeight: 980,
      explicitPageSize: { width: 58000, height: 800000 },
      electronPageSize: null,
      usePrinterDefaultOnly: false,
    };
  }
  if (norm === 'a4') {
    return {
      paperSize: 'A4',
      isThermal: false,
      isLandscape,
      copies,
      silent,
      winWidth: isLandscape ? 1123 : 794,
      winHeight: isLandscape ? 794 : 1123,
      explicitPageSize: 'A4',
      electronPageSize: 'A4',
      usePrinterDefaultOnly: false,
    };
  }
  if (norm === 'a5') {
    return {
      paperSize: 'A5',
      isThermal: false,
      isLandscape,
      copies,
      silent,
      winWidth: isLandscape ? 794 : 559,
      winHeight: isLandscape ? 559 : 794,
      explicitPageSize: 'A5',
      electronPageSize: 'A5',
      usePrinterDefaultOnly: false,
    };
  }
  if (norm === 'letter') {
    return {
      paperSize: 'Letter',
      isThermal: false,
      isLandscape,
      copies,
      silent,
      winWidth: isLandscape ? 1056 : 816,
      winHeight: isLandscape ? 816 : 1056,
      explicitPageSize: 'Letter',
      electronPageSize: 'Letter',
      usePrinterDefaultOnly: false,
    };
  }
  if (norm === 'printer-default' || norm === 'default') {
    return {
      paperSize: 'printer-default',
      isThermal: false,
      isLandscape,
      copies,
      silent,
      winWidth: isLandscape ? 1123 : 794,
      winHeight: isLandscape ? 794 : 1123,
      explicitPageSize: null,
      electronPageSize: 'A4',
      usePrinterDefaultOnly: true,
    };
  }
  return {
    paperSize: '80mm',
    isThermal: true,
    isLandscape: false,
    copies,
    silent,
    winWidth: 420,
    winHeight: 980,
    explicitPageSize: { width: 80000, height: 800000 },
    electronPageSize: null,
    usePrinterDefaultOnly: false,
  };
}

/**
 * طباعة HTML — print-to-device / print-receipt
 * يدعم جميع مقاسات الورق (80mm / 58mm / A4 / A5 / Letter / افتراضي الطابعة) والطباعة الصامتة أو عبر مربع الحوار.
 * نافذة الطباعة تُعرض داخل الشاشة الرئيسية (Chromium قد يُرسم إيصالاً فارغاً إن كانت النافذة خارج الإحداثيات/بدون تركيز).
 */
function scheduleSilentPrint(html, printerName, options) {
  return new Promise((resolve) => {
    let printWin = null;
    let settled = false;
    const profile = resolvePrintPaperProfile(options);
    const tmpFile = path.join(
      app.getPath('temp'),
      `hash-pos-print-${Date.now()}-${Math.random().toString(36).slice(2, 9)}.html`
    );
    const cleanupFile = () => {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch (_) { /* ignore */ }
    };
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      try {
        if (printWin && !printWin.isDestroyed()) {
          printWin.setAlwaysOnTop(false);
          printWin.close();
        }
      } catch (_) { /* ignore */ }
      printWin = null;
      cleanupFile();
      resolve(payload);
    };
    try {
      const body = injectEmbeddedCairoFonts(html);
      const htmlLen = body.length;
      fs.writeFileSync(tmpFile, body, 'utf8');

      const trimmedPreview = (printerName && String(printerName).trim()) ? String(printerName).trim().slice(0, 160) : '';
      logPrint('job start', {
        htmlLen,
        printerName: trimmedPreview || '(افتراضي النظام)',
        paperSize: profile.paperSize,
        landscape: profile.isLandscape,
        copies: profile.copies,
        silent: profile.silent,
        platform: process.platform,
      });

      printWin = new BrowserWindow({
        show: false,
        width: profile.winWidth,
        height: profile.winHeight,
        frame: false,
        skipTaskbar: true,
        focusable: true,
        autoHideMenuBar: false,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          webSecurity: false,
          backgroundThrottling: false,
        },
      });

      printWin.webContents.on('console-message', (_e, level, message) => {
        if (level >= 2) logPrint('[صفحة-طباعة]', message);
      });

      printWin.webContents.once('did-fail-load', (_e, code, desc) => {
        logPrint('did-fail-load', code, desc);
        finish({ success: false, reason: desc || String(code), debug: { htmlLen, paperSize: profile.paperSize } });
      });

      printWin.loadFile(tmpFile).catch((err) => {
        logPrint('loadFile', err.message);
        finish({ success: false, error: err.message, debug: { htmlLen, paperSize: profile.paperSize } });
      });

      printWin.webContents.once('did-finish-load', () => {
        (async () => {
          if (!printWin || settled) return;
          placePrintWindowOnPrimaryDisplay(printWin);

          let meta = { sh: 0, tc: 0, docH: 0 };
          try {
            meta = await printWin.webContents.executeJavaScript(`(async () => {
              try { await document.fonts.ready; } catch (e) {}
              const imgs = Array.from(document.images || []);
              await Promise.all(imgs.map((img) => {
                if (img.complete) return Promise.resolve();
                return new Promise((res) => {
                  img.addEventListener('load', res, { once: true });
                  img.addEventListener('error', res, { once: true });
                  setTimeout(res, 1500);
                });
              }));
              document.documentElement.style.background = '#ffffff';
              document.body.style.background = '#ffffff';
              const sh0 = document.body ? document.body.scrollHeight : 0;
              const docH = document.documentElement ? document.documentElement.scrollHeight : 0;
              if (${profile.isThermal ? 'true' : 'false'} && Math.max(sh0, docH) < 80) {
                document.body.style.minHeight = '120mm';
              }
              window.scrollTo(0, 0);
              await new Promise((r) => {
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => requestAnimationFrame(r))
                );
              });
              const b = document.body;
              const sh = b ? b.scrollHeight : 0;
              const tc = b && b.textContent ? b.textContent.replace(/\\s+/g, '').length : 0;
              return { sh: Math.max(sh, docH), tc, docH };
            })();`);
            logPrint('قياس التخطيط', meta);
            if (meta && meta.sh < 48 && meta.tc < 8) {
              logPrint('محتوى قليل — انتظار إضافي 1200ms');
              await new Promise((r) => setTimeout(r, 1200));
            }
          } catch (err) {
            logPrint('خطأ قياس التخطيط', err && err.message);
          }
          await new Promise((r) => setTimeout(r, 180));
          if (!printWin || settled) return;

          if (isSimulateThermalPrint()) {
            try {
              const simDir = path.join(app.getPath('userData'), 'print-simulations');
              fs.mkdirSync(simDir, { recursive: true });
              const outPath = path.join(simDir, `print-sim-${profile.paperSize.toLowerCase()}-${Date.now()}.pdf`);
              const simPdfOpts = {
                printBackground: true,
                landscape: profile.isLandscape,
                preferCSSPageSize: profile.isThermal,
                margins: { marginType: 'none' },
                scale: 1,
              };
              if (!profile.isThermal && profile.electronPageSize) {
                simPdfOpts.pageSize = profile.electronPageSize;
              }
              const pdfBuf = await printWin.webContents.printToPDF(simPdfOpts);
              fs.writeFileSync(outPath, pdfBuf);
              logPrint('محاكاة PDF', outPath, 'bytes=', pdfBuf.length);
              if (shouldOpenSimulatedPrintPdf()) {
                const openErr = await shell.openPath(outPath);
                if (openErr) logPrint('فتح PDF', openErr);
              }
              finish({ success: true, simulated: true, path: outPath, debug: { ...meta, htmlLen, paperSize: profile.paperSize } });
            } catch (simErr) {
              logPrint('خطأ محاكاة PDF', simErr);
              finish({
                success: false,
                simulated: true,
                error: simErr && simErr.message ? simErr.message : String(simErr),
                debug: { ...meta, htmlLen, paperSize: profile.paperSize },
              });
            }
            return;
          }

          const trimmedDevice =
            printerName && String(printerName).trim() !== ''
              ? String(printerName).trim()
              : '';

          const basePrint = {
            silent: profile.silent,
            printBackground: true,
            color: true,
            margin: { marginType: 'none' },
            scaleFactor: 100,
            landscape: profile.isLandscape,
            pagesPerSheet: 1,
            collate: false,
            copies: profile.copies,
            pageRanges: [],
            header: '',
            footer: '',
          };

          const runPrint = (opts, label) =>
            new Promise((res) => {
              if (!printWin || settled || printWin.isDestroyed()) {
                res({ success: false, failureReason: 'no-window' });
                return;
              }
              logPrint('webContents.print', label, {
                deviceName: opts.deviceName || '(default)',
                paperSize: profile.paperSize,
                usePrinterDefaultPageSize: !!opts.usePrinterDefaultPageSize,
                pageSizeOpt: opts.pageSize || null,
                landscape: !!opts.landscape,
                copies: opts.copies || 1,
                silent: !!opts.silent,
              });
              printWin.webContents.print(opts, (success, failureReason) => {
                logPrint('نتيجة الطباعة', label, { success, failureReason: failureReason || '' });
                res({ success, failureReason: failureReason || '' });
              });
            });

          const debugBase = {
            platform: process.platform,
            htmlLen,
            paperSize: profile.paperSize,
            landscape: profile.isLandscape,
            copies: profile.copies,
            deviceName: trimmedDevice || '(default)',
            ...meta,
          };

          // Non-silent interactive OS print dialog
          if (!profile.silent) {
            const dlgOpts = { ...basePrint, silent: false };
            if (trimmedDevice) dlgOpts.deviceName = trimmedDevice;
            if (profile.explicitPageSize && !profile.usePrinterDefaultOnly) {
              dlgOpts.pageSize = profile.explicitPageSize;
            }
            const r = await runPrint(dlgOpts, `dialog:${profile.paperSize}`);
            finish({
              success: r.success,
              reason: r.success ? undefined : r.failureReason,
              debug: { ...debugBase, strategy: 'interactive-dialog' },
            });
            return;
          }

          // Explicit printer-default mode (respect driver page size)
          if (profile.usePrinterDefaultOnly) {
            const o = { ...basePrint, usePrinterDefaultPageSize: true };
            if (trimmedDevice) o.deviceName = trimmedDevice;
            const r = await runPrint(o, 'printer-default-only');
            finish({
              success: r.success,
              reason: r.success ? undefined : r.failureReason,
              debug: { ...debugBase, strategy: 'printer-default-only' },
            });
            return;
          }

          // Sheet paper modes (A4 / A5 / Letter): pass explicit pageSize first, retry with printer default if needed
          if (!profile.isThermal) {
            const sheetOpts = { ...basePrint, pageSize: profile.explicitPageSize };
            if (trimmedDevice) sheetOpts.deviceName = trimmedDevice;
            let r = await runPrint(sheetOpts, `sheet:${profile.paperSize}`);
            if (!r.success) {
              const retryOpts = { ...basePrint, usePrinterDefaultPageSize: true };
              if (trimmedDevice) retryOpts.deviceName = trimmedDevice;
              r = await runPrint(retryOpts, `sheet:${profile.paperSize}-default-retry`);
            }
            finish({
              success: r.success,
              reason: r.success ? undefined : r.failureReason,
              debug: { ...debugBase, strategy: `sheet-${profile.paperSize}` },
            });
            return;
          }

          // Thermal modes (80mm / 58mm)
          const explicitThermal = profile.explicitPageSize || { width: 80000, height: 800000 };
          const explicitFirst = process.env.HASH_POS_PRINT_EXPLICIT_FIRST === '1' || profile.paperSize === '58mm';

          if (process.platform === 'win32' && trimmedDevice) {
            let r;
            if (explicitFirst) {
              r = await runPrint(
                { ...basePrint, deviceName: trimmedDevice, pageSize: explicitThermal },
                `win:${profile.paperSize}-first`
              );
              if (!r.success) {
                r = await runPrint(
                  { ...basePrint, deviceName: trimmedDevice, usePrinterDefaultPageSize: true },
                  'win:printer-default-retry'
                );
              }
            } else {
              r = await runPrint(
                { ...basePrint, deviceName: trimmedDevice, usePrinterDefaultPageSize: true },
                'win:printer-default-first'
              );
              if (!r.success) {
                r = await runPrint(
                  { ...basePrint, deviceName: trimmedDevice, pageSize: explicitThermal },
                  `win:${profile.paperSize}-retry`
                );
              }
            }
            finish({
              success: r.success,
              reason: r.success ? undefined : r.failureReason,
              debug: {
                ...debugBase,
                strategy: explicitFirst ? 'win-explicit-first' : 'win-default-first',
              },
            });
            return;
          }

          const o = { ...basePrint, pageSize: explicitThermal };
          if (trimmedDevice) o.deviceName = trimmedDevice;
          const r = await runPrint(o, `explicit-${profile.paperSize}`);
          finish({
            success: r.success,
            reason: r.success ? undefined : r.failureReason,
            debug: { ...debugBase, strategy: `explicit-${profile.paperSize}` },
          });
        })().catch((e) => {
          logPrint('خطأ مسار الطباعة', e);
          finish({ success: false, error: e.message, debug: { error: e.message, paperSize: profile.paperSize } });
        });
      });

      const timeoutMs = profile.silent ? 30000 : 120000;
      setTimeout(() => {
        if (!settled) {
          logPrint(`انتهت مهلة ${Math.round(timeoutMs / 1000)} ثانية`);
          finish({ success: false, reason: 'timeout' });
        }
      }, timeoutMs);
    } catch (e) {
      logPrint('خطأ فادح', e);
      cleanupFile();
      finish({ success: false, error: e.message });
    }
  });
}

let lastDiscoveredHubIp = '';
let cloudRevokedByAdmin = false;
let lastAutoEnrollAttemptAt = 0;
let autoEnrollInProgress = false;
const lanSeenNonces = new Map();

function durableWriteJsonSync(targetPath, jsonText) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const buf = Buffer.from(jsonText, 'utf8');
  const temp = `${targetPath}.tmp.${process.pid}`;
  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const fd = fs.openSync(temp, 'w', 0o600);
      try {
        let written = 0;
        while (written < buf.length) {
          written += fs.writeSync(fd, buf, written, buf.length - written);
        }
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(temp, targetPath);
      return;
    } catch (e) {
      lastErr = e;
      try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (_) {}
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e && e.code)) throw e;
      const until = Date.now() + 20 * (attempt + 1);
      while (Date.now() < until) {}
    }
  }
  throw lastErr || new Error('durable_write_failed');
}

function getLanLinkPaths() {
  const dir = app.getPath('userData');
  return {
    primary: path.join(dir, 'lan-link.json'),
    backup: path.join(dir, 'lan-link.json.bak'),
  };
}

function loadLanLink() {
  const { primary, backup } = getLanLinkPaths();
  const tryRead = (p) => {
    try {
      if (!fs.existsSync(p)) return null;
      const raw = fs.readFileSync(p, 'utf8').replace(/\u0000+$/g, '').trim();
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) { return null; }
  };
  const decryptKey = (b64) => {
    if (!b64 || typeof b64 !== 'string') return '';
    try {
      if (!safeStorage || !safeStorage.isEncryptionAvailable()) return '';
      return safeStorage.decryptString(Buffer.from(b64, 'base64'));
    } catch (_) { return ''; }
  };
  const pObj = tryRead(primary);
  const bObj = pObj ? null : tryRead(backup);
  for (const cand of [pObj, bObj]) {
    if (!cand) continue;
    const lanKey = decryptKey(cand.secret);
    if (lanKey && /^[0-9a-f]{64}$/i.test(lanKey)) {
      const manualPeerIps = Array.isArray(cand.manualPeerIps)
        ? [...new Set(cand.manualPeerIps.map((x) => normalizeLanIp(x)).filter((x) => x && isPrivateIpv4(x)))].slice(0, 16)
        : [];
      const result = {
        lanKey,
        hubDeviceId: String(cand.hubDeviceId || '').trim(),
        hubIp: normalizeLanIp(cand.hubIp || ''),
        manualPeerIps,
        updatedAt: Number(cand.updatedAt) || 0,
      };
      if (!pObj && bObj) {
        try { saveLanLink(result); } catch (_) {}
      }
      return result;
    }
  }
  return { lanKey: '', hubDeviceId: '', hubIp: '', manualPeerIps: [], updatedAt: 0 };
}

function saveLanLink(patch) {
  const existing = loadLanLink();
  const lanKey = String((patch && patch.lanKey) || existing.lanKey || '').trim();
  if (!lanKey || !/^[0-9a-f]{64}$/i.test(lanKey)) return false;
  if (!safeStorage || !safeStorage.isEncryptionAvailable()) return false;
  const rawManual = (patch && patch.manualPeerIps !== undefined)
    ? patch.manualPeerIps
    : (existing.manualPeerIps || []);
  const manualPeerIps = Array.isArray(rawManual)
    ? [...new Set(rawManual.map((x) => normalizeLanIp(x)).filter((x) => x && isPrivateIpv4(x)))].slice(0, 16)
    : [];
  const record = {
    secret: safeStorage.encryptString(lanKey).toString('base64'),
    hubDeviceId: String((patch && patch.hubDeviceId) !== undefined ? patch.hubDeviceId : existing.hubDeviceId || '').trim(),
    hubIp: normalizeLanIp((patch && patch.hubIp) !== undefined ? patch.hubIp : existing.hubIp || ''),
    manualPeerIps,
    updatedAt: Date.now(),
  };
  const json = JSON.stringify(record);
  const { primary, backup } = getLanLinkPaths();
  durableWriteJsonSync(primary, json);
  try { durableWriteJsonSync(backup, json); } catch (_) {}
  return true;
}

function getOrCreateHubLanKey() {
  const current = loadLanLink();
  if (current.lanKey) return current.lanKey;
  const fresh = crypto.randomBytes(32).toString('hex');
  try {
    saveLanLink({ lanKey: fresh, hubDeviceId: licenseManager.getDeviceId(), hubIp: getLocalIP() });
  } catch (e) {
    console.warn('[LAN Auth] Could not persist Hub LAN key:', e.message);
  }
  return fresh;
}

function buildLanAuthHeaders(lanKey, deviceId, method, routePath) {
  const ts = String(Date.now());
  const nonce = crypto.randomBytes(16).toString('hex');
  const sig = crypto
    .createHmac('sha256', Buffer.from(lanKey, 'hex'))
    .update(`${String(method).toUpperCase()}\n${routePath}\n${deviceId}\n${ts}\n${nonce}`)
    .digest('hex');
  return {
    'x-lan-device-id': deviceId,
    'x-lan-ts': ts,
    'x-lan-nonce': nonce,
    'x-lan-sig': sig,
  };
}

function verifyLanAuthHeaders(req, routePath) {
  const expectedKey = licenseManager.isThisDeviceHub()
    ? getOrCreateHubLanKey()
    : loadLanLink().lanKey;
  if (!expectedKey) return { ok: false, error: 'lan_key_unavailable' };
  const deviceId = String(req.headers['x-lan-device-id'] || '').trim().slice(0, 200);
  const tsRaw = String(req.headers['x-lan-ts'] || '').trim();
  const nonce = String(req.headers['x-lan-nonce'] || '').trim();
  const sig = String(req.headers['x-lan-sig'] || '').trim();
  const ts = Number(tsRaw);
  if (!deviceId || !Number.isFinite(ts) || !/^[0-9a-f]{16,64}$/i.test(nonce) || !/^[0-9a-f]{64}$/i.test(sig)) {
    return { ok: false, error: 'lan_auth_required' };
  }
  const now = Date.now();
  if (Math.abs(now - ts) > 5 * 60 * 1000) {
    return { ok: false, error: 'lan_auth_expired' };
  }
  if (lanSeenNonces.size > 4000) {
    for (const [k, exp] of lanSeenNonces) {
      if (exp <= now) lanSeenNonces.delete(k);
    }
  }
  const nonceKey = `${deviceId}|${nonce}`;
  if (lanSeenNonces.has(nonceKey)) {
    return { ok: false, error: 'lan_auth_replay' };
  }
  const expected = crypto
    .createHmac('sha256', Buffer.from(expectedKey, 'hex'))
    .update(`${String(req.method || 'GET').toUpperCase()}\n${routePath}\n${deviceId}\n${tsRaw}\n${nonce}`)
    .digest();
  const supplied = Buffer.from(sig, 'hex');
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return { ok: false, error: 'lan_auth_invalid' };
  }
  lanSeenNonces.set(nonceKey, now + 6 * 60 * 1000);
  return { ok: true, deviceId };
}

function rememberDiscoveredHubIp(ip) {
  const clean = normalizeLanIp(ip);
  if (!clean) return;
  lastDiscoveredHubIp = clean;
  try {
    const existing = loadLanLink();
    if (existing.lanKey && existing.hubIp !== clean) {
      saveLanLink({ hubIp: clean });
    }
  } catch (_) {}
}

// === Fetch pos_database.json from a peer device via HTTP ===
// callback(err) — اختياري؛ يُستدعى بعد الكتابة الناجحة (err === null) أو عند الفشل
function fetchDatabaseFromPeer(ip, callback) {
  const cb = typeof callback === 'function' ? callback : null;
  const lan = loadLanLink();
  const headers = lan.lanKey
    ? buildLanAuthHeaders(lan.lanKey, licenseManager.getDeviceId(), 'GET', '/database')
    : {};
  http.get({ hostname: ip, port: HTTP_PORT, path: '/database', headers, timeout: 25000 }, (res) => {
    let body = '';
    res.on('data', d => body += d);
    res.on('end', async () => {
      if (res.statusCode !== 200) {
        console.error('[HTTP Sync] ❌ Bad status from', ip, ':', res.statusCode);
        if (cb) cb(new Error('http_' + res.statusCode));
        return;
      }
      try {
        const parsed = JSON.parse(body);
        const dbPath = path.join(app.getPath('userData'), 'pos_database.db');

        // 🔒 PROTECTION: Check if we already have local data
        try {
          const dbAPI = require('./sql-database');
          const localOrders = dbAPI.getOrders(1);
          const localProducts = dbAPI.getProducts();
          const hasLocalOrders = localOrders && localOrders.length > 0;
          const hasLocalProducts = localProducts && localProducts.length > 0;

          if (hasLocalOrders || hasLocalProducts) {
            console.warn('[HTTP Sync] ⚠️ Local database has data - skipping automatic overwrite');
            console.warn('[HTTP Sync] Local orders:', localOrders?.length || 0, ', Products:', localProducts?.length || 0);
            writeAuditLog('SYNC_BLOCKED_LOCAL_DATA', {
              peerIp: ip,
              localOrders: localOrders?.length || 0,
              localProducts: localProducts?.length || 0
            });
            if (cb) cb(new Error('local_data_exists'));
            return;
          }
        } catch (checkErr) {
          console.warn('[HTTP Sync] Could not check local DB:', checkErr.message);
        }

        // 🛡️ Create backup before writing
        try {
          if (fs.existsSync(dbPath)) {
            const backupPath = dbPath + `.backup.${Date.now()}`;
            fs.copyFileSync(dbPath, backupPath);
            console.log('[HTTP Sync] 💾 Backup created:', backupPath);
            writeAuditLog('SYNC_BACKUP_CREATED', { peerIp: ip, backupPath });

            // Keep only last 5 backups
            const backups = fs.readdirSync(path.dirname(dbPath))
              .filter(f => f.startsWith('pos_database.json.backup.'))
              .sort((a, b) => b.localeCompare(a));
            if (backups.length > 5) {
              backups.slice(5).forEach(old => {
                fs.unlinkSync(path.join(path.dirname(dbPath), old));
                console.log('[HTTP Sync] 🗑️ Removed old backup:', old);
              });
            }
          }
        } catch (backupErr) {
          console.warn("[HTTP Sync] Backup warning:", backupErr.message);
        }

        writeAuditLog("SYNC_FROM_PEER_START", { peerIp: ip });

        // Write parsed data to SQLite
        const dbAPI = require('./sql-database');
        const writeSuccess = await executeDatabaseMutation('writeFull', [parsed], () => dbAPI.writeFull(parsed));
        if (!writeSuccess) throw new Error("writeFull to SQLite returned false");

        console.log("[HTTP Sync] Database pulled from peer and saved to SQLite:", ip);
        writeAuditLog("SYNC_FROM_PEER_SUCCESS", {
          peerIp: ip,
          orders: parsed.orders ? parsed.orders.length : 0,
          products: parsed.products ? parsed.products.length : 0
        });
        probePeerWaReady(ip, (capable) => {
          if (capable) notifyLanSyncHubCandidate(ip);
        });
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) win.webContents.send("db-file-updated");
        });
        if (cb) cb(null);
      } catch (e) {
        console.error('[HTTP Sync] ❌ Failed to apply database from', ip, ':', e.message);
        if (cb) cb(e);
      }
    });
  }).on('error', (e) => {
    console.error('[HTTP Sync] ❌ Pull error from', ip, ':', e.message);
    if (cb) cb(e);
  });
}

function waRelayClientIp(req) {
  const a = req.socket && req.socket.remoteAddress;
  return a ? String(a).replace(/^::ffff:/, '') : '';
}

function allowWaRelaySource(ip) {
  if (!ip || ip === '127.0.0.1' || ip === '::1') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function readHttpJsonBody(req, res, maxBytes, done) {
  let body = '';
  let tooBig = false;
  req.on('data', (chunk) => {
    if (tooBig) return;
    body += chunk;
    if (Buffer.byteLength(body, 'utf8') > maxBytes) {
      tooBig = true;
      res.writeHead(413);
      res.end(JSON.stringify({ ok: false, error: 'payload_too_large' }));
      req.destroy();
    }
  });
  req.on('end', () => {
    if (tooBig) return;
    try {
      done(null, body ? JSON.parse(body) : {});
    } catch (e) {
      res.writeHead(400);
      res.end(JSON.stringify({ ok: false, error: 'invalid_json' }));
    }
  });
}

// === HTTP Server: serve pos_database.json to peers + تمرير واتساب من أجهزة الشبكة ===
function setupHTTPServer() {
  const fs = require('fs');
  const dbPath = path.join(app.getPath('userData'), 'pos_database.json');
  const lanJoinFailures = new Map();
  const lanJoinChallenges = new Map();

  httpServer = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (!licenseManager.isLicenseActive()) {
      res.writeHead(403);
      res.end(JSON.stringify({ ok: false, error: 'license_inactive' }));
      return;
    }

    if (req.method === 'POST' && req.url === '/device-join/ping') {
      const sourceIp = waRelayClientIp(req);
      if (!allowWaRelaySource(sourceIp)) {
        res.writeHead(403); res.end(JSON.stringify({ ok: false, error: 'private_network_only' })); return;
      }
      readHttpJsonBody(req, res, 8 * 1024, (err, data) => {
        if (err) return;
        const deviceId = String((data && data.deviceId) || '').trim().slice(0, 200);
        const hostname = String((data && data.hostname) || '').trim().slice(0, 120);
        if (!deviceId || !licenseManager.isThisDeviceHub() || !licenseManager.isLicenseActive()) {
          res.writeHead(403); res.end(JSON.stringify({ ok: false, accepted: false, error: 'not_joinable_hub' })); return;
        }
        const decision = licenseManager.admitLanClient(deviceId, sourceIp, hostname);
        if (!decision) {
          res.writeHead(403); res.end(JSON.stringify({ ok: false, accepted: false, error: 'not_joinable_hub' })); return;
        }
        res.writeHead(200, { 'cache-control': 'no-store' });
        res.end(JSON.stringify({ ok: true, ...decision }));
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/device-join/challenge') {
      const sourceIp = waRelayClientIp(req);
      if (!allowWaRelaySource(sourceIp)) { res.writeHead(403); res.end(JSON.stringify({ error: 'private_network_only' })); return; }
      readHttpJsonBody(req, res, 8 * 1024, (err, data) => {
        if (err) return;
        const deviceId = String(data && data.deviceId || '').slice(0, 200);
        const username = String(data && data.username || '').trim();
        if (!deviceId || !username || !licenseManager.isThisDeviceHub() || !licenseManager.isLicenseActive() || !licenseManager.isLanClientAdmitted(deviceId, sourceIp)) {
          res.writeHead(403); res.end(JSON.stringify({ error: 'device_not_admitted' })); return;
        }
        const auth = dbAPI.getEmployeeJoinChallenge(username);
        if (!auth) { res.writeHead(401); res.end(JSON.stringify({ error: 'employee_credentials_invalid' })); return; }
        const nonce = crypto.randomBytes(32).toString('hex');
        lanJoinChallenges.set(`${sourceIp}|${deviceId}|${username}`, { nonce, expiresAt: Date.now() + 60 * 1000 });
        res.writeHead(200, { 'cache-control': 'no-store' });
        res.end(JSON.stringify({ nonce, salt: auth.salt }));
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/device-join') {
      const sourceIp = waRelayClientIp(req);
      if (!allowWaRelaySource(sourceIp)) {
        res.writeHead(403); res.end(JSON.stringify({ error: 'private_network_only' })); return;
      }
      readHttpJsonBody(req, res, 8 * 1024, async (err, data) => {
        if (err) return;
        const deviceId = String(data && data.deviceId || '').slice(0, 200);
        const username = String(data && data.username || '').trim();
        const proof = String(data && data.proof || '');
        if (!deviceId || !username || !/^[0-9a-f]{64}$/i.test(proof)) {
          res.writeHead(400); res.end(JSON.stringify({ error: 'invalid_join_request' })); return;
        }
        if (!licenseManager.isThisDeviceHub() || !licenseManager.isLicenseActive() || !licenseManager.isLanClientAdmitted(deviceId, sourceIp)) {
          res.writeHead(403); res.end(JSON.stringify({ error: 'device_not_admitted' })); return;
        }
        const attempt = lanJoinFailures.get(sourceIp) || { count: 0, resetAt: Date.now() + 15 * 60 * 1000 };
        if (Date.now() > attempt.resetAt) { attempt.count = 0; attempt.resetAt = Date.now() + 15 * 60 * 1000; }
        if (attempt.count >= 5) { res.writeHead(429); res.end(JSON.stringify({ error: 'too_many_attempts' })); return; }
        const challengeKey = `${sourceIp}|${deviceId}|${username}`;
        const challenge = lanJoinChallenges.get(challengeKey);
        lanJoinChallenges.delete(challengeKey);
        if (!challenge || Date.now() > challenge.expiresAt) {
          res.writeHead(401); res.end(JSON.stringify({ error: 'join_challenge_expired' })); return;
        }
        const auth = dbAPI.verifyEmployeeJoinProof(username, challenge.nonce, deviceId, proof);
        if (!auth || !auth.success) {
          attempt.count += 1;
          lanJoinFailures.set(sourceIp, attempt);
          res.writeHead(401); res.end(JSON.stringify({ error: 'employee_credentials_invalid' })); return;
        }
        lanJoinFailures.delete(sourceIp);
        try {
          const grant = licenseManager.getLanJoinGrant();
          const storedSettings = typeof dbAPI.getAllLanSharedSettings === 'function' ? dbAPI.getAllLanSharedSettings() : {};
          const winSettings = await collectLocalStorageSnapshot(BrowserWindow);
          const localSettings = sanitizeCloudLocalSettings({ ...winSettings, ...storedSettings });
          const database = dbAPI.readFull();
          if (!grant || !Array.isArray(database.employees)) throw new Error('restaurant_data_unavailable');
          const lanSharedKey = getOrCreateHubLanKey();
          let cloudPairingCode = '';
          if (licenseManager.isCloudServiceEnabled()) {
            try {
              const withTimeout = (p, ms) => Promise.race([
                p,
                new Promise((_, reject) => setTimeout(() => reject(new Error('cloud_pair_timeout')), ms)),
              ]);
              await withTimeout((async () => {
                if (!getCloudClient().load().accessToken) {
                  await ensureCloudHubEnrollment();
                }
                if (getCloudClient().load().accessToken) {
                  const pairing = await getCloudClient().createDevicePairingCode('LAN Auto-Pair', {
                    targetDeviceId: deviceId,
                    autoEnroll: true,
                  });
                  if (pairing && pairing.code) cloudPairingCode = String(pairing.code);
                }
              })(), 6000);
            } catch (pairErr) {
              console.warn('[LAN Join] Cloud auto-pair skipped (offline or deferred):', pairErr.message);
            }
          }
          const payload = Buffer.from(JSON.stringify({
            database,
            localSettings,
            licenseGrant: grant,
            lanSharedKey,
            lanOpVector: typeof dbAPI.getLanOpVector === 'function' ? dbAPI.getLanOpVector() : {},
            ...(cloudPairingCode ? { cloudPairingCode } : {}),
          }), 'utf8');
          if (payload.length > 150 * 1024 * 1024) throw new Error('join_snapshot_too_large');
          const salt = crypto.randomBytes(16);
          const iv = crypto.randomBytes(12);
          const key = Buffer.from(crypto.hkdfSync('sha256', auth.authKey, salt, Buffer.from('mister-casher-lan-join-v1'), 32));
          const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
          const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
          const envelope = JSON.stringify({ encrypted: ciphertext.toString('base64'), salt: salt.toString('hex'), iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex') });
          res.writeHead(200, { 'cache-control': 'no-store', 'content-length': Buffer.byteLength(envelope, 'utf8') });
          res.end(envelope);
          writeAuditLog('LAN_EMPLOYEE_DEVICE_JOINED', { peerIp: sourceIp, deviceId, employeeId: auth.employee.id, cloudAutoPaired: Boolean(cloudPairingCode) });
        } catch (e) {
          console.error('[LAN Join] snapshot failed:', e.message);
          if (!res.headersSent) { res.writeHead(500); res.end(JSON.stringify({ error: e.message || 'join_failed' })); }
        }
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/lan/request-cloud-pairing') {
      const sourceIp = waRelayClientIp(req);
      if (!allowWaRelaySource(sourceIp)) {
        res.writeHead(403); res.end(JSON.stringify({ ok: false, error: 'private_network_only' })); return;
      }
      const lanAuth = verifyLanAuthHeaders(req, '/lan/request-cloud-pairing');
      if (!lanAuth.ok) {
        res.writeHead(401); res.end(JSON.stringify({ ok: false, error: lanAuth.error || 'lan_auth_required' })); return;
      }
      if (!licenseManager.isThisDeviceHub() || !licenseManager.isLicenseActive()) {
        res.writeHead(403); res.end(JSON.stringify({ ok: false, error: 'hub_not_active' })); return;
      }
      if (!licenseManager.isCloudServiceEnabled()) {
        res.writeHead(403); res.end(JSON.stringify({ ok: false, error: 'cloud_not_licensed' })); return;
      }
      (async () => {
        try {
          if (!getCloudClient().load().accessToken) {
            cloudHubEnrollRetryAt = 0;
            await ensureCloudHubEnrollment();
          }
          if (!getCloudClient().load().accessToken) {
            res.writeHead(503); res.end(JSON.stringify({ ok: false, error: 'hub_cloud_not_ready' })); return;
          }
          const pairing = await getCloudClient().createDevicePairingCode('LAN Auto-Upgrade', {
            targetDeviceId: lanAuth.deviceId,
            autoEnroll: true,
          });
          res.writeHead(200, { 'cache-control': 'no-store' });
          res.end(JSON.stringify({
            ok: true,
            code: pairing.code,
            expiresAt: pairing.expiresAt,
            hubDeviceId: licenseManager.getDeviceId(),
          }));
        } catch (e) {
          const code = Number(e && e.statusCode) || 500;
          res.writeHead(code >= 400 && code < 600 ? code : 500);
          res.end(JSON.stringify({ ok: false, error: (e && e.message) || 'auto_pairing_failed' }));
        }
      })();
      return;
    }

    if (lanMeshCoordinator && lanMeshCoordinator.handleHttpRequest(req, res)) {
      return;
    }

    if (req.method === 'POST' && req.url === '/wa-relay') {
      const ip = waRelayClientIp(req);
      if (!allowWaRelaySource(ip)) {
        res.writeHead(403);
        res.end(JSON.stringify({ ok: false, error: 'forbidden_source' }));
        return;
      }
      const localLanKey = licenseManager.isThisDeviceHub() ? getOrCreateHubLanKey() : loadLanLink().lanKey;
      if (localLanKey && /^[0-9a-f]{64}$/i.test(localLanKey)) {
        const lanAuth = verifyLanAuthHeaders(req, '/wa-relay');
        if (!lanAuth.ok) {
          res.writeHead(401);
          res.end(JSON.stringify({ ok: false, error: lanAuth.error || 'lan_auth_required' }));
          return;
        }
      }
      readHttpJsonBody(req, res, 35 * 1024 * 1024, async (err, data) => {
        if (err) return;
        if (!data || typeof data !== 'object' || !data.number) {
          res.writeHead(400);
          res.end(JSON.stringify({ ok: false, error: 'invalid_body' }));
          return;
        }
        if (!isLocalWaAvailable()) {
          res.writeHead(503);
          res.end(JSON.stringify({ ok: false, error: 'wa_not_linked_on_this_device' }));
          return;
        }
        const { waHubIp: _drop, ...payload } = data;
        const result = await enqueueRelayedWhatsAppMessage(payload);
        res.writeHead(result && result.ok ? 200 : 503);
        res.end(JSON.stringify(result || { ok: false, error: 'wa_relay_failed' }));
      });
      return;
    }

    if (req.method === 'GET' && req.url === '/database') {
      const rawIp = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
      const octets = rawIp.split('.').map(Number);
      const privateIPv4 = octets.length === 4 && octets.every(n => Number.isInteger(n) && n >= 0 && n <= 255) &&
        (octets[0] === 10 || octets[0] === 127 || (octets[0] === 192 && octets[1] === 168) ||
         (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
         (octets[0] === 169 && octets[1] === 254));
      const loopbackIPv6 = rawIp === '::1';
      if (!privateIPv4 && !loopbackIPv6) {
        res.writeHead(403);
        res.end(JSON.stringify({ ok: false, error: 'private_network_only' }));
        return;
      }
      const lanAuth = verifyLanAuthHeaders(req, '/database');
      if (!lanAuth.ok) {
        res.writeHead(401);
        res.end(JSON.stringify({ ok: false, error: lanAuth.error || 'lan_auth_required' }));
        return;
      }
      try {
        const dbAPI = require('./sql-database');
        const dbData = stripEmployeeCredentials(dbAPI.readFull());
        res.writeHead(200);
        res.end(JSON.stringify(dbData));
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ error: e.message }));
      }
    } else {
      const ownHubId = licenseManager.cache.hubDeviceId || (licenseManager.isThisDeviceHub() ? licenseManager.getDeviceId() : '');
      res.writeHead(200);
      res.end(
        JSON.stringify({
          ok: true,
          app: 'mister-smart',
          instanceId: myInstanceId,
          ip: getLocalIP(),
          hostname: os.hostname() || 'POS',
          isHub: Boolean(licenseManager.isThisDeviceHub()),
          lanGroup: computeLanGroupTag(ownHubId),
          waReady: isLocalWaAvailable(),
          waLive: isLocalWaLive(),
        })
      );
    }
  });

  httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
    console.log(`[HTTP Sync] 🌐 Server ready: http://${getLocalIP()}:${HTTP_PORT}`);
  });
  httpServer.on('error', e => console.error('[HTTP Sync] Server error:', e.message));
  licenseManager.setHttpServer(httpServer);
}

const joinedMulticastInterfaces = new Set();
let joinRadarScanInFlight = null;
let joinRadarLastAt = 0;
let joinRadarGeneration = 0;
let joinRadarPendingForce = null;

function joinMulticastOnAllInterfaces(udpSocket) {
  if (!udpSocket) return;
  try { udpSocket.setMulticastTTL(2); } catch (_) {}
  try { udpSocket.setMulticastLoopback(false); } catch (_) {}
  const activeAddrs = new Set(getLocalIpv4Interfaces().map((i) => i.address));
  for (const prevAddr of [...joinedMulticastInterfaces]) {
    if (!activeAddrs.has(prevAddr)) {
      try { udpSocket.dropMembership(LAN_MULTICAST_ADDR, prevAddr); } catch (_) {}
      joinedMulticastInterfaces.delete(prevAddr);
    }
  }
  for (const addr of activeAddrs) {
    if (joinedMulticastInterfaces.has(addr)) continue;
    try {
      udpSocket.addMembership(LAN_MULTICAST_ADDR, addr);
      joinedMulticastInterfaces.add(addr);
    } catch (_) {}
  }
}

function sendUdpMultiTarget(payloadOrBuffer, extraUnicastIps = [], targetPort = PORT) {
  if (!server) return;
  let buf;
  try {
    buf = Buffer.isBuffer(payloadOrBuffer)
      ? payloadOrBuffer
      : Buffer.from(JSON.stringify(payloadOrBuffer), 'utf8');
  } catch (_) {
    return;
  }
  const targets = new Set([BROADCAST_ADDR, LAN_MULTICAST_ADDR]);
  try {
    for (const iface of getLocalIpv4Interfaces()) {
      if (iface && iface.broadcast) targets.add(iface.broadcast);
    }
  } catch (_) {}
  if (Array.isArray(extraUnicastIps)) {
    for (const ip of extraUnicastIps) {
      const clean = normalizeLanIp(ip);
      if (clean && isPrivateIpv4(clean)) targets.add(clean);
    }
  }
  if (lastDiscoveredHubIp && isPrivateIpv4(lastDiscoveredHubIp)) {
    targets.add(lastDiscoveredHubIp);
  }
  for (const addr of targets) {
    try {
      server.send(buf, 0, buf.length, targetPort, addr, () => {});
    } catch (_) {}
  }
}

async function pingJoinableHubIp(rawIp, clientDeviceId, clientHostname = '', opts = {}) {
  const ip = normalizeLanIp(rawIp);
  const cid = String(clientDeviceId || licenseManager.getDeviceId() || '').trim();
  if (!ip || !isPrivateIpv4(ip)) return { ok: false, reason: 'invalid_private_ip' };
  if (!cid) return { ok: false, reason: 'missing_device_id' };
  const ownIps = new Set(getLocalIpv4Interfaces().map((i) => i.address));
  if (ownIps.has(ip)) return { ok: false, reason: 'self' };

  const probe = await probeHostHttp(ip, HTTP_PORT, Number(opts.probeTimeoutMs) || 1500);
  if (!probe || !probe.ok || !probe.data) {
    return { ok: false, reason: (probe && probe.error) || 'unreachable' };
  }
  const info = probe.data;
  if (info.instanceId && String(info.instanceId) === String(myInstanceId)) {
    return { ok: false, reason: 'self' };
  }
  if (info.app && info.app !== 'mister-smart') {
    return { ok: false, reason: 'not_mister_smart' };
  }
  if (info.isHub === false) {
    return { ok: false, reason: 'not_hub', hostname: info.hostname || ip };
  }

  const body = Buffer.from(JSON.stringify({
    deviceId: cid,
    hostname: String(clientHostname || os.hostname() || 'POS').slice(0, 120),
  }));
  const pingTimeout = Number(opts.pingTimeoutMs) || 3500;
  const decision = await new Promise((resolve) => {
    let settled = false;
    let req = null;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      resolve(val);
    };
    const hardTimer = setTimeout(() => {
      try { if (req) req.destroy(); } catch (_) {}
      finish(null);
    }, pingTimeout);
    if (hardTimer.unref) hardTimer.unref();
    try {
      req = http.request({
        hostname: ip,
        port: HTTP_PORT,
        path: '/device-join/ping',
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': body.length },
        timeout: pingTimeout,
        agent: false,
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            finish({ statusCode: res.statusCode, ...parsed });
          } catch (_) {
            finish({ statusCode: res.statusCode });
          }
        });
      });
      req.on('timeout', () => { req.destroy(); finish(null); });
      req.on('error', () => finish(null));
      req.end(body);
    } catch (_) {
      finish(null);
    }
  });

  if (!decision) return { ok: false, reason: 'unreachable' };
  const silent = Boolean(opts && opts.silent);
  if (decision.rejected) {
    if (!silent) {
      BrowserWindow.getAllWindows().forEach((win) => {
        if (!win.isDestroyed()) {
          win.webContents.send('license-peer-rejected', {
            hubDeviceId: decision.hubDeviceId,
            clientDeviceId: cid,
            allowedClients: decision.allowedClients,
            reason: decision.reason,
          });
        }
      });
    }
    return {
      ok: false,
      rejected: true,
      reason: decision.reason || 'max_clients',
      allowedClients: Number(decision.allowedClients) || 0,
    };
  }
  if (decision.accepted === true && decision.hubDeviceId) {
    const expectedHubId = licenseManager.cache.hubDeviceId || '';
    if (expectedHubId && String(decision.hubDeviceId) === expectedHubId) {
      rememberDiscoveredHubIp(ip);
    }
    const peerObj = {
      ip,
      hostname: decision.hostname || info.hostname || ip,
      restaurantName: String(decision.restaurantName || '').trim(),
      hasData: true,
      hubDeviceId: String(decision.hubDeviceId),
      accepted: true,
      allowedClients: Number(decision.allowedClients) || 0,
    };
    if (!silent) {
      BrowserWindow.getAllWindows().forEach((win) => {
        if (!win.isDestroyed()) {
          win.webContents.send('peer-discovered', peerObj);
        }
      });
    }
    return { ok: true, peer: peerObj };
  }
  return { ok: false, reason: decision.error || 'not_joinable_hub' };
}

async function scanLanForJoinableHubs(clientDeviceId, clientHostname = '', opts = {}) {
  const cid = String(clientDeviceId || licenseManager.getDeviceId() || '').trim();
  if (!cid) return { found: 0 };
  if (joinRadarScanInFlight) {
    if (opts && opts.force) {
      joinRadarGeneration++;
      joinRadarPendingForce = { cid, clientHostname };
    }
    return joinRadarScanInFlight;
  }
  if (!opts.force && Date.now() - joinRadarLastAt < 3500) return { found: 0, skipped: true };
  joinRadarLastAt = Date.now();
  const gen = joinRadarGeneration;
  joinRadarScanInFlight = (async () => {
    let foundHubs = 0;
    const scanStartedAt = Date.now();
    try {
      const ifaces = getLocalIpv4Interfaces();
      const ownIps = new Set(ifaces.map((i) => i.address));
      const arpIps = await readArpNeighbors(ifaces).catch(() => []);
      const lan = loadLanLink();
      const candidates = buildRadarCandidates({
        ifaces,
        ownIps,
        rememberedIps: [lastDiscoveredHubIp, lan.hubIp].filter(Boolean),
        manualIps: lan.manualPeerIps || [],
        arpIps,
        maxCandidates: 260,
      });
      await runBoundedPool(
        candidates,
        16,
        async (ip) => {
          if (gen !== joinRadarGeneration) return;
          const res = await pingJoinableHubIp(ip, cid, clientHostname, {
            probeTimeoutMs: 1400,
            pingTimeoutMs: 3000,
          });
          if (res && res.ok) foundHubs++;
        },
        () => gen !== joinRadarGeneration || (foundHubs > 0 && (Date.now() - scanStartedAt > 1800)) || (Date.now() - scanStartedAt > 14000)
      );
      return { found: foundHubs };
    } catch (_) {
      return { found: foundHubs };
    } finally {
      joinRadarScanInFlight = null;
      if (joinRadarPendingForce) {
        const next = joinRadarPendingForce;
        joinRadarPendingForce = null;
        setImmediate(() => {
          scanLanForJoinableHubs(next.cid, next.clientHostname, { force: true }).catch(() => {});
        });
      }
    }
  })();
  return joinRadarScanInFlight;
}

function setupNetworkSync() {
  server = dgram.createSocket({ type: 'udp4', reuseAddr: true });

  server.on('error', (err) => {
    console.error(`UDP error:\n${err.stack}`);
    try { server.close(); } catch (e) { }
  });

  server.on('message', (msg, rinfo) => {
    try {
      const rawIp = String(rinfo.address || '').replace(/^::ffff:/, '');
      const octets = rawIp.split('.').map(Number);
      const privateSource = octets.length === 4 && octets.every(n => Number.isInteger(n) && n >= 0 && n <= 255) &&
        (octets[0] === 10 || octets[0] === 127 || (octets[0] === 192 && octets[1] === 168) ||
         (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 169 && octets[1] === 254));
      if (!privateSource || msg.length > 60000) return;
      const data = JSON.parse(msg.toString());
      if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
      if (data.type !== LICENSE_KICK_UDP_TYPE && (typeof data.instanceId !== 'string' || data.instanceId.length > 128)) return;
      if (data.instanceId === myInstanceId) return; // ignore self

      if (lanMeshCoordinator && lanMeshCoordinator.handleUdpMessage(data, rinfo)) return;

      if (data.type === 'sync_request') {
        BrowserWindow.getAllWindows().forEach(win => {
          win.webContents.send('need-to-send-full-data', { requestId: data.requestId });
        });
        setTimeout(() => {
          try {
            const dbNotif = Buffer.from(JSON.stringify({ type: 'db_changed', instanceId: myInstanceId }));
            server.send(dbNotif, 0, dbNotif.length, PORT, BROADCAST_ADDR);
          } catch (e) { }
        }, 800);

      } else if (data.type === 'peer_ping') {
        const licHandled = licenseManager.handlePeerPingLicense(data, rinfo, myInstanceId, server);
        if (!licHandled) {
          BrowserWindow.getAllWindows().forEach(win => {
            win.webContents.send('check-should-announce', {
              requesterIP: rinfo.address,
              myIP: getLocalIP(),
              myHostname: os.hostname(),
              clientDeviceId: data.deviceId || '',
            });
          });
        }

      } else if (data.type === 'peer_rejected') {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) {
            win.webContents.send('license-peer-rejected', {
              hubDeviceId: data.hubDeviceId,
              clientDeviceId: data.clientDeviceId,
              allowedClients: data.allowedClients,
              reason: data.reason,
            });
          }
        });

      } else if (data.type === LICENSE_KICK_UDP_TYPE) {
        const ownDeviceId = licenseManager.getDeviceId();
        if (data.senderDeviceId && data.senderDeviceId === ownDeviceId) return;
        if (licenseManager.isThisDeviceHub()) return;
        const expectedHubId = licenseManager.cache.hubDeviceId || '';
        if (expectedHubId && data.hubDeviceId === expectedHubId) {
          rememberDiscoveredHubIp(rinfo.address);
          if (data.restored) {
            licenseManager.restoreFromHubLan(data.reason || 'active', data.plan, data.endsAt, {
              services: data.services,
              offlineForever: data.offlineForever,
              licenseType: data.licenseType,
              allowedClients: data.allowedClients,
              hubIp: normalizeLanIp(rinfo.address),
            });
          } else {
            licenseManager.executeKillSwitch(data.reason || 'blocked', { fromUdp: true });
          }
        } else {
          console.warn('[License] Ignored unauthenticated LAN kick packet');
        }

      } else if (data.type === 'peer_pong') {
        const expectedHubId = licenseManager.cache.hubDeviceId || '';
        if (data.accepted === true && expectedHubId && String(data.hubDeviceId || '') === expectedHubId) {
          rememberDiscoveredHubIp(rinfo.address);
        }
        // A peer announced it has data — tell renderer (sync wizard)
        BrowserWindow.getAllWindows().forEach(win => {
          if (!win.isDestroyed()) {
            win.webContents.send('peer-discovered', {
              ip: rinfo.address,
              hostname: data.hostname || rinfo.address,
              restaurantName: String(data.restaurantName || '').trim(),
              hasData: data.hasData,
              hubDeviceId: data.accepted === true ? String(data.hubDeviceId || '') : '',
              accepted: data.accepted === true,
              allowedClients: Number(data.allowedClients) || 0,
            });
          }
        });

      } else if (data.type === 'db_sync_request') {
        const delay = Math.floor(Math.random() * 600);
        setTimeout(() => {
          try {
            const dbNotif = Buffer.from(JSON.stringify({ type: 'db_changed', instanceId: myInstanceId }));
            server.send(dbNotif, 0, dbNotif.length, PORT, BROADCAST_ADDR);
          } catch (e) { }
        }, delay);

      } else if (data.type === 'sync_response_part') {
        handleSyncResponsePart(data, rinfo.address);
      } else if (data.type === 'peer_presence') {
        licenseManager.touchLanClient(data.deviceId, rinfo.address);
        const expectedHubId = licenseManager.cache.hubDeviceId || '';
        if (!licenseManager.isThisDeviceHub() && expectedHubId && String(data.deviceId || '') === expectedHubId) {
          rememberDiscoveredHubIp(rinfo.address);
        }
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) {
            win.webContents.send('lan-peer-seen', {
              instanceId: data.instanceId,
              hostname: data.hostname || '',
            });
          }
        });
      } else if (data.type === 'sync_response') {
        const sourceIp = normalizeLanIp(rinfo.address);
        const sendFull = (waHubCapable) => {
          BrowserWindow.getAllWindows().forEach((win) => {
            if (!win.isDestroyed()) {
              win.webContents.send('apply-full-sync', {
                ...data,
                _lanSourceIp: sourceIp,
                _waHubCapable: !!waHubCapable,
              });
            }
          });
        };
        if (!sourceIp) sendFull(false);
        else probePeerWaReady(sourceIp, sendFull);
      } else if (data.type === 'db_changed') {
        // Only auto-fetch if we don't have local data
        try {
          const dbAPI = require('./sql-database');
          const localOrders = dbAPI.getOrders(1);
          const localProducts = dbAPI.getProducts();
          const hasLocalData = (localOrders?.length || 0) > 0 || (localProducts?.length || 0) > 0;
          
          if (!hasLocalData) {
            writeAuditLog('DB_CHANGED_FETCH_PEER', { peerIp: rinfo.address, reason: 'no_local_data' });
            fetchDatabaseFromPeer(rinfo.address);
          } else {
            console.log('[Sync] Ignoring db_changed - local data exists');
            writeAuditLog('DB_CHANGED_IGNORED', { peerIp: rinfo.address, reason: 'has_local_data' });
          }
        } catch (e) {
          writeAuditLog('DB_CHANGED_FETCH_PEER', { peerIp: rinfo.address, reason: 'check_error', error: e.message });
          fetchDatabaseFromPeer(rinfo.address);
        }
      } else if (data.type === 'lan_factory_reset_ls' && data.hubIp && typeof data.hubIp === 'string') {
        // 🔒 FACTORY RESET PROTECTION: Require explicit confirmation
        console.warn('[Factory reset LAN] Received factory reset request from:', data.hubIp);
        writeAuditLog('FACTORY_RESET_REQUEST_RECEIVED', {
          hubIp: data.hubIp,
          requesterInstanceId: data.instanceId
        });

        // Show confirmation dialog to user
        const { dialog } = require('electron');
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) {
            dialog.showMessageBox(win, {
              type: 'warning',
              title: '⚠️ طلب تصفير من الشبكة',
              message: 'جهاز آخر يطلب تصفير قاعدة البيانات!',
              detail: `الجهاز ${data.hubIp} يريد مسح جميع بياناتك.\n\nهل توافق على هذا الإجراء؟\n\n⚠️ هذا الإجراء لا يمكن التراجع عنه!`,
              buttons: ['✅ موافق - تصفير البيانات', '❌ رفض - الاحتفاظ ببياناتي'],
              defaultId: 1,
              cancelId: 1,
              noLink: true
            }).then((result) => {
              if (result.response === 0) {
                // User confirmed - proceed with reset
                console.log('[Factory reset LAN] User confirmed factory reset');
                writeAuditLog('FACTORY_RESET_CONFIRMED', { hubIp: data.hubIp });
                fetchDatabaseFromPeer(data.hubIp.trim(), (err) => {
                  if (err) {
                    console.error('[Factory reset LAN] فشل سحب القاعدة من', data.hubIp, err.message || err);
                    writeAuditLog('FACTORY_RESET_FAILED', { hubIp: data.hubIp, error: err.message || err });
                    return;
                  }
                  writeAuditLog('FACTORY_RESET_SUCCESS', { hubIp: data.hubIp });
                  BrowserWindow.getAllWindows().forEach((win) => {
                    if (!win.isDestroyed()) win.webContents.send('lan-factory-reset-clear-localstorage');
                  });
                });
              } else {
                // User denied - log and ignore
                console.log('[Factory reset LAN] User denied factory reset - keeping local data');
                writeAuditLog('FACTORY_RESET_DENIED', { hubIp: data.hubIp });
              }
            });
          }
        });
      } else {
        const isSettingAction = Boolean(data && ['setItem', 'setItem_chunk', 'removeItem', 'clear'].includes(data.action));
        if (isSettingAction) {
          // When encrypted LAN Mesh is active, reject unauthenticated legacy plaintext UDP settings
          // (all shared settings travel exclusively via AES-256-GCM /lan/ops/sync).
          if (lanMeshCoordinator && typeof lanMeshCoordinator.hasValidLanKey === 'function' && lanMeshCoordinator.hasValidLanKey()) {
            return;
          }
          if (data.key && !Object.prototype.hasOwnProperty.call(sanitizeCloudLocalSettings({ [String(data.key)]: data.value || '' }), String(data.key))) {
            return;
          }
        }
        syncRendererSettingToCloud(data);
        BrowserWindow.getAllWindows().forEach(win => {
          if (win && !win.isDestroyed() && win !== waNativeWin) {
            win.webContents.send('network-sync-update', data);
          }
        });
      }
    } catch (e) { }
  });

  server.on('listening', () => {
    try {
      server.setBroadcast(true);
      joinMulticastOnAllInterfaces(server);
      console.log('Network Sync listening on ' + PORT + ' (Broadcast + Multicast ' + LAN_MULTICAST_ADDR + ')');
      const announceLicensePresence = () => {
        if (!server || !server.address()) return;
        sendUdpMultiTarget({
          type: 'peer_presence',
          instanceId: myInstanceId,
          deviceId: licenseManager.getDeviceId(),
          hostname: os.hostname(),
        });
      };
      announceLicensePresence();
      const licensePresenceTimer = setInterval(announceLicensePresence, 60_000);
      if (licensePresenceTimer.unref) licensePresenceTimer.unref();
    } catch (e) { }
  });

  try {
    // Try binding, but if multiple apps run on same machine, only one will bind successfully.
    // The others can still SEND broadcasts.
    server.bind(PORT);
  } catch (e) {
    console.log("Could not bind port, maybe already running");
  }

  // Handle outgoing syncs from renderers
  ipcMain.on('network-sync-send', (event, data) => {
    try {
      if (!data || typeof data !== 'object') return;
      const isSettingAction = ['setItem', 'setItem_chunk', 'removeItem', 'clear'].includes(data.action);
      if (isSettingAction) {
        if (data.key && !Object.prototype.hasOwnProperty.call(sanitizeCloudLocalSettings({ [String(data.key)]: data.value || '' }), String(data.key))) {
          return;
        }
        recordLocalSettingMutation(data);
        // When encrypted LAN Mesh is ready, do NOT leak settings in plaintext UDP!
        if (lanMeshCoordinator && typeof lanMeshCoordinator.hasValidLanKey === 'function' && lanMeshCoordinator.hasValidLanKey()) {
          return;
        }
      } else {
        syncRendererSettingToCloud(data);
      }
      if (data.type === 'peer_ping') {
        scanLanForJoinableHubs(data.deviceId, data.hostname, { force: Boolean(data.force) }).catch(() => {});
      }
      if (!server) return;
      data.instanceId = myInstanceId;
      sendUdpMultiTarget(data);
    } catch (e) {
      console.error(e);
    }
  });

  function broadcastPeerPresence() {
    try {
      if (!server) return;
      sendUdpMultiTarget({
        type: 'peer_presence',
        instanceId: myInstanceId,
        deviceId: licenseManager.getDeviceId(),
        isHub: licenseManager.isThisDeviceHub(),
        hostname: os.hostname(),
      });
    } catch (e) { }
  }

  ipcMain.on('lan-broadcast-presence', () => broadcastPeerPresence());

  if (peerPresenceInterval) clearInterval(peerPresenceInterval);
  peerPresenceInterval = setInterval(broadcastPeerPresence, 25000);
  setTimeout(broadcastPeerPresence, 2500);

  licenseManager.setNetworkRefs(
    (msg, off, len, port, addr) => {
      try {
        const slice = Buffer.isBuffer(msg) ? msg.subarray(off, off + len) : Buffer.from(String(msg || ''));
        if (addr && addr !== BROADCAST_ADDR) {
          server.send(slice, 0, slice.length, port || PORT, addr, () => {});
        } else {
          sendUdpMultiTarget(slice, [], port || PORT);
        }
      } catch (e) {
        console.error('[License] UDP relay:', e.message);
      }
    },
    PORT,
    BROADCAST_ADDR
  );
  licenseManager.startBackgroundWorker();

  // Handle direct PDF Export saving
  ipcMain.handle('export-pdf', async (event, filename) => {
    try {
      const { filePath } = await dialog.showSaveDialog({
        title: 'حفظ التقرير كـ PDF',
        defaultPath: filename || 'report.pdf',
        filters: [{ name: 'PDF', extensions: ['pdf'] }]
      });

      if (filePath) {
        // A4 standard dimensions: 210mm x 297mm (8.26" x 11.69")
        const pdfData = await event.sender.printToPDF({
          printBackground: true,
          landscape: false,  // Portrait (vertical)
          marginsType: 0, // Custom margins
          margins: {
            top: 0.04,      // 1mm
            bottom: 0.04,   // 1mm
            left: 0.08,     // 2mm
            right: 0.08     // 2mm
          },
          pageSize: 'A4'
        });
        await fs.promises.writeFile(filePath, pdfData);
        return { success: true, path: filePath };
      }
      return { success: false, cancel: true };
    } catch (e) {
      console.error('PDF export failed:', e);
      return { success: false, error: e.message };
    }
  });

  // (getEmbeddedCairoPdfFontCss معرّفة على مستوى الوحدة وتُشارك بين الطباعة وتصدير PDF)

  function sanitizePdfFilename(rawName) {
    let clean = String(rawName || 'report.pdf')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^[._]+|[._]+$/g, '')
      .slice(0, 140);
    if (!clean) clean = 'report';
    if (!clean.toLowerCase().endsWith('.pdf')) clean += '.pdf';
    return clean;
  }

  function escapePdfTemplateText(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Handle dedicated HTML-to-A4 PDF export in an isolated hidden BrowserWindow
  ipcMain.handle('export-html-pdf', async (event, payload) => {
    let pdfWin = null;
    let tmpFile = null;
    try {
      const html = payload && typeof payload.html === 'string' ? payload.html : '';
      if (!html.trim()) {
        return { success: false, error: 'محتوى التقرير فارغ ولا يمكن تصديره.' };
      }

      const safeFilename = sanitizePdfFilename(payload && payload.filename ? payload.filename : 'تقرير_اقفال_اليوم.pdf');
      const isLandscape = Boolean(payload && payload.landscape);
      const footerLeftText = escapePdfTemplateText(
        payload && payload.footerLeftText ? payload.footerLeftText : 'تقرير رسمي صادر من النظام'
      );

      const ownerWin = BrowserWindow.fromWebContents(event.sender) || undefined;
      const saveResult = await dialog.showSaveDialog(ownerWin, {
        title: 'حفظ التقرير كـ PDF',
        defaultPath: safeFilename,
        filters: [{ name: 'ملف PDF', extensions: ['pdf'] }],
      });

      if (saveResult.canceled || !saveResult.filePath) {
        return { success: false, cancel: true };
      }

      const fontCss = getEmbeddedCairoPdfFontCss();
      let finalHtml = html;
      if (fontCss) {
        const fontStyleTag = `<style id="embedded-cairo-fonts">${fontCss}</style>`;
        if (/<\/head>/i.test(finalHtml)) {
          finalHtml = finalHtml.replace(/<\/head>/i, `${fontStyleTag}\n</head>`);
        } else {
          finalHtml = `${fontStyleTag}\n${finalHtml}`;
        }
      }

      tmpFile = path.join(
        app.getPath('temp'),
        `mister-smart-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 9)}.html`
      );
      await fs.promises.writeFile(tmpFile, finalHtml, 'utf8');

      pdfWin = new BrowserWindow({
        show: false,
        width: isLandscape ? 1123 : 794,
        height: isLandscape ? 794 : 1123,
        backgroundColor: '#ffffff',
        frame: false,
        skipTaskbar: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          backgroundThrottling: false,
        },
      });

      await new Promise((resolve, reject) => {
        let done = false;
        const timer = setTimeout(() => {
          if (done) return;
          done = true;
          reject(new Error('انتهت مهلة تجهيز ملف الـ PDF.'));
        }, 25000);

        const cleanupListeners = () => {
          clearTimeout(timer);
        };

        pdfWin.webContents.once('did-finish-load', () => {
          if (done) return;
          done = true;
          cleanupListeners();
          resolve();
        });

        pdfWin.webContents.once('did-fail-load', (_e, code, desc) => {
          if (done) return;
          done = true;
          cleanupListeners();
          reject(new Error(desc || `فشل تحميل التقرير (${code})`));
        });

        pdfWin.loadFile(tmpFile).catch((loadErr) => {
          if (done) return;
          done = true;
          cleanupListeners();
          reject(loadErr);
        });
      });

      await pdfWin.webContents.executeJavaScript(`(async () => {
        try { await document.fonts.ready; } catch (_) {}
        const imgs = Array.from(document.images || []);
        await Promise.all(imgs.map((img) => {
          if (img.complete) return Promise.resolve();
          return new Promise((res) => {
            img.addEventListener('load', res, { once: true });
            img.addEventListener('error', res, { once: true });
            setTimeout(res, 2500);
          });
        }));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })();`);

      const footerTemplate = `
        <div style="-webkit-print-color-adjust:exact; print-color-adjust:exact; box-sizing:border-box; width:100%; padding:0 26px; font-family:'Segoe UI',Tahoma,Arial,sans-serif; font-size:8.5px; color:#64748b; direction:rtl;">
          <div style="width:100%; padding-top:5px; border-top:0.75px solid #cbd5e1; display:flex; justify-content:space-between; align-items:center;">
            <span>${footerLeftText}</span>
            <span style="font-weight:600; color:#475569;">صفحة <span class="pageNumber"></span> من <span class="totalPages"></span></span>
          </div>
        </div>
      `;

      const pdfData = await pdfWin.webContents.printToPDF({
        printBackground: true,
        landscape: isLandscape,
        pageSize: 'A4',
        preferCSSPageSize: false,
        margins: {
          marginType: 'custom',
          top: 0.36,
          bottom: 0.52,
          left: 0.36,
          right: 0.36,
        },
        displayHeaderFooter: true,
        headerTemplate: '<div style="font-size:1px;"></div>',
        footerTemplate,
      });

      await fs.promises.writeFile(saveResult.filePath, pdfData);
      return { success: true, path: saveResult.filePath };
    } catch (e) {
      console.error('HTML PDF export failed:', e);
      const isFileLocked = e && (e.code === 'EBUSY' || e.code === 'EACCES' || e.code === 'EPERM');
      const errMsg = isFileLocked
        ? 'الملف مفتوح حالياً في برنامج آخر أو لا توجد صلاحية للكتابة. يرجى إغلاقه أو اختيار اسم آخر.'
        : (e && e.message ? e.message : String(e));
      return { success: false, error: errMsg };
    } finally {
      try {
        if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy();
      } catch (_) {}
      pdfWin = null;
      try {
        if (tmpFile && fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch (_) {}
    }
  });

  ipcMain.handle('get-instance-id', () => myInstanceId);
  ipcMain.handle('get-local-ip', () => getLocalIP());
  ipcMain.handle('get-hostname', () => os.hostname());

  // Open folder in file explorer
  ipcMain.handle('open-folder', async (event, folderPath) => {
    try {
      await shell.openPath(folderPath);
      return { success: true };
    } catch (e) {
      console.error('Failed to open folder:', e);
      return { success: false, error: e.message };
    }
  });
  ipcMain.handle('get-printers', async (event) => {
    try {
      return await event.sender.getPrintersAsync();
    } catch (e) {
      console.error('Error getting printers:', e);
      return [];
    }
  });

  ipcMain.handle('print-to-device', async (event, data) => {
    const {
      html,
      printerName,
      paperSize,
      orientation,
      landscape,
      copies,
      silent,
      margins,
      jobLabel,
    } = data || {};
    return scheduleSilentPrint(html, printerName, {
      paperSize,
      orientation,
      landscape,
      copies,
      silent,
      margins,
      jobLabel,
    });
  });

  ipcMain.handle('print-receipt', async (event, payload) => {
    if (typeof payload === 'string') {
      return scheduleSilentPrint(payload, '', { paperSize: '80mm' });
    }
    const { html, printerName, paperSize, orientation, landscape, copies, silent } = payload || {};
    return scheduleSilentPrint(typeof html === 'string' ? html : '', printerName || '', {
      paperSize: paperSize || '80mm',
      orientation,
      landscape,
      copies,
      silent,
    });
  });

  // notify-db-changed: مُعالج على مستوى الوحدة (broadcastDBChanged) بعد setupNetworkSync
  // لا حاجة لمعالج مكرر هنا — تم الحذف لمنع البث المزدوج

  // Renderer has collected all localStorage and wants to broadcast it to new devices
  ipcMain.on('broadcast-full-sync', (event, data) => {
    try {
      if (!server) return;
      syncCloudLocalSettingsSnapshot(data && data.payload);
      const envelope = {
        type: 'sync_response',
        instanceId: myInstanceId,
        payload: data.payload,
      };
      const str = JSON.stringify(envelope);
      if (str.length <= FULL_SYNC_UDP_SAFE_CHARS) {
        const message = Buffer.from(str, 'utf8');
        server.send(message, 0, message.length, PORT, BROADCAST_ADDR);
        console.log('[Sync] Full data sync sent (single UDP), chars:', str.length);
        return;
      }
      const chunkId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
      const totalParts = Math.ceil(str.length / FULL_SYNC_UDP_SAFE_CHARS);
      console.log('[Sync] Full data sync chunking:', totalParts, 'UDP parts,', str.length, 'chars');
      let i = 0;
      const sendNext = () => {
        if (i >= totalParts) {
          console.log('[Sync] Full data sync chunked send complete.');
          return;
        }
        const part = str.slice(
          i * FULL_SYNC_UDP_SAFE_CHARS,
          (i + 1) * FULL_SYNC_UDP_SAFE_CHARS
        );
        const chunkMsg = JSON.stringify({
          type: 'sync_response_part',
          instanceId: myInstanceId,
          chunkId,
          partIndex: i,
          totalParts,
          part,
        });
        const buf = Buffer.from(chunkMsg, 'utf8');
        if (buf.length > 60000) {
          console.error('[Sync] One UDP chunk too large:', buf.length, '- reduce FULL_SYNC_UDP_SAFE_CHARS');
          return;
        }
        server.send(buf, 0, buf.length, PORT, BROADCAST_ADDR);
        i++;
        setImmediate(sendNext);
      };
      sendNext();
    } catch (e) {
      console.error('broadcast-full-sync error:', e);
    }
  });
}

// Helper: broadcast db_changed to all local windows and LAN devices
let _broadcastDebounceTimer = null;
function broadcastDBChanged() {
  if (_broadcastDebounceTimer) clearTimeout(_broadcastDebounceTimer);
  const debounceMs = effectiveWeakHost ? 400 : 120;
  _broadcastDebounceTimer = setTimeout(() => {
    _broadcastDebounceTimer = null;
    // 1. Notify all local windows unconditionally and reliably
    try {
      BrowserWindow.getAllWindows().forEach((win) => {
        if (win && !win.isDestroyed()) {
          try {
            win.webContents.send('db-file-updated');
          } catch (_) {}
        }
      });
    } catch (e) {
      console.warn('[broadcastDBChanged] local window dispatch error:', e.message);
    }

    // 2. Broadcast to LAN peers via UDP if available
    try {
      if (server) {
        sendUdpMultiTarget({ type: 'db_changed', instanceId: myInstanceId });
      }
    } catch (e) { }
  }, debounceMs);
}

ipcMain.on('notify-db-changed', () => {
  broadcastDBChanged();
});

ipcMain.on('get-db-path', (event) => {
  event.returnValue = path.join(app.getPath('userData'), 'pos_database.json');
});

// === Database IPC Handlers ===
const dbAPI = require('./sql-database');

function isTrustedMainWindow(event) {
  return !!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents;
}

function getCloudClient() {
  if (!cloudClient) cloudClient = new CloudClient(app, safeStorage);
  return cloudClient;
}

function getCloudSyncManager() {
  if (!cloudSyncManager) {
    cloudSyncManager = createCloudSyncManager({
      dbAPI,
      getCloudClient,
      sanitizeLocalSettings: sanitizeCloudLocalSettings,
      isHubActive: () => {
        try { return licenseManager.isThisDeviceHub() && licenseManager.isLicenseActive(); }
        catch (_) { return false; }
      },
      ensureHubEnrollment: ensureCloudHubEnrollment,
      onLicenseAuthError: triggerImmediateLicenseCheck,
      onDatabaseUpdated: broadcastDBChanged,
      onSettingsUpdated: broadcastCloudSettings,
      onStateChanged: (snapshot) => {
        try {
          const isHub = licenseManager.isThisDeviceHub();
          const cloudLicensed = licenseManager.isCloudServiceEnabled();
          BrowserWindow.getAllWindows().forEach((win) => {
            if (!win.isDestroyed()) {
              win.webContents.send('cloud-sync-state-changed', {
                ...snapshot,
                isHub,
                cloudLicensed,
                revokedByAdmin: cloudRevokedByAdmin,
              });
            }
          });
        } catch (_) {}
      },
      logFilePath: path.join(app.getPath('userData'), 'cloud_sync.log')
    });
  }
  return cloudSyncManager;
}

function getLanMeshCoordinator() {
  if (!lanMeshCoordinator) {
    lanMeshCoordinator = createLanMeshCoordinator({
      dbAPI,
      getDeviceId: () => licenseManager.getDeviceId(),
      getHubDeviceId: () => licenseManager.cache.hubDeviceId || (licenseManager.isThisDeviceHub() ? licenseManager.getDeviceId() : ''),
      isThisDeviceHub: () => licenseManager.isThisDeviceHub(),
      getHostname: () => os.hostname() || 'POS',
      getLanKey: () => (licenseManager.isThisDeviceHub() ? getOrCreateHubLanKey() : loadLanLink().lanKey),
      getHttpPort: () => HTTP_PORT,
      getInstanceId: () => myInstanceId,
      allowPrivateSource: (ip) => allowWaRelaySource(ip),
      isCloudRelayEnabled: () => {
        try {
          return licenseManager.isCloudServiceEnabled() && (Boolean(getCloudClient().load().accessToken) || (licenseManager.isThisDeviceHub() && licenseManager.isLicenseActive()));
        } catch (_) {
          return false;
        }
      },
      getWaReady: () => isLocalWaAvailable(),
      getWaLive: () => isLocalWaLive(),
      getRememberedIps: () => {
        const list = [];
        if (lastDiscoveredHubIp) list.push(lastDiscoveredHubIp);
        try {
          const link = loadLanLink();
          if (link && link.hubIp) list.push(link.hubIp);
        } catch (_) {}
        return list;
      },
      getManualPeerIps: () => {
        try {
          const link = loadLanLink();
          return Array.isArray(link && link.manualPeerIps) ? link.manualPeerIps : [];
        } catch (_) {
          return [];
        }
      },
      onNetworkChanged: () => {
        try { joinMulticastOnAllInterfaces(server); } catch (_) {}
      },
      sendUdp: (obj, unicastIps) => {
        try {
          if (!server) return;
          sendUdpMultiTarget(obj, unicastIps);
        } catch (_) {}
      },
      buildLanAuthHeaders,
      verifyLanAuthHeaders,
      onDatabaseChanged: () => broadcastDBChanged(150),
      onSettingsChanged: (settings, opts) => broadcastLanSettings(settings, opts),
      onHubIpDiscovered: (ip) => rememberDiscoveredHubIp(ip),
      onCloudRelayQueued: () => {
        setImmediate(() => { triggerBackgroundCloudFlush().catch(() => {}); });
      },
      onStateChanged: (snapshot) => {
        try {
          const enriched = enrichLanMeshSnapshot(snapshot);
          BrowserWindow.getAllWindows().forEach((win) => {
            if (!win.isDestroyed()) {
              win.webContents.send('lan-mesh-state-changed', enriched);
            }
          });
        } catch (_) {}
      },
    });
  }
  return lanMeshCoordinator;
}

async function ensureCloudLanKeySynced(force = false) {
  try {
    if (!licenseManager.isCloudServiceEnabled()) return false;
    const cloudState = getCloudClient().load();
    if (!cloudState.accessToken) return false;
    const localLan = loadLanLink();
    const now = Date.now();
    if (!force && localLan.lanKey && (now - lastLanKeyCloudSyncAt < 30 * 60 * 1000)) return true;
    if (!force && !localLan.lanKey && (now - lastLanKeyCloudSyncAt < 30_000)) return false;
    lastLanKeyCloudSyncAt = now;
    const res = await getCloudClient().fetchLanSharedKey();
    if (res && res.lanSharedKey && /^[0-9a-f]{64}$/i.test(res.lanSharedKey)) {
      if (localLan.lanKey !== res.lanSharedKey) {
        saveLanLink({
          lanKey: res.lanSharedKey,
          hubDeviceId: res.hubDeviceId || licenseManager.cache.hubDeviceId || (licenseManager.isThisDeviceHub() ? licenseManager.getDeviceId() : ''),
        });
        console.info('[LAN Mesh] Synchronized encrypted restaurant LAN key from Cloud');
        try {
          const mesh = getLanMeshCoordinator();
          mesh.recomputeLeader();
          mesh.broadcastBeacon();
          mesh.triggerRadarScan('lan_key_ready', { force: true }).catch(() => {});
          mesh.syncNow().catch(() => {});
        } catch (_) {}
      }
      return true;
    }
  } catch (e) {
    console.warn('[LAN Mesh] Cloud LAN key fetch deferred:', e && e.message);
  }
  return false;
}

async function ensureCloudHubEnrollment() {
  if (cloudHubEnrollBusy || Date.now() < cloudHubEnrollRetryAt) return false;
  try {
    if (!licenseManager.isThisDeviceHub() || !licenseManager.isLicenseActive()) return false;
    if (!licenseManager.isCloudServiceEnabled()) {
      if (cloudEventWatcher) { cloudEventWatcher.stop(); cloudEventWatcher = null; }
      return false;
    }
  } catch (_) { return false; }
  cloudHubEnrollBusy = true;
  try {
    const deviceId = licenseManager.getDeviceId();
    const wasAlreadyLinked = !!getCloudClient().load().accessToken;
    const localHubLanKey = getOrCreateHubLanKey();
    const enrolled = await getCloudClient().enrollFirebaseHub(CLOUD_API_ENDPOINT, deviceId, {
      lanSharedKey: localHubLanKey,
    });
    if (enrolled && enrolled.hubAuthSecret) {
      licenseManager.saveHubAuthSecret(enrolled.hubAuthSecret);
    }
    if (enrolled && enrolled.lanSharedKey && /^[0-9a-f]{64}$/i.test(enrolled.lanSharedKey)) {
      if (loadLanLink().lanKey !== enrolled.lanSharedKey) {
        saveLanLink({ lanKey: enrolled.lanSharedKey, hubDeviceId: deviceId, hubIp: getLocalIP() });
      }
      lastLanKeyCloudSyncAt = Date.now();
    }
    if (Number(enrolled.revision) === 0) {
      const localSettings = sanitizeCloudLocalSettings(await collectLocalStorageSnapshot(BrowserWindow));
      const snapshot = {
        database: sanitizeCloudSnapshot(dbAPI.readFull()),
        localSettings,
        lanOpVector: typeof dbAPI.getLanOpVector === 'function' ? dbAPI.getLanOpVector() : {},
      };
      await getCloudClient().push(snapshot);
      console.info('[Cloud Sync] Firebase-licensed hub enrolled and initial snapshot uploaded');
    } else if (!wasAlreadyLinked) {
      const currentDb = sanitizeCloudSnapshot(dbAPI.readFull());
      const hasLocalData = ['products', 'categories', 'orders', 'promotions', 'inventory', 'employees'].some(
        (k) => Array.isArray(currentDb[k]) && currentDb[k].length > 0
      );
      if (hasLocalData) {
        const compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify({ before: {}, after: currentDb }))).toString('base64');
        dbAPI.enqueueSyncOperation('mergeSnapshot', { compressed });
      }
      const localSettings = sanitizeCloudLocalSettings(await collectLocalStorageSnapshot(BrowserWindow));
      syncCloudLocalSettingsSnapshot(localSettings);
      console.info('[Cloud Sync] hub enrolled into existing cloud tenant; queued initial merge');
    }
    // Revalidate the Firebase entitlement periodically so revocations and seat
    // limit changes reach the API without relying on an app reinstall.
    cloudHubEnrollRetryAt = Date.now() + 5 * 60_000;
    return true;
  } catch (e) {
    const delay = e.statusCode === 403 ? 60_000 : 30_000;
    cloudHubEnrollRetryAt = Date.now() + delay;
    console.warn('[Cloud Sync] automatic hub enrollment deferred:', e.message);
    return false;
  } finally { cloudHubEnrollBusy = false; }
}

async function executeDatabaseMutation(operation, args, localWrite) {
  if (operation === 'saveOrder' && args && args[0] && typeof args[0] === 'object') {
    if (!args[0].uuid) args[0].uuid = crypto.randomUUID();
    if (!args[0].timestamp) args[0].timestamp = Date.now();
    if (!args[0].updatedAt) args[0].updatedAt = args[0].timestamp;
  } else if (operation === 'updateOrder' && args && args[0] && typeof args[0] === 'object') {
    if (!args[0].updatedAt) args[0].updatedAt = Date.now();
  }
  const state = getCloudClient().load();
  const cloudAllowed = licenseManager.isCloudServiceEnabled();
  const canQueueCloud = cloudAllowed && (Boolean(state.accessToken) || (licenseManager.isThisDeviceHub() && licenseManager.isLicenseActive()));
  const writeFullInput = operation === 'writeFull' && args[0] && typeof args[0] === 'object' ? args[0] : null;
  const writeFullOpts = operation === 'writeFull' && args[1] && typeof args[1] === 'object' ? args[1] : {};
  const writeFullSliceKeys = (writeFullInput && !writeFullOpts.replaceAll)
    ? Object.keys(writeFullInput).map((k) => (k === 'orders' ? 'orders_all' : k))
    : null;
  const readWriteFullState = () => {
    if (writeFullSliceKeys && writeFullSliceKeys.length > 0 && typeof dbAPI.readSlice === 'function') {
      return dbAPI.readSlice(writeFullSliceKeys);
    }
    return dbAPI.readFull();
  };
  let before = operation === 'writeFull'
    ? readWriteFullState()
    : (operation === 'updateOrder' ? dbAPI.getOrders(0).find((x) => String(x.orderId) === String(args[0] && args[0].orderId)) : null);
  if (operation === 'saveInventoryItem' && args[0]) {
    const input = args[0]; const inventory = dbAPI.getInventory();
    before = inventory.find((x) => (input.id && String(x.id) === String(input.id)) || (input.sku && x.sku === input.sku && (x.warehouseId || 'main') === (input.warehouseId || 'main')) || (input.name && x.name === input.name && (x.warehouseId || 'main') === (input.warehouseId || 'main'))) || null;
  }
  const isFullReset = operation === 'writeFull' && writeFullOpts && writeFullOpts.replaceAll === true;
  const queuedOperation = isFullReset ? 'resetDatabase' : (operation === 'writeFull' ? 'mergeSnapshot' : operation);
  const opId = crypto.randomUUID();
  const originDeviceId = (() => {
    try { return licenseManager.getDeviceId(); } catch (_) { return 'local'; }
  })();
  let result;
  try {
    // The business-data change, LAN op-log entry, and cloud outbox record commit or roll back together.
    // Sharing the exact same opId across LAN and Cloud guarantees zero duplicate invoices!
    result = dbAPI.runInTransaction(() => {
      const localResult = localWrite();
      if (localResult === false || (localResult && localResult.success === false)) return localResult;
      const payload = isFullReset
        ? { args: [{ compressed: zlib.deflateRawSync(Buffer.from(JSON.stringify(readWriteFullState()))).toString('base64') }] }
        : (operation === 'writeFull'
          ? { compressed: zlib.deflateRawSync(Buffer.from(JSON.stringify({ before, after: readWriteFullState() }))).toString('base64') }
          : { args, ...(before ? { before } : {}) });
      if (typeof dbAPI.recordLocalLanOperation === 'function') {
        dbAPI.recordLocalLanOperation(opId, originDeviceId, queuedOperation, payload);
      }
      if (canQueueCloud) {
        dbAPI.enqueueSyncOperation(queuedOperation, payload, opId);
      }
      return localResult;
    });
  } catch (e) {
    console.error('[Database] mutation transaction rolled back:', operation, e.message);
    throw e;
  }
  if (result !== false && !(result && result.success === false)) {
    setImmediate(() => {
      try { if (lanMeshCoordinator) lanMeshCoordinator.onLocalOperationRecorded(); } catch (_) {}
      triggerBackgroundCloudFlush().catch(() => {});
    });
  }
  return result;
}

async function triggerBackgroundCloudFlush() {
  if (cloudRelinkInProgress) return;
  const cloudAllowed = licenseManager.isCloudServiceEnabled();
  if (!cloudAllowed) return;
  const state = getCloudClient().load();
  const canQueueCloud = Boolean(state.accessToken) || (licenseManager.isThisDeviceHub() && licenseManager.isLicenseActive());
  if (!state.accessToken && canQueueCloud) {
    await ensureCloudHubEnrollment();
  }
  if (getCloudClient().load().accessToken) {
    await flushCloudOutbox();
    if (getCloudClient().load().needsPull) {
      refreshCloudDatabase().catch(() => {});
    }
  }
}

async function flushCloudOutbox() {
  return getCloudSyncManager().flushOutbox(arguments[0]);
}

let lastUnauthorizedLicenseCheckAt = 0;
let cloudRelinkInProgress = false;
function triggerImmediateLicenseCheck(reason, detail) {
  if (cloudRelinkInProgress) return;
  const detailStr = String(detail || '');
  if (/device_revoked_by_admin/i.test(detailStr) || /device_revoked_by_admin/i.test(String(reason || ''))) {
    cloudRevokedByAdmin = true;
    if (cloudEventWatcher) { cloudEventWatcher.stop(); cloudEventWatcher = null; }
    emitCurrentCloudStateToRenderers();
    return;
  }
  const now = Date.now();
  if (now - lastUnauthorizedLicenseCheckAt < 2000 && reason !== 'license_changed') return;
  lastUnauthorizedLicenseCheckAt = now;
  cloudHubEnrollRetryAt = 0;
  if (reason === 401 || reason === 403) {
    emitCurrentCloudStateToRenderers();
  }
  licenseManager.checkStatusFromCloud().then((res) => {
    if (res && res.found && ['active', 'trial', 'grace'].includes(res.status) && licenseManager.isCloudServiceEnabled()) {
      ensureCloudHubEnrollment().catch(() => {});
    } else if (res && res.found && !licenseManager.isCloudServiceEnabled()) {
      if (cloudEventWatcher) { cloudEventWatcher.stop(); cloudEventWatcher = null; }
      emitCurrentCloudStateToRenderers();
    }
  }).catch(() => {});
}

function ensureCloudEventWatcher() {
  if (cloudRelinkInProgress) return;
  const state = getCloudClient().load();
  if (!state.endpoint || !state.accessToken || !licenseManager.isCloudServiceEnabled()) {
    if (cloudEventWatcher) cloudEventWatcher.stop();
    cloudEventWatcher = null;
    return;
  }
  if (cloudEventWatcher) return;
  cloudEventWatcher = getCloudClient().watchChanges(
    () => { if (!cloudRelinkInProgress) refreshCloudDatabase(); },
    (statusCode) => {
      console.warn('[Cloud Sync] event stream notification/auth:', statusCode);
      triggerImmediateLicenseCheck(statusCode);
    }
  );
}

async function refreshCloudDatabase(opts) {
  return getCloudSyncManager().pullAndVerify(opts);
}

ipcMain.handle('cloud-enroll-device', async (event, data) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    const endpoint = String(data && data.endpoint || CLOUD_API_ENDPOINT).trim();
    const licenseKey = String(data && data.licenseKey || '').trim();
    if (!endpoint || !licenseKey) return { success: false, error: 'missing_connection_data' };
    const result = await getCloudClient().enroll(endpoint, licenseKey, licenseManager.getDeviceId());
    return { success: true, ...result };
  } catch (e) { return { success: false, error: e.message }; }
});

ipcMain.handle('cloud-create-pairing-code', async (event, data) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    if (!licenseManager.isCloudServiceEnabled()) {
      return { success: false, error: 'cloud_not_licensed' };
    }
    await ensureCloudHubEnrollment();
    await flushCloudOutbox();
    const label = String((data && data.label) || '').trim().slice(0, 100);
    const pairing = await getCloudClient().createDevicePairingCode(label);
    return { success: true, ...pairing };
  } catch (e) {
    return { success: false, error: e.message, statusCode: e.statusCode || 0 };
  }
});

function relinkRecordIdentityKey(row) {
  if (!row || typeof row !== 'object') return canonicalStable(row);
  for (const key of ['id', 'transactionId', 'txId', 'invoiceId', 'invoiceNo', 'voucherNo', 'purchaseId', 'returnId', 'expenseId', 'transferId', 'entryId', 'journalEntryId', 'closureId', 'shiftId', 'paymentId', 'receiptId', 'adjustmentId', 'code']) {
    if (row[key] != null && String(row[key]).trim()) return `${key}:${String(row[key]).trim()}`;
  }
  if (row.empId != null && row.date != null) {
    return `att:${String(row.empId).trim()}|${String(row.date).trim()}`;
  }
  if (row.qty !== undefined && (row.sku || row.name) && row.minQty !== undefined) {
    return `kstock:${String(row.sku || row.name).trim().toLowerCase()}`;
  }
  return canonicalStable(row);
}

function findMatchingServerOrder(lo, serverByUuid, serverById) {
  const lu = String(lo.uuid || '').trim();
  const lid = String(lo.orderId || '').trim();
  // 1. Exact UUID match is always authoritative (even if orderId was auto-renumbered)
  if (lu && serverByUuid.has(lu)) {
    return serverByUuid.get(lu);
  }
  // 2. Fallback to orderId ONLY when it is genuinely the same order — NEVER treat
  //    a colliding offline sale (same #INV-XXXXX, different UUID or timestamp) as a match!
  const idMatch = lid ? serverById.get(lid) : null;
  if (!idMatch) return null;
  const su = String(idMatch.uuid || '').trim();
  if (lu && su && lu !== su) return null;
  if (canonicalStable(idMatch) === canonicalStable(lo)) return idMatch;
  const sameTs = Number(idMatch.timestamp || 0) > 0 && Number(idMatch.timestamp) === Number(lo.timestamp || 0);
  const sameTotal = Math.abs((Number(idMatch.total) || 0) - (Number(lo.total) || 0)) < 0.005;
  if (!lu && !su && sameTs) return idMatch;
  if ((lu || su) && sameTs && sameTotal) return idMatch;
  return null;
}

async function relinkAndMergeCloudPairing({ code, deviceName, mergeLocalData = false }) {
  if (cloudRelinkInProgress) {
    return { success: false, error: 'عملية إعادة الربط والدمج قيد التنفيذ حالياً، يرجى الانتظار.' };
  }
  const cleanCode = String(code || '').trim();
  if (!cleanCode) return { success: false, error: 'invalid_pairing_request' };

  const deviceId = licenseManager.getDeviceId();
  const cleanDeviceName = String(deviceName || require('os').hostname() || 'POS').trim().slice(0, 100);
  const currentDbPath = path.join(app.getPath('userData'), 'pos_database.db');
  let backupPath = '';

  cloudRelinkInProgress = true;
  if (cloudEventWatcher) {
    try { cloudEventWatcher.stop(); } catch (_) {}
    cloudEventWatcher = null;
  }

  let claimed = false;
  try {
    // 1. Automatic local safety backup BEFORE touching any database state
    try {
      if (typeof dbAPI.checkpointDb === 'function') dbAPI.checkpointDb();
      if (fs.existsSync(currentDbPath)) {
        backupPath = `${currentDbPath}.before-relink.${Date.now()}.bak`;
        fs.copyFileSync(currentDbPath, backupPath);
      }
    } catch (bkErr) {
      console.warn('[Cloud Relink] Auto-backup warning:', bkErr.message);
    }

    const localDb = sanitizeCloudSnapshot(dbAPI.readFull());
    const prevHub = String((licenseManager.cache && licenseManager.cache.hubDeviceId) || '').trim();

    // 2. Claim pairing code & persist durable cloud credentials (with fsync + .bak)
    const result = await getCloudClient().claimDevicePairing(CLOUD_API_ENDPOINT, cleanCode, deviceId, cleanDeviceName);
    claimed = true;

    const targetHub = String((result.licenseGrant && result.licenseGrant.hubDeviceId) || '').trim();
    const localOrders = Array.isArray(localDb.orders) ? localDb.orders : [];
    const localClosures = Array.isArray(localDb.day_closures) ? localDb.day_closures : [];
    const localHasData = localOrders.length > 0 || localClosures.length > 0;
    const shouldMerge = Boolean(mergeLocalData) || (localHasData && Boolean(prevHub && targetHub && prevHub === targetHub));

    const mergeStats = {
      merged: shouldMerge,
      ordersUploaded: 0,
      ordersUpdated: 0,
      closuresUploaded: 0,
      financialRecordsUploaded: 0,
      backupPath,
    };

    if (shouldMerge) {
      // 3. Read server database IN MEMORY without overwriting local SQLite
      const initialRemote = await getCloudClient().fetchDatabase();
      const serverDb = (initialRemote && initialRemote.payload && typeof initialRemote.payload === 'object')
        ? initialRemote.payload
        : {};
      const serverOrders = Array.isArray(serverDb.orders) ? serverDb.orders : [];
      const serverByUuid = new Map();
      const serverById = new Map();
      for (const so of serverOrders) {
        if (!so || typeof so !== 'object') continue;
        if (so.uuid) serverByUuid.set(String(so.uuid), so);
        if (so.orderId) serverById.set(String(so.orderId), so);
        if (so.originalOrderId && !serverById.has(String(so.originalOrderId))) {
          serverById.set(String(so.originalOrderId), so);
        }
      }

      // 3A. Upload every local order missing on server in chronological order (preserves both sides!)
      const sortedLocalOrders = [...localOrders].sort(
        (a, b) => (Number(a && a.timestamp) || 0) - (Number(b && b.timestamp) || 0)
      );
      for (const lo of sortedLocalOrders) {
        if (!lo || typeof lo !== 'object') continue;
        const lu = String(lo.uuid || '').trim();
        const lid = String(lo.orderId || '').trim();
        const deterministicFallbackUuid = lu || `relink-${crypto.createHash('sha256').update(canonicalStable(lo)).digest('hex').slice(0, 32)}`;
        const match =
          findMatchingServerOrder(lo, serverByUuid, serverById) ||
          (!lu && serverByUuid.get(deterministicFallbackUuid)) ||
          null;
        if (!match) {
          const orderPayload = { ...lo, uuid: deterministicFallbackUuid };
          await getCloudClient().mutate('saveOrder', [orderPayload], crypto.randomUUID());
          serverByUuid.set(deterministicFallbackUuid, orderPayload);
          mergeStats.ordersUploaded++;
        } else if ((Number(lo.editVersion) || 0) > (Number(match.editVersion) || 0)) {
          const updatedPayload = { ...lo, orderId: match.orderId || lid };
          await getCloudClient().mutate('updateOrder', [updatedPayload], crypto.randomUUID(), match);
          mergeStats.ordersUpdated++;
        }
      }

      // 3B. Upload any local day closures missing on server
      const serverClosures = Array.isArray(serverDb.day_closures) ? serverDb.day_closures : [];
      const serverClosureIds = new Set(serverClosures.map((c) => String((c && c.id) || '')).filter(Boolean));
      const localClosureDetails = (localDb.day_closure_details && typeof localDb.day_closure_details === 'object')
        ? localDb.day_closure_details
        : {};
      for (const closure of localClosures) {
        if (!closure || !closure.id) continue;
        const cid = String(closure.id);
        if (!serverClosureIds.has(cid)) {
          const shifts = Array.isArray(localClosureDetails[cid]) ? localClosureDetails[cid] : [];
          await getCloudClient().mutate('appendDayClosure', [closure, shifts], crypto.randomUUID());
          mergeStats.closuresUploaded++;
        }
      }

      // 3C. Merge missing append-only financial / non-sale inventory records without touching Hub's products/categories
      const APPEND_TABLES = ['expenses', 'hrExpenses', 'purchases', 'returns', 'bankTransfers', 'otherIncome', 'inventoryTx', 'kitchenTx'];
      const missingTables = {};
      for (const tbl of APPEND_TABLES) {
        const localRows = Array.isArray(localDb[tbl]) ? localDb[tbl] : [];
        if (!localRows.length) continue;
        const serverRows = Array.isArray(serverDb[tbl]) ? serverDb[tbl] : [];
        const serverKeys = new Set(serverRows.map(relinkRecordIdentityKey));
        const missingRows = localRows.filter((row) => {
          if (!row || typeof row !== 'object') return false;
          // saveOrder on server already created pos_sale deductions for uploaded orders
          if (String(row.type || '') === 'pos_sale') return false;
          return !serverKeys.has(relinkRecordIdentityKey(row));
        });
        if (missingRows.length > 0) {
          missingTables[tbl] = missingRows;
          mergeStats.financialRecordsUploaded += missingRows.length;
        }
      }
      if (Object.keys(missingTables).length > 0) {
        const compressed = zlib.deflateRawSync(
          Buffer.from(JSON.stringify({ before: {}, after: missingTables }))
        ).toString('base64');
        await getCloudClient().mutate('mergeSnapshot', [{ compressed }], crypto.randomUUID());
      }
    }

    // 4. Pull unified merged database from server & apply atomically
    const finalRemote = await getCloudClient().pull();
    if (!finalRemote || !finalRemote.payload || !dbAPI.writeFull(finalRemote.payload, { replaceAll: true })) {
      throw new Error('database_import_failed');
    }
    if (finalRemote.lanOpVector && typeof dbAPI.seedLanOpVector === 'function') {
      try { dbAPI.seedLanOpVector(finalRemote.lanOpVector); } catch (_) {}
    }
    if (typeof dbAPI.clearUnsyncedOutbox === 'function') {
      dbAPI.clearUnsyncedOutbox('merged_via_relink');
    }

    licenseManager.adoptLanJoinGrant(result.licenseGrant);
    licenseManager.markSetupComplete({
      restaurantName: result.restaurantName || '',
      joinedRestaurant: true,
      hubDeviceId: result.licenseGrant.hubDeviceId,
    });
    if (result.lanSharedKey && /^[0-9a-f]{64}$/i.test(result.lanSharedKey)) {
      try {
        saveLanLink({
          lanKey: result.lanSharedKey,
          hubDeviceId: result.licenseGrant.hubDeviceId || '',
        });
        if (lanMeshCoordinator) lanMeshCoordinator.recomputeLeader();
      } catch (_) {}
    }
    cloudRevokedByAdmin = false;
    try { getCloudSyncManager().markRelinked(finalRemote.revision); } catch (_) {}

    const cleanRelinkSettings = sanitizeCloudLocalSettings(finalRemote.localSettings || {});
    if (typeof dbAPI.seedLanSharedSettings === 'function') {
      try { dbAPI.seedLanSharedSettings(cleanRelinkSettings, true); } catch (_) {}
    }
    return {
      success: true,
      restaurantName: result.restaurantName || '',
      revision: finalRemote.revision,
      localSettings: cleanRelinkSettings,
      mergeStats,
    };
  } catch (e) {
    if (claimed && ['invalid_restaurant_license', 'restaurant_trial_expired', 'restaurant_license_expired'].includes(e.message)) {
      getCloudClient().clearLink();
    }
    return { success: false, error: e.message || 'pairing_failed', statusCode: e.statusCode || 0, backupPath };
  } finally {
    cloudRelinkInProgress = false;
    if (getCloudClient().load().accessToken) {
      broadcastDBChanged();
      ensureCloudEventWatcher();
      emitCurrentCloudStateToRenderers();
      setTimeout(() => {
        getCloudSyncManager().verifyAndReconcile({ force: true, repairFailed: false }).catch(() => {});
      }, 800).unref?.();
    }
  }
}

ipcMain.handle('cloud-claim-pairing', async (event, data) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  return relinkAndMergeCloudPairing({
    code: data && data.code,
    deviceName: data && data.deviceName,
    mergeLocalData: Boolean(data && data.mergeLocalData),
  });
});

ipcMain.handle('cloud-relink-merge-pairing', async (event, data) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  return relinkAndMergeCloudPairing({
    code: data && data.code,
    deviceName: data && data.deviceName,
    mergeLocalData: true,
  });
});

ipcMain.handle('cloud-create-employee-invitation', async (event, employeeId) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    await ensureCloudHubEnrollment();
    await flushCloudOutbox();
    let invitation;
    try {
      invitation = await getCloudClient().createEmployeeInvitation(String(employeeId || ''));
    } catch (firstErr) {
      if (firstErr && (firstErr.statusCode === 404 || firstErr.message === 'employee_not_joinable')) {
        dbAPI.migrateEmployeePasswords();
        const employees = (dbAPI.readSlice(['employees']).employees || []);
        const payload = {
          compressed: zlib.deflateRawSync(Buffer.from(JSON.stringify({
            before: { employees: [] },
            after: { employees }
          }))).toString('base64')
        };
        await getCloudClient().mutate('mergeSnapshot', [payload], crypto.randomUUID());
        invitation = await getCloudClient().createEmployeeInvitation(String(employeeId || ''));
      } else {
        throw firstErr;
      }
    }
    return { success: true, ...invitation };
  } catch (e) { return { success: false, error: e.message, statusCode: e.statusCode || 0 }; }
});

ipcMain.handle('cloud-join-employee', async (event, data) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    const deviceId = licenseManager.getDeviceId();
    const result = await getCloudClient().claimEmployee(CLOUD_API_ENDPOINT, String(data && data.code || ''), deviceId,
      String(data && data.username || '').trim(), String(data && data.password || ''));
    const remote = await getCloudClient().pull();
    if (!remote.payload || !dbAPI.writeFull(remote.payload, { replaceAll: true })) throw new Error('database_import_failed');
    if (remote.lanOpVector && typeof dbAPI.seedLanOpVector === 'function') {
      try { dbAPI.seedLanOpVector(remote.lanOpVector); } catch (_) {}
    }
    licenseManager.adoptLanJoinGrant(result.licenseGrant);
    licenseManager.markSetupComplete({ restaurantName: result.restaurantName || '', joinedRestaurant: true, hubDeviceId: result.licenseGrant.hubDeviceId });
    if (result.lanSharedKey && /^[0-9a-f]{64}$/i.test(result.lanSharedKey)) {
      try {
        saveLanLink({ lanKey: result.lanSharedKey, hubDeviceId: result.licenseGrant.hubDeviceId || '' });
        if (lanMeshCoordinator) lanMeshCoordinator.recomputeLeader();
      } catch (_) {}
    }
    broadcastDBChanged();
    const cleanJoinedSettings = sanitizeCloudLocalSettings(remote.localSettings || {});
    if (typeof dbAPI.seedLanSharedSettings === 'function') {
      try { dbAPI.seedLanSharedSettings(cleanJoinedSettings, true); } catch (_) {}
    }
    return { success: true, restaurantName: result.restaurantName || '', localSettings: cleanJoinedSettings };
  } catch (e) {
    if (e.message === 'database_import_failed' || e.message === 'invalid_restaurant_license' || e.message === 'restaurant_trial_expired') getCloudClient().clearLink();
    return { success: false, error: e.message || 'join_failed', statusCode: e.statusCode || 0 };
  }
});

ipcMain.handle('lan-join-probe-ip', async (event, arg) => {
  if (!isTrustedMainWindow(event)) return { ok: false, reason: 'forbidden' };
  try {
    const rawIp = (arg && typeof arg === 'object') ? arg.ip : arg;
    const silent = Boolean(arg && typeof arg === 'object' && arg.silent);
    return await pingJoinableHubIp(
      rawIp,
      licenseManager.getDeviceId(),
      os.hostname() || 'POS',
      { probeTimeoutMs: 2500, pingTimeoutMs: 3500, silent }
    );
  } catch (e) {
    return { ok: false, reason: (e && e.message) || 'unreachable' };
  }
});

ipcMain.handle('lan-join-restaurant', async (event, data) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    const ip = String(data && data.ip || '').replace(/^::ffff:/, '').trim();
    if (!allowWaRelaySource(ip) || ip === '127.0.0.1') throw new Error('invalid_restaurant_device');
    const deviceId = licenseManager.getDeviceId();
    const username = String(data.username || '').trim();
    const password = String(data.password || '');
    const requestJson = (route, value, maxBytes) => new Promise((resolve, reject) => {
      const body = Buffer.from(JSON.stringify(value));
      const req = http.request({ hostname: ip, port: HTTP_PORT, path: route, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': body.length }, timeout: 30000 }, (res) => {
        const chunks = []; let size = 0;
        res.on('data', (chunk) => { size += chunk.length; if (size > maxBytes) req.destroy(new Error('join_snapshot_too_large')); else chunks.push(chunk); });
        res.on('end', () => {
          let payload = {}; try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) {}
          if (res.statusCode !== 200) return reject(Object.assign(new Error(payload.error || `HTTP ${res.statusCode}`), { statusCode: res.statusCode }));
          resolve(payload);
        });
      });
      req.on('timeout', () => req.destroy(new Error('انتهت مهلة الاتصال بجهاز المطعم')));
      req.on('error', reject); req.end(body);
    });
    const challenge = await requestJson('/device-join/challenge', { deviceId, username }, 16 * 1024);
    if (!challenge.nonce || !challenge.salt) throw new Error('invalid_join_challenge');
    const authKey = crypto.scryptSync(password, Buffer.from(challenge.salt, 'hex'), 64);
    const proof = crypto.createHmac('sha256', authKey).update(`${challenge.nonce}\n${deviceId}\n${username}`).digest('hex');
    const envelope = await requestJson('/device-join', { deviceId, username, proof }, 155 * 1024 * 1024);
    if (!envelope.encrypted || !envelope.salt || !envelope.iv || !envelope.tag) throw new Error('invalid_join_response');
    const decryptKey = Buffer.from(crypto.hkdfSync('sha256', authKey, Buffer.from(envelope.salt, 'hex'), Buffer.from('mister-casher-lan-join-v1'), 32));
    const decipher = crypto.createDecipheriv('aes-256-gcm', decryptKey, Buffer.from(envelope.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
    const response = JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.encrypted, 'base64')), decipher.final()]).toString('utf8'));
    if (!response.database || !response.licenseGrant) throw new Error('invalid_join_response');
    if (!dbAPI.writeFull(response.database, { replaceAll: true })) throw new Error('database_import_failed');
    if (response.lanOpVector && typeof dbAPI.seedLanOpVector === 'function') {
      try { dbAPI.seedLanOpVector(response.lanOpVector); } catch (_) {}
    }
    if (response.lanSharedKey) {
      try {
        saveLanLink({
          lanKey: response.lanSharedKey,
          hubDeviceId: response.licenseGrant.hubDeviceId || '',
          hubIp: ip,
        });
        if (lanMeshCoordinator) lanMeshCoordinator.recomputeLeader();
      } catch (_) {}
    }
    rememberDiscoveredHubIp(ip);
    licenseManager.adoptLanJoinGrant(response.licenseGrant);
    licenseManager.markSetupComplete({ restaurantName: response.licenseGrant.restaurantName || '', joinedRestaurant: true, hubDeviceId: response.licenseGrant.hubDeviceId });
    try {
      const mesh = getLanMeshCoordinator();
      mesh.recomputeLeader();
      mesh.probeAndConnectPeer(ip, HTTP_PORT, { force: true }).catch(() => {});
    } catch (_) {}
    let cloudLinked = false;
    if (response.cloudPairingCode && licenseManager.isCloudServiceEnabled()) {
      try {
        const claimed = await getCloudClient().claimDevicePairing(
          CLOUD_API_ENDPOINT,
          String(response.cloudPairingCode),
          deviceId,
          os.hostname() || 'POS'
        );
        if (claimed && claimed.restaurantId) {
          cloudLinked = true;
          cloudRevokedByAdmin = false;
          ensureCloudEventWatcher();
          setTimeout(() => {
            getCloudSyncManager().runFullSyncCycle({ manual: false }).catch(() => {});
          }, 1000).unref?.();
        }
      } catch (cloudJoinErr) {
        console.warn('[LAN Join] Cloud auto-enroll deferred until online:', cloudJoinErr.message);
      }
    }
    broadcastDBChanged();
    const cleanLanJoinSettings = sanitizeCloudLocalSettings(response.localSettings || {});
    if (typeof dbAPI.seedLanSharedSettings === 'function') {
      try { dbAPI.seedLanSharedSettings(cleanLanJoinSettings, true); } catch (_) {}
    }
    return {
      success: true,
      restaurantName: response.licenseGrant.restaurantName || '',
      cloudLinked,
      localSettings: cleanLanJoinSettings,
    };
  } catch (e) {
    return { success: false, error: e.message || 'join_failed', statusCode: e.statusCode || 0 };
  }
});

function emitCurrentCloudStateToRenderers() {
  try {
    const snap = getCloudSyncManager().getStatusSnapshot();
    const isHub = licenseManager.isThisDeviceHub();
    const cloudLicensed = licenseManager.isCloudServiceEnabled();
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send('cloud-sync-state-changed', {
          ...snap,
          isHub,
          cloudLicensed,
          revokedByAdmin: cloudRevokedByAdmin,
        });
      }
    });
  } catch (_) {}
}

async function tryAutoEnrollCloudViaHub({ manual = false } = {}) {
  if (autoEnrollInProgress || cloudRelinkInProgress) {
    return { success: false, error: 'relink_in_progress' };
  }
  if (licenseManager.isThisDeviceHub()) {
    if (!licenseManager.isCloudServiceEnabled()) return { success: false, error: 'cloud_not_licensed' };
    cloudHubEnrollRetryAt = 0;
    const ok = await ensureCloudHubEnrollment();
    if (ok) {
      ensureCloudEventWatcher();
      emitCurrentCloudStateToRenderers();
      return { success: true, reconnectedExisting: true };
    }
    return { success: false, error: 'hub_enroll_failed' };
  }
  if (!licenseManager.isCloudServiceEnabled()) {
    return { success: false, error: 'cloud_not_licensed' };
  }
  if (!manual && cloudRevokedByAdmin) {
    return { success: false, error: 'device_revoked_by_admin' };
  }
  const now = Date.now();
  if (!manual && now - lastAutoEnrollAttemptAt < 45_000) {
    return { success: false, skipped: true };
  }
  lastAutoEnrollAttemptAt = now;
  autoEnrollInProgress = true;
  try {
    // 1. If we already have a stored token, test whether the server auto-reactivated it (e.g. after renewal!)
    const currentCloud = getCloudClient().load();
    if (currentCloud.accessToken) {
      try {
        const st = await getCloudClient().status();
        if (st && st.configured) {
          cloudRevokedByAdmin = false;
          ensureCloudEventWatcher();
          await getCloudSyncManager().runFullSyncCycle({ manual: true }).catch(() => {});
          emitCurrentCloudStateToRenderers();
          return { success: true, reconnectedExisting: true, revision: st.revision };
        }
      } catch (stErr) {
        if (stErr && stErr.message === 'device_revoked_by_admin') {
          cloudRevokedByAdmin = true;
          emitCurrentCloudStateToRenderers();
          return { success: false, error: 'device_revoked_by_admin' };
        }
      }
    }

    // 2. Ask our restaurant Hub over authenticated LAN HTTP for a device-pinned 2-min pairing code
    const lan = loadLanLink();
    if (!lan.lanKey) {
      return { success: false, error: 'no_lan_key' };
    }
    let hubIp = lastDiscoveredHubIp || lan.hubIp;
    if (!hubIp && manual) {
      try {
        if (server) {
          sendUdpMultiTarget({
            type: 'peer_ping',
            instanceId: myInstanceId,
            deviceId: licenseManager.getDeviceId(),
            hostname: os.hostname(),
          });
        }
        const mesh = getLanMeshCoordinator();
        if (mesh && typeof mesh.triggerRadarScan === 'function') {
          await mesh.triggerRadarScan('cloud_relink', { force: true }).catch(() => {});
        }
        const snap = mesh ? mesh.getStatusSnapshot() : null;
        const hubPeer = snap && Array.isArray(snap.peers) ? snap.peers.find((p) => p.isHub && p.ip) : null;
        hubIp = (hubPeer && hubPeer.ip) || lastDiscoveredHubIp || loadLanLink().hubIp;
      } catch (_) {}
    }
    if (!hubIp) {
      return { success: false, error: 'hub_unreachable' };
    }

    const deviceId = licenseManager.getDeviceId();
    const headers = {
      'content-type': 'application/json',
      ...buildLanAuthHeaders(lan.lanKey, deviceId, 'POST', '/lan/request-cloud-pairing'),
    };
    const hubRes = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: hubIp,
        port: HTTP_PORT,
        path: '/lan/request-cloud-pairing',
        method: 'POST',
        headers,
        timeout: 12_000,
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) {}
          resolve({ statusCode: res.statusCode, body: parsed });
        });
      });
      req.on('timeout', () => req.destroy(new Error('hub_unreachable')));
      req.on('error', () => reject(new Error('hub_unreachable')));
      req.end('{}');
    });

    if (hubRes.statusCode === 403 && hubRes.body && hubRes.body.error === 'device_revoked_by_admin') {
      cloudRevokedByAdmin = true;
      emitCurrentCloudStateToRenderers();
      return { success: false, error: 'device_revoked_by_admin' };
    }
    if (hubRes.statusCode !== 200 || !hubRes.body || !hubRes.body.code) {
      return { success: false, error: (hubRes.body && hubRes.body.error) || 'hub_pairing_unavailable' };
    }

    // 3. Relink & zero-loss merge all local invoices/records into Cloud automatically!
    const merged = await relinkAndMergeCloudPairing({
      code: hubRes.body.code,
      deviceName: os.hostname() || 'POS',
      mergeLocalData: true,
    });
    if (merged && merged.success) {
      cloudRevokedByAdmin = false;
      emitCurrentCloudStateToRenderers();
    }
    return merged;
  } catch (e) {
    return { success: false, error: (e && e.message) || 'hub_unreachable' };
  } finally {
    autoEnrollInProgress = false;
  }
}

ipcMain.handle('cloud-auto-relink-via-hub', async (event) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  return tryAutoEnrollCloudViaHub({ manual: true });
});

ipcMain.handle('lan-mesh-status', async (event) => {
  if (!isTrustedMainWindow(event)) return { ready: false, role: 'solo', peerCount: 0, totalDevices: 1, peers: [] };
  try {
    await checkWindowsFirewallLanBlock(false).catch(() => {});
    return enrichLanMeshSnapshot(getLanMeshCoordinator().getStatusSnapshot());
  } catch (_) {
    return { ready: false, role: 'solo', peerCount: 0, totalDevices: 1, peers: [] };
  }
});

ipcMain.handle('lan-mesh-sync-now', async (event) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    const mesh = getLanMeshCoordinator();
    const res = await mesh.syncNow({ force: true, scanIfNeeded: true });
    await checkWindowsFirewallLanBlock(false).catch(() => {});
    return { success: true, result: res, status: enrichLanMeshSnapshot(mesh.getStatusSnapshot()) };
  } catch (e) {
    return { success: false, error: (e && e.message) || 'lan_sync_failed' };
  }
});

ipcMain.handle('lan-mesh-scan-now', async (event) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    const mesh = getLanMeshCoordinator();
    mesh.broadcastBeacon();
    const scanRes = await mesh.triggerRadarScan('manual', { force: true });
    const syncRes = await mesh.syncNow({ force: true }).catch(() => null);
    await checkWindowsFirewallLanBlock(true).catch(() => {});
    return { success: true, scan: scanRes, sync: syncRes, status: enrichLanMeshSnapshot(mesh.getStatusSnapshot()) };
  } catch (e) {
    return { success: false, error: (e && e.message) || 'lan_scan_failed' };
  }
});

ipcMain.handle('lan-mesh-add-manual-ip', async (event, rawIp) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    const cleanIp = normalizeLanIp(rawIp);
    if (!cleanIp || !isPrivateIpv4(cleanIp)) {
      return { success: false, error: 'invalid_private_ip' };
    }
    const mesh = getLanMeshCoordinator();
    const probeResult = await mesh.probeAndConnectPeer(cleanIp, HTTP_PORT, { force: true, timeoutMs: 2500 });
    const rejectedReasons = new Set(['self', 'wrong_restaurant', 'not_mister_smart', 'not_private', 'invalid_state']);
    if (probeResult && (probeResult.ok || !rejectedReasons.has(probeResult.reason))) {
      const lanKey = licenseManager.isThisDeviceHub() ? getOrCreateHubLanKey() : loadLanLink().lanKey;
      const existing = loadLanLink();
      const nextList = [...new Set([...(existing.manualPeerIps || []), cleanIp])].slice(0, 16);
      if (lanKey) {
        saveLanLink({ lanKey, manualPeerIps: nextList });
      }
    }
    return {
      success: Boolean(probeResult && probeResult.ok),
      probeResult,
      error: (probeResult && !probeResult.ok) ? (probeResult.reason || 'unreachable') : '',
      status: enrichLanMeshSnapshot(mesh.getStatusSnapshot()),
    };
  } catch (e) {
    return { success: false, error: (e && e.message) || 'add_manual_ip_failed' };
  }
});

ipcMain.handle('lan-mesh-remove-manual-ip', async (event, rawIp) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    const cleanIp = normalizeLanIp(rawIp);
    const existing = loadLanLink();
    if (existing.lanKey) {
      const nextList = (existing.manualPeerIps || []).filter((x) => x !== cleanIp);
      saveLanLink({ manualPeerIps: nextList });
    }
    const mesh = getLanMeshCoordinator();
    mesh.recomputeLeader();
    return { success: true, status: enrichLanMeshSnapshot(mesh.getStatusSnapshot()) };
  } catch (e) {
    return { success: false, error: (e && e.message) || 'remove_manual_ip_failed' };
  }
});

ipcMain.handle('cloud-link-status', async (event) => {
  if (!isTrustedMainWindow(event)) return { configured: false, error: 'forbidden' };
  const mgr = getCloudSyncManager();
  const snap = mgr.getStatusSnapshot();
  const isHub = licenseManager.isThisDeviceHub();
  const cloudLicensed = licenseManager.isCloudServiceEnabled();
  if (!cloudLicensed) {
    return {
      ...snap,
      configured: false,
      online: false,
      cloudLicensed: false,
      revokedByAdmin: false,
      outbox: dbAPI.getSyncOutboxSummary(),
      isHub,
    };
  }
  try {
    const live = await getCloudClient().status();
    if (live && live.configured) cloudRevokedByAdmin = false;
    return {
      ...snap,
      ...live,
      online: live.configured ? true : false,
      cloudLicensed: true,
      revokedByAdmin: cloudRevokedByAdmin,
      outbox: dbAPI.getSyncOutboxSummary(),
      isHub,
    };
  } catch (e) {
    if (e && e.message === 'device_revoked_by_admin') cloudRevokedByAdmin = true;
    return {
      ...snap,
      configured: !!getCloudClient().load().accessToken,
      online: false,
      cloudLicensed: true,
      revokedByAdmin: cloudRevokedByAdmin,
      outbox: dbAPI.getSyncOutboxSummary(),
      isHub,
      error: e.message,
    };
  }
});

ipcMain.handle('cloud-sync-now', async (event) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  if (cloudRelinkInProgress) return { success: false, error: 'relink_in_progress' };
  if (!licenseManager.isCloudServiceEnabled()) return { success: false, error: 'cloud_not_licensed' };
  const mgr = getCloudSyncManager();
  const { uploaded, downloaded, verified } = await mgr.runFullSyncCycle({ manual: true });
  try {
    const live = await getCloudClient().status();
    const outbox = dbAPI.getSyncOutboxSummary();
    cloudRevokedByAdmin = false;
    return {
      success: true,
      uploaded,
      downloaded,
      verified,
      status: { ...verified, ...live, online: true, cloudLicensed: true, revokedByAdmin: false, outbox, isHub: licenseManager.isThisDeviceHub() },
      outbox
    };
  } catch (e) {
    if (e && e.message === 'device_revoked_by_admin') cloudRevokedByAdmin = true;
    const outbox = dbAPI.getSyncOutboxSummary();
    return {
      success: false,
      uploaded,
      downloaded,
      verified,
      error: e.message,
      outbox,
      status: {
        ...verified,
        configured: !!getCloudClient().load().accessToken,
        online: false,
        cloudLicensed: true,
        revokedByAdmin: cloudRevokedByAdmin,
        isHub: licenseManager.isThisDeviceHub(),
        error: e.message,
        lastError: e.message,
        outbox,
      },
    };
  }
});

ipcMain.handle('cloud-sync-diagnostics', async (event) => {
  if (!isTrustedMainWindow(event)) return { configured: false, error: 'forbidden' };
  return {
    ...getCloudSyncManager().getDiagnostics(),
    isHub: licenseManager.isThisDeviceHub(),
    cloudLicensed: licenseManager.isCloudServiceEnabled(),
    revokedByAdmin: cloudRevokedByAdmin,
  };
});

ipcMain.handle('cloud-import-local-settings', async (event, snapshot) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  return { success: true, queued: syncCloudLocalSettingsSnapshot(snapshot) };
});

ipcMain.handle('cloud-get-conflicts', async (event) => {
  if (!isTrustedMainWindow(event)) return [];
  try { return await getCloudClient().getConflicts(); } catch (_) { return []; }
});

ipcMain.handle('cloud-resolve-conflict', async (event, conflictId, choice) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    const result = await getCloudClient().resolveConflict(String(conflictId || ''), choice);
    const latest = await getCloudClient().pull();
    if (latest.payload && dbAPI.writeFull(latest.payload, { replaceAll: true })) {
      broadcastDBChanged(); broadcastCloudSettings(latest.localSettings || {});
    }
    return result;
  } catch (e) { return { success: false, error: e.message }; }
});

ipcMain.handle('cloud-upload-snapshot', async (event) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    const localSettings = sanitizeCloudLocalSettings(await collectLocalStorageSnapshot(BrowserWindow));
    const snapshot = { database: sanitizeCloudSnapshot(dbAPI.readFull()), localSettings };
    const result = await getCloudClient().push(snapshot);
    return { success: true, revision: result.revision, updatedAt: result.updatedAt };
  } catch (e) { return { success: false, error: e.message, conflict: e.statusCode === 409 }; }
});

ipcMain.handle('cloud-download-snapshot', async (event) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  try {
    const remote = await getCloudClient().pull();
    if (!remote.payload) return { success: false, error: 'no_cloud_snapshot' };
    const currentPath = path.join(app.getPath('userData'), 'pos_database.db');
    dbAPI.checkpointDb();
    const backupPath = currentPath + '.before-cloud-restore.' + Date.now();
    if (fs.existsSync(currentPath)) fs.copyFileSync(currentPath, backupPath);
    const success = dbAPI.writeFull(remote.payload, { replaceAll: true });
    if (!success) return { success: false, error: 'restore_failed', backupPath };
    broadcastDBChanged();
    broadcastCloudSettings(remote.localSettings || {});
    return { success: true, revision: remote.revision, backupPath };
  } catch (e) { return { success: false, error: e.message }; }
});

function stripEmployeeCredentials(data) {
  if (!data || typeof data !== 'object') return data;
  const safe = JSON.parse(JSON.stringify(data));
  const scrub = (rows) => Array.isArray(rows) ? rows.map((row) => {
    if (!row || typeof row !== 'object') return row;
    const clean = { ...row };
    delete clean.password;
    delete clean.passwordHash;
    return clean;
  }) : rows;
  if (Array.isArray(safe.employees)) safe.employees = scrub(safe.employees);
  if (Array.isArray(safe.system_roles)) safe.system_roles = scrub(safe.system_roles);
  if (safe.owner_account && typeof safe.owner_account === 'object') {
    const cleanOwner = { ...safe.owner_account };
    delete cleanOwner.password;
    delete cleanOwner.passwordHash;
    safe.owner_account = cleanOwner;
  }
  return safe;
}

function sanitizeCloudSnapshot(data) {
  if (!data || typeof data !== 'object') return data;
  const safe = JSON.parse(JSON.stringify(data));
  for (const key of ['employees', 'system_roles']) {
    if (!Array.isArray(safe[key])) continue;
    safe[key] = safe[key].map((row) => {
      if (!row || typeof row !== 'object') return row;
      const clean = { ...row };
      delete clean.password;
      if (key === 'system_roles') delete clean.passwordHash;
      return clean;
    });
  }
  if (safe.owner_account && typeof safe.owner_account === 'object') {
    const cleanOwner = { ...safe.owner_account };
    delete cleanOwner.password;
    safe.owner_account = cleanOwner;
  }
  return safe;
}

const EXCLUDED_CLOUD_SETTING_KEYS = new Set([
  'currentUser', 'admin_username', 'admin_pwd', 'admin_fullname', 'setup_admin', 'setup_complete',
  'employees_data', '_cloud_sync_keys', 'pos_database',
  // SQLite-backed mirror keys (never sync via localStorage settings to avoid overwriting SQLite tables)
  'pos_products', 'pos_categories', 'pos_orders',
  'erp_inventory_items', 'erp_inventory_tx', 'erp_purchases', 'erp_expenses', 'erp_suppliers',
  'hr_expenses', 'day_history', 'shift_history', 'day_closures_migrated_v1',
  // Per-device POS, printer, UI, and security-sensitive keys (NEVER sync locally or to Cloud)
  'pos_suspended_orders', 'pos_order_edit_draft', 'pos_view_mode',
  'cashier_printer', 'printer_aliases', 'print_device_printers',
  'sys_theme', 'mc_sidebar_collapsed', 'mc_perf_override', 'mc_fast_nav',
  'dashboard_kpi_order', '_dashboard_kpi_snap', '_restore_pending',
  'hide_backup_migration_help', 'show_migration_prompt',
  'login_timestamp', 'mc_device_id', 'mc_trial_blob_mirror', 'mc_license_trial_blob',
  'mc_admin_key', 'mc_admin_server_url',
  'last_lan_sync_hub_ip', 'wa_connected', 'wa_mode', 'google_drive_linked', 'alerted_inv_items'
]);

function sanitizeCloudLocalSettings(settings) {
  const safe = {};
  for (const [key, value] of Object.entries(settings || {})) {
    if (!key || EXCLUDED_CLOUD_SETTING_KEYS.has(key) || /password|secret|token|credential|license|admin_key/i.test(key)) continue;
    let textValue = String(value);
    if (key === 'system_roles' || key === 'employees') {
      try {
        const rows = JSON.parse(textValue);
        if (Array.isArray(rows)) textValue = JSON.stringify(rows.map((row) => {
          if (!row || typeof row !== 'object') return row;
          const clean = { ...row }; delete clean.password; delete clean.passwordHash; return clean;
        }));
      } catch (_) {}
    }
    safe[key] = textValue;
  }
  return safe;
}

function broadcastCloudSettings(settings) {
  const clean = sanitizeCloudLocalSettings(settings);
  if (typeof dbAPI.seedLanSharedSettings === 'function') {
    try { dbAPI.seedLanSharedSettings(clean, true); } catch (_) {}
  }
  BrowserWindow.getAllWindows().forEach((win) => {
    if (!win.isDestroyed() && win !== waNativeWin) win.webContents.send('apply-cloud-settings', clean);
  });
}

function broadcastLanSettings(settings, opts = {}) {
  const patch = {};
  if (settings && typeof settings === 'object') {
    for (const [k, v] of Object.entries(settings)) {
      if (!k || EXCLUDED_CLOUD_SETTING_KEYS.has(k) || /password|secret|token|credential|license|admin_key/i.test(k)) continue;
      if (v === null) {
        patch[k] = null;
      } else {
        const cleaned = sanitizeCloudLocalSettings({ [k]: v });
        if (Object.prototype.hasOwnProperty.call(cleaned, k)) patch[k] = cleaned[k];
      }
    }
  }
  const cleared = Boolean(opts && opts.cleared);
  if (!cleared && !Object.keys(patch).length) return;
  BrowserWindow.getAllWindows().forEach((win) => {
    if (!win.isDestroyed() && win !== waNativeWin) {
      win.webContents.send('apply-lan-settings', { settings: patch, cleared });
    }
  });
}

function commitLocalSettingToLanAndCloud(action, key, value, options = {}) {
  if (!['setItem', 'removeItem', 'clear'].includes(action)) return;
  const cleanKey = key != null ? String(key) : '';
  let cleanVal = value != null ? String(value) : undefined;
  if (action !== 'clear') {
    if (!cleanKey || EXCLUDED_CLOUD_SETTING_KEYS.has(cleanKey) || /password|secret|token|credential|license|admin_key/i.test(cleanKey)) return;
    if (action === 'setItem') {
      const filtered = sanitizeCloudLocalSettings({ [cleanKey]: cleanVal || '' });
      if (!Object.prototype.hasOwnProperty.call(filtered, cleanKey)) return;
      cleanVal = filtered[cleanKey];
    }
  }

  const cloudState = getCloudClient().load();
  const cloudAllowed = licenseManager.isCloudServiceEnabled();
  const canQueueCloud = !options.skipCloudQueue && cloudAllowed && (Boolean(cloudState.accessToken) || (licenseManager.isThisDeviceHub() && licenseManager.isLicenseActive()));
  const opId = crypto.randomUUID();
  const originDeviceId = (() => {
    try { return licenseManager.getDeviceId(); } catch (_) { return 'local'; }
  })();

  let recorded = false;
  try {
    dbAPI.runInTransaction(() => {
      const beforeVal = (action === 'setItem' && typeof dbAPI.getLanSharedSetting === 'function')
        ? dbAPI.getLanSharedSetting(cleanKey)
        : undefined;
      if (action === 'setItem' && beforeVal === cleanVal) {
        return; // No actual change — avoid redundant op-log churn
      }
      if (action === 'setItem') {
        if (typeof dbAPI.setLanSharedSetting === 'function') dbAPI.setLanSharedSetting(cleanKey, cleanVal);
      } else if (action === 'removeItem') {
        if (typeof dbAPI.deleteLanSharedSetting === 'function') dbAPI.deleteLanSharedSetting(cleanKey);
      } else if (action === 'clear') {
        if (typeof dbAPI.clearLanSharedSettings === 'function') dbAPI.clearLanSharedSettings();
      }

      const lanPayload = { action };
      if (action !== 'clear') lanPayload.key = cleanKey;
      if (action === 'setItem') {
        lanPayload.value = cleanVal;
        if (beforeVal !== undefined) lanPayload.before = beforeVal;
      }

      if (typeof dbAPI.recordLocalLanOperation === 'function') {
        dbAPI.recordLocalLanOperation(opId, originDeviceId, 'setting', lanPayload);
      }
      if (canQueueCloud) {
        const cloudPayload = { action };
        if (action !== 'clear') cloudPayload.key = cleanKey;
        if (action === 'setItem') cloudPayload.value = cleanVal;
        dbAPI.enqueueSyncOperation('setting', cloudPayload, opId);
      }
      recorded = true;
    });
  } catch (e) {
    console.warn('[LAN/Cloud Settings] commit failed:', e && e.message);
    return;
  }

  if (recorded) {
    setImmediate(() => {
      try { if (lanMeshCoordinator) lanMeshCoordinator.onLocalOperationRecorded(); } catch (_) {}
      if (canQueueCloud) triggerBackgroundCloudFlush().catch(() => {});
    });
  }
}

function recordLocalSettingMutation(data) {
  if (!data || !['setItem', 'removeItem', 'clear', 'setItem_chunk'].includes(data.action)) return;
  if (data.action === 'setItem_chunk') {
    const cleanKey = String(data.key || '');
    if (!cleanKey || EXCLUDED_CLOUD_SETTING_KEYS.has(cleanKey) || /password|secret|token|credential|license|admin_key/i.test(cleanKey)) return;
    if (!data.chunkId || typeof data.chunk !== 'string' || !Number.isInteger(data.totalChunks) || data.totalChunks < 1 || data.totalChunks > 20000 || !Number.isInteger(data.chunkIndex) || data.chunkIndex < 0 || data.chunkIndex >= data.totalChunks) return;
    let entry = cloudSettingsChunkBuffers.get(data.chunkId);
    if (!entry) {
      entry = { key: cleanKey, total: data.totalChunks, parts: new Array(data.totalChunks), arrived: 0, size: 0 };
      cloudSettingsChunkBuffers.set(data.chunkId, entry);
      setTimeout(() => cloudSettingsChunkBuffers.delete(data.chunkId), 120000).unref?.();
    }
    if (entry.total !== data.totalChunks || entry.parts[data.chunkIndex] != null) return;
    entry.parts[data.chunkIndex] = data.chunk; entry.arrived++; entry.size += data.chunk.length;
    if (entry.size > 120 * 1024 * 1024) { cloudSettingsChunkBuffers.delete(data.chunkId); return; }
    if (entry.arrived === entry.total) {
      cloudSettingsChunkBuffers.delete(data.chunkId);
      commitLocalSettingToLanAndCloud('setItem', entry.key, entry.parts.join(''));
    }
    return;
  }
  commitLocalSettingToLanAndCloud(data.action, data.key, data.value);
}

ipcMain.handle('lan-sync-bootstrap-settings', async (_event, rendererSnapshot) => {
  try {
    const storedBefore = typeof dbAPI.getAllLanSharedSettings === 'function' ? dbAPI.getAllLanSharedSettings() : {};
    const cleanRenderer = sanitizeCloudLocalSettings(rendererSnapshot || {});
    const isHub = licenseManager.isThisDeviceHub();
    const cloudAlreadySynced = Number((getCloudClient().load() || {}).revision) > 0;

    // One-time upgrade migration:
    // - On Hub: seed missing legacy keys into encrypted lan_op_log so all LAN peers receive authoritative Hub settings
    //   (without re-queuing to Cloud if Cloud already has revision > 0).
    // - On Secondary: ONLY passively cache missing keys in local SQLite (INSERT OR IGNORE, NO op-log / NO Cloud push)
    //   so stale secondary localStorage can NEVER overwrite Hub or Cloud settings during upgrade!
    let seededAny = false;
    if (isHub) {
      for (const [k, v] of Object.entries(cleanRenderer)) {
        if (Object.prototype.hasOwnProperty.call(storedBefore, k)) continue;
        commitLocalSettingToLanAndCloud('setItem', k, v, { skipCloudQueue: cloudAlreadySynced });
        seededAny = true;
      }
    } else if (typeof dbAPI.seedLanSharedSettings === 'function') {
      const missingOnly = {};
      for (const [k, v] of Object.entries(cleanRenderer)) {
        if (!Object.prototype.hasOwnProperty.call(storedBefore, k)) missingOnly[k] = v;
      }
      if (Object.keys(missingOnly).length > 0) {
        dbAPI.seedLanSharedSettings(missingOnly, false);
      }
    }

    const authoritative = typeof dbAPI.getAllLanSharedSettings === 'function'
      ? sanitizeCloudLocalSettings(dbAPI.getAllLanSharedSettings())
      : {};
    return { ok: true, settings: authoritative, seededAny };
  } catch (e) {
    return { ok: false, settings: {}, error: e && e.message };
  }
});

function syncRendererSettingToCloud(data) {
  if (!data || !['setItem', 'removeItem', 'clear', 'setItem_chunk'].includes(data.action)) return;
  const filtered = sanitizeCloudLocalSettings(data.key ? { [String(data.key)]: data.value || '' } : {});
  if (data.key && !Object.prototype.hasOwnProperty.call(filtered, String(data.key))) return;
  if (data.action === 'setItem_chunk') {
    if (!data.chunkId || typeof data.chunk !== 'string' || !Number.isInteger(data.totalChunks) || data.totalChunks < 1 || data.totalChunks > 20000 || !Number.isInteger(data.chunkIndex) || data.chunkIndex < 0 || data.chunkIndex >= data.totalChunks) return;
    let entry = cloudSettingsChunkBuffers.get(data.chunkId);
    if (!entry) {
      entry = { key: data.key, total: data.totalChunks, parts: new Array(data.totalChunks), arrived: 0, size: 0 };
      cloudSettingsChunkBuffers.set(data.chunkId, entry);
      setTimeout(() => cloudSettingsChunkBuffers.delete(data.chunkId), 120000).unref?.();
    }
    if (entry.total !== data.totalChunks || entry.parts[data.chunkIndex] != null) return;
    entry.parts[data.chunkIndex] = data.chunk; entry.arrived++; entry.size += data.chunk.length;
    if (entry.size > 120 * 1024 * 1024) { cloudSettingsChunkBuffers.delete(data.chunkId); return; }
    if (entry.arrived === entry.total) {
      cloudSettingsChunkBuffers.delete(data.chunkId);
      const setting = sanitizeCloudLocalSettings({ [entry.key]: entry.parts.join('') });
      if (!Object.prototype.hasOwnProperty.call(setting, entry.key)) return;
      queueCloudSetting({ action: 'setItem', key: entry.key, value: setting[entry.key] });
    }
    return;
  }
  const setting = { action: data.action };
  if (data.key != null) setting.key = String(data.key);
  if (data.value != null) setting.value = filtered[String(data.key)] ?? String(data.value);
  queueCloudSetting(setting);
}

function queueCloudSetting(setting) {
  if (!getCloudClient().load().accessToken) return;
  try {
    dbAPI.enqueueSyncOperation('setting', setting);
    flushCloudOutbox().then(() => {
      if (getCloudClient().load().needsPull) {
        refreshCloudDatabase().catch(() => {});
      }
    }).catch((e) => console.warn('[Cloud Sync] local setting queued:', e.message));
  } catch (e) { console.warn('[Cloud Sync] local setting queue failed:', e.message); }
}

function syncCloudLocalSettingsSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || !getCloudClient().load().accessToken) return 0;
  const safe = sanitizeCloudLocalSettings(snapshot);
  let queued = 0;
  for (const [key, value] of Object.entries(safe)) {
    try { dbAPI.enqueueSyncOperation('setting', { action: 'setItem', key, value: String(value) }); queued++; }
    catch (e) { console.warn('[Cloud Sync] local settings snapshot queue failed:', e.message); break; }
  }
  if (queued) flushCloudOutbox().catch((e) => console.warn('[Cloud Sync] local settings snapshot queued:', e.message));
  return queued;
}

ipcMain.handle('auth-employee-login', async (event, credentials) => {
  const result = dbAPI.authenticateEmployee(credentials && credentials.username, credentials && credentials.password);
  if (!result || !result.success) return { success: false, hasOwnerAccount: Boolean(result && result.hasOwnerAccount) };
  return result;
});

ipcMain.handle('auth-validate-session', async (event, user) => {
  if (!isTrustedMainWindow(event)) return { valid: true };
  if (!user || typeof user !== 'object') return { valid: false, reason: 'missing_session' };
  if (user.isOwner === true || user.role === 'المدير العام') return { valid: true };
  const empId = String(user.empId || '').trim();
  if (!empId) return { valid: true };
  try {
    const slice = dbAPI.readSlice(['employees']);
    const employees = Array.isArray(slice && slice.employees) ? slice.employees : [];
    const emp = employees.find((e) => e && String(e.id) === empId);
    if (!emp || emp.status === 'end') {
      return { valid: false, reason: 'employee_removed_or_disabled' };
    }
    return { valid: true, role: emp.role || user.role, name: emp.name || user.username };
  } catch (_) {
    return { valid: true };
  }
});

ipcMain.handle('auth-get-owner-meta', async (event) => {
  if (!isTrustedMainWindow(event)) return { hasOwnerAccount: false, username: '', fullName: '' };
  const owner = typeof dbAPI.getOwnerAccount === 'function' ? dbAPI.getOwnerAccount() : null;
  if (!owner || !owner.username || !owner.passwordHash) {
    return { hasOwnerAccount: false, username: '', fullName: '' };
  }
  return { hasOwnerAccount: true, username: owner.username, fullName: owner.fullName || 'المدير العام' };
});

ipcMain.handle('auth-verify-owner-password', async (event, data) => {
  if (!isTrustedMainWindow(event)) return { ok: false, hasOwnerAccount: false };
  const pwd = typeof (data && data.password) === 'string' ? data.password : '';
  return dbAPI.verifyOwnerPassword(pwd);
});

ipcMain.handle('auth-sync-owner-account', async (event, data) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  const isHubOrFresh = licenseManager.isThisDeviceHub() ||
    (!licenseManager.cache.hubDeviceId && !licenseManager.cache.joinedRestaurant);
  if (!isHubOrFresh) return { success: false, skipped: true };
  const username = String((data && data.username) || '').trim().slice(0, 200);
  const password = typeof (data && data.password) === 'string' ? data.password : '';
  const fullName = String((data && data.fullName) || '').trim().slice(0, 200) || 'المدير العام';
  if (!username || !password) return { success: false, error: 'missing_credentials' };
  const existing = dbAPI.getOwnerAccount();
  if (existing && existing.username && existing.passwordHash) {
    return { success: true, alreadySynced: true, username: existing.username, fullName: existing.fullName };
  }
  const hashedRecord = dbAPI.buildOwnerAccountRecord({ username, fullName, password, updatedAt: Date.now() });
  if (!hashedRecord) return { success: false, error: 'invalid_owner_account' };
  const ok = await executeDatabaseMutation(
    'writeFull',
    [{ owner_account: hashedRecord }],
    () => dbAPI.saveOwnerAccount(hashedRecord)
  );
  if (!ok) return { success: false, error: 'save_failed' };
  return { success: true, migrated: true, username: hashedRecord.username, fullName: hashedRecord.fullName };
});

ipcMain.handle('auth-change-owner-password', async (event, data) => {
  if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
  const currentPassword = typeof (data && data.currentPassword) === 'string' ? data.currentPassword : '';
  const newPassword = typeof (data && data.newPassword) === 'string' ? data.newPassword.trim() : '';
  if (!currentPassword || !newPassword) return { success: false, error: 'missing_fields' };
  if (newPassword.length < 5 || newPassword.length > 200) return { success: false, error: 'weak_password' };
  const existing = dbAPI.getOwnerAccount();
  if (!existing || !existing.username || !existing.passwordHash) {
    return { success: false, error: 'owner_account_not_migrated', hasOwnerAccount: false };
  }
  const check = dbAPI.verifyOwnerPassword(currentPassword);
  if (!check.ok) return { success: false, error: 'invalid_current_password', hasOwnerAccount: true };
  const updatedRecord = dbAPI.buildOwnerAccountRecord({
    username: existing.username,
    fullName: existing.fullName || 'المدير العام',
    password: newPassword,
    updatedAt: Date.now(),
  });
  if (!updatedRecord) return { success: false, error: 'build_failed' };
  const ok = await executeDatabaseMutation(
    'writeFull',
    [{ owner_account: updatedRecord }],
    () => dbAPI.saveOwnerAccount(updatedRecord)
  );
  if (!ok) return { success: false, error: 'save_failed' };
  return { success: true, username: updatedRecord.username };
});

ipcMain.handle('shell-open-external', async (event, rawUrl) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return { success: false, error: 'forbidden' };
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (!['https:', 'mailto:'].includes(parsed.protocol)) return { success: false, error: 'unsupported_protocol' };
    await shell.openExternal(parsed.href);
    return { success: true };
  } catch (e) { return { success: false, error: e.message }; }
});

ipcMain.handle('safe-app-image-read', async (event, rawPath) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return '';
  try {
    const requested = String(rawPath || '').trim();
    if (!requested || requested.startsWith('data:')) return '';
    const roots = [app.getAppPath(), app.getPath('userData')].map(p => path.resolve(p));
    const allowedExt = new Set(['.png', '.jpg', '.jpeg', '.webp']);
    for (const root of roots) {
      const candidate = path.resolve(root, requested);
      const relative = path.relative(root, candidate);
      if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) continue;
      if (!allowedExt.has(path.extname(candidate).toLowerCase())) continue;
      const stat = fs.statSync(candidate);
      if (!stat.isFile() || stat.size > 8 * 1024 * 1024) continue;
      const mime = path.extname(candidate).toLowerCase() === '.jpg' || path.extname(candidate).toLowerCase() === '.jpeg' ? 'image/jpeg' :
        (path.extname(candidate).toLowerCase() === '.webp' ? 'image/webp' : 'image/png');
      return 'data:' + mime + ';base64,' + fs.readFileSync(candidate).toString('base64');
    }
  } catch (_) {}
  return '';
});

ipcMain.handle('db-save-order', async (event, data) => {
  const result = await executeDatabaseMutation('saveOrder', [data], () => dbAPI.saveOrder(data));

  setImmediate(() => broadcastDBChanged());

  // ZATCA Direct Auto-Sync
  setTimeout(async () => {
    try {
      if (typeof zatcaService !== 'undefined' && zatcaService.isReady) {
        const dbData = zatcaService.getDbData();
        if (dbData.zatca_csid && dbData.zatca_csid.onboarded) {
          await zatcaService.reportInvoice(data);
        }
      }
    } catch (e) { }
  }, 1000);

  return result;
});

ipcMain.handle('db-get-orders', async () => {
  return dbAPI.getOrders();
});

ipcMain.handle('db-get-orders-all', async () => {
  return dbAPI.getOrders(0);
});

// ⚡ جلب طلبات التوصيل فقط بشكل سريع جداً دون تحميل آلاف الطلبات الأخرى
ipcMain.handle('db-get-delivery-orders', async (event, sinceTimestamp) => {
  return dbAPI.getDeliveryOrders(sinceTimestamp);
});

// ⚡ جلب بيانات آخر طلب فقط لتوليد رقم الفاتورة — أسرع بكثير من جلب 500 سجل
ipcMain.handle('db-get-last-order-meta', async () => {
  return dbAPI.getLastOrderMeta();
});

// ⚡ جلب أعلى رقم تسلسلي للطلبات مباشرة دون جلب بيانات الطلبات
ipcMain.handle('db-get-max-order-number', async () => {
  return dbAPI.getMaxOrderNumber();
});

ipcMain.handle('db-get-products', async () => {
  return dbAPI.getProducts();
});

ipcMain.handle('db-get-promotions', async () => {
  return dbAPI.getPromotions();
});

ipcMain.handle('db-save-promotion', async (event, promotion) => {
  const result = await executeDatabaseMutation('savePromotion', [promotion], () => dbAPI.savePromotion(promotion));
  if (result && result.success) setImmediate(() => broadcastDBChanged());
  return result;
});

ipcMain.handle('db-delete-promotion', async (event, promotionId) => {
  const result = await executeDatabaseMutation('deletePromotion', [promotionId], () => dbAPI.deletePromotion(promotionId));
  if (result && result.success) setImmediate(() => broadcastDBChanged());
  return result;
});

ipcMain.handle('db-get-categories', async () => {
  return dbAPI.getCategories();
});

ipcMain.handle('db-get-inventory', async () => {
  return dbAPI.getInventory();
});

ipcMain.handle('db-save-product', async (event, data) => {
  const result = await executeDatabaseMutation('saveProduct', [data], () => dbAPI.saveProduct(data));
  setImmediate(() => broadcastDBChanged());
  return result;
});

ipcMain.handle('db-save-category', async (event, data) => {
  const result = await executeDatabaseMutation('saveCategory', [data], () => dbAPI.saveCategory(data));
  setImmediate(() => broadcastDBChanged());
  return result;
});

ipcMain.handle('db-save-inventory', async (event, item) => {
  const result = await executeDatabaseMutation('saveInventoryItem', [item], () => dbAPI.saveInventoryItem(item));
  setImmediate(() => broadcastDBChanged());
  return result;
});

// Paths and helpers
const _dbPath = path.join(app.getPath('userData'), 'pos_database.json');
const _auditLogPath = path.join(app.getPath('userData'), 'pos_database_audit.log');
const _emptyDB = { orders: [], products: [], categories: [], inventory: [], purchases: [], suppliers: [], inventoryTx: [], returns: [], expenses: [], bankTransfers: [], hrExpenses: [], otherIncome: [], employees: [], attendance: [], penaltyRules: [], chartOfAccounts: [], journalEntries: [], systemNotifications: [], inventoryAlertState: {}, deliveryCompanies: [] };


// تحميل قاعدة البيانات وتهيئتها
app.whenReady().then(async () => {
  const sqlDbPath = path.join(app.getPath('userData'), 'pos_database.db');
  dbAPI.initDb(sqlDbPath);
  
  const sqlMigrator = require('./sql-migrator');
  await sqlMigrator.migrate(_dbPath);
  const credentialMigrationOk = dbAPI.migrateEmployeePasswords();
  if (!credentialMigrationOk) console.error('[Security] Employee password migration failed');
  try {
    if (credentialMigrationOk && fs.existsSync(_dbPath)) {
      const legacy = JSON.parse(fs.readFileSync(_dbPath, 'utf8'));
      let changed = false;
      for (const employee of Array.isArray(legacy.employees) ? legacy.employees : []) {
        if (employee && ('password' in employee || 'passwordHash' in employee)) {
          delete employee.password; delete employee.passwordHash; changed = true;
        }
      }
      for (const role of Array.isArray(legacy.system_roles) ? legacy.system_roles : []) {
        if (role && ('password' in role || 'passwordHash' in role)) {
          delete role.password; delete role.passwordHash; changed = true;
        }
      }
      if (changed) fs.writeFileSync(_dbPath, JSON.stringify(legacy, null, 2), 'utf8');
    }
  } catch (e) { console.warn('[Security] Legacy credential cleanup skipped:', e.message); }

  if (effectiveWeakHost) {
    console.log('[MisterCasherPOS] Low-power mode: safe graphics, compact DB writes, background throttling.');
  }
  const cloudPollTimer = setInterval(() => {
    if (cloudRelinkInProgress) return;
    if (!licenseManager.isCloudServiceEnabled()) {
      if (cloudEventWatcher) { cloudEventWatcher.stop(); cloudEventWatcher = null; }
      return;
    }
    ensureCloudEventWatcher();
    getCloudSyncManager().runPollTick();
    if (!loadLanLink().lanKey && getCloudClient().load().accessToken) {
      ensureCloudLanKeySynced(false).catch(() => {});
    }
    try {
      if (licenseManager.isThisDeviceHub()) {
        const devices = licenseManager.getLinkedDevicesList().map((entry) => entry.deviceId).filter(Boolean);
        getCloudClient().syncLanPresence(devices).catch((e) => {
          if (e && (e.statusCode === 401 || e.statusCode === 403)) triggerImmediateLicenseCheck(e.statusCode);
          console.warn('[Cloud Sync] LAN seat refresh:', e.message);
        });
      } else if (!cloudRevokedByAdmin) {
        const snap = getCloudSyncManager().getStatusSnapshot();
        const hasToken = Boolean(getCloudClient().load().accessToken);
        const authBroken = snap && snap.online === false && /device_auth_required|401|unauthorized/i.test(String(snap.lastError || ''));
        if (!hasToken || authBroken) {
          tryAutoEnrollCloudViaHub({ manual: false }).catch(() => {});
        }
      }
    } catch (_) {}
  }, 2500);
  if (cloudPollTimer.unref) cloudPollTimer.unref();
  // Immediate startup verification & self-healing reconciliation
  setTimeout(() => {
    if (!cloudRelinkInProgress && licenseManager.isCloudServiceEnabled()) {
      getCloudSyncManager().runFullSyncCycle({ manual: false }).catch(() => {});
    }
  }, 2000).unref?.();
});

ipcMain.handle('mc-save-perf-override', async (event, mode) => {
  const m = mode === 'weak' || mode === 'strong' || mode === 'auto' ? mode : 'auto';
  applyMcPerfOverride(m);
  return { ok: true, effectiveWeak: effectiveWeakHost };
});

ipcMain.handle('mc-get-perf-override', async () => {
  return {
    override: readMcPerfOverrideSync(),
    effectiveWeak: effectiveWeakHost,
    hardwareWeak: weakHostMachine,
  };
});


// 📝 Audit Log Helper - تسجيل جميع العمليات الهامة
function writeAuditLog(action, details) {
  try {
    const logEntry = {
      timestamp: new Date().toISOString(),
      action: action,
      details: details,
      hostname: require('os').hostname()
    };
    const logLine = JSON.stringify(logEntry) + '\n';
    fs.appendFileSync(_auditLogPath, logLine, 'utf8');

    // Keep log file under 10MB (rotate if needed)
    try {
      const stats = fs.statSync(_auditLogPath);
      if (stats.size > 10 * 1024 * 1024) { // 10MB
        const oldPath = _auditLogPath + '.old';
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        fs.renameSync(_auditLogPath, oldPath);
        console.log('[Audit] Log rotated');
      }
    } catch (e) { }
  } catch (e) {
    console.error('[Audit] Failed to write log:', e.message);
  }
}
// ⚡ قراءة فورية من الذاكرة (Cache) بدلاً من القرص في كل مرة
ipcMain.handle('db-read-day-closures', async () => {
  return dbAPI.getDayClosures();
});

ipcMain.handle('db-read-slice', async (event, keys) => {
  return stripEmployeeCredentials(dbAPI.readSlice(keys));
});

ipcMain.handle('db-update-order', async (event, orderData) => {
  const result = await executeDatabaseMutation('updateOrder', [orderData], () => dbAPI.updateOrder(orderData));
  if (result.success) setImmediate(() => broadcastDBChanged());
  return result;
});

ipcMain.handle('db-append-day-closure', async (event, payload) => {
  const summary = payload && payload.summary;
  const shifts = (payload && payload.shifts) || [];
  const result = await executeDatabaseMutation('appendDayClosure', [summary, shifts], () => dbAPI.appendDayClosure(summary, shifts));
  if (result.success) setImmediate(() => broadcastDBChanged());
  return result;
});

ipcMain.handle('db-read-day-closure-detail', async (event, closureId) => {
  return dbAPI.getDayClosureDetail(closureId);
});

ipcMain.handle('db-read-full', async () => {
  return stripEmployeeCredentials(dbAPI.readFull());
});

ipcMain.handle('db-read-ui', async () => {
  return stripEmployeeCredentials(dbAPI.readUI());
});

ipcMain.handle('db-write-full', async (event, data, opts) => {
  const safeData = (data && typeof data === 'object' && Object.prototype.hasOwnProperty.call(data, 'owner_account'))
    ? (() => { const copy = { ...data }; delete copy.owner_account; return copy; })()
    : data;
  const writeOpts = (opts && opts.replaceAll === true) ? { replaceAll: true } : undefined;
  const success = await executeDatabaseMutation(
    'writeFull',
    writeOpts ? [safeData, writeOpts] : [safeData],
    () => dbAPI.writeFull(safeData, writeOpts)
  );
  const broadcast = !opts || opts.broadcast !== false;
  if (success && broadcast) setImmediate(() => broadcastDBChanged());
  return success;
});

// بث أمر تصفير التخزين المحلي على الأجهزة الأخرى (بعد أن تُكتب القاعدة الفارغة على الجهاز المرسل)
ipcMain.on('broadcast-lan-factory-reset', () => {
  try {
    if (!server) return;
    const hubIp = getLocalIP();
    if (!hubIp || hubIp === '127.0.0.1') {
      console.warn('[Factory reset LAN] لا يوجد عنوان LAN صالح للبث');
      return;
    }
    sendUdpMultiTarget({ type: 'lan_factory_reset_ls', instanceId: myInstanceId, hubIp });
    console.log('[Factory reset LAN] بث تصفير الشبكة، المركز:', hubIp);
  } catch (e) {
    console.error('[Factory reset LAN] broadcast error:', e);
  }
});

// --- نسخ احتياطي على قرص / USB / مسار شبكة محلي ---
const _localBackupSettingsPath = () => path.join(app.getPath('userData'), 'local_disk_backup_settings.json');

function loadLocalDiskBackupSettings() {
  try {
    const o = JSON.parse(fs.readFileSync(_localBackupSettingsPath(), 'utf8'));
    const mins = Number(o.intervalMinutes);
    return {
      folderPath: String(o.folderPath || '').trim(),
      enabled: !!o.enabled,
      intervalMinutes: Number.isFinite(mins) ? Math.max(15, Math.min(10080, mins)) : 360,
      lastAutoRunAt: o.lastAutoRunAt || null,
      lastAutoError: String(o.lastAutoError || ''),
    };
  } catch (_) {
    return { folderPath: '', enabled: false, intervalMinutes: 360, lastAutoRunAt: null, lastAutoError: '' };
  }
}

function saveLocalDiskBackupSettings(data) {
  fs.writeFileSync(_localBackupSettingsPath(), JSON.stringify(data, null, 2), 'utf8');
}

async function runLocalDiskBackupJob(parentDir, dbFilePath, localStorageSnapshot) {
  try {
    if (!parentDir || typeof parentDir !== "string") return { success: false, error: "no_folder" };
    const norm = path.normalize(parentDir.trim());
    if (!fs.existsSync(norm)) return { success: false, error: "folder_missing" };
    if (!fs.statSync(norm).isDirectory()) return { success: false, error: "not_a_directory" };
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const destDir = path.join(norm, "MisterSmartPOS_backup_" + stamp);
    fs.mkdirSync(destDir, { recursive: true });

    // Flush all pending orders and data from WAL to main DB file before backup
    dbAPI.checkpointDb();

    // Read full database from SQLite (always current)
    const dbObj = dbAPI.readFull();

    // 1. Save JSON snapshot (compatible with all restore tools)
    // Using fs.promises and removing JSON format indentation prevents UI freeze
    await fs.promises.writeFile(path.join(destDir, "pos_database.json"), JSON.stringify(dbObj), "utf8");

    // 2. Copy raw SQLite file (fast direct restore)
    const sqlDbPath = path.join(app.getPath("userData"), "pos_database.db");
    if (fs.existsSync(sqlDbPath)) {
      await fs.promises.copyFile(sqlDbPath, path.join(destDir, "pos_database.db"));
    }

    const ls = localStorageSnapshot && typeof localStorageSnapshot === "object" ? localStorageSnapshot : {};
    await fs.promises.writeFile(path.join(destDir, "mistercasher_localStorage.json"), JSON.stringify(ls), "utf8");
    const manifest = {
      misterCasherLocalBackupVersion: 2,
      exportedAt: new Date().toISOString(),
      hostname: os.hostname(),
      hasSqlite: true,
    };
    await fs.promises.writeFile(path.join(destDir, "backup_manifest.json"), JSON.stringify(manifest), "utf8");
    return { success: true, destDir };
  } catch (err) {
    return { success: false, error: err && err.message ? err.message : String(err) };
  }
}

ipcMain.handle('local-disk-backup-pick-folder', async () => {
  const r = await dialog.showOpenDialog({
    title: 'اختر مجلداً للنسخ الاحتياطي (قرص آخر، USB، …)',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return { canceled: true, folderPath: '' };
  return { canceled: false, folderPath: r.filePaths[0] };
});

ipcMain.handle('local-disk-backup-execute', async (event, payload) => {
  const snap = payload && payload.localStorageSnapshot && typeof payload.localStorageSnapshot === 'object'
    ? payload.localStorageSnapshot
    : {};
  let parentDir = payload && payload.parentDir ? String(payload.parentDir).trim() : '';
  if (!parentDir) {
    const r = await dialog.showOpenDialog({
      title: 'أين تُحفظ النسخة؟ (يُنشأ مجلد فرعي بتاريخ ووقت كل عملية)',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { success: false, canceled: true };
    parentDir = r.filePaths[0];
  }
  return runLocalDiskBackupJob(parentDir, _dbPath, snap);
});

ipcMain.handle('local-disk-backup-get-settings', () => loadLocalDiskBackupSettings());

ipcMain.handle('local-disk-backup-save-settings', async (event, data) => {
  const cur = loadLocalDiskBackupSettings();
  const mins = data && Number(data.intervalMinutes);
  const next = {
    folderPath: data && data.folderPath != null ? String(data.folderPath).trim() : cur.folderPath,
    enabled: data && data.enabled !== undefined ? !!data.enabled : cur.enabled,
    intervalMinutes: Number.isFinite(mins) ? Math.max(15, Math.min(10080, mins)) : cur.intervalMinutes,
    lastAutoRunAt: cur.lastAutoRunAt,
    lastAutoError: cur.lastAutoError,
  };
  if (data && data.resetSchedule) {
    next.lastAutoRunAt = new Date().toISOString();
  }
  saveLocalDiskBackupSettings(next);
  return { success: true, settings: next };
});

ipcMain.handle('local-disk-backup-open-folder', async (event, folderPath) => {
  const p = folderPath && String(folderPath).trim();
  if (!p || !fs.existsSync(p)) return { success: false, error: 'missing' };
  const err = await shell.openPath(p);
  return err ? { success: false, error: err } : { success: true };
});

// === استعادة النسخة الاحتياطية ===
ipcMain.handle('restore-backup-get-info', async (event, backupFolder) => {
  try {
    const folder = String(backupFolder).trim();
    if (!folder || !fs.existsSync(folder)) {
      return { success: false, error: 'folder_not_found' };
    }

    // البحث عن قاعدة البيانات في المجلد
    const dbFile = path.join(folder, 'pos_database.json');
    const sqliteFile = path.join(folder, 'pos_database.db');
    
    if (!fs.existsSync(dbFile) && !fs.existsSync(sqliteFile)) {
      return { success: false, error: 'database_not_found' };
    }

    // قراءة معلومات قاعدة البيانات لإظهارها (إذا توفر ملف JSON)
    let dbData = {};
    if (fs.existsSync(dbFile)) {
      try {
         dbData = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
      } catch(e) {}
    }

    // استخراج التاريخ
    const folderName = path.basename(folder);
    const dateMatch = folderName.match(/(?:MisterSmartPOS_backup_|MisterCasherPOS_backup_|HashPOS_backup_)(.+)/i);
    let dateStr = 'غير معروف';
    if (dateMatch) {
      try {
        const datePart = dateMatch[1].replace(/-/g, '/').replace('T', ' ').replace(/_/g, ':');
        dateStr = new Date(datePart).toLocaleString('ar-SA');
      } catch (e) {
        dateStr = folderName;
      }
    } else {
      try {
        const stats = fs.statSync(fs.existsSync(sqliteFile) ? sqliteFile : dbFile);
        dateStr = stats.mtime.toLocaleString('ar-SA');
      } catch (e) {}
    }

    return {
      success: true,
      date: dateStr,
      ordersCount: dbData.orders?.length || 0,
      productsCount: dbData.products?.length || 0,
      inventoryCount: dbData.inventory?.length || 0,
      hasLocalStorage: fs.existsSync(path.join(folder, 'mistersmart_localStorage.json')) || fs.existsSync(path.join(folder, 'mistercasher_localStorage.json')) || fs.existsSync(path.join(folder, 'hashpos_localStorage.json'))
    };
  } catch (e) {
    console.error('[Restore] Error getting backup info:', e.message);
    return { success: false, error: e.message };
  }
});

ipcMain.handle('restore-backup-execute', async (event, options) => {
  try {
    if (!options || !options.backupFolder) {
      return { success: false, error: 'لم يتم تحديد مجلد النسخة الاحتياطية' };
    }

    const backupFolder = String(options.backupFolder).trim();
    if (!backupFolder || !fs.existsSync(backupFolder)) {
      return { success: false, error: 'المجلد غير موجود: ' + backupFolder };
    }

    const dbFile = path.join(backupFolder, 'pos_database.json');
    const sqliteFile = path.join(backupFolder, 'pos_database.db');
    let lsFile = path.join(backupFolder, 'mistersmart_localStorage.json');
    if (!fs.existsSync(lsFile)) {
      const mcLsFile = path.join(backupFolder, 'mistercasher_localStorage.json');
      const oldLsFile = path.join(backupFolder, 'hashpos_localStorage.json');
      if (fs.existsSync(mcLsFile)) lsFile = mcLsFile;
      else if (fs.existsSync(oldLsFile)) lsFile = oldLsFile;
    }

    // Must have at least one of JSON or SQLite
    if (!fs.existsSync(dbFile) && !fs.existsSync(sqliteFile)) {
      return { success: false, error: 'لم يتم العثور على ملف قاعدة البيانات في المجلد:\n' + backupFolder };
    }

    console.log('[Restore] Starting restore from:', backupFolder);

    // === Case 1: SQLite file exists in backup (direct copy - fastest) ===
    if (fs.existsSync(sqliteFile)) {
      const sqlDbPath = path.join(app.getPath('userData'), 'pos_database.db');
      const safetyCopy = sqlDbPath + '.before-restore-' + Date.now();
      const dbFiles = ['', '-wal', '-shm'];
      const savedDbFiles = [];
      try {
        dbAPI.closeDb();
        // Preserve the closed SQLite database and its sidecar files for rollback.
        for (const suffix of dbFiles) {
          const current = sqlDbPath + suffix;
          const saved = safetyCopy + suffix;
          if (fs.existsSync(current)) {
            fs.copyFileSync(current, saved);
            savedDbFiles.push(suffix);
            fs.unlinkSync(current);
          }
        }
        fs.copyFileSync(sqliteFile, sqlDbPath);
        dbAPI.initDb(sqlDbPath);
        console.log('[Restore] Restored from SQLite file directly');
        writeAuditLog('DATABASE_RESTORED_SQLITE', { from: backupFolder });
      } catch (e) {
        try {
          dbAPI.closeDb();
          for (const suffix of dbFiles) {
            const current = sqlDbPath + suffix;
            if (fs.existsSync(current)) fs.unlinkSync(current);
          }
          for (const suffix of savedDbFiles) fs.copyFileSync(safetyCopy + suffix, sqlDbPath + suffix);
          if (fs.existsSync(sqlDbPath)) dbAPI.initDb(sqlDbPath);
        } catch (rollbackErr) {
          console.error('[Restore] Rollback failed:', rollbackErr.message);
        }
        return { success: false, error: 'فشل استعادة ملف SQLite:\n' + e.message };
      }
    }
    // === Case 2: JSON file exists - convert to SQLite ===
    else {
      let backupDb;
      try {
        const raw = fs.readFileSync(dbFile, 'utf8');
        backupDb = JSON.parse(raw);
      } catch (parseErr) {
        return { success: false, error: 'ملف قاعدة البيانات تالف:\n' + parseErr.message };
      }

      if (!backupDb || typeof backupDb !== 'object') {
        return { success: false, error: 'تنسيق قاعدة البيانات غير صحيح' };
      }

      // Clear all existing SQLite data then write backup
      const sqlDbPath = path.join(app.getPath('userData'), 'pos_database.db');
      const safetyCopy = sqlDbPath + '.before-restore-' + Date.now();
      const dbFiles = ['', '-wal', '-shm'];
      const savedDbFiles = [];
      try {
        dbAPI.closeDb();
        // Preserve a rollback copy of the closed database before replacing it.
        for (const suffix of dbFiles) {
          const current = sqlDbPath + suffix;
          if (fs.existsSync(current)) {
            fs.copyFileSync(current, safetyCopy + suffix);
            savedDbFiles.push(suffix);
            fs.unlinkSync(current);
          }
        }
        dbAPI.initDb(sqlDbPath);

        const success = dbAPI.writeFull(backupDb, { replaceAll: true });
        if (!success) throw new Error('writeFull returned false');

        console.log('[Restore] Restored from JSON to SQLite:', Object.keys(backupDb).length, 'keys');
        writeAuditLog('DATABASE_RESTORED_JSON_TO_SQLITE', {
          from: backupFolder,
          orders: backupDb.orders ? backupDb.orders.length : 0,
          products: backupDb.products ? backupDb.products.length : 0
        });
      } catch (writeErr) {
        console.error('[Restore] Failed to write to SQLite:', writeErr.message);
        try {
          dbAPI.closeDb();
          for (const suffix of dbFiles) {
            const current = sqlDbPath + suffix;
            if (fs.existsSync(current)) fs.unlinkSync(current);
          }
          for (const suffix of savedDbFiles) fs.copyFileSync(safetyCopy + suffix, sqlDbPath + suffix);
          if (fs.existsSync(sqlDbPath)) dbAPI.initDb(sqlDbPath);
        } catch (rollbackErr) {
          console.error('[Restore] JSON rollback failed:', rollbackErr.message);
        }
        return { success: false, error: 'فشل كتابة قاعدة البيانات:\n' + writeErr.message };
      }
    }

    // Restore localStorage if available
    if (fs.existsSync(lsFile)) {
      try {
        const lsData = JSON.parse(fs.readFileSync(lsFile, 'utf8'));
        if (lsData && typeof lsData === 'object') {
          BrowserWindow.getAllWindows().forEach((win) => {
            if (!win.isDestroyed()) win.webContents.send('restore-local-storage', lsData);
          });
        }
      } catch (lsErr) {
        console.warn('[Restore] LocalStorage warning:', lsErr.message);
      }
    }

    // We do NOT send 'db-file-updated' here anymore because it instantly reloads
    // the UI, preventing the user from seeing the "Success" alert popup.
    // The UI handles calling 'app-reload' explicitly after showing the alert.

    console.log('[Restore] Restore completed successfully!');
    return { success: true };
  } catch (e) {
    console.error('[Restore] Fatal error:', e.message);
    writeAuditLog('RESTORE_ERROR', { error: e.message });
    return { success: false, error: 'خطأ غير متوقع:\n' + e.message };
  }
});

// إعادة تشغيل التطبيق بالكامل (Relaunch) مع حفظ البيانات المؤقتة
ipcMain.on('app-reload', async () => {
  try {
    const { session } = require('electron');
    if (session.defaultSession) {
      await session.defaultSession.flushStorageData();
    }
  } catch(e) {}
  app.relaunch();
  app.exit(0);
});

const LOCAL_DISK_AUTO_CHECK_MS = 60 * 1000;
let localDiskAutoInterval = null;

function startLocalDiskAutoScheduler(appRef, BrowserWindowRef) {
  if (localDiskAutoInterval) clearInterval(localDiskAutoInterval);
  localDiskAutoInterval = setInterval(async () => {
    try {
      const auto = loadLocalDiskBackupSettings();
      if (!auto.enabled) return;
      if (!auto.folderPath || !fs.existsSync(auto.folderPath)) {
        const next = { ...auto, lastAutoError: 'folder_missing' };
        saveLocalDiskBackupSettings(next);
        return;
      }
      const intervalMs = (auto.intervalMinutes || 360) * 60 * 1000;
      if (!auto.lastAutoRunAt) {
        const cur = loadLocalDiskBackupSettings();
        cur.lastAutoRunAt = new Date().toISOString();
        saveLocalDiskBackupSettings(cur);
        return;
      }
      const last = new Date(auto.lastAutoRunAt).getTime();
      if (Number.isNaN(last) || Date.now() - last < intervalMs) return;
      const snap = await collectLocalStorageSnapshot(BrowserWindowRef);
      const res = await runLocalDiskBackupJob(auto.folderPath, _dbPath, snap);
      const next = loadLocalDiskBackupSettings();
      if (res.success) {
        next.lastAutoRunAt = new Date().toISOString();
        next.lastAutoError = '';
        saveLocalDiskBackupSettings(next);
        try {
          BrowserWindowRef.getAllWindows().forEach((win) => {
            if (!win.isDestroyed()) win.webContents.send('local-disk-auto-backup', { ok: true, destDir: res.destDir });
          });
        } catch (_) { }
      } else {
        next.lastAutoError = res.error || 'backup_failed';
        saveLocalDiskBackupSettings(next);
        console.warn('[Local backup] scheduled failed:', res);
      }
    } catch (e) {
      console.error('[Local backup] scheduler', e);
    }
  }, LOCAL_DISK_AUTO_CHECK_MS);
}

/* ===============================
   ZATCA Fatoora Native Engine
=============================== */
const ZatcaEngine = require('./zatca-engine');
const zatcaService = new ZatcaEngine(_dbPath);

ipcMain.handle('zatca-init', async (event, data) => {
  try {
    return await zatcaService.initializeEGS(data.vatNumber, data.companyName, data.branchName);
  } catch (e) { return { success: false, error: e.message }; }
});

ipcMain.handle('zatca-onboard', async (event, data) => {
  try {
    return await zatcaService.onboardDevice(data.otp);
  } catch (e) { return { success: false, error: e.message }; }
});

// ══════════════════════════════════════════════════════════════════════
// 🖥️ مقياس العرض التكيّفي الذكي — يناسب جميع شاشات الكمبيوتر واللابتوب
//    (1024×768 / 1280×720 / 1366×768 / 1536×864 / 1920×1080 / 2K / 4K)
// ══════════════════════════════════════════════════════════════════════
function _mcZoomSettingsPath() {
  return path.join(app.getPath('userData'), 'mc_display_zoom.json');
}

function readDisplayZoomPref() {
  try {
    const raw = fs.readFileSync(_mcZoomSettingsPath(), 'utf8');
    const j = JSON.parse(raw);
    const mode = j && j.mode === 'manual' ? 'manual' : 'auto';
    const f = Number(j && j.factor);
    const factor = Number.isFinite(f) ? Math.min(1.35, Math.max(0.75, Math.round(f * 100) / 100)) : 1.0;
    return { mode, factor };
  } catch (_) {
    return { mode: 'auto', factor: 1.0 };
  }
}

function writeDisplayZoomPref(pref) {
  try {
    const mode = pref && pref.mode === 'manual' ? 'manual' : 'auto';
    const f = Number(pref && pref.factor);
    const factor = Number.isFinite(f) ? Math.min(1.35, Math.max(0.75, Math.round(f * 100) / 100)) : 1.0;
    fs.writeFileSync(_mcZoomSettingsPath(), JSON.stringify({ mode, factor }), 'utf8');
    return { mode, factor };
  } catch (e) {
    console.warn('[DisplayZoom] Save failed:', e.message);
    return { mode: 'auto', factor: 1.0 };
  }
}

function computeAutoZoomForWindow(win) {
  try {
    let display = screen.getPrimaryDisplay();
    if (win && !win.isDestroyed()) {
      const bounds = win.getBounds();
      if (bounds && bounds.width > 0 && bounds.height > 0) {
        display = screen.getDisplayMatching(bounds) || display;
      }
    }
    const { width, height } = (display && display.workAreaSize) || { width: 1366, height: 768 };
    if (width <= 1060 || height <= 650) return 0.88;
    if (width <= 1280 || height <= 720) return 0.93;
    if (width <= 1380 || height <= 768) return 0.95;
    if (width >= 2400 && height >= 1300) return 1.08;
    return 1.0;
  } catch (_) {
    return 1.0;
  }
}

function applyWindowDisplayZoom(win, notify = false) {
  if (!win || win.isDestroyed() || !win.webContents) return { mode: 'auto', factor: 1.0 };
  const pref = readDisplayZoomPref();
  const autoFactor = computeAutoZoomForWindow(win);
  const target = pref.mode === 'manual' ? pref.factor : autoFactor;
  try {
    win.webContents.setZoomFactor(target);
  } catch (_) {}
  const payload = { mode: pref.mode, factor: target, autoFactor };
  if (notify) {
    try {
      win.webContents.send('display-zoom-changed', payload);
    } catch (_) {}
  }
  return payload;
}

ipcMain.handle('display-get-zoom', () => {
  const pref = readDisplayZoomPref();
  const autoFactor = computeAutoZoomForWindow(mainWindow);
  return {
    mode: pref.mode,
    factor: pref.mode === 'manual' ? pref.factor : autoFactor,
    savedFactor: pref.factor,
    autoFactor,
  };
});

ipcMain.handle('display-set-zoom', (event, data) => {
  const mode = data && data.mode === 'manual' ? 'manual' : 'auto';
  const factor = data && Number.isFinite(Number(data.factor)) ? Number(data.factor) : 1.0;
  writeDisplayZoomPref({ mode, factor });
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  return applyWindowDisplayZoom(win, true);
});

function createWindow() {
  let initWidth = 1280;
  let initHeight = 800;
  try {
    const wa = screen.getPrimaryDisplay().workAreaSize;
    if (wa && wa.width && wa.height) {
      initWidth = Math.min(1366, Math.max(820, wa.width - 36));
      initHeight = Math.min(840, Math.max(580, wa.height - 36));
    }
  } catch (_) {}

  const win = new BrowserWindow({
    width: initWidth,
    height: initHeight,
    minWidth: 800,
    minHeight: 560,
    center: true,
    show: false, // تبدأ مخفية حتى يكتمل تجهيز splash.html (أقل من 50 ملي ثانية)
    paintWhenInitiallyHidden: true,
    autoHideMenuBar: false,
    icon: path.join(__dirname, '2222.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      // على الأجهزة الضعيفة: تبطئة الخلفية لتوفير المعالج — الميزات كاملة
      backgroundThrottling: effectiveWeakHost,
      enableWebSQL: false,
      spellcheck: false,
    }
  });

  const trustedAppDir = path.resolve(app.getAppPath()).toLowerCase();
  const trustedAppPrefix = trustedAppDir.endsWith(path.sep) ? trustedAppDir : trustedAppDir + path.sep;
  win.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== 'file:') {
        event.preventDefault();
        return;
      }
      const targetPath = path.resolve(fileURLToPath(parsed)).toLowerCase();
      if (targetPath !== trustedAppDir && !targetPath.startsWith(trustedAppPrefix)) {
        event.preventDefault();
      }
    } catch (_) {
      event.preventDefault();
    }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // تطبيق مقياس العرض التكيّفي عند تحميل كل صفحة وعند نقل النافذة بين الشاشات
  win.webContents.on('dom-ready', () => applyWindowDisplayZoom(win, false));
  win.webContents.on('did-finish-load', () => applyWindowDisplayZoom(win, false));

  let _displayMoveTimer = null;
  const scheduleAutoZoomRefresh = () => {
    if (_displayMoveTimer) clearTimeout(_displayMoveTimer);
    _displayMoveTimer = setTimeout(() => {
      if (!win.isDestroyed() && readDisplayZoomPref().mode === 'auto') {
        applyWindowDisplayZoom(win, false);
      }
    }, 220);
  };
  win.on('moved', scheduleAutoZoomRefresh);
  win.on('maximize', scheduleAutoZoomRefresh);
  win.on('unmaximize', scheduleAutoZoomRefresh);

  // 🛡️ Disable menu bar completely to prevent Alt key glitch
  Menu.setApplicationMenu(null);
  win.setMenuBarVisibility(false);
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;

    // 🔄 Ctrl+R - Reload
    if (input.control && (input.code === 'KeyR' || input.key === 'r' || input.key === 'R')) {
      win.reload();
      event.preventDefault();
      return;
    }

    // 🛠️ Ctrl+Shift+I - DevTools
    if (input.control && input.shift && (input.code === 'KeyI' || input.key === 'I' || input.key === 'i')) {
      win.webContents.toggleDevTools();
      event.preventDefault();
      return;
    }

    // 🔍 Ctrl + / Ctrl - / Ctrl 0 — تحكم فوري بمقياس العرض مع الحفظ التلقائي
    if (input.control && !input.alt) {
      if (input.code === 'Equal' || input.code === 'NumpadAdd' || input.key === '+' || input.key === '=') {
        const cur = win.webContents.getZoomFactor() || 1.0;
        const next = Math.min(1.35, Math.round((cur + 0.05) * 100) / 100);
        writeDisplayZoomPref({ mode: 'manual', factor: next });
        applyWindowDisplayZoom(win, true);
        event.preventDefault();
        return;
      }
      if (input.code === 'Minus' || input.code === 'NumpadSubtract' || input.key === '-') {
        const cur = win.webContents.getZoomFactor() || 1.0;
        const next = Math.max(0.75, Math.round((cur - 0.05) * 100) / 100);
        writeDisplayZoomPref({ mode: 'manual', factor: next });
        applyWindowDisplayZoom(win, true);
        event.preventDefault();
        return;
      }
      if (input.code === 'Digit0' || input.code === 'Numpad0' || input.key === '0') {
        writeDisplayZoomPref({ mode: 'auto', factor: 1.0 });
        applyWindowDisplayZoom(win, true);
        event.preventDefault();
        return;
      }
    }

    // 🖥️ F11 — تبديل وضع ملء الشاشة (مثالي لشاشات الكاشير)
    if (input.code === 'F11' || input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
      return;
    }

    // 🛡️ منع مفتاح Alt من تنشيط أي وظائف في النافذة قد تسبب فقدان التركيز
    if (input.key === 'Alt') {
      event.preventDefault();
      return;
    }
  });

  // ─── المرحلة 1: splash فورية — تظهر للمستخدم في أقل من ثانية ───────
  win.loadFile('splash.html').catch(() => {});

  // ─── المرحلة 2: في الخلفية — تحديد الصفحة الحقيقية وتحميلها ──────
  const loadStartupPage = async () => {
    try {
      const pageSpec = await licenseManager.resolveStartupPage();
      const qIdx = pageSpec.indexOf('?');
      if (qIdx >= 0) {
        const file = pageSpec.slice(0, qIdx);
        const qs = new URLSearchParams(pageSpec.slice(qIdx + 1));
        const query = {};
        qs.forEach((v, k) => { query[k] = v; });
        await win.loadFile(file, { query });
      } else {
        await win.loadFile(pageSpec);
      }
    } catch (e) {
      console.error('[License] startup page:', e.message);
      await win.loadFile('login.html').catch(() => {});
    }
  };

  // إعطاء واجهة المستخدم 250 جزء من الثانية لتتمكن من رسم (Paint) شاشة Splash
  // قبل بدء التحقق من الترخيص أو فتح قواعد البيانات (مما قد يستهلك بعض الوقت)
  setTimeout(loadStartupPage, 250);

  // إظهار وتكبير النافذة فور أن تصبح splash.html جاهزة للرسم (أقل من 50 ملي ثانية)
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      if (!win.isMaximized()) win.maximize();
      win.show();
      win.focus();
    }
  });

  mainWindow = win;
  win.on('closed', () => {
    if (_displayMoveTimer) { clearTimeout(_displayMoveTimer); _displayMoveTimer = null; }
    if (mainWindow === win) mainWindow = null;
    // نافذة واتساب المخفية (preventDefault على close) تمنع window-all-closed
    destroyWaNativeWindow();
    if (process.platform !== 'darwin' && BrowserWindow.getAllWindows().length === 0) {
      app.quit();
    }
  });
}

function setupLicenseIpc() {
  const dbPathFn = () => path.join(app.getPath('userData'), 'pos_database.json');

  licenseManager.init(app, dbPathFn);
  licenseManager.setLicenseChangeListener((ev) => {
    if (!ev) return;
    if (ev.hubIp) rememberDiscoveredHubIp(ev.hubIp);
    const activeLike = ['active', 'trial', 'grace'].includes(ev.status);
    if (!ev.cloudEnabled || !activeLike) {
      if (cloudEventWatcher) { cloudEventWatcher.stop(); cloudEventWatcher = null; }
      emitCurrentCloudStateToRenderers();
      return;
    }
    if (licenseManager.isThisDeviceHub()) {
      cloudHubEnrollRetryAt = 0;
      ensureCloudHubEnrollment().then((ok) => {
        if (ok) {
          ensureCloudEventWatcher();
          getCloudSyncManager().runFullSyncCycle({ manual: false }).catch(() => {});
        }
        emitCurrentCloudStateToRenderers();
      }).catch(() => {});
    } else {
      if (cloudRevokedByAdmin) {
        emitCurrentCloudStateToRenderers();
        return;
      }
      lastAutoEnrollAttemptAt = 0;
      const delayMs = ev.cloudChanged ? 2500 : 1200;
      setTimeout(() => {
        if (cloudRelinkInProgress || cloudRevokedByAdmin || !licenseManager.isCloudServiceEnabled()) return;
        const hasToken = Boolean(getCloudClient().load().accessToken);
        if (!hasToken) {
          tryAutoEnrollCloudViaHub({ manual: false }).catch(() => {});
        } else {
          ensureCloudEventWatcher();
          getCloudSyncManager().runFullSyncCycle({ manual: false }).catch(() => {});
          emitCurrentCloudStateToRenderers();
        }
      }, delayMs).unref?.();
    }
  });

  ipcMain.handle('license-get-device-id', async () => licenseManager.getDeviceId());
  ipcMain.handle('license-get-info', async () =>
    new Promise((resolve) => {
      setImmediate(() => {
        try {
          resolve({ ...licenseManager.getPublicInfo(), appVersion: app.getVersion() });
        } catch (e) {
          resolve({ deviceId: '—', status: 'none', statusLabel: '—', canLogin: false, appVersion: app.getVersion(), error: e.message });
        }
      });
    })
  );
  ipcMain.handle('license-evaluate-access', async () =>
    new Promise((resolve) => {
      setImmediate(() => {
        try {
          const a = licenseManager.evaluateAccess();
          resolve({ ok: a.ok, message: a.message, lock: a.lock });
        } catch (e) {
          resolve({ ok: false, message: e.message, lock: null });
        }
      });
    })
  );
  ipcMain.handle('license-get-trial-blob', () => licenseManager.cache.trialBlob || null);
  ipcMain.handle('license-start-trial', async (e, pkg) => {
    const r = await licenseManager.startTrial(pkg || {});
    if (r && r.success) {
      cloudHubEnrollRetryAt = 0;
      ensureCloudHubEnrollment().catch(() => {});
    }
    return { ...r, trialBlob: licenseManager.cache.trialBlob || null };
  });
  ipcMain.handle('license-request-permanent', async (e, pkg) =>
    licenseManager.requestPermanentActivation(pkg || {})
  );
  ipcMain.handle('license-request-extra-devices', async (e, pkg) =>
    licenseManager.requestExtraDevices(pkg || {})
  );
  ipcMain.handle('license-open-web-portal', async (event, data) => {
    if (!isTrustedMainWindow(event)) return { success: false, error: 'forbidden' };
    try {
      const intent = String((data && data.intent) || 'billing').trim();
      const locale = (data && data.locale) === 'en' ? 'en' : 'ar';
      const cloudState = getCloudClient().load();
      const handoff = await licenseManager.createWebHandoffUrl({
        intent,
        accessToken: cloudState.accessToken || '',
        locale,
      });
      await shell.openExternal(handoff.url);
      return { success: true, url: handoff.url, expiresAt: handoff.expiresAt };
    } catch (e) {
      return { success: false, error: e.message || 'handoff_failed' };
    }
  });
  ipcMain.handle('license-check-status', async () => {
    const r = await licenseManager.checkStatusFromCloud();
    if (r && r.success && r.found && ['active', 'trial', 'grace'].includes(r.status) && licenseManager.isCloudServiceEnabled()) {
      cloudHubEnrollRetryAt = 0;
      ensureCloudHubEnrollment().catch(() => {});
    }
    return r;
  });
  ipcMain.handle('license-refresh-manual', async () => {
    const r = await licenseManager.refreshLicenseManual();
    if (r && r.success && r.found && ['active', 'trial', 'grace'].includes(r.status) && licenseManager.isCloudServiceEnabled()) {
      cloudHubEnrollRetryAt = 0;
      ensureCloudHubEnrollment().catch(() => {});
    }
    return r;
  });
  ipcMain.handle('license-request-upgrade', async (e, data) =>
    licenseManager.requestUpgrade(data.clientDeviceId, data.hubDeviceId)
  );
  ipcMain.on('license-mark-setup-complete', (event, meta) => {
    licenseManager.markSetupComplete(meta || {});
  });
  ipcMain.on('update-restaurant-info', (event, info) => {
    licenseManager.updateRestaurantInfo(info);
  });
  ipcMain.handle('license-save-ls-trial-blob', async (e, blob) => {
    try {
      const p = path.join(app.getPath('userData'), 'license-ls-trial.json');
      await fs.promises.writeFile(p, JSON.stringify({ blob }), 'utf8');
      return true;
    } catch (err) {
      return false;
    }
  });
}

app.on('before-quit', () => {
  try {
    if (lanMeshCoordinator) lanMeshCoordinator.stop();
  } catch (_) {}
  try {
    licenseManager.recordShutdown();
    licenseManager.stopBackgroundWorker();
  } catch (_) {}
});

app.whenReady().then(() => {
  setupLicenseIpc();

  // ══════════════════════════════════════════════════════════════
  // 🚀 استراتيجية الفتح السريع — نفس نهج VS Code و Spotify و Discord
  //   المرحلة 1: النافذة تظهر فوراً (أولوية قصوى)
  //   المرحلة 2: الخدمات الثقيلة تبدأ في الخلفية بعد ظهور النافذة
  // ══════════════════════════════════════════════════════════════

  // ─── المرحلة 1: النافذة أولاً — بدون أي انتظار ────────────────
  createWindow();

  // إعادة ضبط مقياس العرض تلقائياً إذا تغيرت دقة الشاشة أو نسبة تكبير ويندوز
  try {
    screen.on('display-metrics-changed', () => {
      if (mainWindow && !mainWindow.isDestroyed() && readDisplayZoomPref().mode === 'auto') {
        applyWindowDisplayZoom(mainWindow, false);
      }
    });
  } catch (_) {}

  // ─── اختصارات النظام (Reload & DevTools) ──────────────────────
  try {
    // Ctrl+R - Reload
    globalShortcut.register('CommandOrControl+R', () => {
      const win = BrowserWindow.getFocusedWindow();
      if (win && !win.isDestroyed()) win.reload();
    });

    // Ctrl+Shift+I - DevTools
    const devOk = globalShortcut.register('CommandOrControl+Shift+I', () => {
      const focused = BrowserWindow.getFocusedWindow();
      if (focused && !focused.isDestroyed()) { focused.webContents.toggleDevTools(); return; }
      const list = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
      if (list.length) { list[0].webContents.toggleDevTools(); list[0].focus(); }
    });
    if (!devOk) console.warn('[MisterCasherPOS] اختصار Ctrl+Shift+I محجوز بتطبيق آخر');
  } catch (e) { console.warn('[MisterCasherPOS] globalShortcut:', e.message); }

  // ─── المرحلة 2: الخدمات الثقيلة في الخلفية ───────────────────
  // setImmediate: يضمن رسم النافذة أولاً ثم تبدأ الخدمات
  setImmediate(() => {
    // 🌐 UDP Network Sync — الأهم للمزامنة بين الأجهزة
    try { setupNetworkSync(); } catch (e) { console.error('[Startup] NetworkSync:', e.message); }

    // 🌍 HTTP Server — بعد 300ms + تشغيل محرّك المزامنة المحلية المشفّر (LAN Mesh)
    setTimeout(() => {
      try { setupHTTPServer(); } catch (e) { console.error('[Startup] HTTPServer:', e.message); }
      try { getLanMeshCoordinator().start(); } catch (e) { console.error('[Startup] LanMesh:', e.message); }
      setTimeout(() => { ensureCloudLanKeySynced(false).catch(() => {}); }, 2500).unref?.();
    }, 300);

    // ☁️ Google Drive IPC — بعد 600ms (لا يؤثر على الواجهة)
    setTimeout(() => {
      try {
        setupGoogleDriveIpc(ipcMain, app,
          () => path.join(app.getPath('userData'), 'pos_database.json')
        );
      } catch (e) { console.error('[Startup] GoogleDriveIpc:', e.message); }
    }, 600);

    // ⏰ المجدولات التلقائية — بعد 1200ms (أخف الخدمات تأثيراً)
    setTimeout(() => {
      try {
        startGoogleDriveAutoScheduler(
          app,
          () => path.join(app.getPath('userData'), 'pos_database.json'),
          BrowserWindow
        );
      } catch (e) { console.error('[Startup] DriveScheduler:', e.message); }
      try { startLocalDiskAutoScheduler(app, BrowserWindow); }
      catch (e) { console.error('[Startup] DiskScheduler:', e.message); }
    }, 1200);

    // 💬 إذا كان هذا الجهاز مرتبطاً بواتساب مسبقاً — افتح النافذة المخفية بصمت في الخلفية ليكون جاهزاً لتمرير رسائل المطعم فوراً
    setTimeout(() => {
      try {
        if (readLocalWaState().linked && !waNativeWin && !waClient) {
          console.log('[WA][AUTO] Local WhatsApp session linked on this device — pre-warming hidden window for restaurant auto-relay...');
          startNativeWaWindow();
        }
      } catch (e) { console.warn('[WA][AUTO] background pre-warm skipped:', e && e.message); }
    }, 5500).unref?.();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
// ============================================================
// Graceful Shutdown
// السبب الجذري لعدم إعادة الفتح: نافذة واتساب المخفية + مؤقتات UDP/WA
// تُبقي العملية حية؛ النسخة الجديدة تفشل في requestSingleInstanceLock وتُغلق فوراً.
// ============================================================
function destroyWaNativeWindow() {
  stopWaNativeMonitor();
  if (!waNativeWin || waNativeWin.isDestroyed()) {
    waNativeWin = null;
    waNativeReady = false;
    waNativeLoggedIn = false;
    return;
  }
  try {
    waNativeWin.removeAllListeners('close');
    waNativeWin.destroy();
  } catch (_) { }
  waNativeWin = null;
  waNativeReady = false;
  waNativeLoggedIn = false;
}

async function shutdownAllServices() {
  waManualStop = true;
  if (waRestartTimer) {
    clearTimeout(waRestartTimer);
    waRestartTimer = null;
  }
  if (peerPresenceInterval) {
    clearInterval(peerPresenceInterval);
    peerPresenceInterval = null;
  }
  if (localDiskAutoInterval) {
    clearInterval(localDiskAutoInterval);
    localDiskAutoInterval = null;
  }
  try { stopGoogleDriveAutoScheduler(); } catch (_) { }

  destroyWaNativeWindow();
  await teardownWaClient();

  try { globalShortcut.unregisterAll(); } catch (_) { }

  if (server) {
    try {
      await new Promise((resolve) => {
        server.close(() => resolve());
        setTimeout(resolve, 500);
      });
      console.log('[MisterCasherPOS] ✅ UDP server closed gracefully.');
    } catch (_) { }
    server = null;
  }

  if (httpServer) {
    try {
      await new Promise((resolve) => {
        httpServer.close(() => resolve());
        setTimeout(resolve, 500);
      });
      console.log('[MisterCasherPOS] ✅ HTTP server closed gracefully.');
    } catch (_) { }
    httpServer = null;
  }

  try { app.releaseSingleInstanceLock(); } catch (_) { }
  console.log('[MisterCasherPOS] 👋 App shutdown complete.');
}

app.on('before-quit', (event) => {
  if (shutdownDone) return;
  event.preventDefault();
  shutdownAllServices()
    .catch((e) => console.error('[MisterCasherPOS] Shutdown error:', e.message))
    .finally(() => {
      shutdownDone = true;
      app.quit();
    });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    destroyWaNativeWindow();
    app.quit();
  }
});

// --- WhatsApp Bot Integration (Auto-Start + QR Caching + Restaurant Auto-Relay) ---
let waClient = null;
let waReady = false;
let waCachedQR = null; // Store latest QR so settings page gets it instantly
let waRestartTimer = null;
let waManualStop = false;
let waInitializing = false;
let waInitStartedAt = 0;
let waInitFailures = 0;
let waNativeWin = null;
let waNativeReady = false;
let waNativeLoggedIn = false;
let waNativeMonitorTimer = null;
let waLocalStateCache = null;

function getWaLocalStatePath() {
  return path.join(app.getPath('userData'), 'wa-local-state.json');
}

function readLocalWaState() {
  if (waLocalStateCache && typeof waLocalStateCache === 'object') return waLocalStateCache;
  try {
    const raw = fs.readFileSync(getWaLocalStatePath(), 'utf8');
    const parsed = JSON.parse(raw);
    waLocalStateCache = { linked: Boolean(parsed && parsed.linked), updatedAt: Number(parsed && parsed.updatedAt) || 0 };
  } catch (_) {
    waLocalStateCache = { linked: false, updatedAt: 0 };
  }
  return waLocalStateCache;
}

function writeLocalWaState(linked) {
  const next = { linked: Boolean(linked), updatedAt: Date.now() };
  waLocalStateCache = next;
  try {
    durableWriteJsonSync(getWaLocalStatePath(), JSON.stringify(next, null, 2));
  } catch (e) {
    console.warn('[WA] Could not persist local WA state:', e && e.message);
  }
}

function isLocalWaLive() {
  return Boolean((waReady && waClient) || (waNativeLoggedIn && waNativeWin && !waNativeWin.isDestroyed()));
}

function isLocalWaAvailable() {
  return Boolean(isLocalWaLive() || readLocalWaState().linked);
}

function getAllLocalIpv4s() {
  const set = new Set(['127.0.0.1', 'localhost', '::1']);
  try {
    const ifaces = os.networkInterfaces();
    for (const list of Object.values(ifaces)) {
      for (const iface of (list || [])) {
        if (iface && iface.family === 'IPv4' && iface.address) set.add(String(iface.address).trim());
      }
    }
  } catch (_) {}
  return set;
}

function notifyWaMeshStateChanged() {
  try {
    if (lanMeshCoordinator) {
      if (typeof lanMeshCoordinator.broadcastBeacon === 'function') lanMeshCoordinator.broadcastBeacon();
      if (typeof lanMeshCoordinator.recomputeLeader === 'function') lanMeshCoordinator.recomputeLeader();
      if (typeof lanMeshCoordinator.syncNow === 'function') {
        lanMeshCoordinator.syncNow({ force: true }).catch(() => {});
      }
    }
  } catch (_) {}
}

function stopWaNativeMonitor() {
  if (waNativeMonitorTimer) {
    clearInterval(waNativeMonitorTimer);
    waNativeMonitorTimer = null;
  }
}

function startWaNativeMonitor() {
  stopWaNativeMonitor();
  const check = async () => {
    if (!waNativeWin || waNativeWin.isDestroyed()) {
      stopWaNativeMonitor();
      return;
    }
    try {
      const state = await waNativeWin.webContents.executeJavaScript(`(function(){
        var hasChats = !!document.querySelector('#pane-side, div[data-testid="chat-list"], div[data-tab="3"], #main footer');
        var hasQr = !!document.querySelector('[data-ref], canvas[aria-label*="QR"], [data-testid="qrcode"]');
        return { hasChats: hasChats, hasQr: hasQr };
      })()`).catch(() => null);
      if (!state) return;
      if (state.hasChats && !waNativeLoggedIn) {
        waNativeLoggedIn = true;
        waNativeReady = true;
        writeLocalWaState(true);
        console.log('[WA][NATIVE] ✅ Authenticated WhatsApp session confirmed on this device — advertising to restaurant LAN');
        BrowserWindow.getAllWindows().forEach((w) => {
          if (w && !w.isDestroyed() && w !== waNativeWin) w.webContents.send('wa-ready');
        });
        notifyWaMeshStateChanged();
      } else if (state.hasQr && !state.hasChats && (waNativeLoggedIn || readLocalWaState().linked)) {
        waNativeLoggedIn = false;
        writeLocalWaState(false);
        console.log('[WA][NATIVE] WhatsApp QR screen detected (session logged out on this device)');
        notifyWaMeshStateChanged();
      }
    } catch (_) {}
  };
  setTimeout(check, 2500).unref?.();
  waNativeMonitorTimer = setInterval(check, 4500);
  if (waNativeMonitorTimer.unref) waNativeMonitorTimer.unref();
}

async function teardownWaClient() {
  try {
    if (waClient) {
      if (waClient.pupBrowser) {
        await waClient.pupBrowser.close().catch(() => { });
      }
      await waClient.destroy().catch(() => { });
    }
  } catch (_) { }
  // إضافة انتظار بسيط للسماح لنظام التشغيل بتحرير ملفات القفل (Lockfiles)
  await new Promise(r => setTimeout(r, 1000));
  waClient = null;
  waReady = false;
  waCachedQR = null;
  waInitializing = false;
}

function scheduleWhatsAppRestart(reason, delayMs = 6000) {
  if (waManualStop) {
    console.log('[WA] Auto-restart skipped (manual stop):', reason);
    return;
  }
  if (waRestartTimer) return;
  // Only schedule restart if waManualStop is false AND we have waClient (meaning bot mode was active)
  // This prevents the bot from endlessly restarting on machines where it keeps failing
  console.log(`[WA] Scheduling auto-restart in ${delayMs}ms. Reason:`, reason);
  waRestartTimer = setTimeout(() => {
    waRestartTimer = null;
    if (!waClient && !waManualStop) startWhatsApp();
  }, delayMs);
}

// Find Chrome path (use installed Chrome for 10x faster startup)
function findChromePath() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    (process.env.LOCALAPPDATA || '') + '\\Google\\Chrome\\Application\\chrome.exe',
  ];
  const fs = require('fs');
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch (_) { }
  }
  return null;
}

// Core function: initialize WhatsApp client
function startWhatsApp() {
  waManualStop = false;
  waInitializing = true;
  waInitStartedAt = Date.now();
  // Don't restart if already running or connected
  if (waClient) {
    console.log('[WA] Already initialized, skipping.');
    return;
  }
  try {
    const { Client, LocalAuth } = require('whatsapp-web.js');
    const chromePath = findChromePath();

    const puppeteerConfig = {
      headless: true,
      // Important for large WA accounts or slow machines; avoids protocol timeouts during init/send.
      protocolTimeout: 300000,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--disable-gpu',
        '--no-first-run',
        '--no-zygote',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-default-apps',
        '--disable-sync',
        '--disable-translate',
        '--mute-audio',
        '--safebrowsing-disable-auto-update',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--disable-ipc-flooding-protection',
        '--memory-pressure-off',
        // Keep a reasonable memory ceiling; too low can cause random "zombie" behavior on big accounts.
        '--js-flags=--max-old-space-size=512',
        // NOTE: --single-process removed — caused Chrome instability on some machines
      ],
    };

    if (chromePath) {
      puppeteerConfig.executablePath = chromePath;
      console.log('[WA] Using installed Chrome:', chromePath);
    } else {
      console.log('[WA] Chrome not found, using bundled Chromium');
    }

    const useRemoteVersion = waInitFailures < 3;
    const waClientConfig = {
      authStrategy: new LocalAuth({
        clientId: 'pos-main-client',
        dataPath: path.join(app.getPath('userData'), 'wa_sessions')
      }),
      puppeteer: puppeteerConfig,
      authTimeoutMs: 0,
      qrMaxRetries: 10, // Gives user 10 refresh cycles (~3+ minutes) to get their phone ready
      restartOnAuthFail: false,
    };
    if (useRemoteVersion) {
      waClientConfig.webVersionCache = {
        type: 'remote',
        // Newer WA Web versions tend to be more stable with recent whatsapp-web.js releases.
        remotePath: 'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.3000.1030410331-alpha.html'
      };
    } else {
      console.warn('[WA] Falling back to default web version cache after repeated init failures.');
    }
    waClient = new Client(waClientConfig);

    waReady = false;
    waCachedQR = null;
    let _forcedReadyTimer = null;

    waClient.on('qr', (qr) => {
      console.log('[WA] QR code ready - cached for instant display');
      waInitializing = false;
      waCachedQR = qr;
      BrowserWindow.getAllWindows().forEach(win => win.webContents.send('wa-qr', qr));
    });

    waClient.on('authenticated', () => {
      console.log('[WA] Authenticated! Starting forced-ready timer...');
      waCachedQR = null;
      BrowserWindow.getAllWindows().forEach(win => win.webContents.send('wa-authenticated'));

      // Failsafe: if 'ready' never fires within 35s after auth, force-send ready anyway
      // (happens on slow machines where Chrome takes long to finalize WA Web session)
      _forcedReadyTimer = setTimeout(() => {
        if (!waReady && waClient) {
          console.log('[WA] Forcing ready state after 35s timeout — authenticated but ready event was delayed');
          waReady = true;
          BrowserWindow.getAllWindows().forEach(win => win.webContents.send('wa-ready'));
        }
      }, 35000);
    });

    waClient.on('ready', () => {
      console.log('[WA] Client is READY!');
      if (_forcedReadyTimer) clearTimeout(_forcedReadyTimer); // Cancel failsafe if ready fires normally
      waReady = true;
      waCachedQR = null;
      waInitializing = false;
      waInitFailures = 0;
      writeLocalWaState(true);
      BrowserWindow.getAllWindows().forEach(win => {
        if (win && !win.isDestroyed() && win !== waNativeWin) win.webContents.send('wa-ready');
      });
      notifyWaMeshStateChanged();
    });

    // Heartbeat: detect "zombie" sessions (connected but not working) and recover automatically.
    // If getState fails/returns null repeatedly, reinitialize.
    let _hbFailures = 0;
    let _hbStuckCount = 0;
    let _lastState = null;
    const _hbTimer = setInterval(async () => {
      try {
        if (!waClient) return;
        const st = await waClient.getState().catch(() => null);

        if (!st) {
          _hbFailures += 1;
          if (_hbFailures >= 3) {
            console.warn('[WA] Heartbeat failed 3x -> reinitializing WhatsApp session...');
            clearInterval(_hbTimer);
            await teardownWaClient();
            scheduleWhatsAppRestart('heartbeat_failed', 2500);
          }
          return;
        }

        _hbFailures = 0;

        // كشف الجلسات العالقة: نفس الحالة تتكرر بدون تغيير
        if (st === _lastState) {
          _hbStuckCount++;
          if (_hbStuckCount >= 6) { // بعد 90 ثانية (6 * 15) من نفس الحالة
            console.warn('[WA] Session appears stuck on state:', st, '- Force refreshing...');

            // محاولة إعادة تنشيط الجلسة أولاً
            try {
              // إرسال حدث فارغ لإجبار واتساب على التحديث
              await waClient.pupPage.evaluate(() => {
                window.dispatchEvent(new Event('resize'));
              }).catch(() => { });

              console.log('[WA] Force refresh triggered, waiting for recovery...');
              _hbStuckCount = 0;
            } catch (e) {
              // إذا فشل التنشيط، إعادة تشغيل كاملة
              console.warn('[WA] Force refresh failed, restarting session...');
              clearInterval(_hbTimer);
              await teardownWaClient();
              scheduleWhatsAppRestart('stuck_session', 2000);
            }
          }
        } else {
          _hbStuckCount = 0;
          _lastState = st;
        }

        // تحديث waReady إذا كانت الحالة CONNECTED
        if (st === 'CONNECTED' && !waReady) {
          console.log('[WA] Heartbeat detected CONNECTED state, updating ready flag');
          waReady = true;
          BrowserWindow.getAllWindows().forEach(win => win.webContents.send('wa-ready'));
        }
      } catch (e) {
        _hbFailures += 1;
      }
    }, 15000);

    waClient.on('auth_failure', (msg) => {
      console.error('[WA] Auth failure:', msg);
      if (_forcedReadyTimer) clearTimeout(_forcedReadyTimer);
      waReady = false;
      waClient = null;
      waCachedQR = null;
      waInitializing = false;
      waInitFailures += 1;
      BrowserWindow.getAllWindows().forEach(win => win.webContents.send('wa-disconnected', msg));
      scheduleWhatsAppRestart(`auth_failure: ${msg}`, 8000);
    });

    waClient.on('disconnected', (reason) => {
      console.log('[WA] Disconnected:', reason);
      if (_forcedReadyTimer) clearTimeout(_forcedReadyTimer);
      waReady = false;
      waClient = null;
      waCachedQR = null;
      waInitializing = false;
      waInitFailures += 1;
      BrowserWindow.getAllWindows().forEach(win => win.webContents.send('wa-disconnected', reason));
      scheduleWhatsAppRestart(`disconnected: ${reason}`, 6000);
    });

    console.log('[WA] Initializing in background...');
    waClient.initialize().catch(e => {
      console.error('[WA] Initialize error:', e);
      waClient = null;
      waInitializing = false;
      waInitFailures += 1;
      BrowserWindow.getAllWindows().forEach(win => win.webContents.send('wa-disconnected', e.toString()));
      const msg = String(e?.message || e || '');
      const isDetachedFrame = msg.toLowerCase().includes('frame was detached');
      scheduleWhatsAppRestart(`initialize_error: ${msg}`, isDetachedFrame ? 4000 : 10000);
    });

  } catch (e) {
    console.error('[WA] Fatal error:', e);
    waClient = null;
    waInitializing = false;
    waInitFailures += 1;
  }
}

// Renderer asks: what is the current status?
ipcMain.on('wa-check-status', (event) => {
  if (isLocalWaLive()) {
    event.sender.send('wa-ready');
  } else if (waCachedQR) {
    event.sender.send('wa-qr', waCachedQR);
  } else if (waClient || waInitializing || readLocalWaState().linked) {
    if (readLocalWaState().linked && !waNativeWin && !waClient) {
      startNativeWaWindow();
    }
    if (waInitializing && waInitStartedAt && (Date.now() - waInitStartedAt) > 60000) {
      console.warn('[WA] Init appears stuck >60s. Reinitializing...');
      teardownWaClient().finally(() => startWhatsApp());
    }
    event.sender.send('wa-still-loading');
  } else {
    const remotePeers = (lanMeshCoordinator && typeof lanMeshCoordinator.getWaReadyPeers === 'function')
      ? lanMeshCoordinator.getWaReadyPeers()
      : [];
    if (remotePeers.length > 0) {
      event.sender.send('wa-remote-ready', { peer: remotePeers[0], peers: remotePeers });
    } else {
      event.sender.send('wa-disconnected');
    }
  }
});

ipcMain.handle('wa-get-network-status', async () => {
  const remotePeers = (lanMeshCoordinator && typeof lanMeshCoordinator.getWaReadyPeers === 'function')
    ? lanMeshCoordinator.getWaReadyPeers()
    : [];
  return {
    localLinked: isLocalWaAvailable(),
    localLive: isLocalWaLive(),
    localHostname: os.hostname() || 'POS',
    localIp: getLocalIP(),
    remotePeers,
    activePeer: remotePeers[0] || null,
  };
});

// New: Explicit wait for WA ready state (useful before sending)
ipcMain.handle('wa-wait-ready', async (event, timeout = 30000) => {
  if (waReady && waClient) {
    return { ready: true, state: 'CONNECTED' };
  }

  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (waReady && waClient) {
      return { ready: true, state: 'CONNECTED' };
    }

    // تحقق من الحالة الفعلية
    if (waClient) {
      try {
        const state = await waClient.getState().catch(() => null);
        if (state === 'CONNECTED') {
          waReady = true;
          return { ready: true, state: 'CONNECTED' };
        }
      } catch (e) {
        // تجاهل
      }
    }

    await new Promise(resolve => setTimeout(resolve, 500));
  }

  return { ready: false, state: waClient ? 'LOADING' : 'NOT_INITIALIZED' };
});

// Manual trigger from renderer (button press)
ipcMain.on('wa-start', (event) => {
  if (waReady && waClient) {
    event.sender.send('wa-ready');
    return;
  }
  if (waCachedQR) {
    event.sender.send('wa-qr', waCachedQR);
    return;
  }
  if (waClient) {
    event.sender.send('wa-still-loading');
    return;
  }
  startWhatsApp();
  event.sender.send('wa-still-loading');
});

// Disconnect: destroy session + clear credentials folder
ipcMain.on('wa-disconnect', async () => {
  console.log('[WA] Disconnecting and clearing session...');
  waManualStop = true;
  if (waRestartTimer) {
    clearTimeout(waRestartTimer);
    waRestartTimer = null;
  }

  stopWaNativeMonitor();
  waNativeLoggedIn = false;
  writeLocalWaState(false);

  if (waNativeWin) {
    try {
      await waNativeWin.webContents.session.clearStorageData();
      waNativeWin.destroy();
    } catch (e) { }
    waNativeWin = null;
    waNativeReady = false;
  }

  try { if (waClient) await waClient.logout().catch(() => { }); } catch (e) { }
  await teardownWaClient();
  // Delete session folder so next start requires fresh QR
  try {
    const sessionDir = path.join(app.getPath('userData'), 'wa_sessions');
    if (fs.existsSync(sessionDir)) {
      fs.rmSync(sessionDir, { recursive: true, force: true });
      console.log('[WA] Session folder cleared.');
    }
  } catch (e) { console.error('[WA] Could not clear session folder:', e.message); }
  notifyWaMeshStateChanged();
  BrowserWindow.getAllWindows().forEach(win => {
    if (win && !win.isDestroyed() && win !== waNativeWin) win.webContents.send('wa-disconnected', 'manual_disconnect');
  });
});

// Refresh: destroy and restart without clearing session (keeps QR if already scanned)
ipcMain.on('wa-refresh', async () => {
  console.log('[WA] Refreshing WhatsApp connection...');
  waManualStop = true;
  if (waRestartTimer) {
    clearTimeout(waRestartTimer);
    waRestartTimer = null;
  }

  if (waNativeWin) {
    waNativeWin.reload();
    setTimeout(() => {
      waNativeReady = true;
      BrowserWindow.getAllWindows().forEach(win => {
        if (win !== waNativeWin && !win.isDestroyed()) win.webContents.send('wa-ready');
      });
    }, 4500);
    return;
  }

  await teardownWaClient();
  // التأخير كان 1.5 ثانية فقط، وهو غير كافٍ لنظام ويندوز لفك القفل عن مجلد userDataDir
  // تمت زيادة الوقت إلى 4.5 ثوانٍ لضمان الإغلاق الكامل
  setTimeout(() => {
    waManualStop = false;
    startWhatsApp();
  }, 4500);
});

/** إرسال فعلي عبر جلسة واتساب على هذا الجهاز */
async function deliverWhatsAppMessage(data) {
  // تحقق ديناميكي من جاهزية واتساب قبل الإرسال
  if (!waClient) return { ok: false, error: 'no_client', code: 'NO_CLIENT' };

  // انتظار ذكي حتى يصبح واتساب جاهزاً (بدلاً من المهلة الزمنية الثابتة)
  if (!waReady) {
    console.log('[WA] Not ready yet, waiting for ready state...');
    const maxWait = 60000; // حد أقصى 60 ثانية
    const checkInterval = 500; // تحقق كل نصف ثانية
    let waited = 0;

    while (!waReady && waited < maxWait) {
      await new Promise(resolve => setTimeout(resolve, checkInterval));
      waited += checkInterval;

      // تحقق إضافي من حالة الجلسة
      try {
        const state = await waClient.getState().catch(() => null);
        if (state === 'CONNECTED' && !waReady) {
          console.log('[WA] State is CONNECTED, marking as ready');
          waReady = true;
          break;
        }
      } catch (e) {
        // تجاهل الأخطاء أثناء الانتظار
      }
    }

    if (!waReady) {
      console.warn('[WA] Timeout waiting for ready state after', maxWait, 'ms');
      return { ok: false, error: 'not_ready_timeout', code: 'NOT_READY_TIMEOUT' };
    }
    console.log('[WA] Ready state achieved after', waited, 'ms');
  }
  try {
    const { MessageMedia } = require('whatsapp-web.js');
    const number = data.number;
    const text = data.text;

    // Normalize phone format robustly (supports Arabic/Indic numerals too)
    const toEnglishDigits = (v) =>
      String(v || '')
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

    let chatId = toEnglishDigits(number).replace(/[^0-9]/g, '');
    if (chatId.startsWith('00966')) chatId = chatId.substring(2); // 00966xxxx -> 966xxxx
    if (chatId.startsWith('9660')) chatId = '966' + chatId.substring(4); // 96605xxxx -> 9665xxxx
    if (chatId.startsWith('05')) chatId = '966' + chatId.substring(1); // 05xxxx -> 9665xxxx
    if (chatId.startsWith('5') && chatId.length === 9) chatId = '966' + chatId; // 5xxxxxxxx -> 9665xxxxxxxx
    if (!chatId.endsWith('@c.us')) chatId += '@c.us';

    try {
      const registered = await waClient.getNumberId(chatId);
      if (registered) {
        chatId = registered._serialized;
      } else {
        // getNumberId can intermittently return null even for valid numbers.
        // Continue with normalized chatId instead of failing immediately.
        console.warn('WhatsApp Number check returned null, sending directly:', chatId);
      }
    } catch (e) {
      // Verification may fail transiently; fallback to direct send attempt.
      console.warn('Error verifying number, fallback to direct send:', e?.message || e);
    }

    if (data.image) {
      const parts = data.image.split(',');
      if (!parts[0] || !parts[1]) {
        return { ok: false, error: 'invalid_image_payload', code: 'INVALID_IMAGE_PAYLOAD' };
      }
      const m = parts[0].match(/:(.*?);/);
      if (!m || !m[1]) {
        return { ok: false, error: 'invalid_image_mime', code: 'INVALID_IMAGE_MIME' };
      }
      const mime = m[1];
      const b64 = parts[1];
      const media = new MessageMedia(mime, b64, 'voucher.jpg');
      await waClient.sendMessage(chatId, media, { caption: text });
    } else {
      await waClient.sendMessage(chatId, text);
    }
    console.log('WhatsApp message/media sent to ' + chatId);
    return { ok: true, chatId };
  } catch (e) {
    console.error('Failed to send WA message:', e);
    return { ok: false, error: e?.message || 'send_failed', code: e?.name || 'SEND_FAILED' };
  }
}

function relayWaHttp(host, payload, port = HTTP_PORT) {
  return new Promise((resolve) => {
    const postData = JSON.stringify(payload);
    const lanKey = licenseManager.isThisDeviceHub() ? getOrCreateHubLanKey() : loadLanLink().lanKey;
    const authHeaders = (lanKey && /^[0-9a-f]{64}$/i.test(lanKey))
      ? buildLanAuthHeaders(lanKey, licenseManager.getDeviceId(), 'POST', '/wa-relay')
      : {};
    const req = http.request(
      {
        hostname: host,
        port: Number(port) || HTTP_PORT,
        path: '/wa-relay',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData, 'utf8'),
          ...authHeaders,
        },
        timeout: 120000,
      },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            resolve({ ok: false, error: body || 'bad_response' });
          }
        });
      }
    );
    req.on('error', (e) => resolve({ ok: false, error: e.message }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, error: 'timeout' });
    });
    req.write(postData);
    req.end();
  });
}
// Handle sending messages from any renderer window (محلياً أو عبر جهاز مركزي على الشبكة)
// ── نافذة واتساب المخفية (وضع النافذة الداخلية) ──────────────────────────

ipcMain.on('wa-show-window', (event, phoneUrl) => {
  if (waNativeWin) {
    if (phoneUrl) waNativeWin.loadURL(phoneUrl);
    waNativeWin.setOpacity(1);
    waNativeWin.show();
    waNativeWin.focus();
  } else {
    startNativeWaWindow(phoneUrl);
    if (waNativeWin) {
      waNativeWin.setOpacity(1);
      waNativeWin.show();
      waNativeWin.focus();
    }
  }
});

function startNativeWaWindow(initialUrl) {
  if (waNativeWin) {
    waNativeWin.show();
    if (initialUrl && initialUrl.startsWith('https://')) waNativeWin.loadURL(initialUrl, { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' });
    return;
  }

  waNativeReady = false;

  waNativeWin = new BrowserWindow({
    width: 1024,
    height: 768,
    show: false,
    opacity: 0,
    title: 'واتساب - نافذة الإرسال',
    webPreferences: {
      partition: 'persist:whatsapp',
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false
    }
  });

  waNativeWin.setSkipTaskbar(true);
  waNativeWin.setMenu(null);
  // رفع حد المستمعين لتجنب تحذير MaxListenersExceededWarning
  waNativeWin.webContents.setMaxListeners(30);

  waNativeWin.loadURL(initialUrl || 'https://web.whatsapp.com', {
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
  });

  waNativeWin.on('close', (e) => {
    e.preventDefault();
    waNativeWin.setOpacity(0);
    waNativeWin.hide();
  });

  // ── التجاوز الإجباري لأي نافذة تأكيد "هل تريد المغادرة؟" لمنع ERR_ABORTED (-3) ──
  waNativeWin.webContents.on('will-prevent-unload', (event) => {
    event.preventDefault();
  });

  waNativeWin.webContents.on('did-finish-load', () => {
    waNativeReady = true;
    startWaNativeMonitor();
  });
}
// ───────────────────────────────────────────────────────────────────────────

let waMessageQueue = [];
let isWaProcessing = false;
let waLastSentCache = new Map(); // { key: phone-text, value: timestamp }

function enqueueRelayedWhatsAppMessage(payload) {
  return new Promise((resolve) => {
    const data = {
      ...(payload || {}),
      _fromRelay: true,
      wa_mode: (waReady && waClient) ? 'client' : 'bot',
    };
    waMessageQueue.push({ event: null, data, resolve });
    processWaQueue();
  });
}

async function processWaQueue() {
  if (isWaProcessing || waMessageQueue.length === 0) return;
  isWaProcessing = true;

  try {
    while (waMessageQueue.length > 0) {
      const item = waMessageQueue.shift();
      const { event, data, resolve } = item;
      
      // التنظيف الدوري للكاش (إزالة ما هو أقدم من 30 ثانية)
      const now = Date.now();
      for (const [k, ts] of waLastSentCache.entries()) {
        if (now - ts > 30000) waLastSentCache.delete(k);
      }

      let result = null;
      try {
        result = await handleWaSendMessage(event, data);
      } catch (e) {
        result = { success: false, error: (e && e.message) || 'send_failed' };
      }
      if (typeof resolve === 'function') {
        try {
          resolve({
            ok: Boolean(result && result.success),
            error: result && result.error ? result.error : undefined,
            relayedBy: os.hostname() || 'POS',
          });
        } catch (_) {}
      }

      // ─── زيادة وقت الانتظار بين الرسائل لمنع Race Condition ───
      const waitTime = data && data.image ? 6000 : 4000;
      console.log(`[WA][QUEUE] Waiting ${waitTime}ms before next message...`);
      await new Promise(r => setTimeout(r, waitTime));
    }
  } finally {
    isWaProcessing = false;
  }
}

ipcMain.on('wa-send-message', (event, data) => {
  if (!data || !data.number) return;

  // ── منع التكرار في قائمة الانتظار ──
  const dedupeKey = `${data.number}-${(data.text || '').trim()}`;
  const now = Date.now();
  
  if (waLastSentCache.has(dedupeKey)) {
    const lastTime = waLastSentCache.get(dedupeKey);
    if (now - lastTime < 15000) { // منع التكرار خلال 15 ثانية
      console.warn(`[WA][QUEUE] Duplicate message detected for ${data.number}, ignoring.`);
      return;
    }
  }

  // التحقق من وجود نفس الرسالة حالياً في الطابور
  const existsInQueue = waMessageQueue.find(item => {
    return item.data.number === data.number && (item.data.text || '').trim() === (data.text || '').trim();
  });
  if (existsInQueue) {
    console.warn(`[WA][QUEUE] Message already in queue for ${data.number}, ignoring.`);
    return;
  }

  waLastSentCache.set(dedupeKey, now);
  waMessageQueue.push({ event, data });
  processWaQueue();
});

function normalizePhoneNumber(input) {
  const toEn = (v) => String(v || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

  let phone = toEn(input).replace(/[^0-9]/g, '');
  if (phone.startsWith('00966')) phone = phone.substring(2);
  if (phone.startsWith('9660')) phone = '966' + phone.substring(4);
  if (phone.startsWith('05')) phone = '966' + phone.substring(1);
  if (phone.startsWith('5') && phone.length === 9) phone = '966' + phone;
  return phone;
}

function isValidImageData(dataImage) {
  return (
    typeof dataImage === 'string' &&
    dataImage.startsWith('data:image/') &&
    dataImage.includes('base64,') &&
    dataImage.length > 200
  );
}

async function waitForChatLoaded(win) {
  return await win.webContents.executeJavaScript(`
    new Promise(r => {
      let n = 0;
      const MAX_WAIT = 1200; // 10 minutes (1200 × 500ms)
      const t = setInterval(() => {
        n++;
        // نتحقق من وجود قائمة الدردشات (#pane-side) أو حقل الإدخال
        const chatList = document.querySelector('#pane-side, #main footer, footer div[contenteditable="true"]');
        if (chatList) {
          clearInterval(t);
          r(true);
        } else if (n > MAX_WAIT) {
          clearInterval(t);
          r(false);
        } else if (n % 60 === 0) {
          // سجّل كل 30 ثانية
          console.log('[WA] Still waiting for chat list... ' + (n/2) + 's elapsed');
        }
      }, 500);
    })
  `);
}


async function waitForTextToStabilize(win) {
  return await win.webContents.executeJavaScript(`
    new Promise(r => {
      let n = 0;
      const maxAttempts = 60;
      const t = setInterval(() => {
        n++;
        const b = document.querySelector('footer div[contenteditable="true"]') ||
                  document.querySelector('div[contenteditable="true"]');
        if (b && b.innerText && b.innerText.trim().length > 0) {
          const initialText = b.innerText.trim();
          setTimeout(() => {
            const currentText = b.innerText ? b.innerText.trim() : '';
            if (currentText === initialText && currentText.length > 0) {
              clearInterval(t);
              r(true);
            }
          }, 300);
        } else if (n >= maxAttempts) {
          clearInterval(t);
          r(false);
        }
      }, 250);
    })
  `);
}

async function waitForActualImagePreview(win) {
  return await win.webContents.executeJavaScript(`
    new Promise(resolve => {
      let attempts = 0;
      const maxAttempts = 40; // 10 seconds

      const interval = setInterval(() => {
        attempts++;

        const images = Array.from(document.querySelectorAll('img[src^="blob:"]'));

        const validImage = images.find(img => {
          const rect = img.getBoundingClientRect();

          // تجاهل الصور الصغيرة أو القديمة
          return (
            rect.width > 150 &&
            rect.height > 150 &&
            img.draggable === true &&
            !img.closest('[data-testid^="msg-"]') // ليست رسالة قديمة
          );
        });

        if (validImage) {
          clearInterval(interval);
          resolve('IMAGE_PREVIEW_FOUND');
        }

        if (attempts >= maxAttempts) {
          clearInterval(interval);
          resolve('NO_IMAGE_PREVIEW');
        }
      }, 250);
    })
  `);
}

async function clickSendButtonForImage(win) {
  return await win.webContents.executeJavaScript(`
    new Promise(resolve => {
      let attempts = 0;
      const maxAttempts = 48; // 12 seconds

      const isVisible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const s = window.getComputedStyle(el);
        return (
          r.width > 40 &&
          r.height > 40 &&
          s.display !== 'none' &&
          s.visibility !== 'hidden' &&
          s.opacity !== '0'
        );
      };

      const hasRealPreview = () => {
        // ✅ التحقق الصحيح: البحث عن blob image و ::after على نفس الحاوية
        
        // البحث عن حاويات المعاينة المحتملة
        var previewContainers = Array.from(
          document.querySelectorAll(
            'footer, footer[role="contentinfo"], ' +
            'div[role="dialog"], div[aria-modal="true"], ' +
            '[data-lexical-editor], [data-testid="compose-panel"], ' +
            '[data-testid="media-editor"]'
          )
        );

        for (var container of previewContainers) {
          // 1️⃣ التحقق من وجود صورة blob داخل الحاوية
          var hasBlobImage = !!container.querySelector('img[src^="blob:"]');
          
          // 2️⃣ التحقق من وجود ::after ظاهر على الحاوية نفسها
          var afterStyle = window.getComputedStyle(container, '::after');
          var hasAfterPseudo = (
            afterStyle &&
            afterStyle.content &&
            afterStyle.content !== 'none' &&
            afterStyle.content !== 'normal' &&
            afterStyle.display !== 'none' &&
            afterStyle.visibility !== 'hidden' &&
            afterStyle.opacity !== '0'
          );
          
          // 3️⃣ التحقق من وجود صور data URI
          var hasDataImage = !!container.querySelector('img[src^="data:"]');
          
          // 4️⃣ التحقق من canvas
          var hasCanvas = Array.from(container.querySelectorAll('canvas')).some(isVisible);
          
          // ✅ إذا وجد أي من هذه العلامات → المعاينة موجودة
          if (hasBlobImage || hasAfterPseudo || hasDataImage || hasCanvas) {
            return true;
          }
        }

        // ── fallback: البحث عن صور مرئية كبيرة في منطقة المحرر ──
        var composer = document.querySelector('div[contenteditable="true"]')?.closest('[data-lexical-editor]');
        if (composer) {
          var allImages = Array.from(composer.querySelectorAll('img'));
          for (var img of allImages) {
            var rect = img.getBoundingClientRect();
            // إذا وجدت صورة كبيرة (>80x80) في المحرر → هي المعاينة
            if (rect.width > 80 && rect.height > 80) {
              return true;
            }
          }
        }

        return false;
      };

      var t = setInterval(() => {
        attempts++;
        if (hasRealPreview()) {
          clearInterval(t);
          resolve('IMAGE_PREVIEW_FOUND');
        } else if (attempts >= maxAttempts) {
          clearInterval(t);
          resolve('NO_IMAGE_PREVIEW');
        }
      }, 250);
    })
  `);
}

async function clickSendButtonForImage(win) {
  return await win.webContents.executeJavaScript(`
    (function(){
      // ✅ البحث عن زر الإرسال بالـ selectors الحديثة
      var svgSendTitle = Array.from(document.querySelectorAll('svg title')).find(function(t) {
        var txt = (t.textContent || '').trim();
        return txt === 'ic-send-filled' || txt === 'wds-ic-send-filled';
      });
      var sendBtn =
        // الطريقة 1: التحديث الجديد (svg title ic-send-filled و aria-label الجديد)
        svgSendTitle?.closest('div[role="button"], button') ||
        document.querySelector('div[role="button"][aria-label="إرسال العنصر المحدد"]') ||
        document.querySelector('div[role="button"][aria-label="Send selected item"]') ||
        document.querySelector('[aria-label="إرسال العنصر المحدد"]') ||
        // الطريقة 2: الوسم wds-ic-send-filled / ic-send-filled
        document.querySelector('[data-icon="ic-send-filled"]')?.closest('div[role="button"], button') ||
        document.querySelector('[data-icon="wds-ic-send-filled"]')?.closest('div[role="button"], button') ||
        document.querySelector('[data-testid="wds-ic-send-filled"]')?.closest('div[role="button"], button') ||
        // الطريقة 3: الأيقونة القديمة
        document.querySelector('span[data-icon="send"]')?.closest('button') ||
        document.querySelector('span[data-icon="send"]')?.closest('div[role="button"]') ||
        // الطريقة 4: data-testid
        document.querySelector('[data-testid="send"]') ||
        // الطريقة 5: aria-label
        document.querySelector('[aria-label="إرسال"]') ||
        document.querySelector('[aria-label="Send"]');
      
      if (sendBtn) {
        var rect = sendBtn.getBoundingClientRect();
        console.log('[WA][WEB] Send button found at:', rect.left, rect.top);
        
        // الضغط على الزر
        sendBtn.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true, view: window}));
        sendBtn.dispatchEvent(new MouseEvent('mouseup', {bubbles: true, cancelable: true, view: window}));
        sendBtn.click();
        return "CLICKED_SEND_BUTTON";
      }
      
      return "SEND_BUTTON_NOT_FOUND";
    })();
  `);
}

async function clickSendButtonForText(win) {
  return await win.webContents.executeJavaScript(`
    (function(){
      // البحث عن زر الإرسال بالـ selectors الحديثة
      var svgSendTitle = Array.from(document.querySelectorAll('svg title')).find(function(t) {
        var txt = (t.textContent || '').trim();
        return txt === 'ic-send-filled' || txt === 'wds-ic-send-filled';
      });
      var icon =
        svgSendTitle ||
        document.querySelector('[data-icon="ic-send-filled"]') ||
        document.querySelector('[data-icon="wds-ic-send-filled"]') ||
        document.querySelector('[data-testid="wds-ic-send-filled"]') ||
        document.querySelector('span[data-icon="send"]') ||
        document.querySelector('div[role="button"][aria-label="إرسال العنصر المحدد"]') ||
        document.querySelector('[aria-label="إرسال"]') ||
        document.querySelector('[aria-label="Send"]');
      
      if (icon) {
        var btn = icon.closest('button') || icon.closest('div[role="button"]') || icon.parentElement;
        if (btn) {
          btn.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true, view: window}));
          btn.dispatchEvent(new MouseEvent('mouseup', {bubbles: true, cancelable: true, view: window}));
          btn.click();
          return "CLICKED_SEND_BUTTON";
        }
        return "ICON_FOUND_BUT_NO_BUTTON_PARENT";
      }
      return "ICON_NOT_FOUND";
    })();
  `);
}

async function waitForUploadToFinish(win) {
  return await win.webContents.executeJavaScript(`
    new Promise(resolve => {
      let n = 0;
      const check = setInterval(() => {
        n++;
        const clock = document.querySelector('span[data-icon="msg-time"]');
        const preview = document.querySelector('div[data-testid="image-preview"]');
        if (!clock && !preview) {
          clearInterval(check);
          resolve(true);
        } else if (n > 60) {
          clearInterval(check);
          resolve(false);
        }
      }, 500);
    });
  `);
}

function probePeerWaQuick(host, port = HTTP_PORT, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const req = http.request({ hostname: host, port: Number(port) || HTTP_PORT, path: '/', method: 'GET', timeout: timeoutMs }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve({ reachable: true, waReady: Boolean(parsed && parsed.waReady), hostname: parsed && parsed.hostname });
        } catch (_) {
          resolve({ reachable: false, waReady: false });
        }
      });
    });
    req.on('error', () => resolve({ reachable: false, waReady: false }));
    req.on('timeout', () => { req.destroy(); resolve({ reachable: false, waReady: false }); });
    req.end();
  });
}

async function tryRelayWhatsAppOverLan(data, targetRaw, hasImage) {
  const localIps = getAllLocalIpv4s();
  const seen = new Set();
  const candidates = [];
  const pushCand = (ip, port, hostname, priority) => {
    const clean = normalizeLanIp(ip);
    if (!clean || localIps.has(clean) || seen.has(clean)) return;
    seen.add(clean);
    candidates.push({ ip: clean, port: Number(port) || HTTP_PORT, hostname: hostname || clean, priority });
  };

  // 1. Live restaurant peers that explicitly advertised WhatsApp linked (Hub OR Secondary!)
  if (lanMeshCoordinator && typeof lanMeshCoordinator.getWaReadyPeers === 'function') {
    for (const p of lanMeshCoordinator.getWaReadyPeers()) {
      pushCand(p.ip, p.httpPort, p.hostname, 1);
    }
  }
  // 2. Manual waHubIp from settings (if configured)
  if (data && data.waHubIp) {
    pushCand(data.waHubIp, HTTP_PORT, data.waHubIp, 2);
  }
  // 3. Discovered Hub IP & any other alive peers in the same restaurant mesh
  if (lastDiscoveredHubIp) {
    pushCand(lastDiscoveredHubIp, HTTP_PORT, 'Hub', 3);
  }
  const savedHubIp = loadLanLink().hubIp;
  if (savedHubIp) {
    pushCand(savedHubIp, HTTP_PORT, 'Hub', 3);
  }
  if (lanMeshCoordinator && typeof lanMeshCoordinator.getAlivePeers === 'function') {
    for (const p of lanMeshCoordinator.getAlivePeers()) {
      pushCand(p.ip, p.httpPort, p.hostname, 4);
    }
  }

  if (!candidates.length) {
    return { ok: false, tried: 0, error: 'no_wa_peer_on_lan' };
  }

  const relayPayload = { ...data };
  delete relayPayload.waHubIp;
  delete relayPayload._fromRelay;

  let lastErr = 'no_wa_peer_answered';
  for (const cand of candidates) {
    // For fallback candidates not advertising live waReady beacon, fast-probe (2.5s) first so dead/stale IPs never stall for 120s
    if (cand.priority > 1) {
      const probe = await probePeerWaQuick(cand.ip, cand.port, 2500);
      if (!probe.reachable || !probe.waReady) {
        lastErr = probe.reachable ? 'wa_not_linked_on_peer' : 'peer_unreachable';
        continue;
      }
      if (probe.hostname) cand.hostname = probe.hostname;
    }
    console.log(`[WA][AUTO-RELAY] Forwarding message for "${targetRaw}" to restaurant WA host ${cand.hostname} (${cand.ip}:${cand.port})...`);
    const remote = await relayWaHttp(cand.ip, relayPayload, cand.port);
    if (remote && remote.ok) {
      console.log(`[WA][AUTO-RELAY] ✅ Sent via ${remote.relayedBy || cand.hostname} (${cand.ip}) -> "${targetRaw}"`);
      return { ok: true, relayedVia: cand.ip, relayedBy: remote.relayedBy || cand.hostname };
    }
    lastErr = (remote && remote.error) || 'relay_failed';
    console.warn(`[WA][AUTO-RELAY] Peer ${cand.ip} declined/failed (${lastErr}), checking next candidate...`);
  }
  return { ok: false, tried: candidates.length, error: lastErr };
}

async function handleWaSendMessage(event, data) {
  if (!data || typeof data !== 'object') return { success: false, error: 'invalid_payload' };

  const targetRaw = String(data.number || '');
  const hasImage = isValidImageData(data.image);
  let sendResult = { success: false, number: targetRaw, image: hasImage };

  // ── التوجيه الذكي التلقائي عبر شبكة المطعم (سواءً كان الواتساب مربوطاً بالرئيسي أو بأي جهاز فرعي!) ──
  // إذا لم يكن هذا الجهاز نفسه مرتبطاً بواتساب (ولم تكن الرسالة قادمة أصلاً من تمرير شبكي)،
  // يتم تمرير الرسالة تلقائياً وموثَّقاً بـ HMAC إلى الجهاز المرتبط بواتساب داخل نفس المطعم!
  if (!data._fromRelay && !isLocalWaAvailable()) {
    const relayed = await tryRelayWhatsAppOverLan(data, targetRaw, hasImage);
    if (relayed.ok) {
      sendResult.success = true;
      sendResult.relayedVia = relayed.relayedVia;
      sendResult.relayedBy = relayed.relayedBy;
      if (event && event.sender && !event.sender.isDestroyed()) {
        event.sender.send('wa-send-result', sendResult);
      }
      return sendResult;
    }
    sendResult.success = false;
    sendResult.error = 'لا يوجد جهاز مرتبط بواتساب حالياً على شبكة المطعم — اربط واتساب من الإعدادات على أي جهاز.';
    console.warn(`[WA][AUTO-RELAY] No linked WhatsApp device found on LAN (tried ${relayed.tried}, lastErr=${relayed.error})`);
    if (event && event.sender && !event.sender.isDestroyed()) {
      event.sender.send('wa-send-result', sendResult);
    }
    return sendResult;
  }

  // ── إذا كان waClient (whatsapp-web.js) جاهزاً محلياً — استخدمه مباشرةً بدون فتح نوافذ ──
  if (waReady && waClient && data.wa_mode !== 'browser' && data.wa_mode !== 'desktop') {
    const localClientRes = await deliverWhatsAppMessage(data);
    if (localClientRes && localClientRes.ok) {
      sendResult.success = true;
      if (event && event.sender && !event.sender.isDestroyed()) {
        event.sender.send('wa-send-result', sendResult);
      }
      return sendResult;
    }
  }

  // ── تحقق ديناميكي من جاهزية واتساب (Bot mode) ──
  if (data.wa_mode === 'bot' && waClient && !waReady) {
    console.log('[WA][NATIVE] Not ready, waiting for connection...');
    const maxWait = 60000;
    const checkInterval = 500;
    let waited = 0;

    while (!waReady && waited < maxWait) {
      await new Promise(resolve => setTimeout(resolve, checkInterval));
      waited += checkInterval;

      // تحقق من الحالة الفعلية
      try {
        const state = await waClient.getState().catch(() => null);
        if (state === 'CONNECTED' && !waReady) {
          console.log('[WA][NATIVE] State CONNECTED detected during wait');
          waReady = true;
          break;
        }
      } catch (e) {
        // تجاهل
      }

      // تحقق من وجود النافذة
      if (waNativeWin && waNativeWin.webContents && !waNativeWin.webContents.isLoading()) {
        console.log('[WA][NATIVE] Native window ready');
        break;
      }
    }

    if (!waReady && !waNativeWin) {
      console.warn('[WA][NATIVE] Timeout waiting for ready state');
      sendResult.error = 'WhatsApp not ready after 60s';
      if (event && event.sender && !event.sender.isDestroyed()) {
        event.sender.send('wa-send-result', sendResult);
      }
      return sendResult;
    }
  }

  // ── وضع المتصفح (Browser Mode) ─────────────────────────────────────────
  if (data.wa_mode === 'browser') {
    try {
      const { clipboard, nativeImage } = require('electron');
      let phone = normalizePhoneNumber(data.number || '');
      const url = `https://web.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(data.text || '')}`;
      const vbsPath = path.join(os.tmpdir(), `wa_br_${Date.now()}.vbs`);

      let vbs = `Set S=WScript.CreateObject("WScript.Shell")\nS.Run "chrome.exe """&"${url}"&""""\nWScript.Sleep 8000\n`;
      if (hasImage) {
        clipboard.writeImage(nativeImage.createFromDataURL(data.image));
        vbs += `S.SendKeys "^v"\nWScript.Sleep 2000\nS.SendKeys "~"\nWScript.Sleep 1500\nS.SendKeys "^{w}"`;
      } else {
        vbs += `S.SendKeys "~"\nWScript.Sleep 1500\nS.SendKeys "^{w}"`;
      }

      fs.writeFileSync(vbsPath, vbs, 'utf8');
      require('child_process').exec(`cscript //nologo "${vbsPath}"`, () => {
        try { fs.unlinkSync(vbsPath); } catch (e) { }
      });

      console.log(`[WA][BROWSER] macro sent for ${phone}`);
      sendResult.success = true;
    } catch (e) {
      console.error('[WA][BROWSER]', e?.message);
      sendResult.success = false;
      sendResult.error = e?.message || 'Unknown error';
    }

    if (event && event.sender && !event.sender.isDestroyed()) {
      event.sender.send('wa-send-result', sendResult);
    }
    return sendResult;
  }

  // ── وضع التطبيق المثبت (Desktop Mode) ──────────────────────────────────
  if (data.wa_mode === 'desktop') {
    try {
      const { shell, clipboard, nativeImage } = require('electron');
      let phone = normalizePhoneNumber(data.number || '');

      await shell.openExternal(`whatsapp://send?phone=${phone}&text=${encodeURIComponent(data.text || '')}`);

      if (hasImage) {
        clipboard.writeImage(nativeImage.createFromDataURL(data.image));
        const vbsPath = path.join(os.tmpdir(), `wa_dt_${Date.now()}.vbs`);
        fs.writeFileSync(
          vbsPath,
          `WScript.Sleep 8000\nSet S=WScript.CreateObject("WScript.Shell")\nS.AppActivate "WhatsApp"\nWScript.Sleep 1000\nS.SendKeys "+{INS}"\nWScript.Sleep 2000\nS.SendKeys "~"\nWScript.Sleep 500\nS.SendKeys "~"`,
          'utf8'
        );
        require('child_process').exec(`cscript //nologo "${vbsPath}"`, () => {
          try { fs.unlinkSync(vbsPath); } catch (e) { }
        });
      } else {
        const vbsPath = path.join(os.tmpdir(), `wa_dt_${Date.now()}.vbs`);
        fs.writeFileSync(
          vbsPath,
          `WScript.Sleep 5500\nSet S=WScript.CreateObject("WScript.Shell")\nS.AppActivate "WhatsApp"\nWScript.Sleep 500\nS.SendKeys "~"`,
          'utf8'
        );
        require('child_process').exec(`cscript //nologo "${vbsPath}"`, () => {
          try { fs.unlinkSync(vbsPath); } catch (e) { }
        });
      }

      console.log(`[WA][DESKTOP] sent for ${phone}`);
      sendResult.success = true;
    } catch (e) {
      console.error('[WA][DESKTOP]', e?.message);
      sendResult.success = false;
      sendResult.error = e?.message || 'Unknown error';
    }

    if (event && event.sender && !event.sender.isDestroyed()) {
      event.sender.send('wa-send-result', sendResult);
    }
    return sendResult;
  }

  // ── وضع النافذة المخفية (Hidden Native Window Mode) ────────────────────
  if (data.wa_mode === 'bot') {
    if (!waNativeWin) {
      console.log('[WA][NATIVE] Auto-starting native window...');
      startNativeWaWindow();

      // ✅ إظهار النافذة فوراً بشفافية صفر — Chromium يُجمّد JS في النوافذ المخفية
      if (waNativeWin && !waNativeWin.isVisible()) {
        waNativeWin.setOpacity(0);
        waNativeWin.show();
        console.log('[WA][NATIVE] Window shown (opacity=0) so Chromium runs WA Web JS normally');
      }

      // ── انتظار ديناميكي: ينتظر بصبر لأي وقت حتى تُحمَّل الدردشات ──────────────────
      // يُعيد التحميل كل دقيقتين فقط إذا تعلقت الصفحة فعلاً.
      // لا يُوقف الانتظار أبداً — يُكمل فقط عند ظهور #pane-side.
      await new Promise((resolve) => {
        let stuckSeconds = 0;     // ثوانٍ بلا تقدم حقيقي
        let reloadCount = 0;
        const MAX_RELOADS = 5;        // حد أقصى 5 إعادات تحميل
        const STUCK_THRESHOLD = 120;  // دقيقتان من التعليق الفعلي قبل إعادة التحميل
        let totalWaitSeconds = 0;

        const checkInterval = setInterval(async () => {
          if (!waNativeWin || !waNativeWin.webContents) {
            clearInterval(checkInterval);
            resolve();
            return;
          }

          totalWaitSeconds++;
          // سجّل كل 30 ثانية
          if (totalWaitSeconds % 30 === 0) {
            console.log(`[WA][NATIVE] Still waiting... ${totalWaitSeconds}s total (reloads: ${reloadCount}/${MAX_RELOADS})`);
          }

          try {
            // أولاً: هل #pane-side ظهر؟
            const ready = await waNativeWin.webContents.executeJavaScript(
              `!!document.querySelector('#pane-side, div[data-testid="chat-list"], div[data-tab="3"]')`
            );

            if (ready) {
              clearInterval(checkInterval);
              console.log(`[WA][NATIVE] ✅ WA Web ready after ${totalWaitSeconds}s (reloads: ${reloadCount})`);
              setTimeout(resolve, 1500);
              return;
            }

            // ثانياً: هل الصفحة لا تزال تُحمَّل؟
            const stillLoading = waNativeWin.webContents.isLoading();

            if (stillLoading) {
              // الصفحة تُحمَّل — تقدم حقيقي — نُعيد عداد التعليق
              if (stuckSeconds > 0) stuckSeconds = 0;
            } else {
              // الصفحة انتهى تحميلها لكن #pane-side غائب → تعليق محتمل
              stuckSeconds++;
              if (stuckSeconds % 30 === 0) {
                console.log(`[WA][NATIVE] Page loaded but no chat list yet: ${stuckSeconds}s stuck`);
              }
              // إعادة تحميل فقط بعد دقيقتين من التعليق الكامل
              if (stuckSeconds >= STUCK_THRESHOLD && reloadCount < MAX_RELOADS) {
                reloadCount++;
                stuckSeconds = 0;
                console.warn(`[WA][NATIVE] Reloading after ${STUCK_THRESHOLD}s stuck (attempt ${reloadCount}/${MAX_RELOADS})`);
                try {
                  await waNativeWin.loadURL('https://web.whatsapp.com', {
                    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                  });
                } catch (e) {
                  console.warn('[WA][NATIVE] Reload error (ignored):', e?.message);
                }
              }
              // بعد 5 إعادات وما زلنا عالقين → نكمل على أي حال
              if (stuckSeconds >= STUCK_THRESHOLD && reloadCount >= MAX_RELOADS) {
                clearInterval(checkInterval);
                console.warn(`[WA][NATIVE] Max reloads (${MAX_RELOADS}) reached after ${totalWaitSeconds}s — proceeding anyway`);
                resolve();
              }
            }
          } catch (e) {
            // executeJavaScript فشل (النافذة تُحمَّل) — نتابع
          }
        }, 1000);
      });


    } // end if (!waNativeWin)


    if (!waNativeWin) {
      console.error('[WA][NATIVE] Failed to initialize window');
      sendResult.error = 'Failed to initialize WhatsApp window';
      if (event && event.sender && !event.sender.isDestroyed()) event.sender.send('wa-send-result', sendResult);
      return sendResult;
    }

    try {
      const { clipboard, nativeImage } = require('electron');
      let phone = normalizePhoneNumber(data.number || '');

      // ✅ إذا كانت هناك صورة، لا نضع النص في URL (سنكتبه كـ caption لاحقاً)
      const url = hasImage
        ? `https://web.whatsapp.com/send?phone=${phone}`
        : `https://web.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(data.text || '')}`;

      console.log('[WA][NATIVE] Loading URL (hasImage:', hasImage, ')');

      const wasHidden = !waNativeWin.isVisible();
      if (wasHidden) {
        // ✅ setAlwaysOnTop مؤقتاً يضمن حصول النافذة على focus حقيقي من نظام التشغيل
        waNativeWin.setAlwaysOnTop(true);
        waNativeWin.show();
        waNativeWin.focus();

        // انتظر حتى isFocused()=true فعلاً (حد أقصى 4 ثوانٍ)
        let focusWaited = 0;
        while (!waNativeWin.isFocused() && focusWaited < 4000) {
          await new Promise(r => setTimeout(r, 100));
          focusWaited += 100;
          if (!waNativeWin.isFocused()) waNativeWin.focus(); // إعادة محاولة
        }
        waNativeWin.setAlwaysOnTop(false); // إلغاء always-on-top بعد الحصول على focus
        console.log(`[WA][NATIVE] Window focused after ${focusWaited}ms`);
        await new Promise(r => setTimeout(r, 400)); // استقرار إضافي
      } else {
        // مرئية بالفعل — نحتاج فقط للتأكد من الـ focus
        waNativeWin.setAlwaysOnTop(true);
        waNativeWin.focus();
        let focusWaited = 0;
        while (!waNativeWin.isFocused() && focusWaited < 2000) {
          await new Promise(r => setTimeout(r, 100));
          focusWaited += 100;
          if (!waNativeWin.isFocused()) waNativeWin.focus();
        }
        waNativeWin.setAlwaysOnTop(false);
        await new Promise(r => setTimeout(r, 200));
      }


      // لا تسحب التركيز من واتساب الآن - سنحتاجه للـ paste
      // const mainWins = BrowserWindow.getAllWindows().filter(w => w !== waNativeWin);
      // if (mainWins.length > 0) mainWins[0].focus();

      let loadSuccess = false;
      let loadAttempts = 0;

      while (!loadSuccess && loadAttempts < 3) {
        loadAttempts++;
        try {
          await waNativeWin.webContents.executeJavaScript(`
            try {
              window.onbeforeunload = null;
              if (window.__beforeUnloadOverrides) window.__beforeUnloadOverrides = null;
            } catch (e) {}
          `).catch(() => { });

          await waNativeWin.loadURL(url, {
            userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
          });

          loadSuccess = true;
        } catch (e) {
          if (String(e).includes('ERR_ABORTED')) {
            console.warn(`[WA][NATIVE] loadURL ERR_ABORTED (attempt ${loadAttempts}/3), retrying in 1.5s...`);
            await new Promise(r => setTimeout(r, 1500));
          } else {
            throw e;
          }
        }
      }

      if (!loadSuccess) {
        throw new Error(`Failed to load WhatsApp URL after 3 attempts for ${phone}. Aborting to prevent sending to wrong chat.`);
      }

      let chatLoaded = await waitForChatLoaded(waNativeWin);
      if (!chatLoaded) {
        // إعادة محاولة: أعد تحميل URL المحادثة وانتظر مرة أخرى
        console.warn('[WA][NATIVE] Chat not ready on first attempt, retrying URL load...');
        try {
          await waNativeWin.loadURL(url, {
            userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
          });
        } catch (e) { /* تجاهل ERR_ABORTED */ }
        chatLoaded = await waitForChatLoaded(waNativeWin);
      }

      if (!chatLoaded) {
        console.error('[WA][NATIVE] Chat not loaded after retry');
        if (wasHidden) waNativeWin.hide();

        sendResult.error = 'Chat not loaded';
        if (event && event.sender && !event.sender.isDestroyed()) event.sender.send('wa-send-result', sendResult);
        return sendResult;
      }

      if (hasImage) {
        console.log('[WA][NATIVE] Image mode: Will paste image + write caption');
        // ✅ لا نحتاج لانتظار استقرار النص لأننا لم نضعه في URL
        // التركيز مباشرة على حقل الإدخال قبل اللصق (ضروري لـ paste)

        // التركيز على حقل الإدخال قبل اللصق (ضروري لـ paste)
        await waNativeWin.webContents.executeJavaScript(`
          (function(){
            var b = document.querySelector('footer div[contenteditable="true"]') ||
                    document.querySelector('div[contenteditable="true"]');
            if (b) { b.click(); b.focus(); }
          })();
        `);
        await new Promise(r => setTimeout(r, 800));

        // ✅ التأكد من أن النافذة مرئية ومركزة فعلياً قبل اللصق
        if (!waNativeWin.isVisible()) {
          console.log('[WA][NATIVE] Window not visible, calling show()...');
          waNativeWin.show();
          await new Promise(r => setTimeout(r, 300));
        }

        if (!waNativeWin.isFocused()) {
          console.log('[WA][NATIVE] Window not focused, calling focus()...');
          waNativeWin.focus();
          await new Promise(r => setTimeout(r, 500));
        }

        // تأكيد نهائي
        console.log('[WA][NATIVE] Window state - Visible:', waNativeWin.isVisible(), 'Focused:', waNativeWin.isFocused());

        let imagePreviewCheck = 'NO_IMAGE_PREVIEW';

        // محاولة اللصق حتى 3 مرات مع إعادة التركيز
        for (let attempt = 1; attempt <= 3; attempt++) {
          console.log(`[WA][NATIVE] Writing image to clipboard and pasting... attempt ${attempt}/3`);

          // كتابة الصورة في الحافظة
          clipboard.writeImage(nativeImage.createFromDataURL(data.image));
          await new Promise(r => setTimeout(r, 300));

          // ✅ لصق الصورة باستخدام Ctrl+V (أكثر موثوقية)
          waNativeWin.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'V', modifiers: ['control'] });
          waNativeWin.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'V', modifiers: ['control'] });
          await new Promise(r => setTimeout(r, 2000));

          // ─── DEBUG: التحقق من الحالة بعد اللصق مباشرة ───
          const debugInfo = await waNativeWin.webContents.executeJavaScript(`
            (function() {
              var active = document.activeElement;
              var activeTag = active ? active.tagName : 'none';
              var activeClass = active ? (active.className || '').toString().slice(0, 50) : '';
              
              // البحث عن blob imgs داخل footer فقط
              var footer = document.querySelector('footer');
              var footerBlobs = footer ? Array.from(footer.querySelectorAll('img[src^="blob:"]')).length : 0;
              
              // البحث عن blob imgs داخل dialogs
              var dialogs = document.querySelectorAll('div[role="dialog"], div[aria-modal="true"]');
              var dialogBlobs = 0;
              dialogs.forEach(function(d) {
                dialogBlobs += d.querySelectorAll('img[src^="blob:"]').length;
              });
              
              // إجمالي blob imgs في الصفحة
              var allBlobs = document.querySelectorAll('img[src^="blob:"]').length;
              
              // ── معلومات جديدة للهيكل الحديث ───
              // البحث عن صور في منطقة المحرر
              var composer = document.querySelector('div[contenteditable="true"]')?.closest('div[data-lexical-editor="true"]')?.parentElement?.parentElement;
              var composerImages = composer ? Array.from(composer.querySelectorAll('img')).length : 0;
              
              // إجمالي الصور المرئية (>40x40)
              var allImages = Array.from(document.querySelectorAll('img'));
              var visibleImages = allImages.filter(function(img) {
                var r = img.getBoundingClientRect();
                return r.width > 40 && r.height > 40;
              }).length;
              
              // التحقق من زر الإرسال
              var svgSendTitle = Array.from(document.querySelectorAll('svg title')).find(function(t) {
                var txt = (t.textContent || '').trim();
                return txt === 'ic-send-filled' || txt === 'wds-ic-send-filled';
              });
              var sendBtn = svgSendTitle?.closest('div[role="button"], button') ||
                            document.querySelector('div[role="button"][aria-label="إرسال العنصر المحدد"]') ||
                            document.querySelector('[data-icon="ic-send-filled"]') ||
                            document.querySelector('[data-icon="wds-ic-send-filled"]') ||
                            document.querySelector('[data-testid="wds-ic-send-filled"]') ||
                            document.querySelector('span[data-icon="send"]') ||
                            document.querySelector('[data-testid="send"]');
              var sendBtnVisible = sendBtn ? sendBtn.getBoundingClientRect().width > 0 : false;
              
              // ── التحقق من ::after على حاويات المعاينة ──
              var previewContainers = document.querySelectorAll(
                'footer, footer[role="contentinfo"], ' +
                'div[role="dialog"], div[aria-modal="true"], ' +
                '[data-lexical-editor]'
              );
              var afterInfo = [];
              Array.from(previewContainers).forEach(function(container, idx) {
                var afterStyle = window.getComputedStyle(container, '::after');
                if (afterStyle && afterStyle.content && 
                    afterStyle.content !== 'none' && afterStyle.content !== 'normal') {
                  afterInfo.push({
                    container: container.tagName + '.' + (container.className || '').slice(0, 30),
                    hasAfter: true,
                    content: afterStyle.content.slice(0, 20)
                  });
                }
              });
              
              return {
                activeElement: activeTag,
                activeClass: activeClass,
                activeHTML: active ? active.outerHTML.slice(0, 300) : 'none',
                footerBlobCount: footerBlobs,
                dialogBlobCount: dialogBlobs,
                totalBlobCount: allBlobs,
                // معلومات جديدة
                composerImageCount: composerImages,
                visibleLargeImages: visibleImages,
                sendButtonVisible: sendBtnVisible,
                afterPseudoElements: afterInfo,
                // HTML كامل للـ debug
                blobImgsHTML: Array.from(document.querySelectorAll('img[src^="blob:"]')).map(img => img.outerHTML.slice(0, 200)),
                containersHTML: Array.from(document.querySelectorAll('div[role="dialog"], div[aria-modal="true"], footer')).map(el => el.outerHTML.slice(0, 300))
              };
            })()
          `);
          console.log('[WA][NATIVE] DEBUG after paste:', JSON.stringify(debugInfo, null, 2));

          // التحقق من ظهور الصورة في المعاينة
          imagePreviewCheck = await waitForActualImagePreview(waNativeWin);
          console.log('[WA][NATIVE] Image preview check:', imagePreviewCheck);

          // ✅ FALLBACK: إذا كان زر الإرسال ظاهر والنص موجود، افترض نجاح اللصق
          if (imagePreviewCheck !== 'IMAGE_PREVIEW_FOUND') {
            const visualCheck = await waNativeWin.webContents.executeJavaScript(`
              (function() {
                // التحقق من وجود زر الإرسال الأخضر
                var svgSendTitle = Array.from(document.querySelectorAll('svg title')).find(function(t) {
                  var txt = (t.textContent || '').trim();
                  return txt === 'ic-send-filled' || txt === 'wds-ic-send-filled';
                });
                var sendBtn = svgSendTitle?.closest('div[role="button"], button') ||
                              document.querySelector('div[role="button"][aria-label="إرسال العنصر المحدد"]') ||
                              document.querySelector('[data-icon="ic-send-filled"]') ||
                              document.querySelector('[data-icon="wds-ic-send-filled"]') ||
                              document.querySelector('[data-testid="wds-ic-send-filled"]') ||
                              document.querySelector('span[data-icon="send"]') ||
                              document.querySelector('[data-testid="send"]');
                if (!sendBtn) return false;
                
                var rect = sendBtn.getBoundingClientRect();
                if (rect.width === 0 || rect.height === 0) return false;
                
                var style = window.getComputedStyle(sendBtn);
                if (style.opacity === '0' || style.visibility === 'hidden') return false;
                
                // التحقق من أن الزر نشط (أخضر)
                var color = style.color || style.fill || '';
                var isActive = color.includes('rgb(37, 211, 102)') || 
                               color.includes('rgb(255, 255, 255)') ||
                               color.includes('#25D366') ||
                               color.includes('25D366');
                
                // التحقق من وجود نص في المحرر
                var editor = document.querySelector('div[contenteditable="true"]');
                var hasText = editor && editor.textContent.trim().length > 0;
                
                return isActive && hasText;
              })()
            `);

            if (visualCheck) {
              console.log('[WA][NATIVE] Visual check PASSED - assuming paste succeeded');
              imagePreviewCheck = 'IMAGE_PREVIEW_FOUND';
            } else {
              console.log('[WA][NATIVE] Visual check FAILED');
            }
          }

          if (imagePreviewCheck === 'IMAGE_PREVIEW_FOUND') break;

          if (attempt < 3) {
            console.warn(`[WA][NATIVE] No preview yet (attempt ${attempt}), refocusing composer and retrying...`);
            // إعادة التركيز على حقل الإدخال
            await waNativeWin.webContents.executeJavaScript(`
              (function(){
                var b = document.querySelector('footer div[contenteditable="true"]') ||
                        document.querySelector('div[contenteditable="true"]');
                if (b) { b.click(); b.focus(); }
              })();
            `);
            await new Promise(r => setTimeout(r, 600));
          }
        }

        // إذا لم تظهر الصورة بعد 3 محاولات، إيقاف الإرسال
        if (imagePreviewCheck !== 'IMAGE_PREVIEW_FOUND') {
          console.error('[WA][NATIVE] No real image preview found after 3 paste attempts. Abort sending.');
          sendResult.success = false;
          sendResult.error = 'Image preview not found after paste - focus or paste failed';

          // إخفاء النافذة إذا كانت مخفية أصلاً
          if (wasHidden) {
            waNativeWin.hide();
          }
          if (event && event.sender && !event.sender.isDestroyed()) event.sender.send('wa-send-result', sendResult);
          return sendResult;
        }

        console.log('[WA][NATIVE] Image preview confirmed, waiting before click...');
        await new Promise(r => setTimeout(r, 600));

        // ✅ التحقق من أننا في وضع الصورة (media mode)
        const isMediaMode = await waNativeWin.webContents.executeJavaScript(`
          !!document.querySelector('[data-testid="media-caption-input-container"]') ||
          !!document.querySelector('img[src^="blob:"][draggable="true"]')
        `);

        if (!isMediaMode) {
          console.error('[WA][NATIVE] Not in media mode - aborting send');
          sendResult.success = false;
          sendResult.error = 'Not in media mode after paste';
          if (wasHidden) waNativeWin.hide();
          if (event && event.sender && !event.sender.isDestroyed()) event.sender.send('wa-send-result', sendResult);
          return sendResult;
        }

        console.log('[WA][NATIVE] Media mode confirmed ✓');

        // ✅ كتابة النص كـ caption للصورة إذا كان هناك نص
        if (data.text && data.text.trim()) {
          console.log('[WA][NATIVE] Writing text as image caption...');
          await new Promise(r => setTimeout(r, 500));

          // البحث عن حقل caption في وضع الوسائط
          const captionWritten = await waNativeWin.webContents.executeJavaScript(`
            (function() {
              return new Promise(function(resolve) {
                var captionInput = document.querySelector('[data-testid="media-caption-input"]') ||
                                  document.querySelector('div[contenteditable="true"][data-lexical-editor="true"]');
                
                if (!captionInput) {
                  console.log('[WA][WEB] No caption input found');
                  resolve(false);
                  return;
                }
                
                captionInput.focus();
                captionInput.click();
                
                setTimeout(function() {
                  // مسح النص الحالي أولاً
                  document.execCommand('selectAll', false, null);
                  setTimeout(function() {
                    document.execCommand('delete', false, null);
                    
                    setTimeout(function() {
                      var fullText = ${JSON.stringify(data.text)};
                      // تقسيم النص على الأسطر
                      var lines = fullText.split('\\n');
                      
                      // كتابة السطر الأول
                      document.execCommand('insertText', false, lines[0]);
                      
                      // لكل سطر بعد الأول: إرسال Enter + كتابة السطر
                      var lineIndex = 1;
                      function writeNextLine() {
                        if (lineIndex >= lines.length) {
                          var inputEvent = new InputEvent('input', { bubbles: true, cancelable: true });
                          captionInput.dispatchEvent(inputEvent);
                          console.log('[WA][WEB] Caption written with', lines.length, 'lines');
                          resolve(true);
                          return;
                        }
                        // إرسال Shift+Enter لسطر جديد في حقل الـ caption
                        var enterEvent = new KeyboardEvent('keydown', {
                          key: 'Enter', code: 'Enter', keyCode: 13,
                          shiftKey: true, bubbles: true, cancelable: true
                        });
                        captionInput.dispatchEvent(enterEvent);
                        
                        setTimeout(function() {
                          document.execCommand('insertText', false, lines[lineIndex]);
                          lineIndex++;
                          setTimeout(writeNextLine, 30);
                        }, 30);
                      }
                      
                      setTimeout(writeNextLine, 50);
                    }, 100);
                  }, 100);
                }, 200);
              });
            })()
          `);


          if (captionWritten) {
            console.log('[WA][NATIVE] Caption written successfully ✓');
            await new Promise(r => setTimeout(r, 500));
          } else {
            console.warn('[WA][NATIVE] Failed to write caption, but continuing with send');
          }
        }

        // ✅ انتظار بسيط ثم النقر مباشرة على زر الإرسال
        console.log('[WA][NATIVE] Waiting before clicking send...');
        await new Promise(r => setTimeout(r, 1000));

        // الضغط على زر الإرسال مرة واحدة فقط
        const clickResult = await clickSendButtonForImage(waNativeWin);
        console.log('[WA][NATIVE] Image Click Result:', clickResult);

        if (clickResult !== 'CLICKED_SEND_BUTTON') {
          sendResult.success = false;
          sendResult.error = `Send button click failed: ${clickResult}`;
          if (wasHidden) waNativeWin.hide();
          if (event && event.sender && !event.sender.isDestroyed()) event.sender.send('wa-send-result', sendResult);
          return sendResult;
        }

        console.log('[WA][NATIVE] Waiting for message to finish uploading (clock icon check)...');
        await waitForUploadToFinish(waNativeWin);
      } else {
        // مسار النص فقط - استخدام زر الإرسال بدلاً من sendInputEvent
        await new Promise(r => setTimeout(r, 800));

        const clickResultText = await clickSendButtonForText(waNativeWin);
        console.log('[WA][NATIVE] Text Click Result:', clickResultText);

        if (clickResultText !== 'CLICKED_SEND_BUTTON') {
          console.warn('[WA][NATIVE] Text send button click failed, falling back to Enter key...');
          // fallback: استخدام Enter إذا فشل النقر
          waNativeWin.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
          waNativeWin.webContents.sendInputEvent({ type: 'char', keyCode: 'Enter' });
          waNativeWin.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
          await new Promise(r => setTimeout(r, 1000));
        }
      }

      const mWins = BrowserWindow.getAllWindows().filter(w => w !== waNativeWin);
      if (mWins.length > 0) {
        // إعادة التركيز على النافذة الرئيسية بعد انتهاء الإرسال
        mWins[0].focus();
      }

      console.log(`[WA][NATIVE] sent for ${phone}`);

      sendResult.success = true;
      waNativeLoggedIn = true;
      if (!readLocalWaState().linked) {
        writeLocalWaState(true);
        notifyWaMeshStateChanged();
      }

      // إخفاء النافذة إذا كانت مخفية أصلاً
      if (wasHidden) {
        waNativeWin.hide();
      }
    } catch (e) {
      console.error('[WA][NATIVE]', e?.message);
      sendResult.success = false;
      sendResult.error = e?.message || 'Unknown error';
    }

    if (event && event.sender && !event.sender.isDestroyed()) {
      event.sender.send('wa-send-result', sendResult);
    }
    return sendResult;
  }

  const payload = { ...data };
  delete payload.waHubIp;
  delete payload._fromRelay;
  const msgType = payload.image ? 'image+text' : 'text-only';
  const textPreview = String(payload.text || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  console.log(`[WA][SEND] Fallback local client -> target="${targetRaw}" type=${msgType} preview="${textPreview}"`);

  const local = await deliverWhatsAppMessage(payload);
  if (local.ok) {
    console.log(`[WA][SEND] Success local -> target="${targetRaw}" chatId="${local.chatId || ''}" type=${msgType}`);
    sendResult.success = true;
    if (event && event.sender && !event.sender.isDestroyed()) {
      event.sender.send('wa-send-result', sendResult);
    }
    return sendResult;
  }

  console.error(`[WA][SEND] Local failed -> target="${targetRaw}" type=${msgType} code="${local.code || 'UNKNOWN'}" reason="${local.error || 'unknown'}`);
  // Fallback: if media send fails, retry text-only to avoid losing critical notice.
  if (payload.image) {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.image;
    console.warn(`[WA][SEND] Trying fallback text-only -> target="${targetRaw}"`);
    const textOnly = await deliverWhatsAppMessage(fallbackPayload);
    if (textOnly.ok) {
      console.warn(`[WA][SEND] Fallback success (text-only) -> target="${targetRaw}" chatId="${textOnly.chatId || ''}"`);
      sendResult.success = true;
      sendResult.fallbackTextOnly = true;
      if (event && event.sender && !event.sender.isDestroyed()) {
        event.sender.send('wa-send-result', sendResult);
      }
      return sendResult;
    }
    console.error(`[WA][SEND] Fallback failed -> target="${targetRaw}" code="${textOnly.code || 'UNKNOWN'}" reason="${textOnly.error || 'unknown'}`);
  }

  sendResult.success = false;
  sendResult.error = local.error || 'Send failed';
  if (event && event.sender && !event.sender.isDestroyed()) {
    event.sender.send('wa-send-result', sendResult);
  }
  return sendResult;
}

// Debug channel from renderer -> main terminal (for staff/settings pages)
ipcMain.on('wa-debug-log', (event, payload) => {
  try {
    const p = payload && typeof payload === 'object' ? payload : { message: String(payload || '') };
    const level = String(p.level || 'info').toLowerCase();
    const msg = String(p.message || '');
    if (level === 'error') console.error(`[WA][RENDERER] ${msg}`);
    else if (level === 'warn') console.warn(`[WA][RENDERER] ${msg}`);
    else console.log(`[WA][RENDERER] ${msg}`);
  } catch (e) {
    console.warn('[WA][RENDERER] debug-log parse error:', e?.message || e);
  }
});







