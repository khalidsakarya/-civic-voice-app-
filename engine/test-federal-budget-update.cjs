/**
 * Tests for the Budget Distribution pipeline (engine/lib/canada-federal-budget.cjs and
 * engine/canada-federal-budget-update.cjs). Hermetic: the sources are small in-memory extracts shaped like the published
 * GC InfoBase files (same column names); Firestore is an in-memory fake.
 *
 * Usage: node engine/test-federal-budget-update.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('./lib/canada-federal-budget.cjs');
const O = require('./lib/canada-federal-organizations.cjs');
const U = require('./canada-federal-budget-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-budget-'));
const NOW = new Date('2026-12-09T12:10:00.000Z');
const SMALL = { ...B.LIMITS, minOrgsActualYear: 1, minOrgsPlanYear: 1 };

// Organization 1: a department with everything. 2: a Crown corporation with Public Accounts and program actuals but no
// standard objects and no plan. 3: inactive (never shown). 4: a department whose standard objects do not add up.
const ORGS = [
  { year: '2026', id: '1', status: 'a', insitutional_form_id: 'min_dept' },
  { year: '2026', id: '2', status: 'a', insitutional_form_id: 'crown_corp' },
  { year: '2026', id: '3', status: 'd', insitutional_form_id: 'min_dept' },
  { year: '2026', id: '4', status: 'a', insitutional_form_id: 'min_dept' },
  { year: '2025', id: '9', status: 'a', insitutional_form_id: 'min_dept' },
];
const YEARS = ['2019-20', '2020-21', '2021-22', '2022-23', '2023-24', '2024-25', '2025-26'];
const long = (fy) => `FY ${fy.slice(0, 4)}-${Number(fy.slice(0, 4)) + 1}`;

function sources({ drop = [] } = {}) {
  const publicAccounts = []; const standardObjects = []; const programSpending = []; const programs = [];
  YEARS.forEach((fy, i) => {
    const y = fy.slice(0, 4);
    // Org 1: two votes; standard objects add up to the expenditures (900 + 200 + 50 - 150 = 1,000 + i).
    publicAccounts.push({ fy_ef: `FY ${fy}`, org_id: '1', authorities: '800', expenditures: '600' }, { fy_ef: `FY ${fy}`, org_id: '1', authorities: '400', expenditures: String(400 + i) });
    standardObjects.push(
      { fy_ef: long(fy), org_id: '1', sobj_en: 'Personnel', expenditures: String(900 + i) },
      { fy_ef: long(fy), org_id: '1', sobj_en: 'Transfer payments', expenditures: '200' },
      { fy_ef: long(fy), org_id: '1', sobj_en: 'Professional and special services', expenditures: '50' },
      { fy_ef: long(fy), org_id: '1', sobj_en: 'External revenues', expenditures: '-150' },
    );
    publicAccounts.push({ fy_ef: `FY ${fy}`, org_id: '2', authorities: '300', expenditures: '300' });
    publicAccounts.push({ fy_ef: `FY ${fy}`, org_id: '3', authorities: '10', expenditures: '10' });
    standardObjects.push({ fy_ef: long(fy), org_id: '3', sobj_en: 'Personnel', expenditures: '10' });
    publicAccounts.push({ fy_ef: `FY ${fy}`, org_id: '4', authorities: '100', expenditures: '100' });
    standardObjects.push({ fy_ef: long(fy), org_id: '4', sobj_en: 'Personnel', expenditures: '90' });
    programs.push(
      { year: y, organization_id: '1', type: 'core_responsibility', id: '100', program_code: 'CR1', parent_type: '', parent_id: '', name_en: 'Health care systems' },
      { year: y, organization_id: '1', type: 'core_responsibility', id: '101', program_code: 'CR2', parent_type: '', parent_id: '', name_en: 'Internal Services' },
      { year: y, organization_id: '1', type: 'program', id: '11', program_code: 'P01', parent_type: 'core_responsibility', parent_id: '100', name_en: 'Health Care Policy' },
      { year: y, organization_id: '1', type: 'program', id: '12', program_code: 'ISC', parent_type: 'core_responsibility', parent_id: '101', name_en: 'Internal Services' },
      { year: y, organization_id: '2', type: 'program', id: '21', program_code: 'C01', parent_type: '', parent_id: '', name_en: 'Payments to the corporation' },
    );
    programSpending.push(
      { year: y, program_type: 'program', program_id: '11', organization_id: '1', program_code: 'P01', expenditure_planned_1: '700', expenditure: String(700 + i) },
      { year: y, program_type: 'program', program_id: '12', organization_id: '1', program_code: 'ISC', expenditure_planned_1: '250', expenditure: '300' },
      { year: y, program_type: 'program', program_id: '21', organization_id: '2', program_code: 'C01', expenditure_planned_1: '', expenditure: '300' },
    );
  });
  // Plan year 2026-27: planned only.
  programs.push(
    { year: '2026', organization_id: '1', type: 'core_responsibility', id: '100', program_code: 'CR1', parent_type: '', parent_id: '', name_en: 'Health care systems' },
    { year: '2026', organization_id: '1', type: 'program', id: '11', program_code: 'P01', parent_type: 'core_responsibility', parent_id: '100', name_en: 'Health Care Policy' },
  );
  programSpending.push({ year: '2026', program_type: 'program', program_id: '11', organization_id: '1', program_code: 'P01', expenditure_planned_1: '760', expenditure: '' });
  const out = { organizations: clone(ORGS), publicAccounts, standardObjects, programSpending, programs };
  drop.forEach((k) => { out[k] = []; });
  return out;
}
const build = (src = sources()) => B.buildDocuments({ ...src, retrievedAt: NOW.toISOString() });
const yearDoc = (docs, fy) => docs.years.find((d) => d.id === B.yearId(fy)).data;

// ---- build ---------------------------------------------------------------------------------------------------------
test('keeps the last five Public Accounts years and adds the plan year; only shown organizations', () => {
  const docs = build();
  assert.deepStrictEqual(docs.summary.years.map((y) => y.fy), ['2026-27', '2025-26', '2024-25', '2023-24', '2022-23', '2021-22']);
  assert.strictEqual(docs.summary.latestActualYear, '2025-26');
  assert.strictEqual(docs.summary.planYear, '2026-27');
  assert.strictEqual(docs.summary.defaultYear, '2025-26');
  assert.deepStrictEqual(yearDoc(docs, '2025-26').organizations.map((o) => o.orgId), [1, 2, 4], 'inactive org 3 and last year\'s org 9 are not shown');
  assert.deepStrictEqual(B.validateDocuments(docs, SMALL).errors, []);
});

test('authorities, expenditures and standard objects stay separate; revenues are negative and net to the expenditures', () => {
  const o = yearDoc(build(), '2025-26').organizations.find((x) => x.orgId === 1);
  assert.strictEqual(o.authorities, 1200);
  assert.strictEqual(o.expenditures, 1006);
  assert.deepStrictEqual(o.standardObjects, { personnel: 906, professional_special_services: 50, transfer_payments: 200, external_revenues: -150 });
  assert.strictEqual(Object.values(o.standardObjects).reduce((n, v) => n + v, 0), o.expenditures);
});

test('programs: dataset year 2025 is fiscal year 2025-26, with names, core responsibilities, planned and actual', () => {
  const docs = build();
  const o = yearDoc(docs, '2025-26').organizations.find((x) => x.orgId === 1);
  assert.deepStrictEqual(o.coreResponsibilities, ['Health care systems', 'Internal Services']);
  assert.deepStrictEqual(o.programs, [
    { code: 'P01', name: 'Health Care Policy', cr: 0, planned: 700, actual: 706 },
    { code: 'ISC', name: 'Internal Services', cr: 1, planned: 250, actual: 300 },
  ]);
  const crown = yearDoc(docs, '2025-26').organizations.find((x) => x.orgId === 2);
  assert.deepStrictEqual(crown.programs, [{ code: 'C01', name: 'Payments to the corporation', cr: null, planned: null, actual: 300 }]);
  assert.strictEqual(crown.standardObjects, null);
  const plan = yearDoc(docs, '2026-27');
  assert.deepStrictEqual(plan.basis, { publicAccounts: false, programsActual: false, programsPlanned: true });
  assert.deepStrictEqual(plan.organizations, [{ orgId: 1, authorities: null, expenditures: null, standardObjects: null, coreResponsibilities: ['Health care systems'], programs: [{ code: 'P01', name: 'Health Care Policy', cr: 0, planned: 760, actual: null }] }]);
});

test('reconciliation against Public Accounts reports matches, differences and missing breakdowns', () => {
  const y = build().summary.years.find((x) => x.fy === '2025-26');
  assert.strictEqual(y.reconciliation.standardObjects.reconciled, 1);
  assert.deepStrictEqual(y.reconciliation.standardObjects.differing, [{ orgId: 4, breakdown: 90, publicAccounts: 100, difference: -10 }]);
  assert.deepStrictEqual(y.reconciliation.standardObjects.withoutBreakdown, [2]);
  assert.strictEqual(y.reconciliation.programsActual.reconciled, 2);
  assert.deepStrictEqual(y.reconciliation.programsActual.withoutBreakdown, [4]);
  assert.deepStrictEqual(y.totals, { authorities: 1600, expenditures: 1406, standardObjectsNet: 1096, programsActual: 1306, programsPlanned: 950 });
});

test('a format change is refused: unknown standard object, missing column, duplicate line', () => {
  const s1 = sources(); s1.standardObjects[0].sobj_en = 'Miscellaneous';
  assert.throws(() => build(s1), /unknown standard object "Miscellaneous"/);
  const s2 = sources(); s2.publicAccounts = s2.publicAccounts.map(({ authorities, ...r }) => r);
  assert.throws(() => build(s2), /expected columns missing \(authorities\)/);
  const s3 = sources(); s3.standardObjects.push(clone(s3.standardObjects[0]));
  assert.throws(() => build(s3), /duplicate Personnel/);
});

test('validation: revenue sign, actuals in a plan year, summary hashes, coverage, size and index limits', () => {
  const docs = build();
  const bad1 = clone(docs); yearDoc(bad1, '2025-26').organizations[0].standardObjects.external_revenues = 150;
  assert.ok(B.validateDocuments(bad1, SMALL).errors.some((e) => /revenue object is positive/.test(e)));
  const bad2 = clone(docs); yearDoc(bad2, '2026-27').organizations[0].programs[0].actual = 5;
  assert.ok(B.validateDocuments(bad2, SMALL).errors.some((e) => /actual spending in a plan-only year/.test(e)));
  assert.ok(B.validateDocuments(bad2, SMALL).errors.some((e) => /not listed in the summary with its content hash/.test(e)));
  assert.ok(B.validateDocuments(docs).errors.some((e) => /only 3 organizations with Public Accounts figures/.test(e)), 'real limits need 80 organizations');
  assert.ok(B.validateDocuments(docs, { ...SMALL, maxDocBytes: 500 }).errors.some((e) => /bytes, above 500/.test(e)));
  assert.ok(B.validateDocuments(docs, { ...SMALL, maxIndexEntries: 10 }).errors.some((e) => /index entries/.test(e)));
});

test('content hashes ignore timestamps; the plan hash covers every document', () => {
  const a = build();
  const b = B.buildDocuments({ ...sources(), retrievedAt: '2027-01-01T00:00:00.000Z' });
  const all = (d) => [{ id: B.SUMMARY_ID, data: d.summary }, ...d.years];
  assert.strictEqual(B.planHash(all(a)), B.planHash(all(b)));
  const s = sources(); s.programSpending.find((r) => r.year === '2024' && r.program_code === 'P01').expenditure = '701';
  assert.notStrictEqual(B.planHash(all(build(s))), B.planHash(all(a)));
  const old = sources(); old.programSpending.find((r) => r.year === '2019').expenditure = '1';
  assert.strictEqual(B.planHash(all(build(old))), B.planHash(all(a)), 'a year outside the window does not change the plan');
});

// ---- download ------------------------------------------------------------------------------------------------------
const FAST = { timeoutMs: 30, attempts: 3, retryDelayMs: 1 };
const res = (status, text) => ({ ok: status >= 200 && status < 300, status, text: async () => text });
test('downloads retry timeouts and server errors, never HTML pages or 404s, and stop after three attempts', async () => {
  let n = 0;
  const slowThenOk = async () => { n += 1; if (n === 1) return new Promise(() => {}); return res(200, 'a,b\n1,2\n'); };
  assert.strictEqual(await B.getText('u', slowThenOk, FAST), 'a,b\n1,2\n');
  assert.strictEqual(n, 2);
  n = 0;
  await assert.rejects(B.getText('u', async () => { n += 1; return res(503, ''); }, { ...FAST, label: 'eso' }), /eso: HTTP 503 \(attempt 3 of 3\)/);
  assert.strictEqual(n, 3);
  n = 0;
  await assert.rejects(B.getText('u', async () => { n += 1; return res(404, ''); }, FAST), /HTTP 404 \(attempt 1 of 3, not retried\)/);
  await assert.rejects(B.getText('u', async () => res(200, '<!DOCTYPE html><p>maintenance'), FAST), /HTML page/);
});

// ---- update script -------------------------------------------------------------------------------------------------
const PROFILES_KEY = `${B.COLLECTION}/${O.DOC_ID}`;
const PROFILES = { id: O.DOC_ID, organizations: [{ orgId: 1 }, { orgId: 2 }, { orgId: 4 }, { orgId: 7 }], data_refresh: { managed_by: 'civic-voice-app engine/canada-federal-organizations-update.cjs' } };
function fakeDb(initial = { [PROFILES_KEY]: PROFILES }) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, clone(v)]));
  const log = { writes: [], reads: 0 };
  const ref = (col, id) => ({ key: `${col}/${id}`, get: async () => { log.reads += 1; const v = store.get(`${col}/${id}`); return { exists: !!v, data: () => clone(v) }; } });
  return {
    store, log,
    collection: (col) => ({ doc: (id) => ref(col, id), where: () => { throw new Error('no queries expected'); } }),
    runTransaction: async (fn) => {
      const pending = [];
      await fn({ get: (r) => r.get(), create: (r, data) => pending.push(['create', r.key, data]), set: (r, data) => pending.push(['set', r.key, data]) });
      for (const [op, key, data] of pending) {
        if (op === 'create' && store.has(key)) throw new Error('ALREADY_EXISTS');
        store.set(key, clone(data));
        log.writes.push([op, key]);
      }
    },
  };
}
const run = (db, opts = {}) => U.runUpdate({
  reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async () => {},
  fetchSources: async () => sources(), docLimits: SMALL, ...opts,
});
const IDS = [B.SUMMARY_ID, ...['2026-27', '2025-26', '2024-25', '2023-24', '2022-23', '2021-22'].map(B.yearId)];

test('check mode reads the profiles, summary and year documents only, and writes nothing', async () => {
  const db = fakeDb();
  const r = await run(db);
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.deepStrictEqual(r.documents.map((d) => d.action), IDS.map(() => 'create'));
  assert.strictEqual(db.log.reads, 8);
  assert.deepStrictEqual(db.log.writes, []);
  assert.deepStrictEqual(r.profiles, { organizations: 4, withBudgetData: 3, budgetIdsNotInProfiles: [] });
  assert.match(r.plan_sha256, /^[0-9a-f]{64}$/);
});

test('the first import needs the approved plan hash; it then creates only the budget documents', async () => {
  const db = fakeDb();
  const r1 = await run(db, { write: true });
  assert.strictEqual(r1.status, 'BLOCKED');
  assert.match(r1.error, /first import needs --approved-sha256/);
  const r2 = await run(db, { write: true, approvedSha256: 'f'.repeat(64) });
  assert.strictEqual(r2.status, 'BLOCKED');
  assert.deepStrictEqual(db.log.writes, []);
  const r3 = await run(db, { write: true, approvedSha256: r1.plan_sha256 });
  assert.strictEqual(r3.status, 'CREATED');
  assert.strictEqual(r3.written, 7);
  assert.deepStrictEqual(db.log.writes.map(([op, key]) => [op, key.split('/')[1]]).sort(), IDS.map((id) => ['create', id]).sort());
  assert.ok(!db.log.writes.some(([, key]) => key === PROFILES_KEY), 'the organization profiles document is never written');
  const s = db.store.get(`${B.COLLECTION}/${B.SUMMARY_ID}`);
  assert.strictEqual(s.data_refresh.managed_by, U.MANAGED_BY);
  assert.strictEqual(s.data_refresh.content_sha256, B.contentHash(s));
  assert.deepStrictEqual(db.store.get(PROFILES_KEY), PROFILES);
});

test('later refreshes write only changed documents, after backups; unchanged runs write nothing', async () => {
  const db = fakeDb();
  const first = await run(db);
  await run(db, { write: true, approvedSha256: first.plan_sha256 });
  db.log.writes = [];
  const same = await run(db, { write: true });
  assert.strictEqual(same.status, 'UNCHANGED');
  assert.deepStrictEqual(db.log.writes, []);
  const backups = [];
  const changed = await run(db, { write: true, fetchSources: async () => { const s = sources(); s.programSpending.find((r) => r.year === '2025' && r.program_code === 'ISC').expenditure = '310'; return s; }, backupWriter: async (a) => { backups.push(a.docId); } });
  assert.strictEqual(changed.status, 'UPDATED');
  assert.deepStrictEqual(db.log.writes.map(([op, key]) => [op, key.split('/')[1]]).sort(), [['set', B.SUMMARY_ID], ['set', B.yearId('2025-26')]].sort());
  assert.deepStrictEqual(backups.sort(), [B.SUMMARY_ID, B.yearId('2025-26')].sort());
});

test('blocked: an unmanaged document at a target id, a year going backwards, lost coverage', async () => {
  const db = fakeDb({ [PROFILES_KEY]: PROFILES, [`${B.COLLECTION}/${B.yearId('2024-25')}`]: { jurisdiction: 'CA', name: 'hand-entered' } });
  const r = await run(db, { write: true });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.match(r.error, /ca-federal-budget-2024-25 exists but is not managed/);

  const stored = build().summary;
  assert.deepStrictEqual(U.safetyBlocks(stored, build().summary), []);
  const back = clone(stored); back.latestActualYear = '2026-27';
  assert.ok(U.safetyBlocks(back, build().summary).some((m) => /would go back/.test(m)));
  const lost = clone(stored); lost.years.find((y) => y.fy === '2025-26').withPublicAccounts = 40;
  assert.ok(U.safetyBlocks(lost, build().summary).some((m) => /withPublicAccounts would drop from 40 to 3/.test(m)));
  const gone = clone(stored); gone.years.push({ ...gone.years[0], fy: '2023-24x' });
  assert.ok(U.safetyBlocks(gone, build().summary).some((m) => /2023-24x would disappear/.test(m)));
  const old = clone(stored); old.years.push({ ...old.years[0], fy: '2020-21' });
  assert.deepStrictEqual(U.safetyBlocks(old, build().summary), [], 'a year leaving the five-year window is not a loss');
});

test('a source failure stops before Firestore; nothing is read or written', async () => {
  let touched = false;
  const r = await U.runUpdate({ reportDir: tmp(), now: NOW, env: {}, getDb: () => { touched = true; return fakeDb(); }, fetchSources: async () => { throw new Error('standardObjects: HTTP 503 (attempt 3 of 3)'); } });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /HTTP 503/);
  assert.strictEqual(touched, false);
  const r2 = await run(fakeDb(), { fetchSources: async () => sources({ drop: ['standardObjects'] }) });
  assert.strictEqual(r2.status, 'FAILED');
  assert.match(r2.error, /standard objects\): no rows/);
});

test('arguments are strict', () => {
  assert.deepStrictEqual(U.parseArgs([]), { write: false, reportDir: null, approvedSha256: null });
  assert.throws(() => U.parseArgs(['--approved-sha256=' + 'a'.repeat(64)]), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--source-dir=x']), /unsupported argument/);
  assert.throws(() => U.parseArgs(['--write', '--write']), /given twice/);
});

test('the workflow is disabled until its variable is set, defaults to check, and never performs the first import', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-federal-budget-update.yml'), 'utf8');
  assert.match(yml, /vars\.CA_BUDGET_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /default: check/);
  assert.match(yml, /node engine\/canada-federal-budget-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
  const runLines = yml.split('\n').filter((l) => /^\s*run: node /.test(l)).join('\n');
  assert.doesNotMatch(runLines, /approved/);
  assert.match(yml, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err && err.message ? err.message.split('\n').slice(0, 20).join('\n       ') : err}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
