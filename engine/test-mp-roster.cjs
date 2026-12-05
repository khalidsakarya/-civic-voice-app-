/**
 * Hermetic tests for the MP roster pipeline (official XML snapshot + legacy Firestore records as fixtures; fake fetch and a
 * fake Firestore). No network, no Firestore.
 *
 * Usage: node engine/test-mp-roster.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const R = require('./lib/mp-roster.cjs');
const ingest = require('./canada-mp-roster-ingest.cjs');
const writer = require('./canada-mp-roster-write.cjs');

const FIX = path.join(__dirname, 'fixtures', 'mp-roster');
const XML = fs.readFileSync(path.join(FIX, 'members-2026-12-03.xml'), 'utf8');
const LEGACY = JSON.parse(fs.readFileSync(path.join(FIX, 'legacy-members-ca.json'), 'utf8'));
const T = '2026-12-03T00:00:00.000Z';
const silent = () => {};
const queue = [];
const test = (name, fn) => queue.push({ name, fn });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mp-roster-test-'));
const proposal = (xml = XML, legacy = LEGACY) => ingest.buildProposal({ xml, legacyDocs: legacy, retrievedAt: T });

// ── parsing and normalisation ──────────────────────────────────────────────────────────────────────────
test('the official snapshot parses into 336 valid sitting members, 7 vacant seats', () => {
  const p = proposal();
  assert.strictEqual(p.docs.length, 336);
  assert.strictEqual(p.rejected.length, 0);
  assert.deepStrictEqual(R.seatSummary(p.docs), { totalSeats: 343, sitting: 336, vacant: 7, vacantByProvince: { Quebec: 3, Ontario: 3, Saskatchewan: 1 } });
});

test('a member is copied from the feed, keyed by Person ID and linked to the official page; no photos or generated fields', () => {
  const d = proposal().docs.find((x) => x.personId === 89156);
  assert.strictEqual(d.id, 'ca-mp-89156');
  assert.deepStrictEqual([d.name, d.riding, d.province, d.party, d.startDate, d.status], ['Ziad Aboultaif', 'Edmonton Manning', 'Alberta', 'Conservative', '2025-04-28', 'sitting']);
  assert.strictEqual(d.sourceUrl, 'https://www.ourcommons.ca/members/en/89156');
  for (const bad of ['photoUrl', 'photo_url', 'photo', 'contactUrl', 'email', 'phone', 'bio', 'analysis']) assert.ok(!(bad in d), bad);
});

test('XML entities and accents are decoded; nil and empty elements become null', () => {
  assert.strictEqual(R.decodeXml('Saint-Jean &amp; L&apos;Île &#233;'), "Saint-Jean & L'Île é");
  const rows = R.parseRosterXml('<ArrayOfMemberOfParliament><MemberOfParliament><PersonId>1</PersonId><PersonShortHonorific /><PersonOfficialFirstName>A</PersonOfficialFirstName><PersonOfficialLastName>B</PersonOfficialLastName><ConstituencyName>C &amp; D</ConstituencyName><ConstituencyProvinceTerritoryName>Yukon</ConstituencyProvinceTerritoryName><CaucusShortName>X</CaucusShortName><FromDateTime>2025-04-28T00:00:00</FromDateTime><ToDateTime xsi:nil="true" /></MemberOfParliament></ArrayOfMemberOfParliament>');
  assert.deepStrictEqual([rows[0].PersonShortHonorific, rows[0].ConstituencyName, rows[0].ToDateTime], [null, 'C & D', null]);
  assert.throws(() => R.parseRosterXml('<html>not the feed</html>'), /not a House of Commons/);
});

// ── vote identifiers ───────────────────────────────────────────────────────────────────────────────────
test('voteIds: the legacy record name is kept (votes stay attached); otherwise the official name is used; all unique', () => {
  const docs = proposal().docs;
  const by = (pid) => docs.find((d) => d.personId === pid);
  assert.strictEqual(by(89156).voteId, 'ca-mp:ziad_aboultaif'); // the one MP with real votes today
  const gill = docs.find((d) => d.name === 'Amanpreet Gill');
  assert.deepStrictEqual([gill.voteId, gill.voteIdSource], ['ca-mp:amanpreet_s_gill', 'legacy-record']);
  const noLegacy = docs.find((d) => d.voteIdSource === 'official-name');
  assert.strictEqual(noLegacy.voteId, R.toVoteId('ca-mp', noLegacy.name));
  assert.strictEqual(new Set(docs.map((d) => d.voteId)).size, 336);
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.js'), 'utf8');
  assert.ok(app.includes("`${type}:${String(name).toLowerCase().replace(/\\s+/g, '_').replace(/[^a-z0-9_]/g, '')}`"), 'App.js toVoteId changed');
});

test('legacy copies that disagree on the name are not used for the voteId (ambiguous -> official name)', () => {
  const legacy = [...LEGACY, { id: 'zz', jurisdiction: 'CA', name: 'Amanpreet Singh Gill', district: 'Calgary Skyview', party: 'Conservative' }];
  const gill = proposal(XML, legacy).docs.find((d) => d.name === 'Amanpreet Gill');
  assert.deepStrictEqual([gill.voteId, gill.voteIdSource], ['ca-mp:amanpreet_gill', 'official-name']);
});

test('a voteId collision fails the whole run', () => {
  const docs = proposal().docs.map((d) => ({ ...d }));
  docs[1].voteId = docs[0].voteId;
  assert.ok(R.validateRoster(R.parseRosterXml(XML), docs).some((e) => /voteId collision/.test(e)));
});

// ── validation ─────────────────────────────────────────────────────────────────────────────────────────
test('feed-level validation: too few members, duplicate Person ID or riding, end dates, too many seats in a province', () => {
  const rows = R.parseRosterXml(XML);
  assert.ok(R.validateRoster(rows.slice(0, 100), []).some((e) => /expected 300/.test(e)));
  assert.ok(R.validateRoster([...rows, rows[0]], []).some((e) => /duplicate PersonId|expected/.test(e)));
  const twice = rows.map((r, i) => (i === 1 ? { ...r, ConstituencyName: rows[0].ConstituencyName, ConstituencyProvinceTerritoryName: rows[0].ConstituencyProvinceTerritoryName } : r));
  assert.ok(R.validateRoster(twice, []).some((e) => /riding held twice/.test(e)));
  assert.ok(R.validateRoster(rows.map((r, i) => (i === 0 ? { ...r, ToDateTime: '2026-01-01T00:00:00' } : r)), []).some((e) => /end date/.test(e)));
  const yukon = rows.map((r, i) => (i < 2 ? { ...r, ConstituencyProvinceTerritoryName: 'Yukon', ConstituencyName: `Y${i}` } : r));
  assert.ok(R.validateRoster(yukon, []).some((e) => /Yukon: \d+ members for 1 seats/.test(e)));
  assert.deepStrictEqual(R.validateRoster(rows, proposal().docs), []);
});

test('document validation rejects wrong ids, links, provinces, future dates and unexpected fields', () => {
  const d = proposal().docs[0];
  const errs = (m) => R.validateMemberDoc({ ...d, ...m }).errors;
  assert.ok(errs({ id: 'ca-legislator-x' }).length);
  assert.ok(errs({ personId: d.personId + 1 }).length);
  assert.ok(errs({ sourceUrl: 'https://openparliament.ca/x' }).some((e) => /official member page/.test(e)));
  assert.ok(errs({ province: 'Atlantis' }).length);
  assert.ok(errs({ startDate: '2999-01-01' }).some((e) => /future/.test(e)));
  assert.ok(errs({ photoUrl: 'x' }).some((e) => /unexpected field/.test(e)));
  assert.deepStrictEqual(R.validateMemberDoc(d).errors, []);
});

// ── the read-only run ──────────────────────────────────────────────────────────────────────────────────
function fakeFetch({ members = LEGACY, votes = ['ca-mp:ziad_aboultaif'], calls = [], xml = XML } = {}) {
  const enc = (v) => (v === null ? { nullValue: null } : typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } } : { stringValue: String(v) });
  const fsDoc = (m) => ({ document: { name: `p/documents/members/${m.id}`, fields: Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'id').map(([k, v]) => [k, enc(v)])) } });
  return async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET' });
    if (u === R.ROSTER_URL) return { ok: true, status: 200, text: async () => xml };
    if (u.endsWith(':runQuery')) return { ok: true, status: 200, json: async () => members.map(fsDoc) };
    if (u.includes('/vote_counts')) return { ok: true, status: 200, json: async () => ({ documents: votes.map((v) => ({ name: `p/documents/vote_counts/${v}`, fields: {} })) }) };
    throw new Error(`unexpected ${u}`);
  };
}

test('the run writes a review package, compares with Firestore, and only reads (official roster + Firestore REST)', async () => {
  const dir = tmp(); const calls = [];
  try {
    const r = await ingest.run({ reportDir: dir, fetchImpl: fakeFetch({ calls }), now: () => new Date(T), log: silent });
    for (const f of ['mp-roster-proposed-docs.json', 'mp-roster-comparison.json', 'mp-roster-run-summary.md']) assert.ok(fs.existsSync(path.join(dir, f)), f);
    const c = r.comparison;
    assert.deepStrictEqual([c.proposed.create.length, c.proposed.update.length, c.proposed.unchanged.length, c.proposed.conflicts.length], [336, 0, 0, 0]);
    assert.deepStrictEqual([c.legacy.documents, c.legacy.matchedToCurrentMps, c.legacy.distinctMpsCovered, c.legacy.duplicateGroups.length, c.legacy.unmatched.length], [60, 60, 20, 20, 0]);
    assert.strictEqual(c.officialWithoutLegacyRecord, 316);
    assert.deepStrictEqual(c.voteIds.existingMpVoteIds, [{ voteId: 'ca-mp:ziad_aboultaif', voteCounts: true, citizenVotes: 0, mappedTo: 'ca-mp-89156' }]);
    assert.strictEqual(c.voteIds.keptFromLegacy.length, 20);
    assert.strictEqual(c.voteIds.differingFromOfficialName, 2);
    assert.ok(calls.every((x) => x.url === R.ROSTER_URL || x.url.startsWith('https://firestore.googleapis.com/v1/projects/civic-voice-5ea94/')));
    assert.ok(calls.filter((x) => x.method !== 'GET').every((x) => x.url.endsWith(':runQuery')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('existing official docs are classified unchanged/update, a non-official doc at a target id is a conflict, unmapped vote ids are reported', async () => {
  const dir = tmp();
  try {
    const docs = proposal().docs;
    const members = [...LEGACY, { ...docs[0], last_updated: 'older' }, { ...docs[1], party: 'Old party' }, { id: docs[2].id, jurisdiction: 'CA', name: 'x' }];
    const r = await ingest.run({ reportDir: dir, fetchImpl: fakeFetch({ members, votes: ['ca-mp:ziad_aboultaif', 'ca-mp:former_member'] }), now: () => new Date(T), log: silent });
    const p = r.comparison.proposed;
    assert.deepStrictEqual([p.unchanged.length, p.update.length, p.conflicts.length, p.create.length], [1, 1, 1, 333]);
    assert.deepStrictEqual(p.update[0].changedFields, ['party']);
    assert.deepStrictEqual(r.comparison.voteIds.existingUnmapped.map((v) => v.voteId), ['ca-mp:former_member']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('official Senate records in members are not counted or matched as legacy MPs', async () => {
  const dir = tmp();
  try {
    const senators = [
      { id: 'ca-sen-235185', jurisdiction: 'CA', chamber: 'Senate', officialSource: 'sencanada', name: 'Charles S. Adler', province: 'Manitoba', voteId: 'ca-senator:235185' },
      { id: 'ca-sen-2798', jurisdiction: 'CA', chamber: 'Senate', officialSource: 'sencanada', name: 'Ziad Aboultaif', voteId: 'ca-senator:2798' }, // same name as an MP
    ];
    const r = await ingest.run({ reportDir: dir, fetchImpl: fakeFetch({ members: [...LEGACY, ...senators] }), now: () => new Date(T), log: silent });
    const base = proposal();
    assert.strictEqual(r.comparison.legacy.documents, 60);
    assert.strictEqual(r.comparison.legacy.unmatched.length, 0);
    assert.strictEqual(r.planSha, R.planHash(base.docs));
    assert.deepStrictEqual(r.comparison.proposed.removedFromRoster, []);
    assert.ok(!R.isLegacyMemberDoc(senators[0]) && R.isLegacyMemberDoc(LEGACY[0]));
    assert.strictEqual(R.legacyNameIndex(senators).size, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the plan hash is stable across runs at different times', async () => {
  const a = tmp(); const b = tmp();
  try {
    const r1 = await ingest.run({ reportDir: a, fetchImpl: fakeFetch(), now: () => new Date('2026-12-03T00:00:00Z'), log: silent });
    const r2 = await ingest.run({ reportDir: b, fetchImpl: fakeFetch(), now: () => new Date('2026-12-09T00:00:00Z'), log: silent });
    assert.strictEqual(r1.planSha, r2.planSha);
  } finally { fs.rmSync(a, { recursive: true, force: true }); fs.rmSync(b, { recursive: true, force: true }); }
});

test('--admin-read: project guard first, read-only calls, citizen_votes ids counted', async () => {
  const order = [];
  const db = { collection: (c) => ({
    where: () => ({ get: async () => { order.push(`get ${c}`); return { docs: LEGACY.map((m) => ({ id: m.id, data: () => m })) }; } }),
    select: () => ({ get: async () => { order.push(`select ${c}`); return { docs: [{ data: () => ({ politicianId: 'ca-mp:ziad_aboultaif' }) }, { data: () => ({ politicianId: 'test-pol-001' }) }] }; } }),
    get: async () => { order.push(`get ${c}`); return { docs: [{ id: 'ca-mp:ziad_aboultaif' }] }; },
  }) };
  const out = await ingest.readViaAdmin({ getDb: () => db, verifyProject: async () => { order.push('guard'); } });
  assert.deepStrictEqual(order, ['guard', 'get members', 'get vote_counts', 'select citizen_votes']);
  assert.deepStrictEqual(out.citizenVoteIds, { 'ca-mp:ziad_aboultaif': 1, 'test-pol-001': 1 });
});

test('the ingestion source has no write calls and no AI', () => {
  const src = fs.readFileSync(path.join(__dirname, 'canada-mp-roster-ingest.cjs'), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.(set|update|create|delete|add|commit)\(|\bbatch\(|FieldValue|anthropic|openai/i.test(src.replace(/fs\.writeFileSync|mkdirSync/g, '')));
});

// ── the guarded writer ─────────────────────────────────────────────────────────────────────────────────
function fakeDb(existing = {}) {
  const writes = [];
  return { writes, collection: (c) => ({ doc: (id) => ({
    get: async () => ({ exists: `${c}/${id}` in existing, data: () => existing[`${c}/${id}`] }),
    create: async (d) => { if (`${c}/${id}` in existing) throw new Error('exists'); writes.push(['create', `${c}/${id}`, d]); },
    set: async (d, o) => { writes.push(['set', `${c}/${id}`, d, o]); },
  }) }) };
}
async function planFile(dir, mutate) {
  await ingest.run({ reportDir: dir, fetchImpl: fakeFetch(), now: () => new Date(T), log: silent });
  const file = path.join(dir, 'mp-roster-proposed-docs.json');
  if (mutate) { const j = JSON.parse(fs.readFileSync(file, 'utf8')); mutate(j); fs.writeFileSync(file, JSON.stringify(j)); }
  return file;
}

test('writer: dry run writes nothing; apply needs the exact hash; then creates only members/ca-mp-* with voteIds', async () => {
  const dir = tmp();
  try {
    const { plan, hash } = writer.loadPlan(await planFile(dir));
    const db = fakeDb();
    assert.strictEqual((await writer.applyPlan({ db, plan, hash, apply: false, log: silent })).written, 0);
    assert.strictEqual(db.writes.length, 0);
    await assert.rejects(writer.applyPlan({ db, plan, hash, apply: true, approvedHash: 'x', fetchImpl: fakeFetch(), log: silent }), /does not equal/);
    const res = await writer.applyPlan({ db, plan, hash, apply: true, approvedHash: hash, fetchImpl: fakeFetch(), log: silent });
    assert.strictEqual(res.written, 336);
    assert.ok(db.writes.every(([op, p, d]) => op === 'create' && /^members\/ca-mp-\d+$/.test(p) && d.officialSource === 'ourcommons' && /^ca-mp:/.test(d.voteId)));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: aborts before any write on a non-official doc at a target id, a changed voteId, or a roster that changed since review', async () => {
  const dir = tmp();
  try {
    const { plan, hash } = writer.loadPlan(await planFile(dir));
    const d0 = plan.docs[0];
    const conflict = fakeDb({ [`members/${d0.id}`]: { jurisdiction: 'CA', name: 'legacy' } });
    await assert.rejects(writer.applyPlan({ db: conflict, plan, hash, apply: true, approvedHash: hash, fetchImpl: fakeFetch(), log: silent }), /not an official roster record/);
    const voteDrift = fakeDb({ [`members/${d0.id}`]: { ...d0, voteId: 'ca-mp:something_else' } });
    await assert.rejects(writer.applyPlan({ db: voteDrift, plan, hash, apply: true, approvedHash: hash, fetchImpl: fakeFetch(), log: silent }), /voteIds never change/);
    const changedXml = XML.replace('<CaucusShortName>Conservative</CaucusShortName>', '<CaucusShortName>Independent</CaucusShortName>');
    const db = fakeDb();
    await assert.rejects(writer.applyPlan({ db, plan, hash, apply: true, approvedHash: hash, fetchImpl: fakeFetch({ xml: changedXml }), log: silent }), /roster changed since the plan/);
    assert.strictEqual(conflict.writes.length + voteDrift.writes.length + db.writes.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: edited plans, rejected members and strict arguments', async () => {
  const dir = tmp();
  try {
    assert.throws(() => writer.loadPlan(path.join(dir, 'missing.json')));
    const tampered = await planFile(dir, (j) => { j.docs[0].party = 'Tampered'; });
    assert.throws(() => writer.loadPlan(tampered), /modified/);
    const rejected = await planFile(dir, (j) => { j.rejectedCount = 1; });
    assert.throws(() => writer.loadPlan(rejected), /rejected/);
    const legacyId = await planFile(dir, (j) => { j.docs[0].id = 'ca-legislator-x'; });
    assert.throws(() => writer.loadPlan(legacyId), /invalid/);
    assert.throws(() => writer.parseArgs(['--plan=x', '--aply']), /unsupported/);
    assert.throws(() => writer.parseArgs(['--plan=x', '--apply']), /approved-plan-sha256/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer source: no delete, only the members collection, project guard before applying', () => {
  const src = fs.readFileSync(path.join(__dirname, 'canada-mp-roster-write.cjs'), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.delete\(|FieldValue|batch\(|runTransaction|recursiveDelete/.test(src));
  assert.strictEqual(writer.COLLECTION, 'members');
  assert.ok(src.indexOf('verifyFirestoreProject()') < src.lastIndexOf('applyPlan({ db'));
});

(async () => {
  let passed = 0; let failed = 0;
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err.message).split('\n')[0]}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (hermetic: fixtures + fakes; no network, no Firestore)`);
  process.exit(failed ? 1 : 0);
})();
