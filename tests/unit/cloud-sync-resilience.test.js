import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { describe, it, expect } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');

function getElectronNodeBinary() {
  const winElectron = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (fs.existsSync(winElectron)) return winElectron;
  return process.execPath;
}

describe('Cloud Sync Resilience, Watchdog, Self-Healing & Verification E2E', () => {
  it('يجتاز جميع اختبارات الانقطاع ليومين والتعارض وحارس المزامنة والتحقق الشامل بدون فقدان أي عملية', () => {
    const runner = path.join(root, 'tests', 'integration', 'cloud-sync-resilience-runner.cjs');
    const out = execFileSync(getElectronNodeBinary(), [runner], {
      cwd: root,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      timeout: 120_000,
    });
    expect(out).toContain('PASS Test 1');
    expect(out).toContain('PASS Test 2');
    expect(out).toContain('PASS Test 3');
    expect(out).toContain('PASS Test 4');
    expect(out).toContain('PASS Test 5');
    expect(out).toContain('PASS Test 6');
    expect(out).toContain('PASS Test 7');
    expect(out).toContain('"allResilienceChecksPassed":7');
  }, 120_000);
});
