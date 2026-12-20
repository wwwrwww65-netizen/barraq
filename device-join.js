'use strict';

const { ipcRenderer } = require('electron');
const statusEl = document.getElementById('status');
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
let discoveryStarted = false;

function setStatus(text, kind) {
  statusEl.textContent = text;
  statusEl.className = 'status' + (kind ? ` ${kind}` : '');
}

function friendlyError(code) {
  const messages = {
    employee_credentials_invalid: 'اسم المستخدم أو كلمة المرور غير صحيحين، أو أن حساب الموظف موقوف.',
    device_not_admitted: 'لم يُعتمد هذا الجهاز ضمن ترخيص المطعم أو لا يوجد مقعد جهاز متاح.',
    too_many_attempts: 'تم إيقاف المحاولات مؤقتًا لأسباب أمنية. حاول لاحقًا.',
    restaurant_trial_expired: 'انتهت تجربة المطعم. تواصل مع المالك لتجديد الترخيص.',
    invalid_restaurant_license: 'تعذر التحقق من ترخيص المطعم. تحقق من حالة الجهاز الرئيسي.',
    invalid_or_expired_invitation: 'رمز الدعوة غير صحيح أو انتهت صلاحيته. اطلب رمزًا جديدًا من المدير.',
    invalid_or_expired_pairing_code: 'رمز ربط الجهاز غير صحيح أو انتهت صلاحيته (15 دقيقة). اطلب رمزًا جديدًا من الجهاز الرئيسي.',
    pairing_code_device_mismatch: 'هذا الرمز مخصص لجهاز آخر. اطلب رمزًا جديدًا من الجهاز الرئيسي.',
    device_revoked_by_admin: 'تم فصل هذا الجهاز من لوحة الإدارة. اطلب رمز ربط جديد من الإدارة.',
    too_many_pairing_attempts: 'تجاوزت محاولات ربط الجهاز المسموحة مؤقتًا. حاول بعد قليل.',
    too_many_join_attempts: 'تجاوزت محاولات الانضمام المسموحة مؤقتًا. حاول بعد قليل.',
    device_limit_reached: 'اكتمل عدد الأجهزة المرخصة للمطعم.',
    cloud_not_licensed: 'ميزة السحابة غير مفعلة لهذا المطعم.',
    license_inactive: 'ترخيص المطعم غير نشط أو انتهت التجربة.',
    employee_not_joinable: 'لا يمكن دعوة هذا الحساب؛ تأكد أن للموظف اسم مستخدم وكلمة مرور محفوظين.',
    join_snapshot_too_large: 'بيانات المطعم أكبر من حد النقل الحالي.',
    database_import_failed: 'تعذر حفظ قاعدة بيانات المطعم على هذا الجهاز.',
    'connect ECONNREFUSED': 'تعذر الاتصال بجهاز المطعم. تأكد من أن التطبيق مفتوح على الجهاز الرئيسي.',
    'connect ETIMEDOUT': 'انتهت مهلة الاتصال بجهاز المطعم.',
  };
  return messages[code] || code || 'تعذر الانضمام. تحقق من الحساب واتصال الشبكة وحد الأجهزة.';
}

function renderPeers() {
  devicesEl.replaceChildren();
  for (const peer of peers.values()) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'device' + (peer.ip === selectedIp ? ' selected' : '');
    item.textContent = `${peer.hostname || 'جهاز المطعم'} — ${peer.ip} — ترخيص نشط`;
    item.addEventListener('click', () => {
      selectedIp = peer.ip;
      button.disabled = false;
      renderPeers();
      setStatus('تم اختيار جهاز المطعم. أدخل حساب الموظف الذي أنشأه المدير للمتابعة.');
    });
    devicesEl.appendChild(item);
  }
}

ipcRenderer.on('peer-discovered', (_event, peer) => {
  if (!peer || peer.accepted !== true || !peer.hubDeviceId || !peer.ip) return;
  peers.set(peer.ip, peer);
  renderPeers();
  if (!selectedIp) setStatus('تم العثور على جهاز مطعم بترخيص نشط. اختره للمتابعة.');
});

ipcRenderer.on('license-peer-rejected', () => {
  setStatus('لا يوجد مقعد جهاز متاح في الترخيص. اطلب من مالك المطعم زيادة عدد الأجهزة.', 'error');
});

async function startDiscovery() {
  if (discoveryStarted) return;
  discoveryStarted = true;
  try {
    const deviceId = await ipcRenderer.invoke('license-get-device-id');
    const hostname = await ipcRenderer.invoke('get-hostname').catch(() => '');
    const ping = () => ipcRenderer.send('network-sync-send', { type: 'peer_ping', deviceId, hostname });
    ping();
    scanTimer = setInterval(ping, 2500);
    setTimeout(() => {
      if (scanTimer && peers.size === 0) setStatus('لم يُعثر على جهاز مطعم بترخيص نشط. تأكد من اتصال الجهازين بالشبكة نفسها وأن التطبيق مفتوح على الجهاز الرئيسي.', 'error');
    }, 20_000);
  } catch (error) {
    setStatus(error.message || 'تعذر البحث عن جهاز المطعم.', 'error');
  }
}

function setJoinMode(mode) {
  const cloud = mode === 'cloud';
  lanPane.hidden = cloud; cloudPane.hidden = !cloud;
  modeLan.classList.toggle('active', !cloud); modeCloud.classList.toggle('active', cloud);
  if (cloud && scanTimer) { clearInterval(scanTimer); scanTimer = null; discoveryStarted = false; }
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
  button.disabled = true;
  button.textContent = 'جارٍ التحقق ونقل بيانات المطعم...';
  setStatus('يجري التحقق من حساب الموظف والترخيص، ثم تنزيل قاعدة بيانات المطعم.');
  try {
    const result = await window.api.joinRestaurantOverLan({
      ip: selectedIp,
      username: document.getElementById('username').value.trim(),
      password: document.getElementById('password').value,
    });
    if (!result || !result.success) throw new Error(friendlyError(result && result.error));
    for (const [key, value] of Object.entries(result.localSettings || {})) localStorage.setItem(key, String(value));
    document.getElementById('password').value = '';
    const linkScope = result.cloudLinked
      ? 'محلياً وسحابياً (LAN + Cloud)'
      : 'على الشبكة المحلية (LAN)';
    setStatus(`تم ربط الجهاز بمطعم ${result.restaurantName || 'المطعم'} ${linkScope} ونقل الحسابات والصلاحيات. انتقل الآن إلى تسجيل الدخول بأي حساب موظف.`, 'success');
    setTimeout(() => { window.location.href = 'login.html'; }, 1200);
  } catch (error) {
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

window.addEventListener('beforeunload', () => { if (scanTimer) clearInterval(scanTimer); });
startDiscovery();
