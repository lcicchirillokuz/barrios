'use strict';

function verifiedGoogleIdentity(info, clientId, now = Date.now()) {
  if (!info || info.aud !== clientId) return null;
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(info.iss)) return null;
  const expiresAt = Number(info.exp) * 1000;
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
  if (String(info.email_verified).toLowerCase() !== 'true') return null;
  if (typeof info.sub !== 'string' || !info.sub || typeof info.email !== 'string' || !info.email) return null;
  return {
    sub: info.sub,
    email: info.email,
    emailVerified: true,
    given: info.given_name || (info.name || '').split(' ')[0] || '',
  };
}

function isAdminGoogleIdentity(identity, configuredEmail) {
  if (!identity || identity.emailVerified !== true || typeof identity.email !== 'string') return false;
  const expectedEmail = String(configuredEmail || '').trim().toLowerCase();
  return !!expectedEmail && identity.email.trim().toLowerCase() === expectedEmail;
}

module.exports = { isAdminGoogleIdentity, verifiedGoogleIdentity };
