'use strict';
/**
 * Hashing for the community pilot.
 *
 * Invitations are looked up by HMAC-SHA-256 of the normalised email address with a server-side secret
 * (CV_COMMUNITY_INVITE_HMAC_KEY), never by plain SHA-256: without the key, a leaked invitation or membership record cannot be
 * matched to an address by hashing guessed emails. The plaintext address is never stored.
 */
const crypto = require('crypto');

/** Domain separation, so the same key could never produce a matching value for another purpose. */
const HMAC_CONTEXT = 'civic-voice/community-invite/v1\n';
const MIN_KEY_BYTES = 32;

/** Trimmed and lower-cased. No provider-specific rewriting (Gmail dots, +tags): the invited address must match exactly. */
function normalizeEmail(email) {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

/** Decodes the secret: "base64:<value>", "hex:<value>", or a raw string. Refuses anything shorter than 32 bytes. */
function decodeHmacKey(raw) {
  if (typeof raw !== 'string' || !raw) throw new Error('invite HMAC key is not set');
  let buf;
  if (raw.startsWith('base64:')) buf = Buffer.from(raw.slice(7), 'base64');
  else if (raw.startsWith('hex:')) buf = Buffer.from(raw.slice(4), 'hex');
  else buf = Buffer.from(raw, 'utf8');
  if (buf.length < MIN_KEY_BYTES) throw new Error(`invite HMAC key must be at least ${MIN_KEY_BYTES} bytes`);
  return buf;
}

/** Hex HMAC-SHA-256 of the normalised address. Used as the invitation document id and stored on the membership. */
function emailHmac(email, key) {
  const norm = normalizeEmail(email);
  if (!norm || !norm.includes('@')) throw new Error('a valid email address is required');
  return crypto.createHmac('sha256', key).update(HMAC_CONTEXT).update(norm).digest('hex');
}

const sha256Hex = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/** Constant-time comparison of two hex strings of equal length. */
function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/** "j***@gmail.com": enough for the founder to recognise an address in a plan, without printing it in full. */
function maskEmail(email) {
  const norm = normalizeEmail(email);
  const at = norm.lastIndexOf('@');
  if (at < 1) return '***';
  return `${norm[0]}***${norm.slice(at)}`;
}

module.exports = { normalizeEmail, decodeHmacKey, emailHmac, sha256Hex, safeEqualHex, maskEmail, MIN_KEY_BYTES };
