'use strict';

const { ipcRenderer } = require('electron');
const statusEl = document.getElementById('status');
const rescanBtn = document.getElementById('rescan-button');
const manualHubDetails = document.getElementById('manual-hub-details');
const manualHubIp = document.getElementById('manual-hub-ip');
const manualHubBtn = document.getElementById('manual-hub-btn');
const manualHubMsg = document.getElementById('manual-hub-msg');
const devicesEl = document.getElementById('devices');
const form = document.getElementById('join-form');
const button = document.getElementById('join-button');
const cloudForm = document.getElementById('cloud-join-form');
const cloudButton = document.getElementById('cloud-join-button');
const cloudStatusEl = document.getElementById('cloud-status');
const lanPane = document.getElementById('lan-pane');
const cloudPane = document.getElementById('cloud-pane');
const modeLan = document.getElementById('mode-lan');
const modeCloud = document.getElementById('mode-cloud');
const peers = new Map();
let selectedIp = '';
let scanTimer = null;
let notFoundTimer = null;
let discoveryStarted = false;
let isSubmitting = false;

function setStatus(text, kind) {
  statusEl.textContent = text;
  statusEl.className = 'status' + (kind ? ` ${kind}` : '');
}

function setManualMsg(text, kind) {
  if (!manualHubMsg) return;
  manualHubMsg.hidden = !text;
  manualHubMsg.textContent = text || '';
  manualHubMsg.className = 'manual-hub-msg' + (kind ? ` ${kind}` : '');
}

function friendlyError(code) {
  const raw = String(code || '').replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '').trim();
  const messages = {
    employee_credentials_invalid: 'اسم المستخدم أو كلمة المرور غير صحيحين، أو أن حساب الموظف موقوف.',
    device_not_admitted: 'لم يُعتمد هذا الجهاز ضمن ترخيص المطعم أو لا يوجد مقعد جهاز متاح.',
    too_many_attempts: 'تم إيقاف المحاولات مؤقتًا لأسباب أمنية. حاول لاحقًا.',
    restaurant_trial_expired: 'انتهت تجربة المطعم. تواصل مع المالك لتجديد الترخيص.',
    invalid_restaurant_license: 'تعذر التحقق من ترخيص المطعم. تحقق من حالة الجهاز الرئيسي.',
    invalid_or_expired_invitation: 'رمز الدعوة غير صحيح أو انتهت صلاحيته. اطلب رمزًا جديدًا من المدير.',
    invalid_or_expired_pairing_code: 'رمز ربط الجهاز غير صحيح أو انتهت صلاحيته (15 دقيقة). اطلب رمزًا جديدًا من الجهاز الرئيسي أو لوحة الإدارة.',
    invalid_pairing_request: 'رمز الربط غير مكتمل أو غير صالح. تأكد من إدخال الرمز كاملاً (XXXX-XXXX).',
    device_pairing_failed: 'تعذر إتمام ربط الجهاز بالسيرفر. حاول مرة أخرى برمز جديد.',
    pairing_code_device_mismatch: 'هذا الرمز مخصص لجهاز آخر. اطلب رمزًا جديدًا من الجهاز الرئيسي.',
    device_revoked_by_admin: 'تم فصل هذا الجهاز من لوحة الإدارة. اطلب رمز ربط جديد من الإدارة.',
    too_many_pairing_attempts: 'تجاوزت محاولات ربط الجهاز المسموحة مؤقتًا. حاول بعد قليل.',
    too_many_join_attempts: 'تجاوزت محاولات الانضمام المسموحة مؤقتًا. حاول بعد قليل.',
    device_limit_reached: 'اكتمل عدد الأجهزة المرخصة للمطعم.',
    max_clients: 'لا يوجد مقعد جهاز متاح في الترخيص. اطلب من مالك المطعم زيادة عدد الأجهزة.',
    cloud_not_licensed: 'ميزة السحابة غير مفعلة لهذا المطعم.',
    license_inactive: 'ترخيص المطعم غير نشط أو انتهت التجربة.',
    not_hub: 'هذا العنوان يخص جهازاً فرعياً وليس الجهاز الرئيسي — أدخل IP الجهاز الرئيسي.',
    not_joinable_hub: 'هذا الجهاز لا يعمل كجهاز رئيسي نشط للمطعم.',
    not_mister_smart: 'لا يوجد برنامج مستر سمارت يعمل على هذا العنوان.',
    http_403: 'الجهاز على هذا العنوان لا يملك ترخيص مطعم نشط حالياً.',
    invalid_private_ip: 'أدخل عنوان شبكة محلية صحيحاً (مثل 192.168.1.50 أو 10.0.255.133).',
    self: 'هذا هو عنوان جهازك الحالي نفسه.',
    unreachable: 'تعذر الوصول للجهاز الرئيسي على هذا العنوان. تأكد أن البرنامج مفتوح على الجهاز الرئيسي وعلى نفس الشبكة.',
    connect_error: 'تعذر الاتصال بالجهاز الرئيسي على هذا العنوان. تأكد أن البرنامج مفتوح على الجهاز الرئيسي.',
    ECONNREFUSED: 'تم رفض الاتصال — تأكد أن برنامج مستر سمارت مفتوح على الجهاز الرئيسي.',
    timeout: 'انتهت مهلة الاتصال بالجهاز الرئيسي. تأكد من فتح البرنامج ومن عدم تفعيل عزل الأجهزة بالراوتر.',
    employee_not_joinable: 'لا يمكن دعوة هذا الحساب؛ تأكد أن للموظف اسم مستخدم وكلمة مرور محفوظين.',
    join_snapshot_too_large: 'بيانات المطعم أكبر من حد النقل الحالي.',
    database_import_failed: 'تعذر حفظ قاعدة بيانات المطعم على هذا الجهاز.',
    'connect ECONNREFUSED': 'تعذر الاتصال بجهاز المطعم. تأكد من أن التطبيق مفتوح على الجهاز الرئيسي.',
    'connect ETIMEDOUT': 'انتهت مهلة الاتصال بجهاز المطعم.',
  };
  if (messages[raw]) return messages[raw];
  if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|EHOSTUNREACH|network/i.test(raw)) {
    return 'تعذر الاتصال بالسيرفر. تحقق من اتصال الإنترنت وحاول مرة أخرى.';
  }
  if (/^HTTP\s*5\d\d/i.test(raw)) {
    return 'السيرفر غير متاح مؤقتاً. انتظر لحظة ثم أعد المحاولة.';
  }
  return raw || 'تعذر الانضمام. تحقق من الحساب واتصال الشبكة وحد الأجهزة.';
}

function renderPeers() {
  devicesEl.replaceChildren();
  for (const peer of peers.values()) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'device' + (peer.ip === selectedIp ? ' selected' : '');
    const title = peer.restaurantName
      ? `${peer.restaurantName} (${peer.hostname || 'الجهاز الرئيسي'})`
      : (peer.hostname || 'جهاز المطعم الرئيسي');
    item.textContent = `${title} — ${peer.ip} — ترخيص نشط ✓`;
    item.addEventListener('click', () => {
      selectedIp = peer.ip;
      button.disabled = false;
      renderPeers();
      setStatus('تم اختيار جهاز المطعم. أدخل حساب الموظف الذي أنشأه المدير للمتابعة.', 'success');
    });
    devicesEl.appendChild(item);
  }
}

ipcRenderer.on('peer-discovered', (_event, peer) => {
  if (!peer || peer.accepted !== true || !peer.hubDeviceId || !peer.ip) return;
  const alreadyKnown = peers.has(peer.ip);
  const hadSelected = Boolean(selectedIp);
  peers.set(peer.ip, peer);
  if (notFoundTimer) { clearTimeout(notFoundTimer); notFoundTimer = null; }
  if (!selectedIp) {
    selectedIp = peer.ip;
    if (!isSubmitting) button.disabled = false;
  }
  renderPeers();
  if (!isSubmitting && (!alreadyKnown || !hadSelected)) {
    const restLabel = peer.restaurantName ? `«${peer.restaurantName}» ` : '';
    setStatus(`تم العثور على جهاز المطعم الرئيسي ${restLabel}(${peer.ip}) وتحديده تلقائياً. أدخل حساب الموظف للمتابعة.`, 'success');
  }
});

ipcRenderer.on('license-peer-rejected', () => {
  if (!isSubmitting) {
    setStatus('لا يوجد مقعد جهاز متاح في الترخيص. اطلب من مالك المطعم زيادة عدد الأجهزة.', 'error');
  }
});

async function startDiscovery(force = false) {
  if (discoveryStarted && !force) return;
  if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
  if (notFoundTimer) { clearTimeout(notFoundTimer); notFoundTimer = null; }
  discoveryStarted = true;
  if (force && peers.size === 0) {
    setStatus('جارٍ إعادة فحص الشبكة المحلية للبحث عن جهاز المطعم الرئيسي...');
  }
  try {
    const deviceId = await ipcRenderer.invoke('license-get-device-id');
    const hostname = await ipcRenderer.invoke('get-hostname').catch(() => '');
    const ping = (isForce = false) => ipcRenderer.send('network-sync-send', { type: 'peer_ping', deviceId, hostname, force: isForce });
    ping(true);
    scanTimer = setInterval(() => ping(false), 3500);
    notFoundTimer = setTimeout(() => {
      if (peers.size === 0) {
        setStatus('لم يُعثر على جهاز مطعم تلقائياً حتى الآن. تأكد أن البرنامج مفتوح على الجهاز الرئيسي وعلى نفس الشبكة، أو اضغط «إعادة البحث» أو أدخل IP الجهاز الرئيسي أدناه.', 'error');
        if (manualHubDetails) manualHubDetails.open = true;
      }
    }, 18_000);
  } catch (error) {
    setStatus(error.message || 'تعذر البحث عن جهاز المطعم.', 'error');
  }
}

if (rescanBtn) {
  rescanBtn.addEventListener('click', async () => {
    rescanBtn.disabled = true;
    rescanBtn.textContent = 'جارٍ البحث...';
    await startDiscovery(true);
    setTimeout(() => {
      rescanBtn.disabled = false;
      rescanBtn.textContent = 'إعادة البحث';
    }, 2500);
  });
}

if (manualHubBtn && manualHubIp) {
  const probeManual = async () => {
    const ip = manualHubIp.value.trim();
    if (!ip) return setManualMsg('أدخل عنوان IP الجهاز الرئيسي أولاً.', 'error');
    manualHubBtn.disabled = true;
    manualHubBtn.textContent = 'جارٍ الاتصال...';
    setManualMsg('', '');
    try {
      const res = await ipcRenderer.invoke('lan-join-probe-ip', { ip, silent: true });
      if (res && res.ok && res.peer) {
        selectedIp = res.peer.ip;
        if (!isSubmitting) button.disabled = false;
        peers.set(res.peer.ip, res.peer);
        if (notFoundTimer) { clearTimeout(notFoundTimer); notFoundTimer = null; }
        renderPeers();
        const restLabel = res.peer.restaurantName ? `«${res.peer.restaurantName}» ` : '';
        if (!isSubmitting) {
          setStatus(`تم اختيار جهاز المطعم الرئيسي ${restLabel}(${res.peer.ip}). أدخل حساب الموظف للمتابعة.`, 'success');
        }
        setManualMsg(`تم العثور على الجهاز الرئيسي (${res.peer.restaurantName || res.peer.hostname || res.peer.ip}) بنجاح ✓`, 'success');
      } else {
        setManualMsg(friendlyError(res && res.reason), 'error');
      }
    } catch (err) {
      setManualMsg(friendlyError(err && err.message), 'error');
    } finally {
      manualHubBtn.disabled = false;
      manualHubBtn.textContent = 'بحث واتصال';
    }
  };
  manualHubBtn.addEventListener('click', probeManual);
  manualHubIp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); probeManual(); } });
}

function setJoinMode(mode) {
  const cloud = mode === 'cloud';
  lanPane.hidden = cloud; cloudPane.hidden = !cloud;
  modeLan.classList.toggle('active', !cloud); modeCloud.classList.toggle('active', cloud);
  if (cloud && scanTimer) { clearInterval(scanTimer); scanTimer = null; discoveryStarted = false; }
  if (cloud && notFoundTimer) { clearTimeout(notFoundTimer); notFoundTimer = null; }
  if (!cloud) startDiscovery();
}

const inviteCodeInp = document.getElementById('invite-code');
if (inviteCodeInp) {
  inviteCodeInp.addEventListener('input', () => {
    const cleaned = inviteCodeInp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    inviteCodeInp.value = cleaned.length > 4 ? cleaned.slice(0, 4) + '-' + cleaned.slice(4) : cleaned;
  });
}
modeLan.addEventListener('click', () => setJoinMode('lan'));
modeCloud.addEventListener('click', () => setJoinMode('cloud'));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!selectedIp) return setStatus('اختر جهاز المطعم أولًا.', 'error');
  isSubmitting = true;
  button.disabled = true;
  button.textContent = 'جارٍ التحقق ونقل بيانات المطعم...';
  setStatus('يجري التحقق من حساب الموظف والترخيص، ثم تنزيل قاعدة بيانات المطعم.');
  try {
    // Refresh Hub admission silently over TCP right before challenge so slow typing (>90s) never expires admission!
    await ipcRenderer.invoke('lan-join-probe-ip', { ip: selectedIp, silent: true }).catch(() => null);
    const result = await window.api.joinRestaurantOverLan({
      ip: selectedIp,
      username: document.getElementById('username').value.trim(),
      password: document.getElementById('password').value,
    });
    if (!result || !result.success) throw new Error(friendlyError(result && result.error));
    if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
    for (const [key, value] of Object.entries(result.localSettings || {})) localStorage.setItem(key, String(value));
    document.getElementById('password').value = '';
    const linkScope = result.cloudLinked
      ? 'محلياً وسحابياً (LAN + Cloud)'
      : 'على الشبكة المحلية (LAN)';
    setStatus(`تم ربط الجهاز بمطعم ${result.restaurantName || 'المطعم'} ${linkScope} ونقل الحسابات والصلاحيات. انتقل الآن إلى تسجيل الدخول بأي حساب موظف.`, 'success');
    setTimeout(() => { window.location.href = 'login.html'; }, 1200);
  } catch (error) {
    isSubmitting = false;
    setStatus(friendlyError(error.message), 'error');
    button.disabled = false;
    button.textContent = 'التحقق والانضمام';
  }
});

cloudForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  cloudButton.disabled = true; cloudButton.textContent = 'جارٍ ربط الجهاز وتنزيل بيانات المطعم…';
  cloudStatusEl.textContent = 'يجري التحقق من رمز ربط الجهاز ومقعد الترخيص ثم تنزيل بيانات المطعم.';
  try {
    const code = document.getElementById('invite-code').value.trim().toUpperCase();
    const deviceName = (document.getElementById('cloud-device-name')?.value || '').trim();
    const result = await ipcRenderer.invoke('cloud-claim-pairing', { code, deviceName });
    if (!result || !result.success) throw new Error(friendlyError(result && result.error));
    for (const [key, value] of Object.entries(result.localSettings || {})) localStorage.setItem(key, String(value));
    cloudStatusEl.textContent = `تم ربط الجهاز بمطعم ${result.restaurantName || 'المطعم'} وتنزيل بياناته بنجاح! انتقل الآن إلى تسجيل الدخول بأي حساب موظف.`;
    cloudStatusEl.className = 'status success';
    setTimeout(() => { window.location.href = 'login.html'; }, 1200);
  } catch (error) {
    cloudStatusEl.textContent = friendlyError(error.message);
    cloudStatusEl.className = 'status error';
    cloudButton.disabled = false; cloudButton.textContent = 'ربط الجهاز بالمطعم';
  }
});

window.addEventListener('beforeunload', () => {
  if (scanTimer) clearInterval(scanTimer);
  if (notFoundTimer) clearTimeout(notFoundTimer);
});
startDiscovery();
