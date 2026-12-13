/**
 * Tests for engine/ca-news-reactions-retention.cjs.
 *   - hermetic: arguments, plan rules (closing, accounts, daily totals), plan approval checks; the retention periods
 *     equal the ones the app and the Privacy Policy text use (src/utils/caNewsReactions.js);
 *   - Firestore emulator (when FIRESTORE_EMULATOR_HOST is set): real visitor reactions through firestore.rules, then the
 *     Admin SDK clean-up and a deletion request, then the rules again on the closed items. Authentication is a fake.
 *
 * Usage: npm run test:reactions:retention (emulator), or node engine/test-ca-news-reactions-retention.cjs (hermetic only).
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const T = require('./ca-news-reactions-retention.cjs');

const ROOT = path.resolve(__dirname, '..');
let passed = 0;
let failed = 0;
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ok - ${name}`); } catch (e) { failed += 1; console.log(`  FAIL - ${name}\n    ${String(e && e.stack).split('\n').slice(0, 3).join('\n    ')}`); }
}
const iso = (ms) => new Date(ms).toISOString();
const DAY = 24 * 3600 * 1000;
const NOW = new Date('2026-12-14T12:00:00Z');
const anon = (uid, daysAgo) => ({ uid, providerData: [], metadata: { creationTime: new Date(NOW - (daysAgo + 5) * DAY).toUTCString(), lastSignInTime: new Date(NOW - (daysAgo + 5) * DAY).toUTCString(), lastRefreshTime: iso(NOW - daysAgo * DAY) } });
const community = (uid, daysAgo) => ({ uid, email: `${uid}@example.test`, providerData: [{ providerId: 'google.com' }], metadata: { creationTime: new Date(NOW - daysAgo * DAY).toUTCString(), lastSignInTime: new Date(NOW - daysAgo * DAY).toUTCString() } });
const id = (src, n) => `${src}-${String(n).padStart(16, '0')}`;
const newsItems = (extra = []) => [...Array.from({ length: 55 }, (_, i) => ({ id: id('canada_ca', 9000 + i), published_date: '2026-12-01' })), ...extra];

function fakeAuth(users) {
  const map = new Map(users.map((u) => [u.uid, u]));
  return {
    map,
    async listUsers() { return { users: [...map.values()], pageToken: undefined }; },
    async getUser(uid) { if (!map.has(uid)) { const e = new Error('no user'); e.code = 'auth/user-not-found'; throw e; } return map.get(uid); },
    async deleteUsers(uids) { uids.forEach((u) => map.delete(u)); return { successCount: uids.length, failureCount: 0 }; },
    async deleteUser(uid) { map.delete(uid); },
  };
}

async function hermetic() {
  console.log('\n== hermetic');
  const R = await import(pathToFileURL(path.join(ROOT, 'src', 'utils', 'caNewsReactions.js')).href);
  await test('retention periods equal the app and Privacy Policy text (REACTIONS_RETENTION)', () => {
    assert.deepStrictEqual({ ...T.RETENTION }, { ...R.REACTIONS_RETENTION });
    assert.ok(R.REACTIONS_PRIVACY.includes(`about ${T.RETENTION.closeAfterDays} days`));
    assert.ok(R.REACTIONS_PRIVACY_POLICY.includes(`about ${Math.round(T.RETENTION.accountInactiveDays / 30)} months`));
  });
  await test('arguments: check by default; apply needs a plan and its hash; identifiers are validated', () => {
    assert.deepStrictEqual(T.parseArgs([]), { apply: false, plan: null, approvedSha256: null, forget: null, reportDir: null });
    assert.strictEqual(T.parseArgs(['--forget=abcdefghijABCDEFGHIJ0123']).forget, 'abcdefghijABCDEFGHIJ0123');
    assert.throws(() => T.parseArgs(['--apply']), /needs --plan/);
    assert.throws(() => T.parseArgs(['--apply', '--plan=x.json']), /needs --plan/);
    assert.throws(() => T.parseArgs(['--plan=x.json', `--approved-sha256=${'a'.repeat(64)}`]), /only meaningful with --apply/);
    assert.throws(() => T.parseArgs(['--forget=../../etc']), /unsupported/);
    assert.throws(() => T.parseArgs(['--write']), /unsupported/);
    assert.throws(() => T.parseArgs(['--apply', '--apply']), /twice/);
  });
  await test('closing: left the page, or older than the limit; recent items stay open; closed items with ballots are finished', () => {
    const p = T.planRetention({
      newsItems: newsItems([{ id: id('pmo', 1), published_date: '2026-12-10' }, { id: id('canada_gazette', 2), published_date: '2026-05-01' }]),
      counters: [
        { id: id('pmo', 1), updated: 1, closed: false, ballots: 2 },
        { id: id('canada_gazette', 2), updated: 2, closed: false, ballots: 1 },
        { id: id('canada_ca', 3), updated: 3, closed: false, ballots: 4 },
        { id: id('canada_ca', 4), updated: 4, closed: true, ballots: 1 },
        { id: id('canada_ca', 5), updated: 5, closed: true, ballots: 0 },
        { id: 'news-alert-ca-legacy', updated: 6, closed: false, ballots: 0 },
      ],
      users: [anon('oldAnonAAAAAAAAAAAAAAAA', 300), anon('newAnonAAAAAAAAAAAAAAAA', 10), community('oldCommunityAAAAAAAAAAA', 400)],
      now: NOW, project: 'p',
    });
    assert.deepStrictEqual(p.close.map((c) => [c.id, c.reason]), [[id('canada_ca', 3), 'left_page'], [id('canada_gazette', 2), 'age']]);
    assert.deepStrictEqual(p.finish, [{ id: id('canada_ca', 4), ballots: 1 }]);
    assert.deepStrictEqual(p.delete_accounts.map((a) => a.uid), ['oldAnonAAAAAAAAAAAAAAAA'], 'only inactive anonymous accounts; never a Community account');
  });
  await test('a missing or too small official news document plans nothing', () => {
    assert.throws(() => T.planRetention({ newsItems: [], counters: [], users: [], now: NOW }), /nothing planned/);
    assert.throws(() => T.planRetention({ newsItems: newsItems().slice(0, 10), counters: [], users: [], now: NOW }), /nothing planned/);
  });
  await test('anonymous means no provider, email or phone; activity is the latest of creation, sign-in and refresh', () => {
    assert.ok(T.isAnonymousUser(anon('x', 1)));
    assert.ok(!T.isAnonymousUser(community('y', 1)));
    assert.ok(!T.isAnonymousUser({ uid: 'z', providerData: [], phoneNumber: '+15555550100', metadata: {} }));
    assert.strictEqual(T.lastActive(anon('x', 3)), NOW - 3 * DAY);
  });
  await test('daily totals hold dates and counts only', () => {
    const d = T.byDay([
      { reaction: 'like', updated: '2026-12-01T10:00:00Z' }, { reaction: 'like', updated: '2026-12-01T23:00:00Z' },
      { reaction: 'dislike', updated: '2026-12-03T01:00:00Z', created: '2026-12-01T00:00:00Z' }, { reaction: 'bogus', updated: '2026-12-03T01:00:00Z' },
    ]);
    assert.deepStrictEqual(d, { '2026-12-01': { like: 2, concerned: 0, dislike: 0 }, '2026-12-03': { like: 0, concerned: 0, dislike: 1 } });
  });
  await test('a plan is applied only with its approved hash, for the same project, within 72 hours', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-ret-'));
    const plan = { kind: 'retention', project: 'p', created_at: NOW.toISOString(), retention: { ...T.RETENTION }, close: [], finish: [], delete_accounts: [] };
    const file = path.join(dir, 'plan.json');
    fs.writeFileSync(file, JSON.stringify(plan));
    const h = T.planHash(plan);
    assert.deepStrictEqual(T.loadPlan(file, { now: NOW, approvedSha256: h, project: 'p' }), plan);
    assert.throws(() => T.loadPlan(file, { now: NOW, approvedSha256: 'b'.repeat(64), project: 'p' }), /approved SHA-256/);
    assert.throws(() => T.loadPlan(file, { now: NOW, approvedSha256: h, project: 'civic-voice-5ea94' }), /not civic-voice-5ea94/);
    assert.throws(() => T.loadPlan(file, { now: new Date(NOW.getTime() + 73 * 3600 * 1000), approvedSha256: h, project: 'p' }), /72 hours/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

async function emulator() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) { console.log('\n== emulator: skipped (FIRESTORE_EMULATOR_HOST not set; use npm run test:reactions:retention)'); return; }
  console.log('\n== emulator: visitors react through firestore.rules; the Admin SDK cleans up');
  const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
  const F = require('firebase/firestore');
  const R = await import(pathToFileURL(path.join(ROOT, 'src', 'utils', 'caNewsReactions.js')).href);
  const { initializeApp, deleteApp } = require('firebase-admin/app');
  const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
  const PROJECT = 'demo-civic-rules';
  const testEnv = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8') } });
  const adminApp = initializeApp({ projectId: PROJECT }, 'retention-test');
  const db = getFirestore(adminApp);
  const C = R.REACTIONS_COLLECTION;
  const U = { alice: 'aliceAAAAAAAAAAAAAAAAAAAA', bob: 'bobBBBBBBBBBBBBBBBBBBBBB', carol: 'carolCCCCCCCCCCCCCCCCCCC', dave: 'daveDDDDDDDDDDDDDDDDDDDD', frank: 'frankFFFFFFFFFFFFFFFFFFF', gina: 'ginaGGGGGGGGGGGGGGGGGGGG', erin: 'erinEEEEEEEEEEEEEEEEEEEE', old: 'oldAnonAAAAAAAAAAAAAAAA' };
  const client = (uid) => testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
  const react = (uid, item, choice) => R.submitReaction(F, client(uid), { itemId: item, uid, choice });
  const A = id('canada_ca', 1); // on the page, recent: stays open
  const B = id('canada_gazette', 2); // on the page, 200 days old: closes (age)
  const Cc = id('pmo', 3); // left the page: closes
  const D = id('canada_ca', 4); // already closed, one ballot left by an interrupted run
  const E = id('canada_ca', 5); // left the page, but a visitor reacts after the plan: skipped
  const ballotsOf = async (item) => (await db.collection(C).doc(item).collection('ballots').get()).docs.map((d) => ({ uid: d.id, ...d.data() }));
  const counterOf = async (item) => (await db.collection(C).doc(item).get()).data();
  const auth = fakeAuth([anon(U.alice, 1), anon(U.old, 300), community('communityOldAAAAAAAAAAA', 400)]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-ret-'));
  const io = { db, auth, FieldValue, verifyProject: async () => PROJECT };
  const quiet = () => {};
  try {
    await testEnv.clearFirestore();
    await db.collection('news_alerts').doc('ca-official-news').set({ items: newsItems([{ id: A, published_date: '2026-12-10' }, { id: B, published_date: '2026-05-20' }]) });
    await react(U.alice, A, 'like'); await react(U.bob, A, 'concerned');
    await react(U.alice, B, 'dislike'); await react(U.bob, B, 'dislike'); await react(U.carol, B, 'like');
    await react(U.carol, Cc, 'like'); await react(U.dave, Cc, 'like'); await react(U.dave, Cc, 'concerned'); // switch
    await react(U.frank, E, 'like');
    await db.collection(C).doc(D).set({ like: 1, concerned: 0, dislike: 0, updated: Timestamp.now(), closed_at: Timestamp.now(), by_day: {} });
    await db.collection(C).doc(D).collection('ballots').doc(U.erin).set({ reaction: 'like', created: Timestamp.now(), updated: Timestamp.now() });
    const before = { B: await counterOf(B), C: await counterOf(Cc) };

    let plan;
    await test('plan (read only): closes B (age), C and E (left the page), finishes D, deletes only the inactive anonymous account', async () => {
      plan = await T.run({ args: { apply: false, forget: null, reportDir: dir }, now: new Date(), io, log: quiet });
      assert.deepStrictEqual(plan.close.map((c) => [c.id, c.reason, c.ballots]), [[E, 'left_page', 1], [B, 'age', 3], [Cc, 'left_page', 2]].sort((x, y) => x[0].localeCompare(y[0])));
      assert.deepStrictEqual(plan.finish, [{ id: D, ballots: 1 }]);
      assert.deepStrictEqual(plan.delete_accounts.map((a) => a.uid), [U.old]);
      assert.strictEqual((await ballotsOf(B)).length, 3, 'planning writes nothing');
    });
    await react(U.gina, E, 'concerned'); // after the plan
    let res;
    await test('apply: B and C closed with daily totals equal to their totals; ballots deleted; totals unchanged', async () => {
      const file = path.join(dir, 'reactions-retention-plan.json');
      res = await T.run({ args: { apply: true, plan: file, approvedSha256: T.planHash(JSON.parse(fs.readFileSync(file, 'utf8'))) }, now: new Date(), io, log: quiet });
      for (const [item, was] of [[B, before.B], [Cc, before.C]]) {
        const c = await counterOf(item);
        assert.ok(c.closed_at, `${item} closed`);
        assert.deepStrictEqual([c.like, c.concerned, c.dislike], [was.like, was.concerned, was.dislike], 'totals unchanged');
        const sum = { like: 0, concerned: 0, dislike: 0 };
        Object.values(c.by_day).forEach((d) => { sum.like += d.like; sum.concerned += d.concerned; sum.dislike += d.dislike; });
        assert.deepStrictEqual(sum, { like: c.like, concerned: c.concerned, dislike: c.dislike }, 'daily totals add up to the totals');
        assert.ok(Object.keys(c.by_day).every((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)), 'daily keys are dates only');
        assert.deepStrictEqual(await ballotsOf(item), [], 'ballots deleted');
      }
      assert.deepStrictEqual(res.warnings, []);
    });
    await test('apply: D (closed earlier) loses its leftover ballot; A stays open with its ballots', async () => {
      assert.deepStrictEqual(await ballotsOf(D), []);
      assert.strictEqual((await ballotsOf(A)).length, 2);
      assert.ok(!(await counterOf(A)).closed_at);
    });
    await test('apply: E changed after the plan, so it is skipped (still open, ballots kept)', async () => {
      assert.deepStrictEqual(res.skipped, [{ id: E, why: 'changed-since-plan' }]);
      assert.ok(!(await counterOf(E)).closed_at);
      assert.strictEqual((await ballotsOf(E)).length, 2);
    });
    await test('apply: the inactive anonymous account is deleted; active and Community accounts are kept', async () => {
      assert.strictEqual(res.accounts_deleted, 1);
      assert.ok(!auth.map.has(U.old) && auth.map.has(U.alice) && auth.map.has('communityOldAAAAAAAAAAA'));
    });
    await test('rules after closing: no new reaction, switch or retraction on a closed item; totals stay readable', async () => {
      await assertFails(react(U.erin, B, 'like'));
      await assertFails(react(U.carol, Cc, 'like')); // retraction attempt (her ballot is gone; the counter is frozen)
      await assertFails(react(U.carol, Cc, 'dislike'));
      await assertSucceeds(R.fetchReactionCounts(F, testEnv.unauthenticatedContext().firestore(), [B, Cc]));
      const counts = await R.fetchReactionCounts(F, testEnv.unauthenticatedContext().firestore(), [B, A]);
      assert.strictEqual(counts[B].closed, true, 'the page sees the item as closed');
      assert.strictEqual(counts[A].closed, undefined);
    });
    await test('rules after closing: open items still work (new visitor on A)', async () => {
      await assertSucceeds(react(U.erin, A, 'concerned'));
    });
    await test('a second run plans nothing new for the closed items', async () => {
      const again = await T.run({ args: { apply: false, forget: null, reportDir: dir }, now: new Date(), io, log: quiet });
      assert.deepStrictEqual(again.close.map((c) => c.id), [E]);
      assert.deepStrictEqual(again.finish, []);
    });
    await test('deletion request: plan lists the identifier\'s ballot on the open item; apply removes it, subtracts it and deletes the account', async () => {
      const p = await T.run({ args: { apply: false, forget: U.alice, reportDir: dir }, now: new Date(), io, log: quiet });
      assert.deepStrictEqual(p.ballots, [{ id: A, reaction: 'like', closed: false }]);
      assert.deepStrictEqual(p.account, { exists: true, anonymous: true });
      const likeBefore = (await counterOf(A)).like;
      const file = path.join(dir, 'reactions-forget-plan.json');
      const r = await T.run({ args: { apply: true, plan: file, approvedSha256: T.planHash(JSON.parse(fs.readFileSync(file, 'utf8'))) }, now: new Date(), io, log: quiet });
      assert.deepStrictEqual([r.ballots_deleted, r.totals_adjusted, r.account_deleted], [1, 1, true]);
      assert.strictEqual((await counterOf(A)).like, likeBefore - 1);
      assert.ok(!(await ballotsOf(A)).some((b) => b.uid === U.alice));
      assert.ok(!auth.map.has(U.alice));
    });
    await test('after all of this, every open item\'s totals still equal its ballots', async () => {
      for (const item of [A, E]) {
        const c = await counterOf(item);
        const b = await ballotsOf(item);
        for (const k of ['like', 'concerned', 'dislike']) assert.strictEqual(c[k], b.filter((x) => x.reaction === k).length, `${item} ${k}`);
      }
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await deleteApp(adminApp);
    await testEnv.cleanup();
  }
}

(async () => {
  await hermetic();
  await emulator();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
