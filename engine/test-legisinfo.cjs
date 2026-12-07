/**
 * Tests for the deterministic LEGISinfo pipeline: normalisation, validation, the read-only comparison run, and the
 * guarded writer. Hermetic: fixtures are trimmed copies of real LEGISinfo records; fetch and Firestore are fakes.
 *
 * Usage: node engine/test-legisinfo.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('./lib/legisinfo.cjs');
const ingest = require('./canada-legisinfo-ingest.cjs');
const writer = require('./canada-legisinfo-write.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }

const FIX = path.join(__dirname, 'fixtures', 'legisinfo');
const rows = JSON.parse(fs.readFileSync(path.join(FIX, 'list-45-1-sample.json'), 'utf8'));
const details = JSON.parse(fs.readFileSync(path.join(FIX, 'details-45-1-sample.json'), 'utf8'));
const SESSION = '45-1';
const ctx = { session: SESSION, retrievedAt: '2026-12-01T00:00:00.000Z' };
const row = (n) => rows.find((r) => r.NumberCode === n);
const build = (n, d = details[n]) => L.normalizeBill(row(n), d, ctx);
const clone = (o) => JSON.parse(JSON.stringify(o));
const silent = () => {};

// ── normalisation: values come straight from the official record ─────────────────────────────────────
test('C-2 is normalised from the official record (number, session, title, status, sponsor, dates, source link)', () => {
  const d = build('C-2');
  assert.strictEqual(d.id, 'legisinfo-45-1-c-2');
  assert.strictEqual(d.billNumber, 'C-2');
  assert.strictEqual(d.parliament, 45); assert.strictEqual(d.session, 1);
  assert.strictEqual(d.title, 'Strong Borders Act');
  assert.strictEqual(d.status, 'At second reading in the House of Commons');
  assert.strictEqual(d.statusCategory, 'in_progress');
  assert.strictEqual(d.sponsor.name, 'Gary Anandasangaree');
  assert.strictEqual(d.introducedDate, '2025-06-03');
  assert.strictEqual(d.url, 'https://www.parl.ca/legisinfo/en/bill/45-1/c-2');
  assert.strictEqual(d.officialSource, 'legisinfo');
  assert.strictEqual(d.originatingChamber, 'House of Commons');
});

test('C-5 carries the official royal assent date and category', () => {
  const d = build('C-5');
  assert.strictEqual(d.title, 'One Canadian Economy Act');
  assert.strictEqual(d.statusCategory, 'royal_assent');
  assert.strictEqual(d.royalAssentDate, '2025-06-26');
});

test('a Senate bill is attributed to the Senate and uses the Senate first-reading date', () => {
  const d = build('S-1');
  assert.strictEqual(d.originatingChamber, 'Senate');
  assert.strictEqual(d.introducedDate, '2025-05-26');
  assert.strictEqual(d.shortTitle, null);
  assert.strictEqual(d.title, d.longTitle);
});

test('every fixture bill validates without errors', () => {
  for (const r of rows) {
    const { errors } = L.validateBillDoc(L.normalizeBill(r, details[r.NumberCode], ctx), { session: SESSION });
    assert.deepStrictEqual(errors, [], `${r.NumberCode}: ${errors.join('; ')}`);
  }
});

test('missing values stay null: nothing is invented (no sponsor in the detail -> sponsor null + warning)', () => {
  const noSponsor = clone(details['C-2']); noSponsor.SponsorPersonName = ' ';
  const d = build('C-2', noSponsor);
  assert.strictEqual(d.sponsor, null);
  assert.ok(L.validateBillDoc(d, { session: SESSION }).warnings.some((w) => /sponsor/.test(w)));
  const noDates = clone(row('C-2')); noDates.PassedHouseFirstReadingDateTime = '0001-01-01T00:00:00';
  const d2 = L.normalizeBill(noDates, details['C-2'], ctx);
  assert.strictEqual(d2.introducedDate, null);
});

test('no AI/generated fields can appear in a normalised document', () => {
  const keys = Object.keys(build('C-2'));
  for (const bad of ['predictedOutcome', 'citizenImpactScore', 'argumentsFor', 'argumentsAgainst', 'plainLanguageSummary', 'analysis']) assert.ok(!keys.includes(bad), bad);
  const d = build('C-2'); d.predictedOutcome = 'x';
  assert.ok(L.validateBillDoc(d, { session: SESSION }).errors.some((e) => /unexpected field/.test(e)));
});

test('legislative history: C-5 stages come from the official stage lists, chamber of origin first, with official dates', () => {
  const d = build('C-5');
  assert.deepStrictEqual(d.stages.map((s) => `${s.chamber}|${s.stage}|${s.state}|${s.date}`), [
    'House of Commons|First reading|Completed|2025-06-06',
    'House of Commons|Second reading|Completed|2025-06-16',
    'House of Commons|Consideration in committee|Completed|2025-06-19',
    'House of Commons|Report stage|Completed|2025-06-20',
    'House of Commons|Third reading|Completed|2025-06-20',
    'Senate|First reading|Completed|2025-06-25',
    'Senate|Second reading|Completed|2025-06-25',
    'Senate|Third reading|Completed|2025-06-26',
  ]);
  // A Senate bill lists the Senate first; a detail record without a stage list gives null (never guessed).
  const s = L.normalizeStages({ BillStages: { HouseBillStages: [{ BillStageNameEn: 'First reading', StateNameEn: 'Not reached', StateAsOfDate: null }], SenateBillStages: [{ BillStageNameEn: 'First reading', StateNameEn: 'Completed', StateAsOfDate: '2025-05-27T14:00:00' }] } }, 'Senate');
  assert.deepStrictEqual(s.map((x) => x.chamber), ['Senate', 'House of Commons']);
  assert.strictEqual(s[1].date, null);
  assert.strictEqual(build('C-2').stages, null);
  assert.deepStrictEqual(L.validateBillDoc(d, { session: SESSION }).errors, []);
});

test('bill-text versions: only verified parl.ca address patterns get a direct link', () => {
  const d = build('C-5');
  assert.deepStrictEqual(d.publications, [
    { type: 'First Reading', url: 'https://www.parl.ca/DocumentViewer/en/45-1/bill/C-5/first-reading' },
    { type: 'As amended by committee', url: null },
    { type: 'As passed by the House of Commons', url: 'https://www.parl.ca/DocumentViewer/en/45-1/bill/C-5/third-reading' },
    { type: 'Royal Assent', url: 'https://www.parl.ca/DocumentViewer/en/45-1/bill/C-5/royal-assent' },
  ]);
  // "As passed by the House of Commons" is not a Senate bill's third-reading text; "As passed by the Senate" is.
  assert.strictEqual(L.normalizePublications({ Publications: [{ PublicationTypeNameEn: 'As passed by the House of Commons' }] }, '45-1', 'S-2')[0].url, null);
  assert.strictEqual(L.normalizePublications({ Publications: [{ PublicationTypeNameEn: 'As passed by the Senate' }] }, '45-1', 'S-2')[0].url, 'https://www.parl.ca/DocumentViewer/en/45-1/bill/S-2/third-reading');
});

test('history and text-version validation refuses malformed, future-dated or foreign entries', () => {
  const e = (mutate) => { const d = clone(build('C-5')); mutate(d); return L.validateBillDoc(d, { session: SESSION }).errors; };
  assert.ok(e((d) => { d.stages[0].chamber = 'Parliament'; }).some((x) => /unknown chamber/.test(x)));
  assert.ok(e((d) => { d.stages[0].date = '2999-01-01'; }).some((x) => /future/.test(x)));
  assert.ok(e((d) => { d.stages[0].note = 'x'; }).some((x) => /unexpected fields/.test(x)));
  assert.ok(e((d) => { d.stages = 'Completed'; }).some((x) => /must be a list/.test(x)));
  assert.ok(e((d) => { d.publications[0].url = 'https://example.org/C-5'; }).some((x) => /parl\.ca bill-text/.test(x)));
  assert.ok(e((d) => { d.publications[0].url = 'https://www.parl.ca/DocumentViewer/en/45-1/bill/C-6/first-reading'; }).some((x) => /another bill/.test(x)));
  assert.deepStrictEqual(e((d) => { d.data_refresh = { managed_by: 'x' }; }), []); // provenance is allowed and volatile
  const a = build('C-5'); const b = { ...clone(a), data_refresh: { refreshed_at: 'later' } };
  assert.strictEqual(L.fingerprint(a), L.fingerprint(b));
});

// ── validation ────────────────────────────────────────────────────────────────────────────────────────
const errsFor = (mutate) => { const d = clone(build('C-2')); mutate(d); return L.validateBillDoc(d, { session: SESSION }).errors; };

test('identity and source-link checks reject wrong records', () => {
  assert.ok(errsFor((d) => { d.url = 'https://openparliament.ca/bills/45-1/C-2/'; d.sourceUrl = d.url; }).some((e) => /parl\.ca/.test(e)));
  assert.ok(errsFor((d) => { d.url = 'https://www.parl.ca/legisinfo/en/bill/45-1/c-3'; d.sourceUrl = d.url; }).some((e) => /this bill/.test(e)));
  assert.ok(errsFor((d) => { d.url = 'http://www.parl.ca/legisinfo/en/bill/45-1/c-2'; d.sourceUrl = d.url; }).length > 0);
  assert.ok(errsFor((d) => { d.billNumber = 'C-3'; }).some((e) => /disagree/.test(e)));
  assert.ok(errsFor((d) => { d.id = 'ca-bill-c2-2025'; }).some((e) => /document id/.test(e)));
  assert.ok(errsFor((d) => { d.parliament = 44; d.parliamentSession = '44-1'; }).length > 0);
  assert.ok(errsFor((d) => { d.originatingChamber = 'Senate'; }).some((e) => /chamber/.test(e)));
  assert.ok(errsFor((d) => { d.officialSource = 'openparliament'; }).some((e) => /officialSource/.test(e)));
  assert.ok(errsFor((d) => { d.legisinfoId = 0; }).length > 0);
});

test('date and status checks', () => {
  assert.ok(errsFor((d) => { d.introducedDate = '2999-01-01'; }).some((e) => /future/.test(e)));
  assert.ok(errsFor((d) => { d.introducedDate = '2025-06-03'; d.latestStageDate = '2025-01-01'; }).some((e) => /before/.test(e)));
  assert.ok(errsFor((d) => { d.royalAssentDate = '2025-06-26'; }).some((e) => /royal assent/.test(e)));
  assert.ok(errsFor((d) => { d.statusCategory = 'royal_assent'; }).some((e) => /deterministic/.test(e)));
  const w = L.validateBillDoc((() => { const d = clone(build('C-2')); d.status = 'Some brand new status'; d.statusCategory = 'other'; return d; })(), { session: SESSION });
  assert.deepStrictEqual(w.errors, []);
  assert.ok(w.warnings.some((m) => /unrecognised/.test(m)));
});

test('feed-level validation: wrong session, duplicates and too few bills are refused', () => {
  assert.ok(L.validateFeed(rows, { session: '44-1', minBills: 1 }).length > 0);
  assert.ok(L.validateFeed([rows[0], rows[0]], { session: SESSION, minBills: 1 }).some((e) => /duplicate/.test(e)));
  assert.ok(L.validateFeed(rows, { session: SESSION }).some((e) => /minimum/.test(e)));
  assert.deepStrictEqual(L.validateFeed(rows, { session: SESSION, minBills: 1 }), []);
  assert.ok(L.validateFeed('nope', { session: SESSION }).length > 0);
  assert.throws(() => L.parseSession('abc'));
});

test('a detail record that is not the same bill is rejected, never merged', () => {
  const wrong = clone(details['C-2']); wrong.Id = 1;
  const { docs, rejected } = ingest.buildProposal({ rows: [row('C-2')], details: new Map([['C-2', wrong]]), session: SESSION, retrievedAt: ctx.retrievedAt });
  assert.strictEqual(docs.length, 0);
  assert.strictEqual(rejected.length, 1);
  const none = ingest.buildProposal({ rows: [row('C-2')], details: new Map(), failures: new Map([['C-2', 'HTTP 404']]), session: SESSION, retrievedAt: ctx.retrievedAt });
  assert.strictEqual(none.docs.length, 0);
  assert.ok(none.rejected[0].reasons.join(' ').includes('HTTP 404'));
});

test('status mapping is closed and deterministic', () => {
  assert.strictEqual(L.statusCategory('Royal assent received').category, 'royal_assent');
  assert.strictEqual(L.statusCategory('At report stage in the Senate').category, 'in_progress');
  assert.strictEqual(L.statusCategory('Bill defeated').category, 'ended');
  assert.strictEqual(L.statusCategory('Totally new').known, false);
  // inter-chamber stages observed in LEGISinfo (2026-12)
  assert.strictEqual(L.statusCategory('At consideration in the House of Commons of amendments made by the Senate').category, 'in_progress');
  assert.strictEqual(L.statusCategory('House of Commons bill awaiting first reading in the Senate').category, 'in_progress');
});

// ── fingerprints and the plan hash ────────────────────────────────────────────────────────────────────
test('volatile timestamps never change a fingerprint or the plan hash; real changes do', () => {
  const a = build('C-2');
  const b = { ...a, last_updated: '2030-01-01T00:00:00.000Z', data_source_retrieved_at: '2030-01-01T00:00:00.000Z' };
  assert.strictEqual(L.fingerprint(a), L.fingerprint(b));
  assert.strictEqual(L.planHash([a, build('C-5')]), L.planHash([build('C-5'), b]));
  const c = { ...a, status: 'Royal assent received' };
  assert.notStrictEqual(L.fingerprint(a), L.fingerprint(c));
  assert.deepStrictEqual(L.changedFields(a, c), ['status']);
});

// ── vote identifiers ──────────────────────────────────────────────────────────────────────────────────
test('toVoteId equals the one in src/App.js, and official vote ids can never collide with seeded ones', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.js'), 'utf8');
  assert.ok(app.includes("`${type}:${String(name).toLowerCase().replace(/\\s+/g, '_').replace(/[^a-z0-9_]/g, '')}`"), 'App.js toVoteId changed; update engine/lib/legisinfo.cjs');
  assert.strictEqual(L.voteIdForDoc('ca-bill-c2-2025'), 'ca-bill:cabillc22025');
  assert.strictEqual(L.voteIdForDoc('legisinfo-45-1-c-5'), 'ca-bill:legisinfo451c5');
  const seeded = ['c2', 'c3', 'c5', 'c7', 'c9', 'c11', 'c13', 'c15', 'c18', 'c21'].map((n) => L.voteIdForDoc(`ca-bill-${n}-2025`));
  const official = [];
  for (let n = 1; n <= 9999; n += 1) { official.push(L.voteIdForDoc(`legisinfo-45-1-c-${n}`)); official.push(L.voteIdForDoc(`legisinfo-45-1-s-${n}`)); }
  assert.strictEqual(new Set(official).size, official.length, 'official vote ids must be unique');
  assert.ok(official.every((id) => id.startsWith('ca-bill:legisinfo')), 'official vote ids share a prefix that seeded ids never have');
  assert.ok(seeded.every((id) => id.startsWith('ca-bill:cabill')));
});

// ── the read-only run ─────────────────────────────────────────────────────────────────────────────────
function fakeFetch({ stored = [], votes = [], calls = [] } = {}) {
  const fsDoc = (b) => ({ document: { name: `projects/p/databases/(default)/documents/bills/${b.id}`, fields: Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'id').map(([k, v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) }])) } });
  return async (url, init = {}) => {
    calls.push({ url: String(url), method: (init && init.method) || 'GET' });
    const u = String(url);
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u.includes('/legisinfo/en/bills/json')) return ok(rows);
    const m = /\/bill\/45-1\/([cs]-\d+)\/json$/.exec(u);
    if (m) return ok([details[m[1].toUpperCase()]]);
    if (u.endsWith(':runQuery')) return ok(stored.map(fsDoc));
    if (u.includes('/vote_counts')) return ok({ documents: votes.map((v) => ({ name: `projects/p/databases/(default)/documents/vote_counts/${v}`, fields: { support: { integerValue: '2' } } })) });
    throw new Error(`unexpected fetch ${u}`);
  };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'legisinfo-test-'));

test('the run writes a review package, only talks to parl.ca and the Firestore read endpoints, and never mutates', async () => {
  const calls = [];
  const dir = tmp();
  try {
    const stored = [{ id: 'ca-bill-c2-2025', sourceId: 'C-2', title: 'Build Canada Act', status: 'In Committee', country: 'CA', jurisdiction: 'CA', predictedOutcome: 'x' }, { id: '13543613', sourceId: 'canada_openparliament_bills_13543613', title: 'An Act respecting certain measures relating to the security of the border between Canada and the United States and respecting other related security measures', jurisdiction: 'CA', analysis: 'x' }];
    const r = await ingest.run({ session: SESSION, reportDir: dir, minBills: 1, detailDelayMs: 0, fetchImpl: fakeFetch({ stored, votes: ['ca-mp:someone'], calls }), log: silent });
    assert.strictEqual(r.docs.length, 6); assert.strictEqual(r.rejected.length, 0);
    for (const f of ['legisinfo-proposed-docs.json', 'legisinfo-comparison.json', 'legisinfo-run-summary.md']) assert.ok(fs.existsSync(path.join(dir, f)), f);
    assert.ok(calls.every((c) => /^https:\/\/(www\.parl\.ca\/legisinfo\/|firestore\.googleapis\.com\/v1\/projects\/civic-voice-5ea94\/)/.test(c.url)), 'only official + Firestore REST hosts');
    assert.ok(calls.filter((c) => c.method !== 'GET').every((c) => c.url.endsWith(':runQuery') && c.method === 'POST'), 'the only non-GET call is the runQuery read');
    const cmp = r.comparison;
    assert.strictEqual(cmp.proposed.create.length, 6);
    assert.strictEqual(cmp.seeded.length, 1);
    assert.strictEqual(cmp.seeded[0].titleMatchesOfficial, false);
    assert.strictEqual(cmp.seeded[0].officialCounterpart.id, 'legisinfo-45-1-c-2');
    assert.strictEqual(cmp.legacy.length, 1);
    assert.ok(/same LEGISinfo bill as C-2/.test(cmp.legacy[0].class));
    assert.ok(cmp.legacy[0].hasGeneratedAnalysis);
    assert.deepStrictEqual(cmp.votes.proposedVoteIdCollisions, []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the comparison classifies unchanged, changed, conflicting and colliding documents', async () => {
  const dir = tmp();
  try {
    const first = await ingest.run({ session: SESSION, reportDir: dir, minBills: 1, detailDelayMs: 0, noFirestore: true, fetchImpl: fakeFetch(), log: silent });
    const same = first.docs.find((d) => d.billNumber === 'C-2');
    const changed = { ...first.docs.find((d) => d.billNumber === 'C-5'), status: 'At report stage in the Senate' };
    const conflict = { id: 'legisinfo-45-1-s-1', jurisdiction: 'CA', officialSource: 'openparliament' };
    const cmp = ingest.compare({ docs: first.docs, rows, storedBills: [{ ...same, last_updated: 'older' }, changed, conflict], voteCounts: [{ id: 'ca-bill:legisinfo451c2' }] });
    assert.ok(cmp.proposed.unchanged.includes('legisinfo-45-1-c-2'));
    assert.deepStrictEqual(cmp.proposed.update, [{ id: 'legisinfo-45-1-c-5', billNumber: 'C-5', changedFields: ['status'], fieldChanges: { status: { from: 'At report stage in the Senate', to: 'Royal assent received' } } }]);
    assert.deepStrictEqual(cmp.proposed.removedFromSource, []);
    assert.strictEqual(cmp.proposed.conflicts.length, 1);
    assert.deepStrictEqual(cmp.votes.proposedVoteIdCollisions, ['ca-bill:legisinfo451c2']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the plan hash is stable across runs at different times', async () => {
  const d1 = tmp(); const d2 = tmp();
  try {
    const a = await ingest.run({ session: SESSION, reportDir: d1, minBills: 1, detailDelayMs: 0, noFirestore: true, fetchImpl: fakeFetch(), now: () => new Date('2026-01-01T00:00:00Z'), log: silent });
    const b = await ingest.run({ session: SESSION, reportDir: d2, minBills: 1, detailDelayMs: 0, noFirestore: true, fetchImpl: fakeFetch(), now: () => new Date('2026-02-02T00:00:00Z'), log: silent });
    assert.strictEqual(a.planSha, b.planSha);
  } finally { fs.rmSync(d1, { recursive: true, force: true }); fs.rmSync(d2, { recursive: true, force: true }); }
});

test('transient HTTP failures are retried (bounded); permanent ones are not', async () => {
  let n = 0;
  const flaky = async () => { n += 1; return n < 3 ? { ok: false, status: 503, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ fine: true }) }; };
  assert.deepStrictEqual(await ingest.getJson('https://www.parl.ca/x', { fetchImpl: flaky, backoffMs: 1 }), { fine: true });
  assert.strictEqual(n, 3);
  let m = 0;
  const gone = async () => { m += 1; return { ok: false, status: 404, json: async () => ({}) }; };
  await assert.rejects(ingest.getJson('https://www.parl.ca/x', { fetchImpl: gone, backoffMs: 1 }));
  assert.strictEqual(m, 1);
});

test('--admin-read: the project guard runs before any read, and only get() queries are issued', async () => {
  const order = [];
  const db = { collection: (c) => ({
    where: () => ({ get: async () => { order.push(`get ${c}`); return { docs: [{ id: 'ca-bill-c2-2025', data: () => ({ sourceId: 'C-2' }) }] }; } }),
    get: async () => { order.push(`get ${c}`); return { docs: [{ id: 'ca-mp:x', data: () => ({ support: 1 }) }] }; },
  }) };
  const out = await ingest.readViaAdmin({ getDb: () => db, verifyProject: async () => { order.push('guard'); } });
  assert.deepStrictEqual(order, ['guard', 'get bills', 'get vote_counts']);
  assert.strictEqual(out.storedBills[0].id, 'ca-bill-c2-2025');
  await assert.rejects(ingest.readViaAdmin({ getDb: () => null, verifyProject: async () => {} }), /credentials/);
  assert.deepStrictEqual(ingest.parseArgs(['--report-dir=x', '--admin-read']).adminRead, true);
});

test('a refused public read gives a clear instruction instead of a silent pass', async () => {
  const forbidden = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(ingest.readCanadianBills(forbidden), /--admin-read/);
});

test('the ingestion script has no credentials, no write calls and no AI', () => {
  const src = fs.readFileSync(path.join(__dirname, 'canada-legisinfo-ingest.cjs'), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  // The only Admin use is the optional --admin-read path: read calls only (.collection(...).where(...).get()), no write API.
  assert.ok(!/\.update\(|\.create\(|\.delete\(|\.commit\(|\bbatch\(|\.doc\(|\.add\(|FieldValue/.test(src));
  const collectionCalls = src.match(/\.collection\('[a-z_]+'\)[^;]*/g) || [];
  assert.strictEqual(collectionCalls.length, 2);
  assert.ok(collectionCalls.every((c) => /\.get\(\)/.test(c) && !/\.(set|update|create|delete)\(/.test(c)));
  assert.ok(!/process\.env\./.test(src), 'no environment-supplied credentials are read directly by the script');
  assert.ok(!/anthropic|openai|claude/i.test(src), 'no AI in the official-data pipeline');
  const lib = fs.readFileSync(path.join(__dirname, 'lib', 'legisinfo.cjs'), 'utf8');
  assert.ok(!/anthropic|openai|claude/i.test(lib.split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n')));
});

// ── the guarded writer ───────────────────────────────────────────────────────────────────────────────
function fakeDb(existing = {}) {
  const writes = [];
  return {
    writes,
    collection(c) {
      return {
        doc: (id) => ({
          get: async () => ({ exists: `${c}/${id}` in existing, data: () => existing[`${c}/${id}`] }),
          create: async (d) => { if (`${c}/${id}` in existing) throw new Error('already exists'); writes.push(['create', `${c}/${id}`, d]); },
          set: async (d, o) => { writes.push(['set', `${c}/${id}`, d, o]); },
        }),
      };
    },
  };
}
async function planFile(dir, mutate) {
  const r = await ingest.run({ session: SESSION, reportDir: dir, minBills: 1, detailDelayMs: 0, noFirestore: true, fetchImpl: fakeFetch(), log: silent });
  const file = path.join(dir, 'legisinfo-proposed-docs.json');
  if (mutate) { const j = JSON.parse(fs.readFileSync(file, 'utf8')); mutate(j); fs.writeFileSync(file, JSON.stringify(j)); }
  return { file, r };
}

test('writer: a dry run reads only and writes nothing', async () => {
  const dir = tmp();
  try {
    const { file } = await planFile(dir);
    const { plan, hash } = writer.loadPlan(file);
    const db = fakeDb();
    const res = await writer.applyPlan({ db, plan, hash, apply: false, log: silent });
    assert.strictEqual(res.written, 0); assert.strictEqual(res.create, 6); assert.strictEqual(db.writes.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: applying needs the exact approved hash; then it only creates legisinfo-* ids in bills', async () => {
  const dir = tmp();
  try {
    const { file } = await planFile(dir);
    const { plan, hash } = writer.loadPlan(file);
    const db = fakeDb();
    await assert.rejects(writer.applyPlan({ db, plan, hash, apply: true, approvedHash: 'wrong', log: silent }), /does not equal/);
    assert.strictEqual(db.writes.length, 0);
    const res = await writer.applyPlan({ db, plan, hash, apply: true, approvedHash: hash, log: silent });
    assert.strictEqual(res.written, 6);
    assert.ok(db.writes.every(([op, p]) => op === 'create' && /^bills\/legisinfo-45-1-[cs]-\d+$/.test(p)));
    assert.ok(db.writes.every(([, , d]) => d.officialSource === 'legisinfo'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: an existing non-LEGISinfo document at a target id aborts the whole run before any write', async () => {
  const dir = tmp();
  try {
    const { file } = await planFile(dir);
    const { plan, hash } = writer.loadPlan(file);
    const db = fakeDb({ 'bills/legisinfo-45-1-s-1': { officialSource: 'openparliament' } });
    await assert.rejects(writer.applyPlan({ db, plan, hash, apply: true, approvedHash: hash, log: silent }), /not a LEGISinfo record/);
    assert.strictEqual(db.writes.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: unchanged official documents are skipped and changed ones are merged, never replaced', async () => {
  const dir = tmp();
  try {
    const { file } = await planFile(dir);
    const { plan, hash } = writer.loadPlan(file);
    const c2 = plan.docs.find((d) => d.billNumber === 'C-2');
    const c5 = plan.docs.find((d) => d.billNumber === 'C-5');
    const db = fakeDb({ 'bills/legisinfo-45-1-c-2': { ...c2, last_updated: 'older' }, 'bills/legisinfo-45-1-c-5': { ...c5, status: 'older status' } });
    const res = await writer.applyPlan({ db, plan, hash, apply: true, approvedHash: hash, log: silent });
    assert.deepStrictEqual([res.create, res.update, res.skip, res.written], [4, 1, 1, 5]);
    const upd = db.writes.find(([op]) => op === 'set');
    assert.strictEqual(upd[1], 'bills/legisinfo-45-1-c-5'); assert.deepStrictEqual(upd[3], { merge: true });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: an edited plan, a plan with rejected bills, or an out-of-scope id is refused', async () => {
  const dir = tmp();
  try {
    const { file } = await planFile(dir, (j) => { j.docs[0].title = 'Tampered'; });
    assert.throws(() => writer.loadPlan(file), /modified/);
    const { file: f2 } = await planFile(dir, (j) => { j.rejectedCount = 2; });
    assert.throws(() => writer.loadPlan(f2), /rejected/);
    const { file: f3 } = await planFile(dir, (j) => { j.docs[0].id = 'ca-bill-c2-2025'; });
    assert.throws(() => writer.loadPlan(f3), /invalid/);
    const { file: f4 } = await planFile(dir, (j) => { j.docs.push(j.docs[0]); });
    assert.throws(() => writer.loadPlan(f4), /duplicate|modified/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: strict arguments (typos rejected, --apply needs the approved hash)', () => {
  assert.throws(() => writer.parseArgs([]), /--plan/);
  assert.throws(() => writer.parseArgs(['--plan=x', '--aply']), /unsupported/);
  assert.throws(() => writer.parseArgs(['--plan=x', '--apply']), /approved-plan-sha256/);
  assert.throws(() => writer.parseArgs(['--plan=x', '--approved-plan-sha256=abc']), /only meaningful/);
  assert.deepStrictEqual(writer.parseArgs(['--plan=x']), { planFile: 'x', apply: false, approvedHash: null });
});

test('writer source: no delete, no other collection, project guard before any read', () => {
  const src = fs.readFileSync(path.join(__dirname, 'canada-legisinfo-write.cjs'), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.delete\(|FieldValue\.delete|batch\(|runTransaction|recursiveDelete/.test(src));
  assert.deepStrictEqual([...new Set((src.match(/collection\('([a-z_]+)'\)/g) || []))], []);
  assert.strictEqual(writer.COLLECTION, 'bills');
  assert.ok(src.indexOf('verifyFirestoreProject()') > -1 && src.indexOf('verifyFirestoreProject()') < src.lastIndexOf('applyPlan({ db'));
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err.message).split('\n')[0]}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (hermetic: fixtures + fakes; no network, no Firestore)`);
  process.exit(failed ? 1 : 0);
})();
