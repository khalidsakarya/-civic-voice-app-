'use strict';
/**
 * Community API against the Firestore and Auth emulators (real ID tokens, real transactions):
 *   npm run test:community:api
 * Never touches civic-voice-5ea94: refuses to run unless both emulator hosts are set.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error('run through "npm run test:community:api" (emulators required)');
}
process.env.CV_COMMUNITY_API_ENABLED = 'true';
process.env.CV_COMMUNITY_INVITE_HMAC_KEY = 'hex:' + '5a'.repeat(32);
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-civic-community';
delete process.env.VERCEL_ENV;

const { Timestamp } = require('firebase-admin/firestore');
const runtime = require('../runtime.cjs');
const ops = require('../admin-ops.cjs');
const C = require('../constants.cjs');
const joinHandler = require('../../../api/community/join.js');
const submitHandler = require('../../../api/community/submit.js');
const meHandler = require('../../../api/community/me.js');

const deps = runtime.createDeps(process.env);
runtime.setDepsForTests(deps);
let clock = Date.parse('2026-12-14T12:00:00Z');
deps.now = () => clock;
const H = 3600000;

// ── helpers ──
async function call(handler, { method = 'POST', token, body, idem, headers = {} } = {}) {
  const req = { method, headers: { 'content-type': 'application/json', ...headers }, body };
  if (token) req.headers.authorization = `Bearer ${token}`;
  if (idem) req.headers['idempotency-key'] = idem;
  const res = {
    statusCode: 0, headers: {}, raw: '',
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(s) { this.raw = s; },
  };
  await handler(req, res);
  return { status: res.statusCode, body: JSON.parse(res.raw), headers: res.headers };
}

let userSeq = 0;
async function newUser({ verified = true, email } = {}) {
  userSeq += 1;
  const addr = email || `pilot${userSeq}-${Date.now()}@example.ca`;
  const u = await deps.auth.createUser({ email: addr, emailVerified: verified });
  return { uid: u.uid, email: addr };
}

async function tokenFor(uid) {
  const custom = await deps.auth.createCustomToken(uid);
  const r = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`no id token: ${JSON.stringify(j)}`);
  return j.idToken;
}

async function invite(email, expires = '2027-01-10') {
  const { plan_sha256: sha } = await ops.plan(deps, 'invite', { email, expires });
  return ops.apply(deps, 'invite', { email, expires }, sha);
}

const ACK = { age_ack: true, rules_ack: true, eligibility_version: C.ELIGIBILITY_VERSION };
const question = (n = 0) => ({
  kind: 'question',
  title: `How will rural internet progress be measured? (${n})`,
  description: 'Many rural communities report slow connections. What targets and public reporting are planned?',
  topic: 'Transportation and infrastructure',
});
let idemSeq = 0;
const newKey = () => `test-key-${Date.now()}-${(idemSeq += 1).toString().padStart(4, '0')}`;

async function member() {
  const u = await newUser();
  await invite(u.email);
  const token = await tokenFor(u.uid);
  const r = await call(joinHandler, { token, body: ACK });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { ...u, token: await tokenFor(u.uid) };
}

// ── authentication ──
test('requests without a valid token are refused', async () => {
  assert.equal((await call(joinHandler, { body: ACK })).status, 401);
  assert.equal((await call(joinHandler, { token: 'x'.repeat(40), body: ACK })).body.error.code, 'sign_in_required');
  assert.equal((await call(meHandler, { method: 'GET' })).status, 401);
  assert.equal((await call(joinHandler, { method: 'GET' })).status, 405);
});

test('unverified email cannot join or submit', async () => {
  const u = await newUser({ verified: false });
  await invite(u.email);
  const token = await tokenFor(u.uid);
  const r = await call(joinHandler, { token, body: ACK });
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'email_not_verified');
});

test('responses are JSON and never cached', async () => {
  const r = await call(meHandler, { method: 'GET' });
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.match(r.headers['content-type'], /application\/json/);
});

// ── invitations and joining ──
test('joining needs both acknowledgements, the current wording and a valid invitation', async () => {
  const u = await newUser();
  const token = await tokenFor(u.uid);
  assert.equal((await call(joinHandler, { token, body: { ...ACK, rules_ack: false } })).body.error.code, 'acknowledgement_required');
  assert.equal((await call(joinHandler, { token, body: { ...ACK, eligibility_version: 'pilot-2020-01' } })).status, 409);
  const r = await call(joinHandler, { token, body: ACK });
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'not_invited');
  assert.equal((await deps.db.collection(C.COLLECTIONS.members).doc(u.uid).get()).exists, false);
});

test('invitation records hold only the email HMAC; plan hash must match to apply', async () => {
  const u = await newUser();
  const { plan, plan_sha256: sha } = await ops.plan(deps, 'invite', { email: u.email, expires: '2027-01-10' });
  assert.equal(plan.email_masked.includes(u.email), false);
  await assert.rejects(ops.apply(deps, 'invite', { email: u.email, expires: '2027-01-11' }, sha), /plan hash mismatch/);
  await assert.rejects(ops.apply(deps, 'invite', { email: u.email, expires: '2027-01-10' }), /approve-plan/);
  await ops.apply(deps, 'invite', { email: u.email, expires: '2027-01-10' }, sha);
  const doc = (await deps.db.collection(C.COLLECTIONS.invites).doc(plan.invite_id).get()).data();
  assert.equal(doc.status, 'pending');
  assert.ok(!JSON.stringify(doc).includes(u.email.split('@')[0]), 'no plaintext address stored');
  await assert.rejects(ops.plan(deps, 'invite', { email: u.email, expires: '2027-06-30' }), /within 60 days|pending invitation/);
  await assert.rejects(ops.plan(deps, 'invite', { email: 'x@example.ca', expires: '2026-01-01' }), /future/);
});

test('joining with a valid invitation creates the membership, uses the invite and sets the claim; joining again is idempotent', async () => {
  const u = await newUser();
  const { plan } = await ops.plan(deps, 'invite', { email: u.email, expires: '2027-01-10' });
  await invite(u.email);
  const token = await tokenFor(u.uid);
  const first = await call(joinHandler, { token, body: ACK });
  assert.equal(first.status, 201);
  assert.equal(first.body.member.status, 'active');
  assert.equal(first.body.claim_synced, true);
  const m = (await deps.db.collection(C.COLLECTIONS.members).doc(u.uid).get()).data();
  assert.equal(m.age_ack, true);
  assert.equal(m.rules_ack, true);
  assert.equal(m.eligibility_version, C.ELIGIBILITY_VERSION);
  assert.equal(m.invite_id, plan.invite_id);
  const inv = (await deps.db.collection(C.COLLECTIONS.invites).doc(plan.invite_id).get()).data();
  assert.equal(inv.status, 'used');
  assert.equal(inv.used_by_uid, u.uid);
  assert.equal((await deps.auth.getUser(u.uid)).customClaims.cv_pilot, true);
  const again = await call(joinHandler, { token: await tokenFor(u.uid), body: ACK });
  assert.equal(again.status, 200);
  assert.equal(again.body.created, false);
  assert.ok(!('email_hmac' in again.body.member) && !('invite_id' in again.body.member), 'no hashes returned to the browser');
});

test('expired, revoked and already-used invitations are refused', async () => {
  const expired = await newUser();
  await invite(expired.email);
  const { plan } = await ops.plan(deps, 'revoke-invite', { email: expired.email });
  await deps.db.collection(C.COLLECTIONS.invites).doc(plan.invite_id).update({ expires_at: Timestamp.fromMillis(clock - H) });
  assert.equal((await call(joinHandler, { token: await tokenFor(expired.uid), body: ACK })).body.error.code, 'not_invited');

  const revoked = await newUser();
  await invite(revoked.email);
  const rp = await ops.plan(deps, 'revoke-invite', { email: revoked.email });
  await ops.apply(deps, 'revoke-invite', { email: revoked.email }, rp.plan_sha256);
  assert.equal((await call(joinHandler, { token: await tokenFor(revoked.uid), body: ACK })).body.error.code, 'not_invited');

  // An invitation used by one account cannot admit another account (simulated by moving the used invite's email).
  const a = await member();
  const b = await newUser();
  const aInvite = (await deps.db.collection(C.COLLECTIONS.members).doc(a.uid).get()).data().invite_id;
  const bId = (await ops.plan(deps, 'invite', { email: b.email, expires: '2027-01-10' })).plan.invite_id;
  await deps.db.collection(C.COLLECTIONS.invites).doc(bId).set((await deps.db.collection(C.COLLECTIONS.invites).doc(aInvite).get()).data());
  assert.equal((await call(joinHandler, { token: await tokenFor(b.uid), body: ACK })).body.error.code, 'not_invited');
});

test('if setting the claim fails, the membership stands and the claim is repaired later', async () => {
  const u = await newUser();
  await invite(u.email);
  const token = await tokenFor(u.uid);
  const realSet = deps.auth.setCustomUserClaims.bind(deps.auth);
  deps.auth.setCustomUserClaims = async () => { throw Object.assign(new Error('simulated outage'), { code: 'auth/internal-error' }); };
  try {
    const r = await call(joinHandler, { token, body: ACK });
    assert.equal(r.status, 201);
    assert.equal(r.body.claim_synced, false);
  } finally {
    deps.auth.setCustomUserClaims = realSet;
  }
  assert.equal(((await deps.auth.getUser(u.uid)).customClaims || {}).cv_pilot, undefined);
  // Membership is authoritative: the person can already submit without the claim.
  const s = await call(submitHandler, { token: await tokenFor(u.uid), body: question(1), idem: newKey() });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  // GET /me repairs the claim.
  const me = await call(meHandler, { method: 'GET', token: await tokenFor(u.uid) });
  assert.equal(me.body.claim_synced, true);
  assert.equal(me.body.refresh_token, true);
  assert.equal((await deps.auth.getUser(u.uid)).customClaims.cv_pilot, true);
});

test('a membership bound to another email address cannot be used', async () => {
  const m = await member();
  await deps.auth.updateUser(m.uid, { email: `changed-${Date.now()}@example.ca`, emailVerified: true });
  const token = await tokenFor(m.uid);
  assert.equal((await call(submitHandler, { token, body: question(), idem: newKey() })).body.error.code, 'membership_email_mismatch');
  assert.equal((await call(joinHandler, { token, body: ACK })).body.error.code, 'membership_email_mismatch');
  const me = await call(meHandler, { method: 'GET', token });
  assert.equal(me.body.can_submit, false);
});

// ── submissions ──
test('non-members cannot submit; nothing is written', async () => {
  const u = await newUser();
  const r = await call(submitHandler, { token: await tokenFor(u.uid), body: question(), idem: newKey() });
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'not_a_member');
  const subs = await deps.db.collection(C.COLLECTIONS.submissions).where('uid', '==', u.uid).get();
  assert.equal(subs.size, 0);
});

test('submission validation and idempotency key are enforced', async () => {
  const m = await member();
  assert.equal((await call(submitHandler, { token: m.token, body: question() })).body.error.code, 'idempotency_key_required');
  const bad = await call(submitHandler, { token: m.token, body: { ...question(), topic: 'Sports' }, idem: newKey() });
  assert.equal(bad.status, 422);
  assert.ok(bad.body.error.fields.topic);
  assert.equal((await call(submitHandler, { token: m.token, body: { ...question(), status: 'approved' }, idem: newKey() })).status, 422);
  assert.equal((await call(submitHandler, { token: m.token, body: question(), idem: newKey(), headers: { 'content-type': 'text/plain' } })).status, 415);
});

test('a valid submission is saved privately, screened and waits for review; retries do not duplicate or count', async () => {
  const m = await member();
  const key = newKey();
  const first = await call(submitHandler, { token: m.token, body: question(), idem: key });
  assert.equal(first.status, 201);
  assert.equal(first.body.submission.status, C.SUBMISSION_STATUS.pendingReview);
  assert.equal(first.body.rate.used, 1);
  const doc = (await deps.db.collection(C.COLLECTIONS.submissions).doc(first.body.submission.id).get()).data();
  assert.equal(doc.uid, m.uid);
  assert.equal(doc.country, 'CA');
  assert.equal(doc.screening.decision, 'flag');
  assert.equal(doc.screening.provider, 'manual');
  assert.equal((await deps.db.collection(C.COLLECTIONS.items).doc(first.body.submission.id).get()).exists, false, 'never published by the API');

  const retry = await call(submitHandler, { token: m.token, body: question(), idem: key });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.replay, true);
  assert.equal(retry.body.submission.id, first.body.submission.id);
  assert.equal(retry.body.rate.used, 1);

  const conflict = await call(submitHandler, { token: m.token, body: question(99), idem: key });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, 'idempotency_conflict');
});

test('at most 3 submissions per rolling 24 hours, enforced in the transaction (also under concurrency)', async () => {
  const m = await member();
  const results = await Promise.all([0, 1, 2, 3, 4].map((i) => call(submitHandler, { token: m.token, body: question(i), idem: newKey() })));
  const ok = results.filter((r) => r.status === 201).length;
  const limited = results.filter((r) => r.status === 429);
  assert.equal(ok, 3, results.map((r) => r.status).join(','));
  assert.equal(limited.length, 2);
  assert.ok(limited[0].body.error.retry_after_seconds > 0);
  const saved = await deps.db.collection(C.COLLECTIONS.submissions).where('uid', '==', m.uid).get();
  assert.equal(saved.size, 3);

  clock += 24 * H + 1000; // the window rolls
  const later = await call(submitHandler, { token: await tokenFor(m.uid), body: question(7), idem: newKey() });
  assert.equal(later.status, 201);
  assert.equal(later.body.rate.used, 1);
});

test('GET /me lists only the caller\'s own submissions, without other people\'s data', async () => {
  const a = await member();
  const b = await member();
  await call(submitHandler, { token: a.token, body: question(1), idem: newKey() });
  await call(submitHandler, { token: b.token, body: question(2), idem: newKey() });
  const me = await call(meHandler, { method: 'GET', token: a.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.can_submit, true);
  assert.equal(me.body.submissions.length, 1);
  assert.ok(!('uid' in me.body.submissions[0]) && !('request_fingerprint' in me.body.submissions[0]));
  const stranger = await newUser();
  const none = await call(meHandler, { method: 'GET', token: await tokenFor(stranger.uid) });
  assert.equal(none.body.member, null);
  assert.equal(none.body.can_submit, false);
  assert.deepEqual(none.body.submissions, []);
});

// ── founder operations ──
test('suspension removes access immediately: claim removed, tokens revoked, membership authoritative; reinstate restores', async () => {
  const m = await member();
  await new Promise((r) => setTimeout(r, 1100)); // revocation has one-second precision
  const p = await ops.plan(deps, 'suspend', { uid: m.uid, reason: 'Test suspension' });
  const out = await ops.apply(deps, 'suspend', { uid: m.uid, reason: 'Test suspension' }, p.plan_sha256);
  assert.equal(out.tokens_revoked, true);
  assert.equal(((await deps.auth.getUser(m.uid)).customClaims || {}).cv_pilot, undefined);
  assert.equal((await call(submitHandler, { token: m.token, body: question(), idem: newKey() })).body.error.code, 'session_revoked');
  await new Promise((r) => setTimeout(r, 1100));
  const fresh = await tokenFor(m.uid);
  assert.equal((await call(submitHandler, { token: fresh, body: question(), idem: newKey() })).body.error.code, 'membership_inactive');
  assert.equal((await call(joinHandler, { token: fresh, body: ACK })).body.error.code, 'membership_inactive', 'cannot re-join while suspended');

  const rp = await ops.plan(deps, 'reinstate', { uid: m.uid, reason: 'Resolved' });
  await ops.apply(deps, 'reinstate', { uid: m.uid, reason: 'Resolved' }, rp.plan_sha256);
  assert.equal((await deps.auth.getUser(m.uid)).customClaims.cv_pilot, true);
  assert.equal((await call(submitHandler, { token: await tokenFor(m.uid), body: question(3), idem: newKey() })).status, 201);

  const vp = await ops.plan(deps, 'revoke', { uid: m.uid, reason: 'Left the pilot' });
  await ops.apply(deps, 'revoke', { uid: m.uid, reason: 'Left the pilot' }, vp.plan_sha256);
  await assert.rejects(ops.plan(deps, 'reinstate', { uid: m.uid, reason: 'x' }), /cannot reinstate/);
  const log = await deps.db.collection(C.COLLECTIONS.moderationLog).where('uid', '==', m.uid).get();
  assert.equal(log.size, 3);
});

test('review: flagged first; approve publishes without author identity; decline keeps it private', async () => {
  const m = await member();
  const s1 = await call(submitHandler, { token: m.token, body: question(11), idem: newKey() });
  const s2 = await call(submitHandler, { token: m.token, body: question(12), idem: newKey() });
  const queue = await ops.reviewQueue(deps);
  assert.ok(queue.some((r) => r.id === s1.body.submission.id));
  assert.ok(queue.every((r) => !('uid' in r)));

  const ap = await ops.plan(deps, 'approve', { id: s1.body.submission.id, note: 'Fine' });
  await assert.rejects(ops.apply(deps, 'approve', { id: s1.body.submission.id, note: 'Different' }, ap.plan_sha256), /mismatch/);
  await ops.apply(deps, 'approve', { id: s1.body.submission.id, note: 'Fine' }, ap.plan_sha256);
  const item = (await deps.db.collection(C.COLLECTIONS.items).doc(s1.body.submission.id).get()).data();
  assert.equal(item.status, 'open');
  assert.equal(item.country, 'CA');
  assert.ok(!('uid' in item) && !('email_hmac' in item), 'published item carries no author identity');
  await assert.rejects(ops.plan(deps, 'approve', { id: s1.body.submission.id, note: 'again' }), /already approved/);

  const dp = await ops.plan(deps, 'decline', { id: s2.body.submission.id, note: 'Off topic', publicNote: 'Not about a federal issue.' });
  await ops.apply(deps, 'decline', { id: s2.body.submission.id, note: 'Off topic', publicNote: 'Not about a federal issue.' }, dp.plan_sha256);
  assert.equal((await deps.db.collection(C.COLLECTIONS.items).doc(s2.body.submission.id).get()).exists, false);
  const me = await call(meHandler, { method: 'GET', token: m.token });
  const mine = Object.fromEntries(me.body.submissions.map((s) => [s.id, s]));
  assert.equal(mine[s1.body.submission.id].status, 'approved');
  assert.equal(mine[s2.body.submission.id].status, 'declined');
  assert.equal(mine[s2.body.submission.id].decision_note, 'Not about a federal issue.');
  assert.ok(!('note' in mine[s2.body.submission.id]), 'private note not shown');
});

test('App Check can be required', async () => {
  const m = await member();
  deps.requireAppCheck = true;
  try {
    const r = await call(submitHandler, { token: m.token, body: question(), idem: newKey() });
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'app_check_required');
    assert.equal((await call(submitHandler, { token: m.token, body: question(), idem: newKey(), headers: { 'x-firebase-appcheck': 'bogus' } })).body.error.code, 'app_check_invalid');
  } finally {
    deps.requireAppCheck = false;
  }
});
