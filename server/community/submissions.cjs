'use strict';
/**
 * Community submissions (public questions and community petitions), POST /api/community/submit.
 *
 * In ONE Firestore transaction:
 *   1. the caller's membership must be active and bound to the token's email (authoritative check);
 *   2. idempotency: the document id is derived from (uid, Idempotency-Key). A retry with the same content returns the saved
 *      submission without counting again; the same key with different content is refused (409);
 *   3. rate limit: at most 3 new submissions in any rolling 24 hours, kept in community_rate_limits/{uid};
 *   4. the submission is saved privately as pending_screening.
 * Then automated screening labels it (pending_review). Nothing is ever published here: only the founder publishes.
 */
const { Timestamp } = require('firebase-admin/firestore');
const { ApiError } = require('./http.cjs');
const { readMember, assertActiveMember } = require('./auth.cjs');
const { validateSubmission, isValidIdempotencyKey, submissionFingerprint, submissionId } = require('./validate.cjs');
const { sha256Hex, safeEqualHex } = require('./crypto.cjs');
const { COLLECTIONS, SUBMISSION_RATE, SUBMISSION_STATUS, MEMBER_STATUS } = require('./constants.cjs');
const { syncPilotClaim, publicMember } = require('./membership.cjs');

const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);

/** Events inside the rolling window, oldest first. */
function recentEvents(rateDoc, now) {
  const events = rateDoc && Array.isArray(rateDoc.submit_events) ? rateDoc.submit_events : [];
  return events.filter((t) => Number.isFinite(t) && t > now - SUBMISSION_RATE.windowMs && t <= now + 60000).sort((a, b) => a - b);
}

function rateSummary(events, now) {
  const used = events.length;
  const nextFreeAt = used >= SUBMISSION_RATE.max ? events[used - SUBMISSION_RATE.max] + SUBMISSION_RATE.windowMs : null;
  return { used, limit: SUBMISSION_RATE.max, window_hours: SUBMISSION_RATE.windowMs / 3600000, next_available_at: nextFreeAt && nextFreeAt > now ? nextFreeAt : null };
}

/** The author's own view of a submission. */
function ownView(id, s) {
  return {
    id,
    kind: s.kind,
    title: s.title,
    topic: s.topic,
    status: s.status,
    created_at: ms(s.created_at),
    decided_at: s.review ? ms(s.review.decided_at) : null,
    decision_note: s.review && s.review.public_note ? s.review.public_note : null,
  };
}

async function submit(deps, ctx, idempotencyKey, body) {
  if (!isValidIdempotencyKey(idempotencyKey)) {
    throw new ApiError(400, 'idempotency_key_required', 'Reload the page and try again.');
  }
  const v = validateSubmission(body);
  if (!v.ok) throw new ApiError(422, 'invalid_submission', 'Check the highlighted fields.', { fields: v.errors });

  const id = submissionId(ctx.uid, idempotencyKey);
  const fingerprint = submissionFingerprint(v.value);
  const subRef = deps.db.collection(COLLECTIONS.submissions).doc(id);
  const rateRef = deps.db.collection(COLLECTIONS.rateLimits).doc(ctx.uid);
  const now = deps.now();

  const result = await deps.db.runTransaction(async (tx) => {
    const member = await readMember(deps, ctx.uid, tx);
    assertActiveMember(ctx, member.data);
    const [subSnap, rateSnap] = await Promise.all([tx.get(subRef), tx.get(rateRef)]);
    const events = recentEvents(rateSnap.exists ? rateSnap.data() : null, now);

    if (subSnap.exists) {
      const existing = subSnap.data();
      if (existing.uid !== ctx.uid || existing.request_fingerprint !== fingerprint) {
        throw new ApiError(409, 'idempotency_conflict', 'This draft was already submitted with different content. Start a new draft.');
      }
      return { created: false, data: existing, events };
    }

    if (events.length >= SUBMISSION_RATE.max) {
      const summary = rateSummary(events, now);
      throw new ApiError(429, 'rate_limited', `You can submit ${SUBMISSION_RATE.max} times in 24 hours. Try again later.`, {
        retry_after_seconds: summary.next_available_at ? Math.ceil((summary.next_available_at - now) / 1000) : null,
      });
    }

    const ts = Timestamp.fromMillis(now);
    const data = {
      uid: ctx.uid,
      country: 'CA',
      kind: v.value.kind,
      title: v.value.title,
      description: v.value.description,
      topic: v.value.topic,
      addressee: v.value.addressee,
      requested_action: v.value.requestedAction,
      status: SUBMISSION_STATUS.pendingScreening,
      request_fingerprint: fingerprint,
      idempotency_key_sha256: sha256Hex(idempotencyKey),
      eligibility_version: member.data.eligibility_version || null,
      created_at: ts,
      updated_at: ts,
      screening: null,
      review: null,
    };
    const nextEvents = [...events, now];
    tx.set(subRef, data);
    tx.set(rateRef, { uid: ctx.uid, submit_events: nextEvents, updated_at: ts });
    return { created: true, data, events: nextEvents };
  });

  let data = result.data;
  if (result.created) data = await screenSubmission(deps, subRef, data);

  return {
    status: result.created ? 201 : 200,
    body: { submission: ownView(id, data), created: result.created, replay: !result.created, rate: rateSummary(result.events, now) },
  };
}

/** Labels a pending_screening submission. Failures leave it pending_screening, which the founder still reviews. */
async function screenSubmission(deps, subRef, data) {
  try {
    const verdict = await deps.screener.screen({
      kind: data.kind, topic: data.topic, title: data.title, description: data.description, requestedAction: data.requested_action,
    });
    const screening = { ...verdict, screened_at: Timestamp.fromMillis(deps.now()) };
    const updated = await deps.db.runTransaction(async (tx) => {
      const snap = await tx.get(subRef);
      if (!snap.exists || snap.data().status !== SUBMISSION_STATUS.pendingScreening) return snap.exists ? snap.data() : data;
      const patch = { status: SUBMISSION_STATUS.pendingReview, screening, updated_at: Timestamp.fromMillis(deps.now()) };
      tx.update(subRef, patch);
      return { ...snap.data(), ...patch };
    });
    return updated;
  } catch (err) {
    console.error('[community-api] screening step failed:', err && err.message);
    return data;
  }
}

/** GET /api/community/me: membership, the caller's own submissions and their rate-limit window. Also repairs the claim. */
async function status(deps, ctx) {
  const now = deps.now();
  const member = (await deps.db.collection(COLLECTIONS.members).doc(ctx.uid).get());
  const m = member.exists ? member.data() : null;
  const sameEmail = !!m && safeEqualHex(m.email_hmac, ctx.emailHmac);
  const active = sameEmail && m.status === MEMBER_STATUS.active;
  const tokenHasClaim = ctx.claims.cv_pilot === true;
  let claimSynced = tokenHasClaim === active;
  if (!claimSynced || (m && m.claim_synced !== true)) claimSynced = await syncPilotClaim(deps, ctx.uid, active);

  let submissions = [];
  let rate = rateSummary([], now);
  if (m) {
    const [subs, rateSnap] = await Promise.all([
      deps.db.collection(COLLECTIONS.submissions).where('uid', '==', ctx.uid).limit(25).get(),
      deps.db.collection(COLLECTIONS.rateLimits).doc(ctx.uid).get(),
    ]);
    submissions = subs.docs.map((d) => ownView(d.id, d.data())).sort((a, b) => (b.created_at || 0) - (a.created_at || 0)).slice(0, 20);
    rate = rateSummary(recentEvents(rateSnap.exists ? rateSnap.data() : null, now), now);
  }
  return {
    status: 200,
    body: {
      member: sameEmail ? publicMember(m) : (m ? { status: 'email_mismatch', joined_at: null, eligibility_version: null } : null),
      can_submit: active,
      claim_synced: claimSynced,
      refresh_token: claimSynced && tokenHasClaim !== active,
      submissions,
      rate,
    },
  };
}

module.exports = { submit, status, screenSubmission, recentEvents, rateSummary, ownView };
