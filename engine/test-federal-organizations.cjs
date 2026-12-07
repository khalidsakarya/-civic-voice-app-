/**
 * Tests for the Canadian federal organizations pipeline (engine/lib/canada-federal-organizations.cjs and
 * engine/canada-federal-organizations-update.cjs). Hermetic: the sources are small in-memory extracts shaped like the
 * published GC InfoBase files (Health Canada values are the real 2025-26 figures); Firestore is an in-memory fake.
 *
 * Usage: node engine/test-federal-organizations.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const O = require('./lib/canada-federal-organizations.cjs');
const U = require('./canada-federal-organizations-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-orgs-'));
const NOW = new Date('2026-12-07T11:10:00.000Z');
const DOC_LIMITS = { minOrganizations: 3, maxOrganizations: 400, minDepartments: 1, maxBytes: 900 * 1024 };
const BUILD = { minOpenGovOrgs: 1 };

const ORG_COLS = ['year', 'id', 'dept_code', 'ministry_id', 'legal_title_en', 'applied_title_en', 'description_en', 'enabling_instrument_en',
  'auditor_en', 'abbreviation_en', 'faa_schedule_institutional', 'incorporated_year', 'status', 'insitutional_form_id', 'minister_ids'];
const org = (o) => Object.fromEntries(ORG_COLS.map((c) => [c, o[c] === undefined ? '' : String(o[c])]));

function sources() {
  return {
    organizations: [
      org({ year: 2025, id: 127, dept_code: 'H', ministry_id: 9, legal_title_en: 'Department of Health', applied_title_en: 'Health Canada', status: 'a', insitutional_form_id: 'min_dept', minister_ids: '{29}', description_en: 'OLD DESCRIPTION' }),
      org({ year: 2026, id: 127, dept_code: 'H', ministry_id: 9, legal_title_en: 'Department of Health', applied_title_en: 'Health Canada',
        description_en: 'Health Canada upholds the public health care system, expands access to health services, helps to reduce health risks, and supports Canadians in making informed health decisions.',
        enabling_instrument_en: 'Department of Health Act, S.C. 1996, c. 8', abbreviation_en: 'HC', faa_schedule_institutional: 'I', incorporated_year: 1913,
        status: 'a', insitutional_form_id: 'min_dept', minister_ids: '{29,57}' }),
      org({ year: 2026, id: 156, dept_code: 'TBC', ministry_id: 18, legal_title_en: 'Treasury Board Secretariat', applied_title_en: 'Treasury Board of Canada Secretariat', status: 'a', insitutional_form_id: 'min_dept', minister_ids: '{13}' }),
      org({ year: 2026, id: 280, dept_code: 'PHAC', ministry_id: 9, legal_title_en: 'Public Health Agency of Canada', status: 'a', insitutional_form_id: 'dept_agency', minister_ids: '{29}' }),
      org({ year: 2026, id: 21, dept_code: 'BOC', ministry_id: 19, legal_title_en: 'Bank of Canada', status: 'a', insitutional_form_id: 'crown_corp', auditor_en: 'Ernst & Young LLP and PricewaterhouseCoopers LLP' }),
      org({ year: 2026, id: 999, legal_title_en: 'A Shared-Governance Corporation', status: 'a', insitutional_form_id: 'shared_gov_corp' }),
      org({ year: 2026, id: 998, legal_title_en: 'A Dissolved Department', status: 'd', insitutional_form_id: 'min_dept' }),
    ],
    referenceValues: [
      { type: 'minister', id: '29', name_en: 'Minister of Health' }, { type: 'minister', id: '13', name_en: 'President of the Treasury Board' },
      { type: 'minister', id: '57', name_en: 'Unspecified' },
      { type: 'ministry', id: '9', name_en: 'Health' }, { type: 'ministry', id: '18', name_en: 'Treasury Board' }, { type: 'ministry', id: '19', name_en: 'Finance' },
      { type: 'institutional_form', id: 'min_dept', name_en: 'Ministerial Departments' }, { type: 'institutional_form', id: 'dept_agency', name_en: 'Departmental Agencies' },
      { type: 'institutional_form', id: 'crown_corp', name_en: 'Crown Corporations' },
    ],
    publicAccounts: [
      { fy_ef: 'FY 2025-26', org_id: '127', authorities: '5931967837.00', expenditures: '5379112840.00' },
      { fy_ef: 'FY 2025-26', org_id: '127', authorities: '6076274753.00', expenditures: '5696488722.00' },
      { fy_ef: 'FY 2025-26', org_id: '127', authorities: '385017631.66', expenditures: '376358171.06' },
      { fy_ef: 'FY 2024-25', org_id: '127', authorities: '9559576172.84', expenditures: '8749465180.06' },
      { fy_ef: 'FY 2020-21', org_id: '127', authorities: '1', expenditures: '1' },
      { fy_ef: 'FY 2021-22', org_id: '127', authorities: '2', expenditures: '2' },
      { fy_ef: 'FY 2022-23', org_id: '127', authorities: '3', expenditures: '3' },
      { fy_ef: 'FY 2023-24', org_id: '127', authorities: '4', expenditures: '4' },
      { fy_ef: 'FY 2025-26', org_id: '156', authorities: '500', expenditures: '400' },
    ],
    transferPayments: [
      { fy_ef: 'FY 2025-26', org_id: '127', type: 'Grant', expenditures: '56355294.00' },
      { fy_ef: 'FY 2025-26', org_id: '127', type: 'Contribution', expenditures: '1235157151.08' },
      { fy_ef: 'FY 2025-26', org_id: '127', type: 'Other Transfer Payments', expenditures: '8689296909.04' },
      { fy_ef: 'FY 2024-25', org_id: '127', type: 'Grant', expenditures: '1' },
    ],
    plansResults: [
      { fy_ef: '2024-2025', organization_id: '127', planned_spending_1: '8678602524', actual_spending: '8749465180.69', planned_ftes_1: '8707', actual_ftes: '9743' },
      { fy_ef: '2025-2026', organization_id: '127', planned_spending_1: '10625357753.33', actual_spending: '0', planned_ftes_1: '9129', actual_ftes: '0' },
    ],
    lookupsText: JSON.stringify({ igoc: 'org_id,dept_website_en,eval_url_en\n127,www.canada.ca/en/health-canada.html,\n156,https://www.canada.ca/en/treasury-board-secretariat.html,https://www.canada.ca/en/treasury-board-secretariat/corporate/reports.html\n21,javascript:alert(1),\n' }),
    openGovOrgs: { result: [
      { name: 'hc-sc', state: 'active', title_translated: { en: 'Health Canada' } },
      { name: 'tbs-sct', state: 'active', title_translated: { en: 'Treasury Board of Canada Secretariat' } },
      { name: 'dup-a', state: 'active', title_translated: { en: 'Bank of Canada' } },
      { name: 'dup-b', state: 'active', title_translated: { en: 'Bank of Canada' } },
    ] },
  };
}
const build = (src = sources()) => O.buildDocument({ ...src, retrievedAt: '2026-12-07T11:10:00.000Z' }, BUILD);

test('fiscal years are normalised from every published format', () => {
  assert.strictEqual(O.fiscalYear('FY 2025-26'), '2025-26');
  assert.strictEqual(O.fiscalYear('2025-2026'), '2025-26');
  assert.strictEqual(O.fiscalYear('1999-00'), '1999-00');
  assert.strictEqual(O.fiscalYear('2025-27'), null);
  assert.strictEqual(O.fiscalYear('n/a'), null);
});

test('only active organizations of the latest year and of the included forms are kept, in display order', () => {
  const doc = build();
  assert.deepStrictEqual(doc.organizations.map((o) => o.orgId), [127, 156, 280, 21]);
  assert.strictEqual(doc.organizationsYear, 2026);
  assert.deepStrictEqual(doc.counts, { total: 4, byForm: { min_dept: 2, dept_agency: 1, crown_corp: 1 } });
  assert.deepStrictEqual(O.validateDocument(doc, DOC_LIMITS).errors, []);
});

test('Health Canada: official facts, Public Accounts totals, transfer payments and FTEs', () => {
  const hc = build().organizations[0];
  assert.strictEqual(hc.name, 'Health Canada');
  assert.strictEqual(hc.legalTitle, 'Department of Health');
  assert.strictEqual(hc.formLabel, 'Ministerial Departments');
  assert.strictEqual(hc.ministry, 'Health');
  assert.deepStrictEqual(hc.ministerTitles, ['Minister of Health']); // "Unspecified" is dropped
  assert.match(hc.description, /^Health Canada upholds/);
  assert.strictEqual(hc.website, 'https://www.canada.ca/en/health-canada.html');
  assert.strictEqual(hc.openGovOrg, 'hc-sc');
  assert.strictEqual(hc.publicAccounts.length, 5);
  assert.deepStrictEqual(hc.publicAccounts[0], { fy: '2025-26', authorities: 12393260221.66, expenditures: 11451959733.06 });
  assert.deepStrictEqual(hc.publicAccounts.map((p) => p.fy), ['2025-26', '2024-25', '2023-24', '2022-23', '2021-22']);
  assert.deepStrictEqual(hc.transferPayments, { fy: '2025-26', grants: 56355294, contributions: 1235157151.08, other: 8689296909.04 });
  assert.deepStrictEqual(hc.ftes, { actual: { fy: '2024-25', value: 9743 }, planned: { fy: '2025-26', value: 9129 } });
  assert.deepStrictEqual(hc.plannedSpending, { fy: '2025-26', value: 10625357753.33 });
});

test('unsafe or ambiguous links are dropped, not guessed', () => {
  const doc = build();
  const boc = doc.organizations.find((o) => o.orgId === 21);
  assert.strictEqual(boc.website, null); // javascript: URL refused
  assert.strictEqual(boc.openGovOrg, null); // two portal publishers share the title
  assert.strictEqual(boc.auditor, 'Ernst & Young LLP and PricewaterhouseCoopers LLP');
  assert.deepStrictEqual(boc.publicAccounts, []);
  const tbs = doc.organizations.find((o) => o.orgId === 156);
  assert.strictEqual(tbs.evaluationUrl, 'https://www.canada.ca/en/treasury-board-secretariat/corporate/reports.html');
  const phac = doc.organizations.find((o) => o.orgId === 280);
  assert.strictEqual(phac.name, 'Public Health Agency of Canada'); // no applied title: the legal title is used
  assert.deepStrictEqual(phac.ftes, { actual: null, planned: null });
});

test('a changed column layout is refused rather than misread', () => {
  const src = sources();
  src.publicAccounts = src.publicAccounts.map(({ expenditures, ...rest }) => ({ ...rest, spent: expenditures }));
  assert.throws(() => build(src), /expected columns missing \(expenditures\)/);
  assert.throws(() => O.lookupLinks('<html>'), /not JSON/);
});

test('validation catches bad values', () => {
  const doc = build();
  const bad = clone(doc);
  bad.organizations[1].orgId = 127;
  bad.organizations[0].website = 'http://example.com';
  bad.organizations[2].extra = 'x';
  const errs = O.validateDocument(bad, DOC_LIMITS).errors.join(' | ');
  assert.match(errs, /duplicate orgId 127/);
  assert.match(errs, /website is not an https \.ca address/);
  assert.match(errs, /unexpected field set/);
  assert.match(O.validateDocument(doc).errors.join(' | '), /4 organizations is outside 100-400/); // production limits
});

test('the content hash ignores retrieval timestamps and provenance only', () => {
  const a = build();
  const b = { ...clone(a), data_source_retrieved_at: '2027-01-01T00:00:00.000Z', last_updated: 'x', data_refresh: { managed_by: 'y' } };
  assert.strictEqual(O.contentHash(a), O.contentHash(b));
  b.organizations[0].ftes.actual.value += 1;
  assert.notStrictEqual(O.contentHash(a), O.contentHash(b));
  const d = O.diffDocuments(a, b);
  assert.deepStrictEqual(d.changed, [{ orgId: 127, name: 'Health Canada', fields: ['ftes'] }]);
});

// ---- update script ----------------------------------------------------------------------------------------------------
function fakeDb(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, clone(v)]));
  const log = { writes: [], reads: 0 };
  const ref = (col, id) => ({ key: `${col}/${id}`, get: async () => { log.reads += 1; const v = store.get(`${col}/${id}`); return { exists: !!v, data: () => clone(v) }; } });
  return {
    store, log,
    collection: (col) => ({ doc: (id) => ref(col, id), where: () => { throw new Error('no queries expected'); } }),
    runTransaction: async (fn) => fn({
      get: (r) => r.get(),
      create: (r, data) => { if (store.has(r.key)) throw new Error('ALREADY_EXISTS'); store.set(r.key, clone(data)); log.writes.push(['create', r.key]); },
      set: (r, data, opts) => { store.set(r.key, clone(data)); log.writes.push(['set', r.key, !!opts]); },
    }),
  };
}
const KEY = `${O.COLLECTION}/${O.DOC_ID}`;
const run = (db, opts = {}) => U.runUpdate({
  reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async () => {},
  fetchSources: async () => sources(), docLimits: DOC_LIMITS, buildOptions: BUILD, ...opts,
});

test('check mode reads one document and writes nothing; the first creation needs the approved hash', async () => {
  const db = fakeDb();
  const r = await run(db);
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.strictEqual(r.decision, 'create');
  assert.strictEqual(db.log.reads, 1);
  assert.deepStrictEqual(db.log.writes, []);
  const blocked = await run(db, { write: true });
  assert.strictEqual(blocked.status, 'BLOCKED');
  assert.match(blocked.error, /first creation needs --approved-sha256/);
  const wrong = await run(db, { write: true, approvedSha256: 'a'.repeat(64) });
  assert.strictEqual(wrong.status, 'BLOCKED');
  assert.deepStrictEqual(db.log.writes, []);
  const ok = await run(db, { write: true, approvedSha256: r.content_sha256 });
  assert.strictEqual(ok.status, 'CREATED');
  assert.deepStrictEqual(db.log.writes, [['create', KEY]]);
  const stored = db.store.get(KEY);
  assert.strictEqual(stored.data_refresh.managed_by, U.MANAGED_BY);
  assert.strictEqual(O.contentHash(stored), r.content_sha256);
});

test('unchanged data is not rewritten; changed data replaces the managed document after a backup', async () => {
  const db = fakeDb({ [KEY]: U.withProvenance(build(), { startedAt: '2026-12-06T00:00:00.000Z', env: {} }) });
  const same = await run(db, { write: true });
  assert.strictEqual(same.status, 'UNCHANGED');
  assert.deepStrictEqual(db.log.writes, []);
  const backups = [];
  const changed = await run(db, {
    write: true,
    backupWriter: async (a) => backups.push(a.docId),
    fetchSources: async () => { const s = sources(); s.plansResults[0].actual_ftes = '9800'; return s; },
  });
  assert.strictEqual(changed.status, 'UPDATED');
  assert.deepStrictEqual(backups, [O.DOC_ID]);
  assert.deepStrictEqual(db.log.writes, [['set', KEY, false]]); // full replacement of the managed document
  assert.strictEqual(db.store.get(KEY).organizations[0].ftes.actual.value, 9800);
  assert.deepStrictEqual(changed.diff.changed.map((c) => c.name), ['Health Canada']);
});

test('a source failure writes nothing and does not touch Firestore', async () => {
  const db = fakeDb();
  const r = await run(db, { write: true, fetchSources: async () => { throw new Error('organizations: HTTP 503'); } });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /HTTP 503/);
  assert.strictEqual(db.log.reads, 0);
});

test('a document this script does not manage is never overwritten', async () => {
  const db = fakeDb({ [KEY]: { id: O.DOC_ID, name: 'something else' } });
  const r = await run(db, { write: true, approvedSha256: O.contentHash(build()) });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.match(r.error, /not managed by this script/);
  assert.deepStrictEqual(db.log.writes, []);
});

test('mass removals and a Public Accounts year going backwards are blocked', async () => {
  const stored = U.withProvenance(build(), { startedAt: '2026-12-06T00:00:00.000Z', env: {} });
  stored.latestPublicAccountsYear = '2026-27';
  for (let i = 0; i < 12; i += 1) stored.organizations.push({ ...clone(stored.organizations[3]), orgId: 5000 + i, name: `Old ${i}` });
  const db = fakeDb({ [KEY]: stored });
  const r = await run(db, { write: true });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.match(r.error, /12 organizations would be removed/);
  assert.match(r.error, /go back from 2026-27 to 2025-26/);
  assert.match(r.error, /the source lists 4 organizations but 16 are stored/);
  assert.deepStrictEqual(db.log.writes, []);
});

test('arguments are strict', () => {
  assert.deepStrictEqual(U.parseArgs([]), { write: false, reportDir: null, approvedSha256: null });
  assert.throws(() => U.parseArgs(['--approved-sha256=' + 'a'.repeat(64)]), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--apply']), /unsupported argument/);
  assert.throws(() => U.parseArgs(['--write', '--write']), /given twice/);
});

test('the workflow is disabled until its variable is set, defaults to check, and runs the script', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-federal-organizations-update.yml'), 'utf8');
  assert.match(yml, /vars\.CA_ORGANIZATIONS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /default: check/);
  assert.match(yml, /node engine\/canada-federal-organizations-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
  const runLines = yml.split('\n').filter((l) => /^\s*run: node /.test(l)).join('\n');
  assert.doesNotMatch(runLines, /approved/); // the first creation is never done by the workflow
  assert.match(yml, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err && err.stack ? err.stack.split('\n').slice(0, 3).join('\n       ') : err}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
