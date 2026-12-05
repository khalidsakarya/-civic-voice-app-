/**
 * Hermetic tests for the Senate roster pipeline (reduced official list snapshot + the senatorIds read from the official
 * senator pages as fixtures; fake fetch and a fake Firestore). No network, no Firestore.
 *
 * Usage: node engine/test-senate-roster.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('./lib/senate-roster.cjs');
const ingest = require('./canada-senate-roster-ingest.cjs');
const writer = require('./canada-senate-roster-write.cjs');

const FIX = path.join(__dirname, 'fixtures', 'senate-roster');
const HTML = fs.readFileSync(path.join(FIX, 'senatorslist-2026-12-04.html'), 'utf8');
const IDS = JSON.parse(fs.readFileSync(path.join(FIX, 'senator-ids-2026-12-04.json'), 'utf8'));
/** Plan hash of the read-only run reviewed on 2026-12-04 (same list, same senatorIds). */
const REVIEWED_PLAN_SHA = '6d6ca036f92b1117b02e48177758672c0656dbb31a7aba6fa87626a857831b01';
const T = '2026-12-04T12:00:00.000Z';
const TODAY = '2026-12-04';
const silent = () => {};
const queue = [];
const test = (name, fn) => queue.push({ name, fn });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'senate-roster-test-'));

/** Same markup as the official senator page (the parts the pipeline reads). */
const profilePage = (slug, ids = IDS) => {
  const id = ids[slug];
  const name = (() => { const n = S.parseRosterHtml(HTML).rows.find((r) => r.slug === slug); return n ? S.splitListName(n.listName) : null; })();
  return `<html><head><title>Senator ${name ? `${name.firstName} ${name.lastName}` : slug}</title></head><body>
<div data-ajaxpartial-controller="SenatorBioAjax" data-ajaxpartial-action="GetBio" data-ajaxpartial-data="{&quot;displayFor&quot;:&quot;SenatorHeader&quot;,&quot;senatorId&quot;:${id},&quot;columns&quot;:0}"></div>
<div data-ajaxpartial-data="{&quot;displayFor&quot;:&quot;SenatorBiography&quot;,&quot;senatorId&quot;:${id},&quot;columns&quot;:0}"></div></body></html>`;
};
const offlineFetch = (pages = {}) => async (url) => {
  const u = String(url);
  if (u === S.ROSTER_URL) return { ok: true, status: 200, text: async () => pages.list || HTML };
  const m = /^https:\/\/sencanada\.ca\/en\/senators\/([^/]+)\/$/.exec(u);
  if (m) return { ok: true, status: 200, text: async () => (pages[m[1]] != null ? pages[m[1]] : profilePage(m[1])) };
  throw new Error(`unexpected ${u}`);
};
const proposal = (html = HTML, pages = {}) => ingest.buildProposal({ html, retrievedAt: T, fetchImpl: offlineFetch(pages), delayMs: 0, today: TODAY });

// ── parsing and normalisation ──────────────────────────────────────────────────────────────────────────
test('the official list parses into 92 valid sitting senators, 13 vacant seats, groups from the page; reviewed plan hash', async () => {
  const p = await proposal();
  assert.strictEqual(p.docs.length, 92);
  assert.deepStrictEqual([p.rejected.length, p.warnings.length], [0, 0]);
  assert.deepStrictEqual(S.seatSummary(p.docs), { totalSeats: 105, sitting: 92, vacant: 13, vacantByProvince: { ON: 3, QC: 4, NS: 1, MB: 1, BC: 1, SK: 2, NL: 1 } });
  assert.deepStrictEqual(S.groupCounts(p.docs), { C: 13, CSG: 15, GRO: 5, ISG: 37, 'Non-affiliated': 5, PSG: 17 });
  assert.strictEqual(p.groups.GRO, 'Government Representative’s Office');
  assert.strictEqual(S.planHash(p.docs, []), REVIEWED_PLAN_SHA);
});

test('a senator is copied from the list, keyed by senatorId and linked to the official page; no photo, bio, contact or gender', async () => {
  const d = (await proposal()).docs.find((x) => x.slug === 'adler-charles');
  assert.deepStrictEqual([d.id, d.senatorId, d.voteId], ['ca-sen-235185', 235185, 'ca-senator:235185']);
  assert.deepStrictEqual([d.name, d.sortName, d.province, d.provinceCode, d.affiliation, d.affiliationName, d.nominationDate, d.retirementDate, d.advisedBy, d.status],
    ['Charles S. Adler', 'Adler, Charles S.', 'Manitoba', 'MB', 'CSG', 'Canadian Senators Group', '2024-08-16', '2029-08-25', 'Trudeau, Justin (Lib.)', 'sitting']);
  assert.strictEqual(d.sourceUrl, 'https://sencanada.ca/en/senators/adler-charles/');
  for (const k of Object.keys(d)) assert.ok(S.ALLOWED_FIELDS.has(k), k);
  for (const bad of ['photo', 'photoUrl', 'bio', 'biography', 'email', 'phone', 'gender', 'committees']) assert.ok(!(bad in d), bad);
});

test('"P.C.", nicknames and the past-mandate footnote are handled exactly as published', async () => {
  const docs = (await proposal()).docs;
  const by = (slug) => docs.find((x) => x.slug === slug);
  assert.deepStrictEqual([by('harder-peter-pc').name, by('harder-peter-pc').postNominal, by('harder-peter-pc').sortName], ['Peter Harder', 'P.C.', 'Harder, Peter']);
  assert.strictEqual(by('osler-flordeliz').name, 'Flordeliz (Gigi) Osler');
  assert.strictEqual(by('manning-fabian').nominationDate, '2011-05-25'); // the "1" footnote marker is not part of the date
  assert.deepStrictEqual(S.splitListName('Moreau, Pierre, P.C.'), { lastName: 'Moreau', firstName: 'Pierre', postNominal: 'P.C.', sortName: 'Moreau, Pierre' });
});

test('stable identifiers: 92 unique senatorIds, document ids and vote ids, none in the MP or legacy name form', async () => {
  const docs = (await proposal()).docs;
  for (const k of ['id', 'senatorId', 'voteId', 'slug']) assert.strictEqual(new Set(docs.map((d) => d[k])).size, 92, k);
  assert.ok(docs.every((d) => S.DOC_ID_RE.test(d.id) && S.VOTE_ID_RE.test(d.voteId) && d.voteId === `ca-senator:${d.senatorId}`));
  assert.ok(docs.every((d) => !d.voteId.startsWith('ca-mp:') && !d.voteId.startsWith('us-senator:')));
});

// ── rejected input ─────────────────────────────────────────────────────────────────────────────────────
test('the whole run is refused for a page that is not the list, changed columns or a malformed row', async () => {
  assert.throws(() => S.parseRosterHtml('<html>Service unavailable</html>'), /not the Senate senators list/);
  assert.throws(() => S.parseRosterHtml(HTML.replace('<th>Date of retirement</th>', '<th>Term ends</th>')), /unexpected list columns/);
  assert.throws(() => S.parseRosterHtml(HTML.replace(/<td>\s*Trudeau, Justin \(Lib\.\)\s*<\/td>/, '')), /expected 6 cells/);
  assert.throws(() => S.parseRosterHtml(HTML.replace(/<option value="aff-[^"]*">[^<]*<\/option>/g, '')), /affiliation labels are missing/);
  const truncated = HTML.replace(/<tbody>[\s\S]*<\/tbody>/, (b) => b.split('<tr>').slice(0, 40).join('<tr>') + '</tbody>');
  await assert.rejects(proposal(truncated), /expected 70\.\.105/);
});

test('rows that disagree with themselves or the page are rejected, never guessed', async () => {
  const one = (html) => S.parseRosterHtml(html).rows.find((r) => r.slug === 'adler-charles');
  const groups = S.parseRosterHtml(HTML).groups;
  const norm = (row) => S.normalizeSenator(row, { senatorId: 235185, groups, retrievedAt: T });
  assert.match(norm({ ...one(HTML), affiliationCode: 'XYZ', affiliationText: 'XYZ' }).errors.join(), /no official label/);
  assert.match(norm({ ...one(HTML), affiliationText: 'ISG' }).errors.join(), /disagree/);
  assert.match(norm({ ...one(HTML), provinceText: 'Ontario' }).errors.join(), /does not match MB/);
  assert.match(norm({ ...one(HTML), provinceCode: 'QQ' }).errors.join(), /unknown province/);
  assert.match(norm({ ...one(HTML), nominationDates: ['2024-08-16', '2020-01-01'] }).errors.join(), /exactly one nomination date/);
  assert.match(norm({ ...one(HTML), slug: null, linkText: null }).errors.join(), /senator page link/);
  assert.match(norm({ ...one(HTML), listName: 'Adler Charles' }).errors.join(), /Last, First/);
  assert.match(S.normalizeSenator(one(HTML), { senatorId: null, groups, retrievedAt: T }).errors.join(), /senatorId is missing/);
  assert.strictEqual(norm(one(HTML)).doc.id, 'ca-sen-235185');
});

test('senator pages: exactly one senatorId and a title naming the senator, else the senator is rejected or the run refused', async () => {
  assert.strictEqual(S.parseSenatorId(profilePage('adler-charles')), 235185);
  assert.throws(() => S.parseSenatorId('<html>no id</html>'), /found 0/);
  assert.throws(() => S.parseSenatorId(`${profilePage('adler-charles')}${profilePage('manning-fabian')}`), /found 2/);
  await assert.rejects(proposal(HTML, { 'adler-charles': '<html>maintenance</html>' }), /found 0/);
  const wrongPage = await proposal(HTML, { 'adler-charles': profilePage('manning-fabian').replace(/2798/g, '999999') });
  assert.deepStrictEqual(wrongPage.rejected.map((r) => r.slug), ['adler-charles']);
  assert.match(wrongPage.rejected[0].reasons.join(), /does not name Adler/);
});

test('roster checks: duplicate pages or senatorIds, too many senators for a province, and document validation', async () => {
  const docs = (await proposal()).docs;
  const rows = S.parseRosterHtml(HTML).rows;
  assert.match(S.validateRoster([...rows, rows[0]], docs).join(), /duplicate senator page/);
  assert.match(S.validateRoster(rows, [...docs, { ...docs[1], senatorId: docs[0].senatorId }]).join(), /senatorId \d+ is used by/);
  assert.match(S.validateRoster(rows.map((r) => (r.provinceCode === 'NB' ? r : { ...r, provinceCode: r.provinceCode === 'PE' ? 'NB' : r.provinceCode })), docs).join(), /NB: 14 senators for 10 seats/);
  const d = docs[0];
  const v = (x) => S.validateSenatorDoc(x, { today: TODAY }).errors.join();
  assert.strictEqual(v(d), '');
  assert.match(v({ ...d, id: 'ca-sen-1' }), /disagree/);
  assert.match(v({ ...d, voteId: S.fold(d.name) }), /voteId must be/);
  assert.match(v({ ...d, sourceUrl: 'https://example.com/' }), /official senator page/);
  assert.match(v({ ...d, nominationDate: '2027-01-01' }), /future/);
  assert.match(v({ ...d, bio: 'generated' }), /unexpected field "bio"/);
  assert.match(S.validateSenatorDoc({ ...d, retirementDate: '2026-01-01' }, { today: TODAY }).warnings.join(), /has passed/);
});

// ── the read-only run ──────────────────────────────────────────────────────────────────────────────────
function fakeFetch({ members = [], votes = ['ca-mp:ziad_aboultaif', 'ca-pm'], calls = [], pages = {} } = {}) {
  const enc = (v) => (v === null ? { nullValue: null } : typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } } : { stringValue: String(v) });
  const fsDoc = (m) => ({ document: { name: `p/documents/members/${m.id}`, fields: Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'id').map(([k, v]) => [k, enc(v)])) } });
  const official = offlineFetch(pages);
  return async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET' });
    if (u.endsWith(':runQuery')) return { ok: true, status: 200, json: async () => members.map(fsDoc) };
    if (u.includes('/vote_counts')) return { ok: true, status: 200, json: async () => ({ documents: votes.map((v) => ({ name: `p/documents/vote_counts/${v}`, fields: {} })) }) };
    return official(u);
  };
}
const LEGACY_MP = { id: 'ca-legislator-1', jurisdiction: 'CA', name: 'Ziad Aboultaif', party: 'Conservative', district: 'Edmonton Manning' };
const OFFICIAL_MP = { id: 'ca-mp-89156', jurisdiction: 'CA', officialSource: 'ourcommons', name: 'Ziad Aboultaif', voteId: 'ca-mp:ziad_aboultaif' };
const runIt = (dir, opts = {}, at = T) => ingest.run({ reportDir: dir, fetchImpl: fakeFetch(opts), now: () => new Date(at), delayMs: 0, log: silent });

test('the run writes a review package, proposes 92 creates with no vote-id collision, and only reads', async () => {
  const dir = tmp(); const calls = [];
  try {
    const r = await runIt(dir, { members: [LEGACY_MP, OFFICIAL_MP], calls });
    for (const f of ['senate-roster-proposed-docs.json', 'senate-roster-comparison.json', 'senate-roster-run-summary.md']) assert.ok(fs.existsSync(path.join(dir, f)), f);
    const p = r.comparison.proposed;
    assert.deepStrictEqual([p.create.length, p.update.length, p.unchanged.length, p.conflicts.length, p.departures.length], [92, 0, 0, 0, 0]);
    assert.deepStrictEqual([r.comparison.voteIds.collisions, r.comparison.voteIds.existingUnmapped], [[], []]);
    assert.strictEqual(r.planSha, REVIEWED_PLAN_SHA);
    const plan = JSON.parse(fs.readFileSync(path.join(dir, 'senate-roster-proposed-docs.json'), 'utf8'));
    assert.deepStrictEqual([plan.docs.length, plan.departures.length, plan.rejectedCount, plan.conflictCount, plan.planSha256], [92, 0, 0, 0, REVIEWED_PLAN_SHA]);
    assert.ok(calls.every((x) => x.url.startsWith('https://sencanada.ca/') || x.url.startsWith('https://firestore.googleapis.com/v1/projects/civic-voice-5ea94/')));
    assert.ok(calls.filter((x) => x.method !== 'GET').every((x) => x.url.endsWith(':runQuery')));
    assert.strictEqual(calls.filter((x) => x.url.startsWith('https://sencanada.ca/en/senators/')).length, 92);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('departed senators are kept: only status -> former is proposed (once); conflicts, voteId drift and unmapped votes are reported', async () => {
  const dir = tmp();
  try {
    const docs = (await proposal()).docs;
    const departed = { ...docs[0], id: 'ca-sen-1', senatorId: 1, slug: 'retired-senator', name: 'Retired Senator', voteId: 'ca-senator:1' };
    const alreadyFormer = { ...departed, id: 'ca-sen-2', senatorId: 2, slug: 'former-senator', voteId: 'ca-senator:2', status: 'former' };
    const members = [{ ...docs[1], last_updated: 'older' }, { ...docs[2], affiliation: 'ISG' }, { id: docs[3].id, jurisdiction: 'CA', name: 'legacy' }, { ...docs[4], voteId: 'ca-senator:9' }, departed, alreadyFormer];
    const r = await runIt(dir, { members, votes: ['ca-senator:1', 'ca-senator:777'] });
    const p = r.comparison.proposed;
    assert.deepStrictEqual([p.unchanged.length, p.update.length, p.conflicts.length, p.create.length], [1, 1, 2, 88]);
    assert.deepStrictEqual(p.update[0].fieldChanges, { affiliation: { from: 'ISG', to: docs[2].affiliation } });
    assert.deepStrictEqual(p.departures, [{ id: 'ca-sen-1', change: 'departure', senatorId: 1, slug: 'retired-senator', name: 'Retired Senator', status: 'former' }]);
    assert.deepStrictEqual(p.alreadyFormer, ['ca-sen-2']);
    assert.deepStrictEqual(r.comparison.voteIds.existingUnmapped.map((v) => v.voteId), ['ca-senator:1', 'ca-senator:777']);
    assert.notStrictEqual(r.planSha, REVIEWED_PLAN_SHA); // the departure is part of what is approved
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a proposed voteId already used by another member document is reported as a collision', async () => {
  const dir = tmp();
  try {
    const r = await runIt(dir, { members: [{ id: 'ca-legislator-9', jurisdiction: 'CA', name: 'x', voteId: 'ca-senator:235185' }] });
    assert.deepStrictEqual(r.comparison.voteIds.collisions, [{ voteId: 'ca-senator:235185', proposedFor: 'ca-sen-235185', usedBy: 'ca-legislator-9' }]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the plan hash is stable across runs at different times', async () => {
  const a = tmp(); const b = tmp();
  try {
    const r1 = await runIt(a, {}, '2026-12-04T00:00:00Z');
    const r2 = await runIt(b, {}, '2026-12-10T00:00:00Z');
    assert.strictEqual(r1.planSha, r2.planSha);
  } finally { fs.rmSync(a, { recursive: true, force: true }); fs.rmSync(b, { recursive: true, force: true }); }
});

test('--admin-read: project guard first, read-only calls, citizen_votes ids counted', async () => {
  const order = [];
  const db = { collection: (c) => ({
    where: () => ({ get: async () => { order.push(`get ${c}`); return { docs: [] }; } }),
    select: () => ({ get: async () => { order.push(`select ${c}`); return { docs: [{ data: () => ({ politicianId: 'ca-pm' }) }] }; } }),
    get: async () => { order.push(`get ${c}`); return { docs: [{ id: 'ca-pm' }] }; },
  }) };
  const out = await ingest.readViaAdmin({ getDb: () => db, verifyProject: async () => { order.push('guard'); } });
  assert.deepStrictEqual(order, ['guard', 'get members', 'get vote_counts', 'select citizen_votes']);
  assert.deepStrictEqual(out.citizenVoteIds, { 'ca-pm': 1 });
});

test('the ingestion source has no write calls and no AI', () => {
  const code = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.(set|update|create|delete|add|commit)\(|\bbatch\(|FieldValue|anthropic|openai/i.test(code('canada-senate-roster-ingest.cjs').replace(/fs\.writeFileSync|mkdirSync/g, '')));
  // The pure module never reaches Firestore or a model (its Map/Set calls are in-memory duplicate checks).
  assert.ok(!/firebase|collection\(|\.doc\(|fetch\(|anthropic|openai/i.test(code('lib/senate-roster.cjs')));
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
async function planFile(dir, { mutate, members = [] } = {}) {
  await runIt(dir, { members });
  const file = path.join(dir, 'senate-roster-proposed-docs.json');
  if (mutate) { const j = JSON.parse(fs.readFileSync(file, 'utf8')); mutate(j); fs.writeFileSync(file, JSON.stringify(j)); }
  return file;
}
const apply = (db, plan, hash, extra = {}) => writer.applyPlan({ db, plan, hash, apply: true, approvedHash: hash, fetchImpl: offlineFetch(), now: () => new Date(T), log: silent, ...extra });

test('writer: dry run writes nothing; apply needs the exact hash; then creates only members/ca-sen-* with ca-senator voteIds', async () => {
  const dir = tmp();
  try {
    const { plan, hash } = writer.loadPlan(await planFile(dir));
    assert.strictEqual(hash, REVIEWED_PLAN_SHA);
    const db = fakeDb();
    assert.strictEqual((await writer.applyPlan({ db, plan, hash, apply: false, log: silent })).written, 0);
    assert.strictEqual(db.writes.length, 0);
    await assert.rejects(apply(db, plan, hash, { approvedHash: 'x' }), /does not equal/);
    const res = await apply(db, plan, hash);
    assert.strictEqual(res.written, 92);
    assert.ok(db.writes.every(([op, p, d]) => op === 'create' && /^members\/ca-sen-\d+$/.test(p) && d.officialSource === 'sencanada' && d.voteId === `ca-senator:${d.senatorId}`));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: a departure only merges status "former" into the existing official record; nothing is deleted', async () => {
  const dir = tmp();
  try {
    const docs = (await proposal()).docs;
    const departed = { ...docs[0], id: 'ca-sen-1', senatorId: 1, slug: 'retired-senator', name: 'Retired Senator', voteId: 'ca-senator:1' };
    const { plan, hash } = writer.loadPlan(await planFile(dir, { members: [departed] }));
    const db = fakeDb({ 'members/ca-sen-1': departed });
    const res = await apply(db, plan, hash);
    assert.deepStrictEqual([res.create, res.depart, res.written], [92, 1, 93]);
    const dep = db.writes.find(([, p]) => p === 'members/ca-sen-1');
    assert.deepStrictEqual(dep, ['set', 'members/ca-sen-1', { status: 'former', last_updated: T }, { merge: true }]);
    const missing = fakeDb();
    await assert.rejects(apply(missing, plan, hash), /does not exist/);
    const other = fakeDb({ 'members/ca-sen-1': { ...departed, officialSource: undefined } });
    await assert.rejects(apply(other, plan, hash), /not the official Senate record/);
    await assert.rejects(apply(fakeDb({ 'members/ca-sen-1': departed }), plan, hash, { fetchImpl: offlineFetch({ list: HTML.replace('/en/senators/adler-charles/', '/en/senators/retired-senator/') }) }), /changed since the plan/);
    assert.strictEqual(missing.writes.length + other.writes.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: aborts before any write on a non-official doc, a changed voteId or senatorId, or a list that changed since review', async () => {
  const dir = tmp();
  try {
    const { plan, hash } = writer.loadPlan(await planFile(dir));
    const d0 = plan.docs[0];
    const conflict = fakeDb({ [`members/${d0.id}`]: { jurisdiction: 'CA', name: 'legacy' } });
    await assert.rejects(apply(conflict, plan, hash), /not an official Senate record/);
    const voteDrift = fakeDb({ [`members/${d0.id}`]: { ...d0, voteId: 'ca-mp:someone' } });
    await assert.rejects(apply(voteDrift, plan, hash), /voteIds never change/);
    const idDrift = fakeDb({ [`members/${d0.id}`]: { ...d0, senatorId: 5, voteId: undefined } });
    await assert.rejects(apply(idDrift, plan, hash), /holds senatorId 5/);
    const changedList = HTML.replace('<td data-search="aff-CSG-">CSG</td>', '<td data-search="aff-ISG-">ISG</td>');
    const db = fakeDb();
    await assert.rejects(apply(db, plan, hash, { fetchImpl: offlineFetch({ list: changedList }) }), /changed since the plan/);
    assert.strictEqual(conflict.writes.length + voteDrift.writes.length + idDrift.writes.length + db.writes.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: edited plans, rejected senators, conflicts, overlapping departures and strict arguments', async () => {
  const dir = tmp();
  try {
    assert.throws(() => writer.loadPlan(path.join(dir, 'missing.json')));
    const cases = [
      [(j) => { j.docs[0].affiliation = 'Tampered'; }, /modified/],
      [(j) => { j.rejectedCount = 1; }, /rejected/],
      [(j) => { j.conflictCount = 1; }, /conflict/],
      [(j) => { j.docs[0].id = 'ca-mp-1'; }, /invalid/],
      [(j) => { j.docs[1].voteId = j.docs[0].voteId; }, /invalid|duplicate voteId/],
      [(j) => { j.departures = [{ id: j.docs[0].id, change: 'departure', senatorId: j.docs[0].senatorId, slug: j.docs[0].slug, name: 'x', status: 'former' }]; }, /both as sitting and as departed/],
      [(j) => { j.departures = [{ id: 'ca-sen-1', change: 'delete', senatorId: 1, slug: 'a', name: 'x', status: 'deleted' }]; }, /only set status "former"/],
    ];
    for (const [mutate, re] of cases) {
      const file = await planFile(dir, { mutate });
      assert.throws(() => writer.loadPlan(file), re);
    }
    assert.throws(() => writer.parseArgs(['--plan=x', '--aply']), /unsupported/);
    assert.throws(() => writer.parseArgs(['--plan=x', '--apply']), /approved-plan-sha256/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer source: no delete, only the members collection, project guard before applying', () => {
  const src = fs.readFileSync(path.join(__dirname, 'canada-senate-roster-write.cjs'), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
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
