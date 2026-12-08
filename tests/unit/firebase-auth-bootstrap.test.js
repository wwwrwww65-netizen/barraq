import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const authClient = require('../../firebase-auth-client');

describe('Firebase employee auth client', () => {
  it('uses the verified Mister Casher desktop Web App public config', () => {
    const status = authClient.getStatus();
    expect(status.projectId).toBe('mister-23108');
    expect(status.appId).toBe('1:130749360567:web:d1bcaff659899dd5226032');
    expect(status.configured).toBe(true);
    expect(status.enabled).toBe(true);
    expect(status.state).toBe('firebase_auth_auto_device_enrollment');
  });

  it('maps normalized usernames to stable non-reversible Firebase email aliases', () => {
    const first = authClient.usernameToAuthEmail(' Cashier_1 ');
    const second = authClient.usernameToAuthEmail('cashier_1');
    expect(first).toBe(second);
    expect(first).toMatch(/^u_[a-f0-9]{64}@employees\.baraaq\.invalid$/);
    expect(first).not.toContain('cashier_1');
  });

  it('rejects empty or oversized usernames before making a network request', () => {
    expect(() => authClient.usernameToAuthEmail('')).toThrow('invalid_username');
    expect(() => authClient.usernameToAuthEmail('x'.repeat(81))).toThrow('invalid_username');
  });

  it('does not expose a service-account credential or private key', () => {
    expect(authClient.firebaseConfig).not.toHaveProperty('privateKey');
    expect(authClient.firebaseConfig).not.toHaveProperty('clientEmail');
    expect(authClient.firebaseConfig.projectId).toBe('mister-23108');
  });
});
