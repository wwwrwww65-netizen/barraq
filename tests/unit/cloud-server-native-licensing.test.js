import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');
const { CloudClient } = require('../../cloud-client.js');

function getElectronNodeBinary() {
  const winElectron = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (fs.existsSync(winElectron)) return winElectron;
  return process.execPath;
}

function makeMockAppAndSafeStorage(userDataDir) {
  return {
    app: { getPath: () => userDataDir },
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (str) => Buffer.from(String(str), 'utf8'),
      decryptString: (buf) => Buffer.from(buf).toString('utf8'),
    },
  };
}

async function waitForHealth(base, child) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) {
      throw new Error(`cloud server exited early: ${child.exitCode}`);
    }
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) return;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('cloud server health timeout');
}

async function apiJson(endpoint, reqPath, { method = 'GET', headers = {}, body } = {}) {
  const res = await fetch(`${endpoint}${reqPath}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

describe('Server-native licensing, Admin API, and multi-employee device enrollment', () => {
  it('يدير دورة حياة الترخيص الكاملة ومزامنة الموظفين بدون Firebase', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boxsoft-native-lic-'));
    const dataDir = path.join(tmpDir, 'data');
    const backupDir = path.join(tmpDir, 'backups');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(backupDir, { recursive: true });

    const port = 19100 + Math.floor(Math.random() * 500);
    const adminKey = 'test-super-secret-admin-key-0123456789abcdef';
    const endpoint = `http://127.0.0.1:${port}`;

    const child = spawn(
      getElectronNodeBinary(),
      [path.join(root, 'cloud-server', 'server.js')],
      {
        cwd: root,
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
          PORT: String(port),
          DATA_DIR: dataDir,
          BACKUP_DIR: backupDir,
          CLOUD_ADMIN_KEY: adminKey,
          CLOUD_DATA_KEY: crypto.randomBytes(32).toString('base64'),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );

    try {
      await waitForHealth(endpoint, child);

      const hubDeviceId = 'HUB-HW-99887766';

      // 1. تسجيل الجهاز الرئيسي لأول مرة (تجربة 7 أيام، جهازان مسموحان)
      const upsert1 = await apiJson(endpoint, '/v1/licenses/hub-upsert', {
        method: 'POST',
        body: {
          hubDeviceId,
          restaurantName: 'مطعم الديرة الذكي',
          phone: '07701234567',
          branch: 'الفرع الرئيسي',
          adminUsername: 'admin',
          adminFullName: 'المدير العام',
          // محاولة تلاعب من العميل لرفع الصلاحيات مباشرة يجب أن يرفضها الخادم
          status: 'active',
          allowedClients: 50,
        },
      });
      expect(upsert1.status).toBe(200);
      expect(upsert1.data.ok).toBe(true);
      expect(upsert1.data.license.status).toBe('trial');
      expect(upsert1.data.license.allowedClients).toBe(2);
      expect(upsert1.data.license.services).toEqual({ lan: true, cloud: true });

      const restaurantId = upsert1.data.id;

      // 2. استعلام الترخيص بمعرف الجهاز
      const byDevice = await apiJson(
        endpoint,
        `/v1/licenses/by-device?deviceId=${encodeURIComponent(hubDeviceId)}`,
      );
      expect(byDevice.status).toBe(200);
      expect(byDevice.data.license.id).toBe(restaurantId);
      expect(byDevice.data.license.restaurantName).toBe('مطعم الديرة الذكي');

      // 3. تسجيل الجهاز الرئيسي في التزامن السحابي مباشرة عبر الخادم بدون Firebase
      const hubEnv = makeMockAppAndSafeStorage(path.join(tmpDir, 'hub-userdata'));
      const hubClient = new CloudClient(hubEnv.app, hubEnv.safeStorage);
      const enrollRes = await hubClient.enrollFirebaseHub(endpoint, hubDeviceId);
      expect(enrollRes.restaurantId).toBe(restaurantId);
      expect(enrollRes.deviceLimit).toBe(2);

      // 4. إنشاء قاعدة بيانات المطعم المحلية مع موظفين اثنين ورفعها للسحابة
      const snapshotPayload = {
        orders: [],
        products: [{ id: 'prod-1', name: 'شاورما عربي', price: 5000 }],
        categories: [{ id: 'cat-1', name: 'مشويات' }],
        inventory: [],
        employees: [
          {
            id: 'emp-morning-1',
            name: 'موظف الصباح',
            username: 'cashier_morning',
            password: 'PassMorning#123',
            role: 'كاشير',
            status: 'work',
          },
          {
            id: 'emp-evening-2',
            name: 'موظف المساء',
            username: 'cashier_evening',
            password: 'PassEvening#456',
            role: 'كاشير',
            status: 'work',
          },
        ],
      };

      const bootRes = await hubClient.push(snapshotPayload);
      expect(bootRes.revision).toBeGreaterThan(0);

      // 5. إرسال طلب تفعيل دائم وطلب زيادة عدد الأجهزة (+2 ليصبح المجموع 4)
      const reqPerm = await apiJson(endpoint, '/v1/licenses/activation-requests', {
        method: 'POST',
        body: {
          hubDeviceId,
          restaurantName: 'مطعم الديرة الذكي',
          phone: '07701234567',
          type: 'permanent',
        },
      });
      expect(reqPerm.status).toBe(201);

      const reqExtra = await apiJson(endpoint, '/v1/licenses/activation-requests', {
        method: 'POST',
        body: {
          hubDeviceId,
          restaurantName: 'مطعم الديرة الذكي',
          phone: '07701234567',
          type: 'extra_devices',
          currentAllowed: 2,
          requestedDevicesCount: 2,
        },
      });
      expect(reqExtra.status).toBe(201);

      // 6. لوحة تحكم الأدمن تستعرض التراخيص والطلبات وتوافق عليها
      const unauthOverview = await apiJson(endpoint, '/admin/overview');
      expect(unauthOverview.status).toBe(401);

      const adminHeaders = { 'x-admin-key': adminKey };
      const overview1 = await apiJson(endpoint, '/admin/overview', { headers: adminHeaders });
      expect(overview1.status).toBe(200);
      expect(overview1.data.licenses.length).toBe(1);
      expect(overview1.data.requests.length).toBe(2);

      for (const reqItem of overview1.data.requests) {
        const appRes = await apiJson(
          endpoint,
          `/admin/requests/${encodeURIComponent(reqItem.id)}/approve`,
          { method: 'POST', headers: adminHeaders, body: {} },
        );
        expect(appRes.status).toBe(200);
        expect(appRes.data.ok).toBe(true);
      }

      // التحقق من تحول الترخيص إلى active ورفع الحد إلى 4 أجهزة
      const licAfterApprove = await apiJson(
        endpoint,
        `/v1/licenses/by-device?deviceId=${encodeURIComponent(hubDeviceId)}`,
      );
      expect(licAfterApprove.data.license.status).toBe('active');
      expect(licAfterApprove.data.license.allowedClients).toBe(4);

      // 7. إصدار دعوة لجهاز فرعي وانضمامه وتنزيل قاعدة البيانات التي تضم كلا الموظفين
      const inviteRes = await hubClient.createEmployeeInvitation('emp-morning-1');
      expect(inviteRes.code).toBeTruthy();

      const empEnv = makeMockAppAndSafeStorage(path.join(tmpDir, 'emp-userdata'));
      const empClient = new CloudClient(empEnv.app, empEnv.safeStorage);
      const claimRes = await empClient.claimEmployee(
        endpoint,
        inviteRes.code,
        'EMP-HW-112233',
        'cashier_morning',
        'PassMorning#123',
      );
      expect(claimRes.restaurantId).toBe(restaurantId);
      expect(claimRes.deviceLimit).toBe(4);

      const pulled = await empClient.pullNow();
      const employeesOnEmpDevice = (pulled.payload.employees || []).map((e) => e.username).sort();
      expect(employeesOnEmpDevice).toEqual(['cashier_evening', 'cashier_morning']);
      for (const emp of pulled.payload.employees || []) {
        expect(emp.password).toBeUndefined();
        expect(emp.passwordHash).toMatch(/^scrypt\$/);
      }

      // التحقق من أن عدد الأجهزة المرتبطة في لوحة الأدمن هو 2 فقط من أصل 4 رغم وجود موظفين اثنين على الجهاز الفرعي
      const overview2 = await apiJson(endpoint, '/admin/overview', { headers: adminHeaders });
      expect(overview2.data.licenses[0].linkedDevices.length).toBe(2);

      // 8. إيقاف الترخيص من لوحة الأدمن يمنع وصول جميع الأجهزة فوراً
      const blockRes = await apiJson(
        endpoint,
        `/admin/restaurants/${encodeURIComponent(restaurantId)}`,
        {
          method: 'PATCH',
          headers: adminHeaders,
          body: { status: 'blocked' },
        },
      );
      expect(blockRes.status).toBe(200);
      expect(blockRes.data.license.status).toBe('blocked');

      await expect(empClient.status()).rejects.toThrow(/device_auth_required|license_inactive/);

      // 9. إعادة تفعيل الترخيص من لوحة الأدمن تعيد تشغيل الجهاز الرئيسي وجهاز الموظف تلقائياً دون الحاجة لدعوة جديدة
      const unblockRes = await apiJson(
        endpoint,
        `/admin/restaurants/${encodeURIComponent(restaurantId)}`,
        {
          method: 'PATCH',
          headers: adminHeaders,
          body: { status: 'active' },
        },
      );
      expect(unblockRes.status).toBe(200);
      expect(unblockRes.data.license.status).toBe('active');

      const empStatusAfterUnblock = await empClient.status();
      expect(empStatusAfterUnblock.configured).toBe(true);
      expect(empStatusAfterUnblock.restaurantId).toBe(restaurantId);

      // 10. تفعيل باقة شهرية (1m) ثم إضافة فترة تجريبية إضافية ثم اختبار القفل التلقائي عند انتهاء المدة
      const sub1mRes = await apiJson(
        endpoint,
        `/admin/restaurants/${encodeURIComponent(restaurantId)}`,
        {
          method: 'PATCH',
          headers: adminHeaders,
          body: { status: 'active', plan: '1m', extendFromCurrent: false },
        },
      );
      expect(sub1mRes.status).toBe(200);
      expect(sub1mRes.data.license.status).toBe('active');
      expect(sub1mRes.data.license.plan).toBe('1m');
      expect(sub1mRes.data.license.licenseEndsAt).toBeGreaterThan(Date.now() + 29 * 86400000);

      // إضافة فترة تجريبية إضافية (+10 أيام)
      const extraTrialRes = await apiJson(
        endpoint,
        `/admin/restaurants/${encodeURIComponent(restaurantId)}`,
        {
          method: 'PATCH',
          headers: adminHeaders,
          body: { extraTrialDays: 10 },
        },
      );
      expect(extraTrialRes.status).toBe(200);
      expect(extraTrialRes.data.license.status).toBe('trial');
      expect(extraTrialRes.data.license.trialEndsAt).toBeGreaterThan(Date.now() + 9 * 86400000);

      // ضبط تاريخ انتهاء الاشتراك قبل 5 ثوانٍ للتحقق من الدخول في فترة السماح (grace — 3 أيام)
      const graceEndRes = await apiJson(
        endpoint,
        `/admin/restaurants/${encodeURIComponent(restaurantId)}`,
        {
          method: 'PATCH',
          headers: adminHeaders,
          body: { status: 'active', plan: 'custom', licenseEndsAt: Date.now() - 5000 },
        },
      );
      expect(graceEndRes.status).toBe(200);
      expect(graceEndRes.data.license.status).toBe('grace');

      // ضبط تاريخ انتهاء الاشتراك قبل 4 أيام (بعد تجاوز فترة السماح) للتحقق من القفل التلقائي الفوري (expired)
      const pastEndRes = await apiJson(
        endpoint,
        `/admin/restaurants/${encodeURIComponent(restaurantId)}`,
        {
          method: 'PATCH',
          headers: adminHeaders,
          body: { status: 'active', plan: 'custom', licenseEndsAt: Date.now() - 4 * 86400000 },
        },
      );
      expect(pastEndRes.status).toBe(200);
      expect(pastEndRes.data.license.status).toBe('expired');
      await expect(empClient.status()).rejects.toThrow(/device_auth_required|license_inactive/);
    } finally {
      child.kill();
      await new Promise((r) => setTimeout(r, 250));
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });
});
