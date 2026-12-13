/**
 * Tests for engine/ca-news-reactions-retention.cjs.
 *   - hermetic: arguments; deadlines equal the app / Privacy Policy text and the action thresholds leave room for a
 *     monthly run; plan rules (closing, inconsistent items, overdue and late-run warnings, accounts); the by_day
 *     breakdown; deletion-request records; plan approval checks;
 *   - Firestore emulator (when FIRESTORE_EMULATOR_HOST is set): real visitor reactions through firestore.rules, then the
 *     Admin SDK clean-up (including totals that disagree with ballots, found at plan time and at apply time) and
 *     verified deletion requests, then the rules again on the closed items. Authentication is a fake.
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
const anon = (uid, daysAgo, now = NOW) => ({ uid, providerData: [], metadata: { creationTime: new Date(now - (daysAgo + 5) * DAY).toUTCString(), lastSignInTime: new Date(now - (daysAgo + 5) * DAY).toUTCString(), lastRefreshTime: iso(now - daysAgo * DAY) } });
const community = (uid, daysAgo) => ({ uid, email: `${uid}@example.test`, providerData: [{ providerId: 'google.com' }], metadata: { creationTime: new Date(NOW - daysAgo * DAY).toUTCString(), lastSignInTime: new Date(NOW - daysAgo * DAY).toUTCString() } });
const id = (src, n) => `${src}-${String(n).padStart(16, '0')}`;
const newsItems = (extra = []) => [...Array.from({ length: 55 }, (_, i) => ({ id: id('canada_ca', 9000 + i), published_date: '2026-12-01' })), ...extra];
const daysBefore = (n) => new Date(NOW.getTime() - n * DAY).toISOString().slice(0, 10);
const c3 = (like, concerned, dislike) => ({ like, concerned, dislike });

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
  await test('deadlines equal the app and Privacy Policy text; thresholds act early enough for a monthly run applied within 72 hours', () => {
    assert.deepStrictEqual({ ...T.DEADLINES }, { ...R.REACTIONS_RETENTION });
    assert.ok(R.REACTIONS_PRIVACY.includes(`about ${T.DEADLINES.ballotDeadlineDays} days`));
    assert.ok(R.REACTIONS_PRIVACY_POLICY.includes(`about ${Math.round(T.DEADLINES.accountDeadlineDays / 30)} months`));
    const margin = T.SCHEDULE.maxRunIntervalDays + T.SCHEDULE.planMaxAgeDays;
    assert.strictEqual(T.RETENTION.closeAfterDays, T.DEADLINES.ballotDeadlineDays - margin);
    assert.strictEqual(T.RETENTION.accountInactiveDays, T.DEADLINES.accountDeadlineDays - margin);
    assert.deepStrictEqual([T.RETENTION.closeAfterDays, T.RETENTION.accountInactiveDays], [146, 236]);
  });
  await test('arguments: check by default; apply needs a plan and its hash; identifiers are validated', () => {
    assert.deepStrictEqual(T.parseArgs([]), { apply: false, plan: null, approvedSha256: null, forget: null, reportDir: null });
    assert.strictEqual(T.parseArgs(['--forget=abcdefghijABCDEFGHIJ0123']).forget, 'abcdefghijABCDEFGHIJ0123');
    assert.throws(() => T.parseArgs(['--apply']), /needs --plan/);
    assert.throws(() => T.parseArgs(['--plan=x.json', `--approved-sha256=${'a'.repeat(64)}`]), /only meaningful with --apply/);
    assert.throws(() => T.parseArgs(['--forget=../../etc']), /unsupported/);
    assert.throws(() => T.parseArgs(['--write']), /unsupported/);
    assert.throws(() => T.parseArgs(['--apply', '--apply']), /twice/);
  });
  const base = () => ({
    newsItems: newsItems([{ id: id('pmo', 1), published_date: daysBefore(3) }, { id: id('canada_gazette', 2), published_date: daysBefore(150) }, { id: id('canada_gazette', 6), published_date: daysBefore(140) }]),
    counters: [
      { id: id('pmo', 1), updated: 1, closed: false, totals: c3(2, 0, 0) },
      { id: id('canada_gazette', 2), updated: 2, closed: false, totals: c3(1, 0, 0), ballots: c3(1, 0, 0) },
      { id: id('canada_gazette', 6), updated: 2, closed: false, totals: c3(1, 0, 0) },
      { id: id('canada_ca', 3), updated: 3, closed: false, totals: c3(3, 1, 0), ballots: c3(3, 1, 0) },
      { id: id('canada_ca', 7), updated: 3, closed: false, totals: c3(2, 0, 0), ballots: c3(1, 0, 0) },
      { id: id('canada_ca', 4), updated: 4, closed: true, closed_at: NOW - 10 * DAY, ballot_count: 1, totals: c3(1, 0, 0) },
      { id: id('canada_ca', 5), updated: 5, closed: true, closed_at: NOW - 10 * DAY, ballot_count: 0, totals: c3(0, 0, 0) },
      { id: 'news-alert-ca-legacy', updated: 6, closed: false, totals: c3(0, 0, 0) },
    ],
    users: [anon('oldAnonAAAAAAAAAAAAAAAA', 240), anon('newAnonAAAAAAAAAAAAAAAA', 230), community('oldCommunityAAAAAAAAAAA', 400)],
    now: NOW, project: 'p',
  });
  await test('closing: left the page, or older than the 146-day threshold; younger items stay open; closed items with ballots are finished', () => {
    const p = T.planRetention(base());
    assert.deepStrictEqual(p.close.map((c) => [c.id, c.reason]), [[id('canada_ca', 3), 'left_page'], [id('canada_gazette', 2), 'age']]);
    assert.deepStrictEqual(p.finish, [{ id: id('canada_ca', 4), ballots: 1 }]);
    assert.deepStrictEqual(p.delete_accounts.map((a) => a.uid), ['oldAnonAAAAAAAAAAAAAAAA'], 'inactive past 236 days, anonymous only; never a Community account');
  });
  await test('totals that differ from the ballots: listed as inconsistent with both numbers, never planned for closing or deletion', () => {
    const p = T.planRetention(base());
    assert.deepStrictEqual(p.inconsistent.map((c) => [c.id, c.totals, c.ballots]), [[id('canada_ca', 7), c3(2, 0, 0), c3(1, 0, 0)]]);
    assert.ok(!p.close.some((c) => c.id === id('canada_ca', 7)));
    assert.ok(p.warnings.some((w) => /1 item\(s\) have totals that differ from their ballots: NOT closed and NOT deleted/.test(w)));
  });
  await test('deadline warnings: items past 180 days, accounts past 270 days, and a last clean-up older than 31 days', () => {
    const b = base();
    b.newsItems.push({ id: id('canada_gazette', 8), published_date: daysBefore(200) });
    b.counters.push({ id: id('canada_gazette', 8), updated: 9, closed: false, totals: c3(0, 1, 0), ballots: c3(0, 1, 0) });
    b.users.push(anon('veryOldAnonAAAAAAAAAAAA', 300));
    b.counters = b.counters.map((c) => (c.closed ? { ...c, closed_at: NOW - 40 * DAY } : c));
    const p = T.planRetention(b);
    assert.deepStrictEqual(p.overdue_items, [id('canada_gazette', 8)]);
    assert.ok(p.warnings.some((w) => /past the 180-day ballot deadline/.test(w)));
    assert.ok(p.warnings.some((w) => /1 anonymous account\(s\) are past the 270-day deadline/.test(w)));
    assert.ok(p.warnings.some((w) => /more than 31 days ago: deadlines may have been missed/.test(w)));
    assert.ok(!T.planRetention(base()).warnings.some((w) => /deadline/.test(w)), 'no deadline warnings when on time');
  });
  await test('a missing or too small official news document plans nothing', () => {
    assert.throws(() => T.planRetention({ ...base(), newsItems: [] }), /nothing planned/);
    assert.throws(() => T.planRetention({ ...base(), newsItems: newsItems().slice(0, 10) }), /nothing planned/);
  });
  await test('anonymous means no provider, email or phone; activity is the latest of creation, sign-in and refresh', () => {
    assert.ok(T.isAnonymousUser(anon('x', 1)));
    assert.ok(!T.isAnonymousUser(community('y', 1)));
    assert.ok(!T.isAnonymousUser({ uid: 'z', providerData: [], phoneNumber: '+15555550100', metadata: {} }));
    assert.strictEqual(T.lastActive(anon('x', 3)), NOW - 3 * DAY);
  });
  await test('by_day: final surviving ballots by the date of their last change only (a switched ballot counts once, on its last date)', () => {
    const d = T.byDay([
      { reaction: 'like', updated: '2026-12-01T10:00:00Z' }, { reaction: 'like', updated: '2026-12-01T23:00:00Z' },
      { reaction: 'dislike', updated: '2026-12-03T01:00:00Z', created: '2026-11-20T00:00:00Z' }, { reaction: 'bogus', updated: '2026-12-03T01:00:00Z' },
    ]);
    assert.deepStrictEqual(d, { '2026-12-01': { like: 2, concerned: 0, dislike: 0 }, '2026-12-03': { like: 0, concerned: 0, dislike: 1 } });
    assert.ok(!('2026-11-20' in d), 'the creation date of a switched ballot is not a data point');
    assert.strictEqual(T.BY_DAY_BASIS, 'final_ballots_by_last_change_date');
  });
  await test('deletion requests: an identifier alone is refused; the record must be { type: "delete", created } from the last 30 days', () => {
    assert.match(T.checkRequest(null, NOW), /possession of an identifier is not authorization/);
    assert.strictEqual(T.checkRequest({ type: 'delete', created: iso(NOW - DAY) }, NOW), null);
    assert.match(T.checkRequest({ type: 'delete', created: iso(NOW - DAY), email: 'x@example.test' }, NOW), /shape/);
    assert.match(T.checkRequest({ type: 'access', created: iso(NOW - DAY) }, NOW), /shape/);
    assert.match(T.checkRequest({ type: 'delete', created: iso(NOW - 31 * DAY) }, NOW), /last 30 days/);
  });
  await test('a plan is applied only with its approved hash, for the same project, within 72 hours', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-ret-'));
    const plan = { kind: 'retention', project: 'p', created_at: NOW.toISOString(), retention: { ...T.RETENTION }, close: [], inconsistent: [], finish: [], delete_accounts: [] };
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
  const U = { alice: 'aliceAAAAAAAAAAAAAAAAAAAA', bob: 'bobBBBBBBBBBBBBBBBBBBBBB', carol: 'carolCCCCCCCCCCCCCCCCCCC', dave: 'daveDDDDDDDDDDDDDDDDDDDD', frank: 'frankFFFFFFFFFFFFFFFFFFF', gina: 'ginaGGGGGGGGGGGGGGGGGGGG', erin: 'erinEEEEEEEEEEEEEEEEEEEE', hal: 'halHHHHHHHHHHHHHHHHHHHHH', old: 'oldAnonAAAAAAAAAAAAAAAA' };
  const client = (uid) => testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
  const react = (uid, item, choice) => R.submitReaction(F, client(uid), { itemId: item, uid, choice });
  const now = new Date();
  const ago = (n) => new Date(now.getTime() - n * DAY).toISOString().slice(0, 10);
  const A = id('canada_ca', 1); // on the page, recent: stays open
  const B = id('canada_gazette', 2); // on the page, 160 days old: closes (age, before the 180-day deadline)
  const Cc = id('pmo', 3); // left the page: closes
  const D = id('canada_ca', 4); // already closed, one ballot left by an interrupted run
  const E = id('canada_ca', 5); // left the page, but a visitor reacts after the plan: skipped
  const G = id('canada_ca', 6); // left the page, totals already disagree with ballots: reported at plan time, untouched
  const H = id('canada_ca', 7); // left the page, totals corrupted between plan and apply: found at apply time, untouched
  const ballotsOf = async (item) => (await db.collection(C).doc(item).collection('ballots').get()).docs.map((d) => ({ uid: d.id, ...d.data() }));
  const counterOf = async (item) => (await db.collection(C).doc(item).get()).data();
  const auth = fakeAuth([anon(U.alice, 1, now), anon(U.hal, 1, now), anon(U.old, 250, now), community('communityOldAAAAAAAAAAA', 400)]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-ret-'));
  const io = { db, auth, FieldValue, verifyProject: async () => PROJECT };
  const quiet = () => {};
  const planFile = (kind) => path.join(dir, `reactions-${kind}-plan.json`);
  const applyPlan = (kind) => T.run({ args: { apply: true, plan: planFile(kind), approvedSha256: T.planHash(JSON.parse(fs.readFileSync(planFile(kind), 'utf8'))) }, now: new Date(), io, log: quiet });
  try {
    await testEnv.clearFirestore();
    await db.collection('news_alerts').doc('ca-official-news').set({ items: newsItems([{ id: A, published_date: ago(3) }, { id: B, published_date: ago(160) }]) });
    await react(U.alice, A, 'like'); await react(U.bob, A, 'concerned'); await react(U.hal, A, 'dislike');
    await react(U.alice, B, 'dislike'); await react(U.bob, B, 'dislike'); await react(U.carol, B, 'like');
    await react(U.carol, Cc, 'like'); await react(U.dave, Cc, 'like'); await react(U.dave, Cc, 'concerned'); // switch
    await react(U.frank, E, 'like');
    await react(U.frank, G, 'like'); await react(U.gina, G, 'dislike');
    await db.collection(C).doc(G).update({ like: 5 }); // e.g. an earlier faulty Admin edit
    await react(U.frank, H, 'concerned');
    await db.collection(C).doc(D).set({ like: 1, concerned: 0, dislike: 0, updated: Timestamp.now(), closed_at: Timestamp.now(), by_day: {}, by_day_basis: T.BY_DAY_BASIS });
    await db.collection(C).doc(D).collection('ballots').doc(U.erin).set({ reaction: 'like', created: Timestamp.now(), updated: Timestamp.now() });
    const before = { B: await counterOf(B), C: await counterOf(Cc), G: await counterOf(G) };

    let plan;
    await test('plan (read only): closes B (age 160 > 146), C, E and H (left the page); G reported as inconsistent; D finished; inactive anonymous account only', async () => {
      plan = await T.run({ args: { apply: false, forget: null, reportDir: dir }, now: new Date(), io, log: quiet });
      assert.deepStrictEqual(plan.close.map((c) => [c.id, c.reason]), [[E, 'left_page'], [H, 'left_page'], [B, 'age'], [Cc, 'left_page']].sort((x, y) => x[0].localeCompare(y[0])));
      assert.deepStrictEqual(plan.inconsistent.map((c) => [c.id, c.totals, c.ballots]), [[G, c3(5, 0, 1), c3(1, 0, 1)]]);
      assert.deepStrictEqual(plan.finish, [{ id: D, ballots: 1 }]);
      assert.deepStrictEqual(plan.delete_accounts.map((a) => a.uid), [U.old]);
      assert.deepStrictEqual(plan.overdue_items, [], 'nothing is past the 180-day deadline');
      assert.strictEqual((await ballotsOf(B)).length, 3, 'planning writes nothing');
    });
    await react(U.gina, E, 'concerned'); // after the plan
    await db.collection(C).doc(H).update({ concerned: 3 }); // corrupted after the plan, `updated` untouched
    let res;
    await test('apply: B and C closed; by_day adds up to the final totals and is labelled as a final-ballot breakdown; ballots deleted; totals unchanged', async () => {
      res = await applyPlan('retention');
      for (const [item, was] of [[B, before.B], [Cc, before.C]]) {
        const c = await counterOf(item);
        assert.ok(c.closed_at, `${item} closed`);
        assert.strictEqual(c.by_day_basis, 'final_ballots_by_last_change_date');
        assert.deepStrictEqual([c.like, c.concerned, c.dislike], [was.like, was.concerned, was.dislike], 'totals unchanged');
        const sum = c3(0, 0, 0);
        Object.values(c.by_day).forEach((d) => { sum.like += d.like; sum.concerned += d.concerned; sum.dislike += d.dislike; });
        assert.deepStrictEqual(sum, c3(c.like, c.concerned, c.dislike), 'by_day adds up to the final totals');
        assert.deepStrictEqual(await ballotsOf(item), [], 'ballots deleted');
      }
      const cDay = Object.values((await counterOf(Cc)).by_day).reduce((n, d) => n + d.like + d.concerned + d.dislike, 0);
      assert.strictEqual(cDay, 2, "dave's earlier Like (switched to Concerned) is not in by_day: it is not a history");
    });
    await test('inconsistent at plan time (G): not closed, no ballot deleted, totals untouched', async () => {
      const g = await counterOf(G);
      assert.ok(!g.closed_at);
      assert.deepStrictEqual([g.like, g.concerned, g.dislike], [before.G.like, before.G.concerned, before.G.dislike]);
      assert.strictEqual((await ballotsOf(G)).length, 2);
    });
    await test('inconsistent at apply time (H): the transaction re-check refuses to close or delete, and reports both sets of numbers', async () => {
      assert.deepStrictEqual(res.inconsistent, [{ id: H, totals: c3(0, 3, 0), ballots: c3(0, 1, 0) }]);
      assert.ok(!(await counterOf(H)).closed_at);
      assert.strictEqual((await ballotsOf(H)).length, 1);
      assert.ok(res.warnings.some((w) => /found inconsistent at apply time: not closed, ballots kept/.test(w)));
    });
    await test('apply: D (closed earlier) loses its leftover ballot; A stays open with its ballots; E changed after the plan and is skipped', async () => {
      assert.deepStrictEqual(await ballotsOf(D), []);
      assert.strictEqual((await ballotsOf(A)).length, 3);
      assert.deepStrictEqual(res.skipped, [{ id: E, why: 'changed-since-plan' }]);
      assert.strictEqual((await ballotsOf(E)).length, 2);
    });
    await test('apply: the inactive anonymous account is deleted; active and Community accounts are kept', async () => {
      assert.strictEqual(res.accounts_deleted, 1);
      assert.ok(!auth.map.has(U.old) && auth.map.has(U.alice) && auth.map.has('communityOldAAAAAAAAAAA'));
    });
    await test('rules after closing: no new reaction, switch or retraction on a closed item; totals readable and seen as closed', async () => {
      await assertFails(react(U.erin, B, 'like'));
      await assertFails(react(U.carol, Cc, 'like'));
      await assertFails(react(U.carol, Cc, 'dislike'));
      const counts = await assertSucceeds(R.fetchReactionCounts(F, testEnv.unauthenticatedContext().firestore(), [B, A]));
      assert.strictEqual(counts[B].closed, true);
      assert.strictEqual(counts[A].closed, undefined);
      await assertSucceeds(react(U.erin, A, 'concerned'));
    });
    await test('deletion request with only an identifier: refused, nothing planned or written', async () => {
      await assert.rejects(T.run({ args: { apply: false, forget: U.alice, reportDir: dir }, now: new Date(), io, log: quiet }), /possession of an identifier is not authorization/);
      assert.ok(auth.map.has(U.alice));
      assert.strictEqual((await ballotsOf(A)).length, 4);
    });
    await test('verified deletion request: ballot removed and subtracted, account and request record deleted', async () => {
      // Stands in for the record that only alice's signed-in browser could create (proposed rules; not deployed).
      await db.collection(T.REQUESTS).doc(U.alice).set({ type: 'delete', created: Timestamp.now() });
      const p = await T.run({ args: { apply: false, forget: U.alice, reportDir: dir }, now: new Date(), io, log: quiet });
      assert.deepStrictEqual(p.ballots, [{ id: A, reaction: 'like', closed: false }]);
      const likeBefore = (await counterOf(A)).like;
      const r = await applyPlan('forget');
      assert.deepStrictEqual([r.ballots_deleted, r.totals_adjusted, r.account_deleted, r.request_deleted], [1, 1, true, true]);
      assert.strictEqual((await counterOf(A)).like, likeBefore - 1);
      assert.ok(!auth.map.has(U.alice));
      assert.ok(!(await db.collection(T.REQUESTS).doc(U.alice).get()).exists);
    });
    await test('verified request but an open item\'s total cannot include the ballot: nothing deleted for it; account and request kept', async () => {
      await db.collection(C).doc(A).update({ dislike: 0 }); // hal's Dislike ballot exists, the total says 0
      await db.collection(T.REQUESTS).doc(U.hal).set({ type: 'delete', created: Timestamp.now() });
      await T.run({ args: { apply: false, forget: U.hal, reportDir: dir }, now: new Date(), io, log: quiet });
      const r = await applyPlan('forget');
      assert.deepStrictEqual(r.inconsistent, [{ id: A, reaction: 'dislike', totals: (({ like, concerned }) => ({ like, concerned, dislike: 0 }))(await counterOf(A)) }]);
      assert.ok((await ballotsOf(A)).some((b) => b.uid === U.hal), 'ballot kept');
      assert.ok(auth.map.has(U.hal) && (await db.collection(T.REQUESTS).doc(U.hal).get()).exists, 'account and request kept for follow-up');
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
