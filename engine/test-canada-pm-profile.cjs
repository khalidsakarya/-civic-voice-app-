/**
 * Hermetic tests for the Prime Minister profile refresh (GEDS PMO entries, Ethics Commissioner registry cards and
 * pm.gc.ca news retrieved 2026-10-25 / 2026-12-06 as trimmed fixtures; fake fetchers and a fake Firestore).
 * No network, no Firestore.
 *
 * Usage: node engine/test-canada-pm-profile.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('./lib/canada-pm-profile.cjs');
const U = require('./canada-pm-profile-update.cjs');

const FIX = path.join(__dirname, 'fixtures', 'canada-pm-profile');
const GEDS = fs.readFileSync(path.join(FIX, 'geds-pmo-2026-10-25.csv'), 'utf8');
const CIEC = fs.readFileSync(path.join(FIX, 'ciec-cards-mark-carney-2026-12-06.html'), 'utf8');
const NEWS = JSON.parse(fs.readFileSync(path.join(FIX, 'pm-news-2026-12-06.json'), 'utf8'));
const T = '2026-12-06T12:00:00.000Z';
const TODAY = '2026-12-06';
const queue = [];
const test = (name, fn) => queue.push({ name, fn });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pm-profile-test-'));

const advisorsDoc = () => P.buildAdvisorsDoc({ staff: P.selectSeniorStaff(P.parseGedsPmoRows(GEDS)), retrievedAt: T, lastModified: 'Sun, 25 Oct 2026 14:55:39 GMT' });
const ethicsDoc = () => { const s = P.selectCarneyDeclarations(P.parseCiecCards(CIEC).declarations); return { doc: P.buildEthicsDoc({ declarations: s.declarations, clientId: s.clientIds[0], retrievedAt: T }), clientIds: s.clientIds }; };
const activityDoc = () => P.buildActivityDoc({ items: P.parsePmNews(NEWS), retrievedAt: T });

// ── parsing ────────────────────────────────────────────────────────────────────────────────────────────────────────
test('GEDS: only Prime Minister\'s Office rows; senior roles by the recorded rule, Chief of Staff first', () => {
  const rows = P.parseGedsPmoRows(GEDS);
  assert.strictEqual(rows.length, 109);
  const staff = P.selectSeniorStaff(rows);
  assert.deepStrictEqual(staff[0], { name: 'Marc-André Blanchard', title: 'Chief of Staff', unit: 'Office of the Chief of Staff' });
  assert.strictEqual(staff[1].title, 'Principal Secretary');
  assert.strictEqual(staff.length, 23);
  assert.ok(!staff.some((s) => s.name === 'Mark Carney'), 'the Prime Minister is not his own advisor');
  assert.ok(!staff.some((s) => /Regional Offices|Human Resources/.test(`${s.title} ${s.unit}`)));
  assert.deepStrictEqual(P.validateAdvisorsDoc(advisorsDoc()), []);
});

test('GEDS: a missing column or a list without a Chief of Staff is refused', () => {
  assert.throws(() => P.parseGedsPmoRows(GEDS.replace('Title (EN)', 'Title')), /missing column/);
  const d = advisorsDoc();
  d.advisors = d.advisors.filter((a) => a.title !== 'Chief of Staff');
  assert.match(P.validateAdvisorsDoc(d).join(';'), /no Chief of Staff/);
});

test('Ethics registry: declarations of Mark Carney only, verbatim fields, ISO dates, previews flagged as excerpts', () => {
  const page = P.parseCiecCards(CIEC);
  assert.deepStrictEqual([page.total, page.pages], [178, 6]);
  const { doc, clientIds } = ethicsDoc();
  assert.deepStrictEqual(clientIds, ['9384ECEA-EE00-F011-8193-001DD8B72449']);
  assert.ok(doc.declarations.length >= 5);
  assert.ok(page.declarations.some((d) => d.person === 'Mark Wiseman') && !doc.declarations.some((d) => /Wiseman/.test(JSON.stringify(d))));
  const gift = doc.declarations.find((d) => d.fields.some((f) => f.value === 'Three blankets'));
  assert.deepStrictEqual([gift.type, gift.law, gift.date, gift.date_label], ['Gifts (Act)', 'Conflict of Interest Act', '2026-11-09', 'Disclosed']);
  assert.deepStrictEqual(gift.fields.find((f) => f.label === 'Source'), { label: 'Source', value: 'Treaties 6, 7 & 8' }); // entity decoded
  const ex = doc.declarations.find((d) => d.fields.some((f) => f.excerpt));
  assert.ok(ex && !/Show more/.test(JSON.stringify(ex)), 'preview text is kept without the "Show more" control');
  assert.ok(doc.declarations.every((d) => d.url.startsWith('https://www.ethicscanada.ca/en/public-registry/Details?declarationId=')));
  assert.deepStrictEqual(P.validateEthicsDoc(doc, { clientIds, expectedTotal: page.total, today: TODAY }), []);
  assert.match(P.validateEthicsDoc(doc, { clientIds: [...clientIds, 'OTHER'], today: TODAY }).join(';'), /exactly 1/);
  assert.match(P.validateEthicsDoc(doc, { clientIds, today: '2026-01-01' }).join(';'), /in the future/);
});

test('pm.gc.ca news: decoded text from the published body, English links, newest first; stale feeds refused', () => {
  const doc = activityDoc();
  assert.strictEqual(doc.items.length, 8);
  assert.strictEqual(doc.items[0].date, '2026-12-06');
  const cj = doc.items.find((i) => /Chief Justice/.test(i.title));
  assert.ok(cj.description.startsWith('Today, the Prime Minister, Mark Carney, announced'), cj.description.slice(0, 60)); // not the clipped summary
  assert.ok(doc.items.every((i) => i.source_url.startsWith('https://www.pm.gc.ca/en/news/')));
  assert.deepStrictEqual(P.validateActivityDoc(doc, { today: TODAY }), []);
  assert.match(P.validateActivityDoc(doc, { today: '2027-03-01' }).join(';'), /stale source/);
  assert.match(P.validateActivityDoc({ items: doc.items.slice(0, 3) }, { today: TODAY }).join(';'), /at least 5/);
});

test('isoFromLongDate and decodeEntities', () => {
  assert.strictEqual(P.isoFromLongDate('November 9, 2026'), '2026-11-09');
  assert.strictEqual(P.isoFromLongDate('February 30, 2026'), null);
  assert.strictEqual(P.decodeEntities('Prabowo&nbsp;Subianto &amp; King&#8217;s &#x2014;'), 'Prabowo Subianto & King’s —');
});

// ── runner (fake Firestore) ────────────────────────────────────────────────────────────────────────────────────────
function fakeDb(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  const writes = [];
  const ref = (id) => ({
    id,
    get: async () => ({ exists: store.has(id), data: () => JSON.parse(JSON.stringify(store.get(id))) }),
  });
  return {
    store, writes,
    collection: (c) => { assert.strictEqual(c, 'leader_profile_data'); return { doc: ref }; },
    runTransaction: async (fn) => fn({
      get: (r) => r.get(),
      set: (r, data, opts) => { assert.strictEqual(opts, undefined, 'full replacement only'); writes.push({ id: r.id, data }); store.set(r.id, JSON.parse(JSON.stringify(data))); },
    }),
  };
}
const fetchers = (o = {}) => ({
  advisors: async () => ({ doc: o.advisors || advisorsDoc(), errors: [] }),
  ethics: async () => { const e = ethicsDoc(); return { doc: o.ethics || e.doc, errors: [] }; },
  activity: async () => (o.activityError ? { doc: null, errors: ['stale source'] } : { doc: o.activity || activityDoc(), errors: [] }),
});
const OLD_ADVISORS = { member_name: 'Mark Carney', section: 'senior_advisors', advisors: [{ name: 'Someone', title: 'Chief of Staff', bio: 'x' }], note: 'as announced', last_updated: '2026-06-14T01:01:14.580Z' };
const common = (db, extra = {}) => ({ now: new Date(T), env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async ({ docId }) => ({ path: `backup-${docId}` }), ...extra });

test('dry run: nothing written; unmanaged and missing documents go into a plan file with a SHA-256', async () => {
  const db = fakeDb({ 'ca-carney-senior-advisors': OLD_ADVISORS });
  const dir = tmp();
  const r = await U.runUpdate({ ...common(db), reportDir: dir, fetchers: fetchers() });
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.deepStrictEqual(r.docs.map((d) => d.decision), ['replace_needs_approval', 'create_needs_approval', 'create_needs_approval']);
  assert.strictEqual(db.writes.length, 0);
  const text = fs.readFileSync(path.join(dir, U.PLAN_FILE), 'utf8');
  assert.strictEqual(P.sha256(text), r.plan_sha256);
  const plan = JSON.parse(text);
  assert.deepStrictEqual(plan.writes.map((w) => w.id), ['ca-carney-senior-advisors', 'ca-carney-ethics-disclosures', 'ca-carney-recent-activity']);
  assert.strictEqual(plan.writes[0].previous_fingerprint, P.fingerprintStored(OLD_ADVISORS));
  assert.strictEqual(plan.writes[1].previous_fingerprint, null);
  assert.ok(plan.writes.every((w) => w.fields.member_name === 'Mark Carney' && w.fields.data_refresh.managed_by === U.MANAGED_BY));
});

test('--write never touches documents that are not managed yet (the first write needs the approved plan)', async () => {
  const db = fakeDb({ 'ca-carney-senior-advisors': OLD_ADVISORS });
  const r = await U.runUpdate({ ...common(db), write: true, reportDir: tmp(), fetchers: fetchers() });
  assert.strictEqual(db.writes.length, 0);
  assert.ok(r.docs.every((d) => d.decision.endsWith('needs_approval')));
});

test('apply: exact plan only, after hash and unchanged-state checks; then scheduled refreshes skip unchanged content', async () => {
  const db = fakeDb({ 'ca-carney-senior-advisors': OLD_ADVISORS });
  const dir = tmp();
  const dry = await U.runUpdate({ ...common(db), reportDir: dir, fetchers: fetchers() });
  const planFile = path.join(dir, U.PLAN_FILE);
  const bad = await U.runUpdate({ ...common(db), reportDir: tmp(), applyPlan: planFile, approvePlan: '0'.repeat(64) });
  assert.match(bad.error, /not the approved/);
  assert.strictEqual(db.writes.length, 0);
  const ok = await U.runUpdate({ ...common(db), reportDir: tmp(), applyPlan: planFile, approvePlan: dry.plan_sha256 });
  assert.strictEqual(ok.status, 'WRITTEN', ok.error);
  assert.deepStrictEqual(db.writes.map((w) => w.id), ['ca-carney-senior-advisors', 'ca-carney-ethics-disclosures', 'ca-carney-recent-activity']);
  assert.deepStrictEqual(ok.backups, [{ path: 'backup-ca-carney-senior-advisors' }]); // only the existing document is backed up
  assert.ok(!('note' in db.store.get('ca-carney-senior-advisors')) && !('bio' in db.store.get('ca-carney-senior-advisors').advisors[0]), 'unsourced fields are replaced');
  const again = await U.runUpdate({ ...common(db), reportDir: tmp(), applyPlan: planFile, approvePlan: dry.plan_sha256 });
  assert.match(again.error, /changed since the plan/);
  const later = new Date('2026-12-07T12:00:00.000Z');
  const same = await U.runUpdate({ ...common(db), now: later, write: true, reportDir: tmp(), fetchers: fetchers() });
  assert.deepStrictEqual(same.docs.map((d) => d.decision), ['skip_unchanged', 'skip_unchanged', 'skip_unchanged']);
  const fresh = activityDoc();
  fresh.items = fresh.items.slice(1);
  const upd = await U.runUpdate({ ...common(db), now: later, write: true, reportDir: tmp(), fetchers: fetchers({ activity: fresh }) });
  assert.deepStrictEqual(upd.docs.map((d) => d.decision), ['skip_unchanged', 'skip_unchanged', 'updated']);
  assert.strictEqual(db.store.get('ca-carney-recent-activity').items.length, 7);
});

test('a failing source leaves its document unchanged and is reported; another owner is refused', async () => {
  const db = fakeDb({ 'ca-carney-recent-activity': { section: 'recent_activity', data_refresh: { managed_by: 'someone else' } } });
  const r = await U.runUpdate({ ...common(db), write: true, reportDir: tmp(), fetchers: fetchers({ activityError: true }) });
  assert.strictEqual(r.status, 'PARTIAL');
  assert.deepStrictEqual(r.docs.map((d) => d.decision), ['create_needs_approval', 'create_needs_approval', 'source_failed']);
  assert.strictEqual(U.decide({ data_refresh: { managed_by: 'someone else' } }, {}), 'refuse_other_owner');
  assert.strictEqual(db.writes.length, 0);
});

test('arguments: unknown, partial or mixed approval arguments are refused', () => {
  assert.throws(() => U.parseArgs(['--force']), /unsupported/);
  assert.throws(() => U.parseArgs(['--apply-plan=x.json']), /together/);
  assert.throws(() => U.parseArgs(['--approve-plan=abc']), /unsupported/);
  assert.throws(() => U.parseArgs(['--write', '--apply-plan=x.json', `--approve-plan=${'a'.repeat(64)}`]), /cannot be combined/);
});

test('the workflow is disabled by default, main-only, and never runs the approval-gated first write', () => {
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-pm-profile-update.yml'), 'utf8');
  assert.match(wf, /vars\.CA_PM_PROFILE_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(wf, /github\.ref == 'refs\/heads\/main'/);
  assert.ok(!/apply-plan|approve-plan/.test(wf));
});

(async () => {
  let failed = 0;
  for (const { name, fn } of queue) {
    try {
      await fn();
      console.log(`  ok  ${name}`);
    } catch (err) {
      failed += 1;
      console.log(`  FAIL ${name}\n       ${err && err.stack ? err.stack.split('\n').slice(0, 3).join('\n       ') : err}`);
    }
  }
  console.log(`\n${queue.length - failed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
