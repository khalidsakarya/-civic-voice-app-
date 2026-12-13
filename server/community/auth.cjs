'use strict';
/**
 * Who is calling, checked on every community request:
 * - a Firebase ID token in "Authorization: Bearer <token>", verified by the Admin SDK with revocation checked;
 * - a verified email address;
 * - optionally an App Check token (when CV_COMMUNITY_REQUIRE_APP_CHECK is 'true').
 *
 * Participation additionally needs an ACTIVE community_members/{uid} record whose email HMAC matches the token's email.
 * The membership record is authoritative; the cv_pilot claim is never used to allow anything.
 */
const { ApiError } = require('./http.cjs');
const { emailHmac, safeEqualHex } = require('./crypto.cjs');
const { COLLECTIONS, MEMBER_STATUS } = require('./constants.cjs');

const BEARER_RE = /^Bearer ([A-Za-z0-9._-]{20,4096})$/;

async function authenticate(req, deps) {
  if (deps.requireAppCheck) {
    const appCheckToken = req.headers['x-firebase-appcheck'];
    if (typeof appCheckToken !== 'string' || !appCheckToken) throw new ApiError(401, 'app_check_required', 'Reload the page and try again.');
    try { await deps.appCheck.verifyToken(appCheckToken); } catch (_) { throw new ApiError(401, 'app_check_invalid', 'Reload the page and try again.'); }
  }
  const m = BEARER_RE.exec(String(req.headers.authorization || ''));
  if (!m) throw new ApiError(401, 'sign_in_required', 'Sign in to continue.');
  let decoded;
  try {
    decoded = await deps.auth.verifyIdToken(m[1], true);
  } catch (err) {
    const revoked = err && (err.code === 'auth/id-token-revoked' || err.code === 'auth/user-disabled');
    throw new ApiError(401, revoked ? 'session_revoked' : 'sign_in_required', revoked ? 'Your session has ended. Sign in again.' : 'Sign in to continue.');
  }
  if (!decoded.email || decoded.email_verified !== true) {
    throw new ApiError(403, 'email_not_verified', 'Your email address must be verified to take part.');
  }
  return { uid: decoded.uid, email: decoded.email, emailHmac: emailHmac(decoded.email, deps.hmacKey), claims: decoded };
}

/** Reads the caller's membership (or null). Used inside or outside a transaction. */
async function readMember(deps, uid, tx = null) {
  const ref = deps.db.collection(COLLECTIONS.members).doc(uid);
  const snap = tx ? await tx.get(ref) : await ref.get();
  return snap.exists ? { ref, data: snap.data() } : { ref, data: null };
}

/** Throws unless the caller has an active membership bound to the same email address. Returns the member data. */
function assertActiveMember(ctx, member) {
  if (!member) throw new ApiError(403, 'not_a_member', 'Taking part needs a confirmed pilot invitation.');
  if (member.status !== MEMBER_STATUS.active) throw new ApiError(403, 'membership_inactive', 'Your pilot access is not active.');
  if (!safeEqualHex(member.email_hmac, ctx.emailHmac)) {
    throw new ApiError(403, 'membership_email_mismatch', 'Your pilot access belongs to a different email address.');
  }
  return member;
}

module.exports = { authenticate, readMember, assertActiveMember };
