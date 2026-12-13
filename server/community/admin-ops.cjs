'use strict';
/**
 * Founder-only operations for the community pilot, used by engine/community-admin.cjs (never exposed over HTTP).
 *
 * Every change is two steps, like the other Civic Voice engine scripts:
 *   1. plan(...)  reads the current state and returns { plan, plan_sha256 } — nothing is written;
 *   2. apply(..., approvedSha) recomputes the plan, refuses if its hash differs from the approved one (the state changed or
 *      the command differs), then writes in a transaction that re-checks the same preconditions.
 */
const { Timestamp } = require('firebase-admin/firestore');
const { emailHmac, maskEmail, sha256Hex, normalizeEmail } = require('./crypto.cjs');
const { COLLECTIONS, MEMBER_STATUS, SUBMISSION_STATUS, INVITE_MAX_DAYS } = require('./constants.cjs');
const { syncPilotClaim, HMAC_KEY_ID } = require('./membership.cjs');

const canonical = (v) => JSON.stringify(v, Object.keys(flatKeys(v)).sort());
function flatKeys(v, acc = {}) {
  if (v && typeof v === 'object') for (const k of Object.keys(v)) { acc[k] = true; flatKeys(v[k], acc); }
  return acc;
}
const hashPlan = (plan) => sha256Hex(canonical(plan));
const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);
const iso = (t) => (ms(t) ? new Date(ms(t)).toISOString() : null);

class OpError extends Error {}
const fail = (msg) => { throw new OpError(msg); };

/** End of the given day in Ottawa time is not needed: expiry is 23:59:59 UTC of the date, stated in the plan. */
function parseExpiry(dateStr, now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) fail('--expires must be a date YYYY-MM-DD');
  const t = Date.parse(`${dateStr}T23:59:59Z`);
  if (!Number.isFinite(t) || t <= now) fail('--expires must be in the future');
  if (t - now > INVITE_MAX_DAYS * 86400000) fail(`--expires must be within ${INVITE_MAX_DAYS} days`);
  return t;
}

const requireText = (s, name, max = 500) => {
  const v = typeof s === 'string' ? s.trim() : '';
  if (!v) fail(`${name} is required`);
  if (v.length > max) fail(`${name} is too long (max ${max})`);
  return v;
};

// ── Plans ───────────────────────────────────────────────────────────────────────────────────────────────────────────

async function planInvite(deps, { email, expires }) {
  if (!normalizeEmail(email).includes('@')) fail('--email is required');
  const id = emailHmac(email, deps.hmacKey);
  const expiresAt = parseExpiry(expires, deps.now());
  const snap = await deps.db.collection(COLLECTIONS.invites).doc(id).get();
  const cur = snap.exists ? snap.data() : null;
  if (cur && cur.status === 'used') fail('this address has already used an invitation (see list-members)');
  if (cur && cur.status === 'pending' && ms(cur.expires_at) > deps.now()) fail('a pending invitation already exists; revoke it first to change its expiry');
  return { action: 'invite', invite_id: id, email_masked: maskEmail(email), expires_at: new Date(expiresAt).toISOString(), current_status: cur ? cur.status : null };
}

async function planRevokeInvite(deps, { email }) {
  const id = emailHmac(email, deps.hmacKey);
  const snap = await deps.db.collection(COLLECTIONS.invites).doc(id).get();
  if (!snap.exists) fail('no invitation for this address');
  const cur = snap.data();
  if (cur.status !== 'pending') fail(`the invitation is ${cur.status}, not pending`);
  return { action: 'revoke-invite', invite_id: id, email_masked: maskEmail(email), current_status: cur.status, expires_at: iso(cur.expires_at) };
}

const MEMBER_TRANSITIONS = {
  suspend: { from: [MEMBER_STATUS.active], to: MEMBER_STATUS.suspended },
  reinstate: { from: [MEMBER_STATUS.suspended], to: MEMBER_STATUS.active },
  revoke: { from: [MEMBER_STATUS.active, MEMBER_STATUS.suspended], to: MEMBER_STATUS.revoked },
};

async function planMember(deps, action, { uid, reason }) {
  const t = MEMBER_TRANSITIONS[action];
  if (!t) fail(`unknown member action ${action}`);
  if (!uid || typeof uid !== 'string') fail('--uid is required');
  const r = requireText(reason, '--reason');
  const snap = await deps.db.collection(COLLECTIONS.members).doc(uid).get();
  if (!snap.exists) fail('no membership for this uid');
  const cur = snap.data();
  if (!t.from.includes(cur.status)) fail(`cannot ${action} a membership that is ${cur.status}`);
  return { action, uid, current_status: cur.status, new_status: t.to, reason: r, joined_at: iso(cur.joined_at) };
}

async function planReview(deps, action, { id, note, publicNote }) {
  if (!['approve', 'decline'].includes(action)) fail(`unknown review action ${action}`);
  if (!/^[0-9a-f]{40}$/.test(id || '')) fail('--id must be a submission id (40 hex characters)');
  const snap = await deps.db.collection(COLLECTIONS.submissions).doc(id).get();
  if (!snap.exists) fail('no submission with this id');
  const s = snap.data();
  if (![SUBMISSION_STATUS.pendingReview, SUBMISSION_STATUS.pendingScreening].includes(s.status)) fail(`the submission is already ${s.status}`);
  const author = await deps.db.collection(COLLECTIONS.members).doc(s.uid).get();
  const authorStatus = author.exists ? author.data().status : null;
  if (action === 'approve' && authorStatus !== MEMBER_STATUS.active) fail(`the author's membership is ${authorStatus || 'missing'}; only active members' submissions can be published`);
  return {
    action,
    submission_id: id,
    current_status: s.status,
    request_fingerprint: s.request_fingerprint,
    kind: s.kind,
    topic: s.topic,
    title: s.title,
    screening_decision: s.screening ? s.screening.decision : 'not_screened',
    author_status: authorStatus,
    note: requireText(note, '--note'),
    public_note: publicNote ? requireText(publicNote, '--public-note', 300) : null,
  };
}

const PLANNERS = {
  invite: planInvite,
  'revoke-invite': planRevokeInvite,
  suspend: (d, a) => planMember(d, 'suspend', a),
  reinstate: (d, a) => planMember(d, 'reinstate', a),
  revoke: (d, a) => planMember(d, 'revoke', a),
  approve: (d, a) => planReview(d, 'approve', a),
  decline: (d, a) => planReview(d, 'decline', a),
};

async function plan(deps, command, args) {
  const planner = PLANNERS[command];
  if (!planner) fail(`unknown command ${command}`);
  const p = await planner(deps, args);
  return { plan: p, plan_sha256: hashPlan(p) };
}

// ── Apply ───────────────────────────────────────────────────────────────────────────────────────────────────────────

async function apply(deps, command, args, approvedSha) {
  if (!/^[0-9a-f]{64}$/.test(approvedSha || '')) fail('--approve-plan=<sha256> is required to apply');
  const { plan: p, plan_sha256: sha } = await plan(deps, command, args);
  if (sha !== approvedSha) fail(`plan hash mismatch: the current plan is ${sha}. Review it again before approving.`);
  const ts = Timestamp.fromMillis(deps.now());
  const log = (tx, extra) => tx.set(deps.db.collection(COLLECTIONS.moderationLog).doc(), { at: ts, actor: 'founder-cli', plan_sha256: sha, ...extra });
  const followUps = [];

  await deps.db.runTransaction(async (tx) => {
    if (command === 'invite' || command === 'revoke-invite') {
      const ref = deps.db.collection(COLLECTIONS.invites).doc(p.invite_id);
      const snap = await tx.get(ref);
      const status = snap.exists ? snap.data().status : null;
      if (status !== p.current_status) fail('the invitation changed since the plan was made');
      if (command === 'invite') {
        tx.set(ref, { status: 'pending', hmac_key_id: HMAC_KEY_ID, created_at: ts, expires_at: Timestamp.fromMillis(Date.parse(p.expires_at)), created_by: 'founder-cli', used_by_uid: null, used_at: null });
      } else {
        tx.update(ref, { status: 'revoked', revoked_at: ts });
      }
      log(tx, { action: command, invite_id: p.invite_id });
      return;
    }
    if (MEMBER_TRANSITIONS[command]) {
      const ref = deps.db.collection(COLLECTIONS.members).doc(p.uid);
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data().status !== p.current_status) fail('the membership changed since the plan was made');
      tx.update(ref, { status: p.new_status, status_reason: p.reason, status_changed_at: ts, updated_at: ts, claim_synced: false });
      log(tx, { action: command, uid: p.uid, from: p.current_status, to: p.new_status, reason: p.reason });
      followUps.push(async () => {
        const synced = await syncPilotClaim(deps, p.uid, p.new_status === MEMBER_STATUS.active);
        if (p.new_status !== MEMBER_STATUS.active) await deps.auth.revokeRefreshTokens(p.uid);
        return { claim_synced: synced, tokens_revoked: p.new_status !== MEMBER_STATUS.active };
      });
      return;
    }
    // approve / decline
    const ref = deps.db.collection(COLLECTIONS.submissions).doc(p.submission_id);
    const snap = await tx.get(ref);
    if (!snap.exists) fail('the submission no longer exists');
    const s = snap.data();
    if (s.status !== p.current_status || s.request_fingerprint !== p.request_fingerprint) fail('the submission changed since the plan was made');
    const decided = command === 'approve' ? SUBMISSION_STATUS.approved : SUBMISSION_STATUS.declined;
    if (command === 'approve') {
      const authorRef = deps.db.collection(COLLECTIONS.members).doc(s.uid);
      const author = await tx.get(authorRef);
      if (!author.exists || author.data().status !== MEMBER_STATUS.active) fail('the author is no longer an active member');
      tx.set(deps.db.collection(COLLECTIONS.items).doc(p.submission_id), {
        country: 'CA', kind: s.kind, title: s.title, description: s.description, topic: s.topic,
        addressee: s.addressee || null, requested_action: s.requested_action || null,
        status: 'open', published_at: ts, updated_at: ts, submission_id: p.submission_id,
      });
    }
    tx.update(ref, {
      status: decided, updated_at: ts,
      review: { decision: decided, decided_at: ts, note: p.note, public_note: p.public_note, actor: 'founder-cli' },
    });
    log(tx, { action: command, submission_id: p.submission_id, screening_decision: p.screening_decision, note: p.note });
  });

  const after = {};
  for (const f of followUps) Object.assign(after, await f());
  return { applied: true, plan: p, plan_sha256: sha, ...after };
}

// ── Read-only listings (no plaintext emails exist to print) ─────────────────────────────────────────────────────────

async function listInvites(deps) {
  const snap = await deps.db.collection(COLLECTIONS.invites).limit(200).get();
  return snap.docs.map((d) => ({ invite_id: d.id.slice(0, 12), status: d.data().status, expires_at: iso(d.data().expires_at), used_by_uid: d.data().used_by_uid || null }));
}

async function listMembers(deps) {
  const snap = await deps.db.collection(COLLECTIONS.members).limit(200).get();
  return snap.docs.map((d) => ({ uid: d.id, status: d.data().status, joined_at: iso(d.data().joined_at), claim_synced: d.data().claim_synced === true, reason: d.data().status_reason || null }));
}

/** Submissions waiting for the founder: flagged first, then oldest first. */
async function reviewQueue(deps) {
  const snap = await deps.db.collection(COLLECTIONS.submissions)
    .where('status', 'in', [SUBMISSION_STATUS.pendingReview, SUBMISSION_STATUS.pendingScreening]).limit(100).get();
  const rows = snap.docs.map((d) => {
    const s = d.data();
    const decision = s.screening ? s.screening.decision : 'not_screened';
    return {
      id: d.id, kind: s.kind, topic: s.topic, title: s.title, description: s.description,
      addressee: s.addressee || null, requested_action: s.requested_action || null,
      status: s.status, screening: decision, categories: s.screening ? s.screening.categories : [], created_at: iso(s.created_at),
    };
  });
  const rank = (r) => (r.screening === 'pass' ? 1 : 0);
  return rows.sort((a, b) => rank(a) - rank(b) || String(a.created_at).localeCompare(String(b.created_at)));
}

async function syncClaims(deps, uid) {
  const snap = await deps.db.collection(COLLECTIONS.members).doc(uid).get();
  const active = snap.exists && snap.data().status === MEMBER_STATUS.active;
  return { uid, should_have_claim: active, claim_synced: await syncPilotClaim(deps, uid, active) };
}

module.exports = { plan, apply, listInvites, listMembers, reviewQueue, syncClaims, hashPlan, OpError };
