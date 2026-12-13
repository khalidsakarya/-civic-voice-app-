'use strict';
/**
 * Joining the pilot and keeping the display claim in step with the membership record.
 *
 * join (POST /api/community/join), in ONE Firestore transaction:
 *   - an existing active membership for this account and email is returned as is (idempotent: safe to call again);
 *   - a suspended or revoked membership is refused;
 *   - otherwise a pending, unexpired invitation for HMAC(email) must exist; it is marked used by this uid, and
 *     community_members/{uid} is created with the 18+ and community-rules acknowledgements and the wording version.
 * After the transaction the cv_pilot claim is set. If that fails, the membership still stands (it is authoritative) and the
 * claim is retried by the next join, by GET /api/community/me, or by the founder tool (sync-claims).
 */
const { Timestamp } = require('firebase-admin/firestore');
const { ApiError } = require('./http.cjs');
const { readMember, assertActiveMember } = require('./auth.cjs');
const { COLLECTIONS, ELIGIBILITY_VERSION, MEMBER_STATUS, PILOT_CLAIM } = require('./constants.cjs');

const HMAC_KEY_ID = 'v1';

function parseJoinBody(body) {
  const allowed = ['age_ack', 'rules_ack', 'eligibility_version'];
  if (!body || typeof body !== 'object' || Object.keys(body).some((k) => !allowed.includes(k))) {
    throw new ApiError(400, 'invalid_request', 'Unexpected request.');
  }
  if (body.age_ack !== true || body.rules_ack !== true) {
    throw new ApiError(400, 'acknowledgement_required', 'Confirm that you are 18 or older and that you will follow the community rules.');
  }
  if (body.eligibility_version !== ELIGIBILITY_VERSION) {
    throw new ApiError(409, 'eligibility_version_changed', 'The eligibility wording has changed. Reload the page and read it again.');
  }
}

/**
 * Makes the cv_pilot claim match the membership (true only when active). Other claims are preserved.
 * Returns true when the claim is in step afterwards; never throws.
 */
async function syncPilotClaim(deps, uid, shouldHave) {
  try {
    const user = await deps.auth.getUser(uid);
    const claims = { ...(user.customClaims || {}) };
    const has = claims[PILOT_CLAIM] === true;
    if (has !== shouldHave) {
      if (shouldHave) claims[PILOT_CLAIM] = true; else delete claims[PILOT_CLAIM];
      await deps.auth.setCustomUserClaims(uid, Object.keys(claims).length ? claims : null);
    }
    await deps.db.collection(COLLECTIONS.members).doc(uid).set(
      { claim_synced: true, claim_synced_at: Timestamp.fromMillis(deps.now()) }, { merge: true },
    ).catch(() => {});
    return true;
  } catch (err) {
    console.error('[community-api] claim sync failed:', err && err.code ? err.code : (err && err.message));
    return false;
  }
}

async function join(deps, ctx, body) {
  parseJoinBody(body);
  const now = deps.now();
  const inviteRef = deps.db.collection(COLLECTIONS.invites).doc(ctx.emailHmac);

  const outcome = await deps.db.runTransaction(async (tx) => {
    const member = await readMember(deps, ctx.uid, tx);
    if (member.data) {
      assertActiveMember(ctx, member.data);
      return { created: false, member: member.data };
    }
    const inviteSnap = await tx.get(inviteRef);
    const invite = inviteSnap.exists ? inviteSnap.data() : null;
    const valid = invite && invite.status === 'pending' && invite.expires_at && invite.expires_at.toMillis() > now;
    if (!valid) {
      throw new ApiError(403, 'not_invited', 'No valid invitation was found for this email address. If yours has expired, ask Civic Voice for a new one.');
    }
    const ts = Timestamp.fromMillis(now);
    const data = {
      uid: ctx.uid,
      status: MEMBER_STATUS.active,
      email_hmac: ctx.emailHmac,
      hmac_key_id: invite.hmac_key_id || HMAC_KEY_ID,
      invite_id: inviteRef.id,
      age_ack: true,
      rules_ack: true,
      eligibility_version: ELIGIBILITY_VERSION,
      ack_at: ts,
      joined_at: ts,
      updated_at: ts,
      status_changed_at: ts,
      status_reason: null,
      claim_synced: false,
    };
    tx.set(member.ref, data);
    tx.update(inviteRef, { status: 'used', used_by_uid: ctx.uid, used_at: ts });
    return { created: true, member: data };
  });

  const claimSynced = outcome.member.claim_synced === true && ctx.claims[PILOT_CLAIM] === true
    ? true
    : await syncPilotClaim(deps, ctx.uid, true);
  return {
    status: outcome.created ? 201 : 200,
    body: { member: publicMember(outcome.member), created: outcome.created, claim_synced: claimSynced, refresh_token: claimSynced },
  };
}

/** What the browser may see about a membership: no hashes, no invite id. */
function publicMember(m) {
  if (!m) return null;
  const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);
  return { status: m.status, joined_at: ms(m.joined_at), eligibility_version: m.eligibility_version || null };
}

module.exports = { join, syncPilotClaim, publicMember, parseJoinBody, HMAC_KEY_ID };
