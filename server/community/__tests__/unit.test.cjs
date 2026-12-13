'use strict';
/** Unit tests for the community server helpers (no emulator): node --test server/community/__tests__/unit.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const C = require('../constants.cjs');
const { normalizeEmail, decodeHmacKey, emailHmac, safeEqualHex, maskEmail } = require('../crypto.cjs');
const { normalizeText, validateSubmission, isValidIdempotencyKey, submissionFingerprint, submissionId } = require('../validate.cjs');
const { getScreener, redactContactDetails } = require('../screening.cjs');
const { parseJoinBody } = require('../membership.cjs');
const { recentEvents, rateSummary } = require('../submissions.cjs');
const { createDeps } = require('../runtime.cjs');
const { hashPlan } = require('../admin-ops.cjs');

const KEY = decodeHmacKey('hex:' + 'ab'.repeat(32));

test('browser and server share the same lists and wording version', async () => {
  const src = path.join(__dirname, '..', '..', '..', 'src', 'utils');
  const petitions = await import(pathToFileURL(path.join(src, 'communityPetitions.js')).href);
  assert.deepEqual([...petitions.TOPICS], [...C.TOPICS]);
  assert.deepEqual([...petitions.ADDRESSEES], [...C.ADDRESSEES]);
  assert.deepEqual(JSON.parse(JSON.stringify(petitions.LIMITS)), JSON.parse(JSON.stringify(C.LIMITS)));
  // communityAuth.js has extensionless imports (bundler style), so read its constant from the source text.
  const authSrc = require('fs').readFileSync(path.join(src, 'communityAuth.js'), 'utf8');
  assert.equal((/export const ELIGIBILITY_VERSION = '([^']+)'/.exec(authSrc) || [])[1], C.ELIGIBILITY_VERSION);
});

test('email HMAC: keyed, normalised, never plain SHA-256', () => {
  const a = emailHmac('  Person@Example.CA ', KEY);
  assert.equal(a, emailHmac('person@example.ca', KEY));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, emailHmac('person@example.ca', decodeHmacKey('hex:' + 'cd'.repeat(32))));
  assert.notEqual(a, require('crypto').createHash('sha256').update('person@example.ca').digest('hex'));
  assert.notEqual(emailHmac('p.erson@gmail.com', KEY), emailHmac('person@gmail.com', KEY), 'no provider-specific rewriting');
  assert.throws(() => emailHmac('not-an-email', KEY));
  assert.equal(normalizeEmail(' A@B.CA '), 'a@b.ca');
});

test('HMAC key must be at least 32 bytes', () => {
  assert.throws(() => decodeHmacKey(''), /not set/);
  assert.throws(() => decodeHmacKey('short-secret'), /32 bytes/);
  assert.throws(() => decodeHmacKey('base64:' + Buffer.alloc(16).toString('base64')), /32 bytes/);
  assert.equal(decodeHmacKey('base64:' + Buffer.alloc(32, 7).toString('base64')).length, 32);
});

test('safeEqualHex and maskEmail', () => {
  assert.equal(safeEqualHex('ab12', 'ab12'), true);
  assert.equal(safeEqualHex('ab12', 'ab13'), false);
  assert.equal(safeEqualHex('ab12', 'ab1'), false);
  assert.equal(safeEqualHex(undefined, 'ab'), false);
  assert.equal(maskEmail('Jane.Doe@Example.ca'), 'j***@example.ca');
});

test('normalizeText removes control, zero-width and bidi characters', () => {
  assert.equal(normalizeText('  Hello​   world‮ \u0007'), 'Hello world');
  assert.equal(normalizeText('a\r\n\r\n\r\n\r\nb  c', { multiline: true }), 'a\n\nb c');
  assert.equal(normalizeText(42), '');
});

const goodQuestion = {
  kind: 'question',
  title: 'How will rural internet progress be measured?',
  description: 'Many rural communities report slow connections. What targets and public reporting are planned?',
  topic: 'Transportation and infrastructure',
};
const goodPetition = {
  kind: 'petition',
  title: 'Publish quarterly housing data by region',
  description: 'Regional housing data would help Canadians compare progress across provinces and cities.',
  topic: 'Housing',
  addressee: 'Government of Canada',
  requestedAction: 'Publish regional housing starts every quarter in open data.',
};

test('validateSubmission accepts valid questions and petitions', () => {
  const q = validateSubmission(goodQuestion);
  assert.equal(q.ok, true);
  assert.equal(q.value.addressee, null);
  const p = validateSubmission(goodPetition);
  assert.equal(p.ok, true);
  assert.equal(p.value.addressee, 'Government of Canada');
});

test('validateSubmission refuses bad input', () => {
  assert.equal(validateSubmission(null).ok, false);
  assert.equal(validateSubmission([]).ok, false);
  assert.deepEqual(Object.keys(validateSubmission({ ...goodQuestion, uid: 'x' }).errors), ['body']);
  assert.ok(validateSubmission({ ...goodQuestion, kind: 'poll' }).errors.kind);
  assert.ok(validateSubmission({ ...goodQuestion, title: 'Too short' }).errors.title);
  assert.ok(validateSubmission({ ...goodQuestion, title: 'x'.repeat(121) }).errors.title);
  assert.ok(validateSubmission({ ...goodQuestion, topic: 'Sports' }).errors.topic);
  assert.ok(validateSubmission({ ...goodQuestion, addressee: 'House of Commons' }).errors.body);
  assert.ok(validateSubmission({ ...goodPetition, addressee: 'The Queen' }).errors.addressee);
  assert.ok(validateSubmission({ ...goodPetition, requestedAction: 'short' }).errors.requestedAction);
  // padding with invisible characters does not reach the minimum length
  assert.ok(validateSubmission({ ...goodQuestion, title: 'Short​​​​​​' }).errors.title);
});

test('idempotency keys, fingerprints and submission ids', () => {
  assert.equal(isValidIdempotencyKey('0b9f1f4e-7a52-4c39-9a7b-0d2f3c4e5f60'), true);
  assert.equal(isValidIdempotencyKey('short'), false);
  assert.equal(isValidIdempotencyKey('has spaces in the key!!'), false);
  assert.equal(isValidIdempotencyKey(undefined), false);
  const v = validateSubmission(goodQuestion).value;
  assert.equal(submissionFingerprint(v), submissionFingerprint({ ...v }));
  assert.notEqual(submissionFingerprint(v), submissionFingerprint({ ...v, title: v.title + '?' }));
  assert.match(submissionId('uid1', 'k'.repeat(20)), /^[0-9a-f]{40}$/);
  assert.notEqual(submissionId('uid1', 'k'.repeat(20)), submissionId('uid2', 'k'.repeat(20)));
});

test('screening: manual provider flags everything; contact details are redacted and flagged', async () => {
  const s = getScreener({});
  assert.equal(s.name, 'manual');
  const r = await s.screen({ ...goodQuestion, description: goodQuestion.description + ' Call 613-555-0100 or mail a@b.ca, see https://x.ca' });
  assert.equal(r.decision, 'flag');
  assert.deepEqual(r.categories.sort(), ['contact_details', 'link']);
  assert.equal(redactContactDetails('mail a@b.ca or 613 555 0100'), 'mail [email removed] or [phone removed]');
  assert.throws(() => getScreener({ CV_COMMUNITY_SCREENING_PROVIDER: 'nope' }), /unknown screening provider/);
});

test('screening: a provider that passes still flags local findings; failures and timeouts flag', async () => {
  const seen = [];
  const providers = {
    ok: { name: 'ok', version: '1', async classify(t) { seen.push(t); return { decision: 'pass', categories: [], reasons: [] }; } },
    broken: { name: 'broken', async classify() { throw new Error('down'); } },
    slow: { name: 'slow', classify: () => new Promise((r) => setTimeout(() => r({ decision: 'pass' }), 200)) },
  };
  assert.equal((await getScreener({ CV_COMMUNITY_SCREENING_PROVIDER: 'ok' }, { providers }).screen(goodQuestion)).decision, 'pass');
  const withPhone = await getScreener({ CV_COMMUNITY_SCREENING_PROVIDER: 'ok' }, { providers }).screen({ ...goodQuestion, title: 'Call me at 613-555-0100 please' });
  assert.equal(withPhone.decision, 'flag');
  assert.ok(!seen.some((t) => /613-555-0100/.test(t.title)), 'provider never sees the phone number');
  assert.ok(!seen.some((t) => 'uid' in t || 'email' in t), 'provider never sees identity');
  const broken = await getScreener({ CV_COMMUNITY_SCREENING_PROVIDER: 'broken' }, { providers }).screen(goodQuestion);
  assert.equal(broken.decision, 'flag');
  assert.ok(broken.categories.includes('provider_error'));
  const slow = await getScreener({ CV_COMMUNITY_SCREENING_PROVIDER: 'slow' }, { providers, timeoutMs: 20 }).screen(goodQuestion);
  assert.equal(slow.decision, 'flag');
});

test('join body requires both acknowledgements and the current wording', () => {
  assert.throws(() => parseJoinBody({ age_ack: true, eligibility_version: C.ELIGIBILITY_VERSION }), /18 or older/);
  assert.throws(() => parseJoinBody({ age_ack: 'yes', rules_ack: true, eligibility_version: C.ELIGIBILITY_VERSION }), /18 or older/);
  assert.throws(() => parseJoinBody({ age_ack: true, rules_ack: true, eligibility_version: 'old' }), /changed/);
  assert.throws(() => parseJoinBody({ age_ack: true, rules_ack: true, eligibility_version: C.ELIGIBILITY_VERSION, admin: true }), /Unexpected/);
  assert.doesNotThrow(() => parseJoinBody({ age_ack: true, rules_ack: true, eligibility_version: C.ELIGIBILITY_VERSION }));
});

test('rolling 24-hour window', () => {
  const now = 10 * 86400000;
  const h = 3600000;
  const ev = recentEvents({ submit_events: [now - 25 * h, now - 23 * h, now - 2 * h, 'x', now - h] }, now);
  assert.deepEqual(ev, [now - 23 * h, now - 2 * h, now - h]);
  const s = rateSummary(ev, now);
  assert.equal(s.used, 3);
  assert.equal(s.next_available_at, now + h, 'frees up when the oldest event leaves the window');
  assert.equal(rateSummary([now - h], now).next_available_at, null);
});

test('runtime refuses to start without the kill switch, key, service account, or on Production', () => {
  const base = { CV_COMMUNITY_API_ENABLED: 'true', CV_COMMUNITY_INVITE_HMAC_KEY: 'hex:' + 'ab'.repeat(32) };
  assert.throws(() => createDeps({}), (e) => e.status === 503);
  assert.throws(() => createDeps({ ...base, VERCEL_ENV: 'production' }), (e) => e.status === 503);
  // Production is refused even when everything else is configured, and no variable can override it.
  const emulated = { ...base, FIRESTORE_EMULATOR_HOST: '127.0.0.1:1', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:2' };
  const prodReason = (e) => e.status === 503 && /production/.test(e.reason);
  assert.throws(() => createDeps({ ...emulated, VERCEL_ENV: 'production' }), prodReason);
  assert.throws(() => createDeps({ ...emulated, VERCEL_ENV: 'production', CV_COMMUNITY_ALLOW_PRODUCTION: 'true' }), prodReason, 'no override');
  assert.throws(() => createDeps({ ...emulated, VERCEL_ENV: 'preview', VERCEL_TARGET_ENV: 'production' }), prodReason);
  assert.throws(() => createDeps({ ...base, CV_COMMUNITY_INVITE_HMAC_KEY: 'short' }), (e) => e.status === 503);
  assert.throws(() => createDeps(base), (e) => e.status === 503, 'no service account outside the emulator');
  assert.throws(() => createDeps({ ...base, CV_FIREBASE_ADMIN_CLIENT_EMAIL: 'x@other-project.iam.gserviceaccount.com', CV_FIREBASE_ADMIN_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----' }), (e) => e.status === 503);
  // Last: this starts a (local, emulator) app, which later createDeps calls in this process would reuse.
  assert.doesNotThrow(() => createDeps({ ...emulated, VERCEL_ENV: 'preview' }), 'preview still starts');
});

test('plan hashes are stable and key-order independent', () => {
  assert.equal(hashPlan({ a: 1, b: { c: 2, d: 3 } }), hashPlan({ b: { d: 3, c: 2 }, a: 1 }));
  assert.notEqual(hashPlan({ a: 1 }), hashPlan({ a: 2 }));
});
