/**
 * Tests for the Canadian federal contracts pipeline (engine/lib/canada-federal-contracts-dataset.cjs and
 * engine/canada-federal-contracts-update.cjs). Hermetic: the source rows are small in-memory extracts shaped like the
 * published "Proactive Publication - Contracts" rows (the two-department shipbuilding case uses the real 2025-26 values);
 * Firestore is an in-memory fake.
 *
 * Usage: node engine/test-federal-contracts-update.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const D = require('./lib/canada-federal-contracts-dataset.cjs');
const C = require('./lib/canada-federal-contracts.cjs');
const U = require('./canada-federal-contracts-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-contracts-'));
const NOW = new Date('2026-12-08T12:20:00.000Z');
const FY = '2025-2026';
const BUILD = { selectionSize: 3, partSize: 2 };

let nextId = 1;
const row = (o) => ({
  _id: nextId++, reference_number: o.ref, procurement_id: o.pid, vendor_name: o.vendor, contract_date: o.cd || '2025-05-01',
  description_en: o.desc || 'Management consulting', contract_period_start: o.start || o.cd || '2025-05-01', delivery_date: o.dd || '2026-03-31',
  contract_value: String(o.cv), original_value: String(o.ov ?? o.cv), amendment_value: o.av == null ? '' : String(o.av),
  commodity_type: o.ct || 'S', country_of_vendor: 'CA', solicitation_procedure: o.sp || 'TC', limited_tendering_reason: o.ltr || '00',
  standing_offer_number: o.son || null, instrument_type: o.it || 'C', number_of_bids: o.bids == null ? '' : String(o.bids),
  reporting_period: `${FY}-${o.q}`, owner_org: o.org || 'pspc-spac', owner_org_title: o.title || 'Public Services and Procurement Canada | Services publics et Approvisionnement Canada',
});

function rows() {
  nextId = 1;
  return [
    // One contract: awarded in Q1, amended in Q3, re-disclosed as a contract in Q4.
    row({ ref: 'C-2025-2026-Q1-00001', pid: 'W1', vendor: 'Acme Inc', cv: 1000000, q: 'Q1', bids: 3 }),
    row({ ref: 'C-2025-2026-Q3-00001', pid: 'W1', vendor: 'Acme Inc', it: 'A', cv: 1250000, ov: 1000000, av: 250000, q: 'Q3' }),
    row({ ref: 'C-2025-2026-Q4-00001', pid: 'W1', vendor: 'Acme Inc', cv: 1250000, ov: 1000000, q: 'Q4', bids: 3 }),
    // The same contract under a vendor-name variant (Deloitte Inc, then Deloitte LLP): one contract.
    row({ ref: 'C-2025-2026-Q1-00002', pid: 'W2', vendor: 'Deloitte Inc', org: 'hc-sc', title: 'Health Canada | Santé Canada', cv: 500000, cd: '2025-05-02', dd: '2026-01-01', q: 'Q1', sp: 'TN', ltr: '71' }),
    row({ ref: 'C-2025-2026-Q2-00002', pid: 'W2', vendor: 'Deloitte LLP', org: 'hc-sc', title: 'Health Canada | Santé Canada', it: 'A', cv: 600000, ov: 500000, av: 100000, cd: '2025-05-02', dd: '2026-01-01', q: 'Q2', sp: 'TN', ltr: '71' }),
    // One procurement number disclosed by two departments with different values: two contracts, flagged, never merged.
    row({ ref: 'C-2025-2026-Q1-01718', pid: '4500043789', vendor: 'VANCOUVER SHIPYARDS CO LTD', org: 'dfo-mpo', title: 'Fisheries and Oceans Canada | Pêches et Océans Canada', it: 'A', cv: '607072118.14', ov: '162787317.15', av: '237019152.83', cd: '2022-03-10', dd: '2026-03-31', ct: 'C', q: 'Q1' }),
    row({ ref: 'C-2025-2026-Q3-06343', pid: '4500043789', vendor: 'VANCOUVER SHIPYARDS CO LTD', org: 'dnd-mdn', title: 'National Defence | Défense nationale', it: 'A', cv: '628908542.35', ov: '13727425.15', av: '27576412.21', cd: '2022-03-10', dd: '2026-03-31', ct: 'C', q: 'Q3' }),
    // A standing offer agreement (no committed value).
    row({ ref: 'C-2025-2026-Q2-00003', pid: 'SO1', vendor: 'Supply Ltd', org: 'hc-sc', title: 'Health Canada | Santé Canada', it: 'SOSA', cv: 0, q: 'Q2', sp: 'OB' }),
    // Two contract rows in the same quarter for one procurement number: both counted as disclosed.
    row({ ref: 'C-2025-2026-Q2-00004', pid: 'W5', vendor: 'Twin Co', org: 'hc-sc', title: 'Health Canada | Santé Canada', cv: 20000, q: 'Q2', sp: 'OB', ct: 'G' }),
    row({ ref: 'C-2025-2026-Q2-00005', pid: 'W5', vendor: 'Twin Co', org: 'hc-sc', title: 'Health Canada | Santé Canada', cv: 20000, q: 'Q2', sp: 'OB', ct: 'G' }),
    // Rejected: no procurement id; a repeated department + reference number.
    row({ ref: 'C-2025-2026-Q2-00006', pid: '  ', vendor: 'Nobody', cv: 50000, q: 'Q2' }),
    row({ ref: 'C-2025-2026-Q1-00001', pid: 'W9', vendor: 'Copy', cv: 70000, q: 'Q1' }),
  ];
}
const year = (list = rows(), fy = FY) => ({ fy, periods: ['Q1', 'Q2', 'Q3', 'Q4'].map((q) => ({ period: `${fy}-${q}`, rows: list.filter((r) => r.reporting_period === `${fy}-${q}`) })) });

// ---- library --------------------------------------------------------------------------------------------------------
test('coverage: the last three fiscal years with ended quarters, ended quarters only', () => {
  assert.deepStrictEqual(D.coverage(NOW).map((y) => [y.fy, y.periods.length]), [['2026-2027', 2], ['2025-2026', 4], ['2024-2025', 4]]);
  assert.deepStrictEqual(D.coverage(new Date('2026-04-15T00:00:00Z')).map((y) => y.fy), ['2025-2026', '2024-2025', '2023-2024']);
  assert.strictEqual(D.quarterEnd('2025-2026-Q4'), '2026-03-31');
  assert.strictEqual(D.quarterEnd('2025-2026-Q3'), '2025-12-31');
});

test('rows become contracts: amendments kept with their contract, vendor variants merged, departments never merged', () => {
  const { entry, parts } = D.buildYear(year(), BUILD);
  assert.deepStrictEqual(entry.rows.rejected, { missing_identifier: 1, duplicate_reference: 1, invalid_period: 0 });
  assert.strictEqual(entry.rows.total, 10);
  assert.deepStrictEqual([entry.rows.contracts, entry.rows.amendments, entry.rows.standingOffers], [5, 4, 1]);
  assert.strictEqual(entry.distinctContracts, 6); // Acme, Deloitte, DFO, DND, standing offer, Twin
  assert.deepStrictEqual(entry.contracts, { count: 4, value: 1540000, reReported: 1 });
  assert.deepStrictEqual(entry.amendments, { count: 4, netValue: 264945565.04, increases: 264945565.04, decreases: 0, withoutValue: 0 });
  assert.strictEqual(entry.standingOffers.count, 1);
  assert.strictEqual(entry.disclosedValue, 266485565.04);
  assert.strictEqual(entry.crossDepartmentContracts, 2);
  const sel = parts.flat();
  assert.deepStrictEqual(sel.map((c) => [c.rank, c.org, c.totalValue]), [[1, 'dnd-mdn', 628908542.35], [2, 'dfo-mpo', 607072118.14], [3, 'pspc-spac', 1250000]]);
  assert.deepStrictEqual(sel[0].alsoDisclosedBy, ['dfo-mpo']);
  assert.deepStrictEqual(sel[1].alsoDisclosedBy, ['dnd-mdn']);
  const acme = sel[2];
  assert.strictEqual(acme.originalValue, 1000000);
  assert.deepStrictEqual(acme.amendments, [{ period: '2025-2026-Q3', reference: 'C-2025-2026-Q3-00001', value: 250000, totalValue: 1250000 }]);
  assert.strictEqual(acme.disclosures, 3);
  assert.strictEqual(acme.firstDisclosedAs, 'C');
  assert.strictEqual(acme.reference, 'C-2025-2026-Q4-00001');
  assert.strictEqual(acme.bids, 3);
  assert.deepStrictEqual(parts.map((p) => p.length), [2, 1]);
  assert.deepStrictEqual(entry.selection.parts.map((p) => p.id), ['ca-fed-contracts-2025-2026-1', 'ca-fed-contracts-2025-2026-2']);
});

test('analysis: departments, quarters, methods and suppliers come from every row, values as disclosed', () => {
  const { entry } = D.buildYear(year(), BUILD);
  const hc = entry.byDepartment.find((d) => d.org === 'hc-sc');
  assert.deepStrictEqual(hc, { org: 'hc-sc', contracts: 3, contractValue: 540000, amendments: 1, amendmentValue: 100000, standingOffers: 1 });
  assert.deepStrictEqual(entry.byMethod, [{ code: 'TC', count: 1, value: 1000000 }, { code: 'TN', count: 1, value: 500000 }, { code: 'OB', count: 2, value: 40000 }]);
  assert.deepStrictEqual(entry.byQuarter.map((q) => q.period), ['2025-2026-Q1', '2025-2026-Q2', '2025-2026-Q3', '2025-2026-Q4']);
  assert.strictEqual(entry.suppliers.top[0].name, 'VANCOUVER SHIPYARDS CO LTD');
  assert.strictEqual(entry.suppliers.top[0].value, 264595565.04);
  assert.ok(entry.suppliers.top10Share > 0.99 && entry.suppliers.top10Share <= 1);
  const deloitte = entry.suppliers.top.filter((s) => /deloitte/i.test(s.name));
  assert.strictEqual(deloitte.length, 2); // suppliers are grouped by exact normalised name only; variants are not merged here
});

test('the largest contracts match the existing verified selection rules', () => {
  const list = rows().filter((r) => r.procurement_id.trim() && !(r.procurement_id === 'W9'));
  const old = C.selectLargestContracts(list, { size: 3 }).selected.map((r) => [r.procurement_id, r.owner_org, r._value]);
  const mine = D.buildYear(year(list), BUILD).parts.flat().map((c) => [c.procurementId, c.org, c.totalValue]);
  assert.deepStrictEqual(mine, old);
});

test('documents: identity, hashes exclude timestamps, years outside the window are kept as stored', () => {
  const a = D.buildDocuments({ years: [year()], retrievedAt: '2026-12-08T00:00:00Z', options: BUILD });
  const b = D.buildDocuments({ years: [year()], retrievedAt: '2026-12-09T00:00:00Z', options: BUILD });
  assert.strictEqual(D.planHash([{ id: D.SUMMARY_ID, data: a.summary }, ...a.parts]), D.planHash([{ id: D.SUMMARY_ID, data: b.summary }, ...b.parts]));
  assert.deepStrictEqual(D.validateDocuments(a).errors, []);
  assert.strictEqual(a.summary.jurisdiction, 'CA-FED-CONTRACTS');
  assert.notStrictEqual(a.summary.jurisdiction, 'CA');
  assert.strictEqual(a.summary.departments['hc-sc'], 'Health Canada');
  assert.strictEqual(a.summary.fiscalYears[0].selection.parts[0].sha256, D.contentHash(a.parts[0].data));
  const old = clone(a.summary);
  old.fiscalYears[0].fy = '2023-2024';
  old.fiscalYears[0].quarters = old.fiscalYears[0].quarters.map((q) => ({ ...q, period: q.period.replace('2025-2026', '2023-2024') }));
  old.fiscalYears[0].selection.parts = [{ id: 'ca-fed-contracts-2023-2024-1', size: 2, sha256: 'x' }];
  const c = D.buildDocuments({ years: [year()], retrievedAt: '2026-12-08T00:00:00Z', storedSummary: old, options: BUILD });
  assert.deepStrictEqual(c.summary.fiscalYears.map((e) => e.fy), ['2025-2026', '2023-2024']);
  assert.deepStrictEqual(c.summary.keptFromEarlierRuns, ['2023-2024']);
  assert.ok(!c.parts.some((p) => p.id.includes('2023-2024')));
  assert.deepStrictEqual(D.validateDocuments(c).errors, []);
});

test('only official fields are read: no buyer names or vendor postal codes; labels are the schema codes', () => {
  assert.ok(!D.FETCH_FIELDS.includes('buyer_name'));
  assert.ok(!D.FETCH_FIELDS.includes('vendor_postal_code'));
  assert.deepStrictEqual(Object.keys(D.LABELS.method).sort(), ['AC', 'OB', 'ST', 'TC', 'TN']);
  assert.deepStrictEqual(Object.keys(D.LABELS.instrument).sort(), ['A', 'C', 'SOSA']);
  assert.deepStrictEqual(D.COMPETITIVE, ['OB', 'ST', 'TC']);
});

test('fetch pages through the 1,000-row cap and fails on an incomplete or unsuccessful answer', async () => {
  const all = Array.from({ length: 2300 }, (_, i) => ({ _id: i }));
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    const u = new URL(url);
    const off = Number(u.searchParams.get('offset'));
    return { ok: true, json: async () => ({ success: true, result: { total: 2300, records: all.slice(off, off + 1000) } }) };
  };
  const got = await D.fetchPeriodRows('2025-2026-Q1', { fetchImpl });
  assert.strictEqual(got.length, 2300);
  assert.strictEqual(urls.length, 3);
  assert.ok(!urls[0].includes('buyer_name'));
  const short = async () => ({ ok: true, json: async () => ({ success: true, result: { total: 5, records: [] } }) });
  await assert.rejects(D.fetchPeriodRows('2025-2026-Q1', { fetchImpl: short }), /received 0 of 5/);
  const bad = async () => ({ ok: true, json: async () => ({ success: false }) });
  await assert.rejects(D.fetchPeriodRows('2025-2026-Q1', { fetchImpl: bad }), /did not answer successfully/);
});

// ---- fetch timeout and retries (stubbed fetch, millisecond timings) -------------------------------------------------
const FAST = { timeoutMs: 40, retryDelayMs: 1 };
/** A request that never answers; it rejects only when its signal is aborted (as the real fetch does). */
const stalled = (opts) => new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason)));
/** Serves the period named in the request's filters from `list` (other periods are empty), 1,000 rows per page. */
const serve = (list) => (url) => {
  const u = new URL(url);
  const period = JSON.parse(u.searchParams.get('filters')).reporting_period;
  const off = Number(u.searchParams.get('offset'));
  const mine = list.filter((r) => r.reporting_period === period);
  return { ok: true, json: async () => ({ success: true, result: { total: mine.length, records: mine.slice(off, off + 1000) } }) };
};

test('fetch policy: 90 s per attempt, 3 attempts, backoff from 2 s', () => {
  assert.deepStrictEqual(D.FETCH_POLICY, { timeoutMs: 90000, attempts: 3, retryDelayMs: 2000 });
});

test('fetch: a stalled request times out, is retried, and the retry succeeds', async () => {
  const calls = [];
  const logs = [];
  const ok = serve(Array.from({ length: 1500 }, (_, i) => ({ _id: i, reporting_period: '2025-2026-Q1' })));
  const fetchImpl = async (url, opts) => {
    calls.push(url);
    assert.ok(opts.signal instanceof AbortSignal, 'every request carries an abort signal');
    return calls.length === 2 ? stalled(opts) : ok(url); // the second page stalls once
  };
  const got = await D.fetchPeriodRows('2025-2026-Q1', { fetchImpl, policy: FAST, log: (m) => logs.push(m) });
  assert.strictEqual(got.length, 1500);
  assert.deepStrictEqual(calls.map((u) => new URL(u).searchParams.get('offset')), ['0', '1000', '1000']);
  assert.ok(logs.some((m) => /2025-2026-Q1 rows from 1000: no complete answer within 0\.04 s; retrying .*attempt 2 of 3/.test(m)), logs.join('\n'));
  // A fetch that ignores the signal, and a body that never finishes, are cut off by the same timeout.
  let n = 0;
  const deaf = async (url) => { n += 1; return n === 1 ? new Promise(() => {}) : ok(url); };
  assert.strictEqual((await D.fetchPeriodRows('2025-2026-Q1', { fetchImpl: deaf, policy: FAST })).length, 1500);
  let m = 0;
  const slowBody = async (url) => { m += 1; return m === 1 ? { ok: true, json: () => new Promise(() => {}) } : ok(url); };
  assert.strictEqual((await D.fetchPeriodRows('2025-2026-Q1', { fetchImpl: slowBody, policy: FAST })).length, 1500);
});

test('fetch: network errors, 429 and 5xx are retried; other statuses and non-JSON bodies fail at once', async () => {
  const sequence = (answers) => { const calls = []; return { calls, fetchImpl: async (url) => { const a = answers[calls.length]; calls.push(url); if (a instanceof Error) throw a; return typeof a === 'number' ? { ok: false, status: a, json: async () => ({}) } : a(url); } }; };
  const ok = serve([{ _id: 1, reporting_period: '2025-2026-Q1' }]);
  const netErr = Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } });
  const s1 = sequence([netErr, 503, ok]);
  assert.strictEqual((await D.fetchPeriodRows('2025-2026-Q1', { fetchImpl: s1.fetchImpl, policy: FAST })).length, 1);
  assert.strictEqual(s1.calls.length, 3);
  const s2 = sequence([429, ok]);
  assert.strictEqual((await D.fetchPeriodRows('2025-2026-Q1', { fetchImpl: s2.fetchImpl, policy: FAST })).length, 1);
  const s3 = sequence([404, ok]);
  await assert.rejects(D.fetchPeriodRows('2025-2026-Q1', { fetchImpl: s3.fetchImpl, policy: FAST }), /HTTP 404 \(attempt 1 of 3, not retried\)/);
  assert.strictEqual(s3.calls.length, 1);
  const s4 = sequence([() => ({ ok: true, json: async () => JSON.parse('<html>') }), ok]);
  await assert.rejects(D.fetchPeriodRows('2025-2026-Q1', { fetchImpl: s4.fetchImpl, policy: FAST }), /invalid JSON.*not retried/);
  assert.strictEqual(s4.calls.length, 1);
  const s5 = sequence([netErr, 502, 500, ok]);
  await assert.rejects(D.fetchPeriodRows('2025-2026-Q1', { fetchImpl: s5.fetchImpl, policy: FAST }), /HTTP 500 \(attempt 3 of 3\)/);
  assert.strictEqual(s5.calls.length, 3, 'never more than 3 attempts');
});

// ---- update script ----------------------------------------------------------------------------------------------------
function fakeDb(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, clone(v)]));
  const log = { writes: [], reads: 0 };
  const ref = (col, id) => ({ key: `${col}/${id}`, get: async () => { log.reads += 1; const v = store.get(`${col}/${id}`); return { exists: !!v, data: () => clone(v) }; } });
  return {
    store, log,
    collection: (col) => ({ doc: (id) => ref(col, id), where: () => { throw new Error('no queries expected'); } }),
    runTransaction: async (fn) => {
      const pending = [];
      await fn({
        get: (r) => r.get(),
        create: (r, data) => pending.push(['create', r.key, data]),
        set: (r, data, opts) => pending.push(['set', r.key, data, opts]),
      });
      for (const [op, key, data] of pending) {
        if (op === 'create' && store.has(key)) throw new Error('ALREADY_EXISTS');
        store.set(key, clone(data));
        log.writes.push([op, key]);
      }
    },
  };
}
const SUMMARY_KEY = `${D.COLLECTION}/${D.SUMMARY_ID}`;
const run = (db, opts = {}) => U.runUpdate({
  reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async () => {},
  fetchSources: async () => [year()], buildOptions: BUILD, ...opts,
});

test('check mode reads only its own documents and writes nothing; the first import needs the approved plan hash', async () => {
  const db = fakeDb();
  const r = await run(db);
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.deepStrictEqual(r.documents.map((d) => [d.id, d.action]), [[D.SUMMARY_ID, 'create'], ['ca-fed-contracts-2025-2026-1', 'create'], ['ca-fed-contracts-2025-2026-2', 'create']]);
  assert.strictEqual(db.log.reads, 3);
  assert.deepStrictEqual(db.log.writes, []);
  const blocked = await run(db, { write: true });
  assert.strictEqual(blocked.status, 'BLOCKED');
  assert.match(blocked.error, /first import needs --approved-sha256/);
  const wrong = await run(db, { write: true, approvedSha256: 'a'.repeat(64) });
  assert.strictEqual(wrong.status, 'BLOCKED');
  assert.deepStrictEqual(db.log.writes, []);
  const ok = await run(db, { write: true, approvedSha256: r.plan_sha256 });
  assert.strictEqual(ok.status, 'CREATED');
  assert.strictEqual(ok.written, 3);
  assert.deepStrictEqual(db.log.writes.map((w) => w[0]), ['create', 'create', 'create']);
  const stored = db.store.get(SUMMARY_KEY);
  assert.strictEqual(stored.data_refresh.managed_by, U.MANAGED_BY);
  const part1 = db.store.get(`${D.COLLECTION}/ca-fed-contracts-2025-2026-1`);
  assert.strictEqual(part1.data_refresh.content_sha256, stored.fiscalYears[0].selection.parts[0].sha256);
});

test('unchanged data is not rewritten; a new amendment rewrites only the documents that changed, after backups', async () => {
  const db = fakeDb();
  const first = await run(db);
  await run(db, { write: true, approvedSha256: first.plan_sha256 });
  db.log.writes.length = 0;
  const same = await run(db, { write: true });
  assert.strictEqual(same.status, 'UNCHANGED');
  assert.deepStrictEqual(db.log.writes, []);
  const backups = [];
  const changed = await run(db, {
    write: true,
    backupWriter: async (a) => backups.push(a.docId),
    fetchSources: async () => { const list = rows(); list.push(row({ ref: 'C-2025-2026-Q4-00099', pid: 'W1', vendor: 'Acme Inc', it: 'A', cv: 1300000, ov: 1000000, av: 50000, q: 'Q4' })); return [year(list)]; },
  });
  assert.strictEqual(changed.status, 'UPDATED');
  assert.deepStrictEqual(db.log.writes.map((w) => w[1]).sort(), [`${D.COLLECTION}/ca-fed-contracts-2025-2026-2`, SUMMARY_KEY].sort());
  assert.deepStrictEqual(backups.sort(), ['ca-fed-contracts-2025-2026-2', D.SUMMARY_ID]);
  const acme = db.store.get(`${D.COLLECTION}/ca-fed-contracts-2025-2026-2`).contracts[0];
  assert.strictEqual(acme.totalValue, 1300000);
  assert.strictEqual(acme.amendments.length, 2);
});

test('a source failure writes nothing and does not touch Firestore', async () => {
  const db = fakeDb();
  const r = await run(db, { write: true, fetchSources: async () => { throw new Error('2025-2026-Q3: received 900 of 23431 rows'); } });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /received 900 of 23431/);
  assert.strictEqual(db.log.reads, 0);
});

test('update: a timeout is retried and the run gives the same plan as an uninterrupted download', async () => {
  const list = rows();
  const viaFetch = (fetchImpl) => (args) => D.fetchSources({ ...args, fetchImpl, policy: FAST });
  const clean = await run(fakeDb(), { fetchSources: viaFetch(async (url) => serve(list)(url)) });
  assert.strictEqual(clean.status, 'DRY_RUN');
  let calls = 0;
  const flaky = async (url, opts) => { calls += 1; return calls === 4 ? stalled(opts) : serve(list)(url); };
  const r = await run(fakeDb(), { fetchSources: viaFetch(flaky) });
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.strictEqual(calls, 11, '10 quarters, one of them requested twice');
  assert.match(r.plan_sha256, /^[0-9a-f]{64}$/);
  assert.strictEqual(r.plan_sha256, clean.plan_sha256);
  assert.strictEqual(r.fiscal_years.find((y) => y.fy === FY).quarters.reduce((n, q) => n + q.rows, 0), list.length);
});

test('update: when every retry fails the run ends FAILED before any Firestore access', async () => {
  const db = fakeDb();
  let calls = 0;
  let dbOpened = false;
  const fetchImpl = async (url, opts) => { calls += 1; return calls === 1 ? serve(rows())(url) : stalled(opts); };
  const r = await run(db, {
    write: true,
    getDb: () => { dbOpened = true; return db; },
    fetchSources: (args) => D.fetchSources({ ...args, fetchImpl, policy: FAST }),
  });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /^2026-2027-Q2 rows from 0: no complete answer within 0\.04 s \(attempt 3 of 3\)$/);
  assert.strictEqual(calls, 4, 'one good quarter, then 3 attempts at the next one');
  assert.strictEqual(dbOpened, false);
  assert.strictEqual(db.log.reads, 0);
  assert.deepStrictEqual(db.log.writes, []);
  assert.strictEqual(r.plan_sha256, null);
  assert.strictEqual(r.written, 0);
});

test('a document this script does not manage is never overwritten', async () => {
  const db = fakeDb({ [`${D.COLLECTION}/ca-fed-contracts-2025-2026-1`]: { jurisdiction: 'CA', contractor_name: 'someone else' } });
  const plan = (await run(fakeDb())).plan_sha256;
  const r = await run(db, { write: true, approvedSha256: plan });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.match(r.error, /ca-fed-contracts-2025-2026-1 exists but is not managed by this script/);
  assert.deepStrictEqual(db.log.writes, []);
});

test('a lost quarter, a drop in rows or a shrinking selection is blocked', async () => {
  const db = fakeDb();
  const first = await run(db);
  await run(db, { write: true, approvedSha256: first.plan_sha256 });
  db.log.writes.length = 0;
  const r = await run(db, {
    write: true,
    fetchSources: async () => { const y = year(rows().filter((x) => x.reporting_period !== `${FY}-Q2`)); y.periods = y.periods.filter((p) => p.period !== `${FY}-Q2`); y.periods[0].rows = y.periods[0].rows.slice(0, 1); return [y]; },
  });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.match(r.error, /2025-2026-Q2 would disappear/);
  assert.match(r.error, /2025-2026-Q1 would drop from 4 to 1 rows/);
  assert.deepStrictEqual(db.log.writes, []);
});

test('arguments are strict; saved source files are for checks only', () => {
  assert.deepStrictEqual(U.parseArgs([]), { write: false, reportDir: null, approvedSha256: null, sourceDir: null });
  assert.throws(() => U.parseArgs(['--approved-sha256=' + 'a'.repeat(64)]), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--write', '--source-dir=x']), /checks only/);
  assert.throws(() => U.parseArgs(['--apply']), /unsupported argument/);
  assert.throws(() => U.parseArgs(['--write', '--write']), /given twice/);
});

test('the workflow is disabled until its variable is set, defaults to check, and never performs the first import', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-federal-contracts-update.yml'), 'utf8');
  assert.match(yml, /vars\.CA_CONTRACTS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /default: check/);
  assert.match(yml, /node engine\/canada-federal-contracts-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
  const runLines = yml.split('\n').filter((l) => /^\s*run: node /.test(l)).join('\n');
  assert.doesNotMatch(runLines, /approved|source-dir/);
  assert.match(yml, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err && err.message ? err.message.split('\n').slice(0, 20).join('\n       ') : err}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
