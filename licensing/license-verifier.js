'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

class LicenseVerifier {
  constructor() {
    this.keyFilePath = null;
    this.cachedKey = null;
  }

  init(userDataDir) {
    if (!userDataDir) return;
    this.keyFilePath = path.join(userDataDir, 'license-public-key.json');
    this.loadCachedKey();
  }

  loadCachedKey() {
    if (!this.keyFilePath) return null;
    try {
      if (fs.existsSync(this.keyFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.keyFilePath, 'utf8'));
        if (parsed && typeof parsed.publicKeyPem === 'string' && parsed.publicKeyPem.includes('BEGIN PUBLIC KEY')) {
          this.cachedKey = parsed;
          return this.cachedKey;
        }
      }
    } catch (_) {}
    return null;
  }

  savePublicKey(keyData) {
    if (!keyData || typeof keyData.publicKeyPem !== 'string') return false;
    const record = {
      keyId: String(keyData.keyId || ''),
      alg: String(keyData.alg || 'Ed25519'),
      publicKeyPem: String(keyData.publicKeyPem),
      savedAt: Date.now(),
    };
    this.cachedKey = record;
    if (this.keyFilePath) {
      try {
        fs.mkdirSync(path.dirname(this.keyFilePath), { recursive: true });
        fs.writeFileSync(this.keyFilePath, JSON.stringify(record, null, 2), 'utf8');
      } catch (_) {}
    }
    return true;
  }

  hasPublicKey() {
    return !!(this.cachedKey && this.cachedKey.publicKeyPem);
  }

  /**
   * Verifies an Ed25519 signed license grant produced by cloud-server/license-signer.js.
   * Format: { alg: 'Ed25519', keyId: string, payload: base64url(JSON), signature: base64url(sig) }
   */
  verifySignedGrant(signedGrant, expectedHubDeviceId) {
    if (
      !signedGrant ||
      typeof signedGrant !== 'object' ||
      typeof signedGrant.payload !== 'string' ||
      typeof signedGrant.signature !== 'string'
    ) {
      return { verified: false, reason: 'missing_signature' };
    }
    if (!this.cachedKey || !this.cachedKey.publicKeyPem) {
      return { verified: false, reason: 'no_public_key_cached' };
    }
    try {
      const pubKey = crypto.createPublicKey(this.cachedKey.publicKeyPem);
      const ok = crypto.verify(
        null,
        Buffer.from(signedGrant.payload, 'utf8'),
        pubKey,
        Buffer.from(signedGrant.signature, 'base64url')
      );
      if (!ok) return { verified: false, reason: 'invalid_signature' };
      const claims = JSON.parse(Buffer.from(signedGrant.payload, 'base64url').toString('utf8'));
      if (
        expectedHubDeviceId &&
        claims &&
        claims.hubDeviceId &&
        String(claims.hubDeviceId) !== String(expectedHubDeviceId)
      ) {
        return { verified: false, reason: 'device_mismatch' };
      }
      return { verified: true, claims };
    } catch (e) {
      return { verified: false, reason: e.message || 'verify_error' };
    }
  }
}

module.exports = {
  LicenseVerifier,
  defaultVerifier: new LicenseVerifier(),
};
