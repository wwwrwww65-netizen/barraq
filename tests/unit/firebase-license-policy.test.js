import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { licenseIsUsable } = require('../../firebase-admin-service');

describe('restaurant license gate for employee provisioning', () => {
  it('accepts an active license with an assigned device allowance', () => {
    expect(licenseIsUsable({ status: 'active', allowedClients: 5 })).toBe(true);
  });

  it('accepts an active license even when its old trial end date has passed', () => {
    expect(licenseIsUsable({
      status: 'active',
      allowedClients: 5,
      trialEndsAt: new Date(Date.now() - 60_000)
    })).toBe(true);
  });

  it('rejects an expired trial license', () => {
    expect(licenseIsUsable({
      status: 'trial',
      allowedClients: 2,
      trialEndsAt: new Date(Date.now() - 60_000)
    })).toBe(false);
  });

  it('rejects an active license whose explicit expiry date has passed', () => {
    expect(licenseIsUsable({
      status: 'active',
      allowedClients: 2,
      expiryDate: new Date(Date.now() - 60_000)
    })).toBe(false);
  });

  it('rejects blocked, expired, or zero-device licenses', () => {
    expect(licenseIsUsable({ status: 'blocked', allowedClients: 5 })).toBe(false);
    expect(licenseIsUsable({ status: 'expired', allowedClients: 5 })).toBe(false);
    expect(licenseIsUsable({ status: 'active', allowedClients: 0 })).toBe(false);
  });
});
