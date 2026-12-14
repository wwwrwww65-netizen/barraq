'use strict';

/**
 * Cryptographic Ed25519 License Grant Signer for MISTER SMART.
 * - Signs canonical license payloads with an Ed25519 private key stored on the server only.
 * - Desktop clients verify offline using the corresponding public key (GET /v1/public-key).
 * - Supports Lifetime Local (offlineForever: true, cloud: false) and Cloud subscriptions with Grace Period.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function loadOrCreateKeyPair(dataDir) {
  const envPrivB64 = String(process.env.LICENSE_SIGNING_PRIVATE_KEY_B64 || '').trim();
  if (envPrivB64) {
    const privateKeyPem = Buffer.from(envPrivB64, 'base64').toString('utf8');
    const privateKey = crypto.createPrivateKey(privateKeyPem);
    const publicKey = crypto.createPublicKey(privateKey);
    const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const keyId = crypto.createHash('sha256').update(publicKeyPem).digest('hex').slice(0, 16);
    return { privateKey, publicKey, publicKeyPem, keyId };
  }

  const keyFile = path.join(dataDir, 'license-signing.ed25519.json');
  if (fs.existsSync(keyFile)) {
    const stored = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
    if (stored && stored.privateKeyPem && stored.publicKeyPem) {
      const privateKey = crypto.createPrivateKey(stored.privateKeyPem);
      const publicKey = crypto.createPublicKey(stored.publicKeyPem);
      const keyId = stored.keyId || crypto.createHash('sha256').update(stored.publicKeyPem).digest('hex').slice(0, 16);
      return { privateKey, publicKey, publicKeyPem: stored.publicKeyPem, keyId };
    }
  }

  const pair = crypto.generateKeyPairSync('ed25519');
  const privateKeyPem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const publicKeyPem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const keyId = crypto.createHash('sha256').update(publicKeyPem).digest('hex').slice(0, 16);
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(
    keyFile,
    JSON.stringify({ v: 1, alg: 'Ed25519', keyId, createdAt: Date.now(), publicKeyPem, privateKeyPem }, null, 2),
    { mode: 0o600 }
  );
  return { privateKey: pair.privateKey, publicKey: pair.publicKey, publicKeyPem, keyId };
}

function createLicenseSigner(dataDir) {
  const { privateKey, publicKey, publicKeyPem, keyId } = loadOrCreateKeyPair(dataDir);

  function signLicenseGrant(formattedLicense) {
    if (!formattedLicense || typeof formattedLicense !== 'object') return null;
    const services = formattedLicense.services && typeof formattedLicense.services === 'object'
      ? { lan: formattedLicense.services.lan !== false, cloud: formattedLicense.services.cloud === true }
      : { lan: true, cloud: false };
    const isLifetimeLocal = formattedLicense.status === 'active'
      && !formattedLicense.licenseEndsAt
      && services.cloud === false;

    const claims = {
      v: 1,
      restaurantId: String(formattedLicense.id || ''),
      hubDeviceId: String(formattedLicense.hubDeviceId || ''),
      restaurantName: String(formattedLicense.restaurantName || formattedLicense.name || ''),
      status: String(formattedLicense.status || 'trial'),
      plan: String(formattedLicense.plan || 'trial'),
      licenseType: String(formattedLicense.licenseType || formattedLicense.plan || 'trial'),
      deviceLimit: Number(formattedLicense.deviceLimit || formattedLicense.allowedClients || 1),
      services,
      offlineForever: isLifetimeLocal,
      trialStartedAt: formattedLicense.trialStartedAt || null,
      trialEndsAt: formattedLicense.trialEndsAt || null,
      licenseStartedAt: formattedLicense.licenseStartedAt || null,
      licenseEndsAt: formattedLicense.licenseEndsAt || null,
      graceEndsAt: formattedLicense.graceEndsAt || null,
      issuedAt: Date.now(),
    };

    const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const signature = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64url');
    return {
      alg: 'Ed25519',
      keyId,
      payload,
      signature,
    };
  }

  function verifyLicenseGrant(grant, overridePublicKeyPem) {
    if (!grant || typeof grant.payload !== 'string' || typeof grant.signature !== 'string') {
      return { valid: false, reason: 'malformed_grant', claims: null };
    }
    try {
      const verifyKey = overridePublicKeyPem ? crypto.createPublicKey(overridePublicKeyPem) : publicKey;
      const ok = crypto.verify(
        null,
        Buffer.from(grant.payload, 'utf8'),
        verifyKey,
        Buffer.from(grant.signature, 'base64url')
      );
      if (!ok) return { valid: false, reason: 'invalid_signature', claims: null };
      const claims = JSON.parse(Buffer.from(grant.payload, 'base64url').toString('utf8'));
      return { valid: true, reason: 'ok', claims };
    } catch (e) {
      return { valid: false, reason: e.message || 'verify_error', claims: null };
    }
  }

  return {
    keyId,
    publicKeyPem,
    signLicenseGrant,
    verifyLicenseGrant,
  };
}

module.exports = { createLicenseSigner };
