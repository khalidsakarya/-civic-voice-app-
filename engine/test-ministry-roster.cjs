/**
 * Hermetic tests for the federal ministry pipeline (official House of Commons Current Ministry XML and pm.gc.ca list
 * excerpts retrieved 2026-12-05 as fixtures; fake fetch and a fake Firestore). No network, no Firestore.
 *
 * Usage: node engine/test-ministry-roster.cjs
 */
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const M = require('./lib/ministry-roster.cjs');
const ingest = require('./canada-ministry-ingest.cjs');
const writer = require('./canada-ministry-write.cjs');

const FIX = path.join(__dirname, 'fixtures', 'ministry');
const XML = fs.readFileSync(path.join(FIX, 'ministries-2026-12-05.xml'), 'utf8');
const CAB = fs.readFileSync(path.join(FIX, 'pm-cabinet-2026-12-05.html'), 'utf8');
const SOS = fs.readFileSync(path.join(FIX, 'pm-secretaries-state-2026-12-05.html'), 'utf8');
/** Plan hash of these sources with an empty `ministers` collection (the read-only run of 2026-12-05 must match it). */
const FIXTURE_PLAN_SHA = 'b674c0ddf2452ef23c896df3b7fffb7738b1508acd56af764c4faa8337e2fde2';
const T = '2026-12-05T12:00:00.000Z';
const TODAY = '2026-12-05';
const silent = () => {};
const queue = [];
const test = (name, fn) => queue.push({ name, fn });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ministry-test-'));

const build = (o = {}) => ingest.buildProposal({ xml: o.xml || XML, cabinetHtml: o.cab || CAB, sosHtml: o.sos || SOS, retrievedAt: T, today: TODAY });
/** Removes one <Minister> entry (by PersonId) from the XML. */
const dropMinister = (xml, id) => xml.replace(new RegExp(`<Minister><PersonId>${id}</PersonId>[\\s\\S]*?</Minister>`), '');
/** Removes one pm.gc.ca card (by listed name). */
const dropCard = (html, name) => html.replace(new RegExp(`<li class="minister-row[^"]*">(?:(?!</li>)[\\s\\S])*?${name}[\\s\\S]*?</li>`), '');

// ── parsing and cross-checking ─────────────────────────────────────────────────────────────────────────
test('the official sources give 38 people: Prime Minister, 27 ministers, 10 Secretaries of State; reviewed plan hash', () => {
  const p = build();
  assert.deepStrictEqual([p.rows.length, p.cabinet.length, p.secretaries.length], [38, 28, 10]);
  assert.deepStrictEqual(M.ministrySummary(p.docs), { total: 38, cabinet: 28, primeMinister: 1, ministers: 27, secretariesOfState: 10 });
  assert.strictEqual(p.rejected.length, 0);
  assert.deepStrictEqual(p.warnings.map((w) => w.personId), [1813]); // LeBlanc: House title is not part of the pm.gc.ca title
  assert.deepStrictEqual(M.validateMinistrySet(p.docs), []);
  assert.strictEqual(M.planHash(p.docs, []), FIXTURE_PLAN_SHA);
});

test('records are keyed by House PersonId; titles from pm.gc.ca with the House title kept; no vote id, department or biography', () => {
  const { docs } = build();
  const by = (id) => docs.find((d) => d.personId === id);
  const pm = by(28286);
  assert.deepStrictEqual([pm.id, pm.memberId, pm.name, pm.honorific, pm.role, pm.inCabinet, pm.title, pm.titleHoc, pm.precedence, pm.hocOrder, pm.titleStart],
    ['ca-min-28286', 'ca-mp-28286', 'Mark Carney', 'Right Hon.', 'prime_minister', true, 'Prime Minister of Canada', 'Prime Minister', 1, 1, '2025-03-14']);
  assert.strictEqual(pm.sourceUrl, 'https://www.ourcommons.ca/members/en/28286');
  const valdez = by(110538); // in cabinet; the House lists only her Secretary of State title
  assert.deepStrictEqual([valdez.role, valdez.inCabinet, valdez.title, valdez.titleHoc, valdez.pmSourceUrl],
    ['minister', true, 'Minister of Women and Gender Equality and Secretary of State (Small Business and Tourism)', 'Secretary of State (Small Business and Tourism)', M.PM_CABINET_URL]);
  const dabrusin = by(88994); // name from the House; the pm.gc.ca listing is kept verbatim for reference
  assert.deepStrictEqual([dabrusin.name, dabrusin.pmListedName, dabrusin.title], ['Julie Dabrusin', 'The Honourable Julie Aviva Dabrusin', 'Minister of the Environment, Climate Change and Nature']);
  assert.deepStrictEqual([by(1813).titleHoc, by(1813).title.startsWith('President of the King’s Privy Council')], ['Minister of Internal Trade', true]);
  const sahota = by(88698);
  assert.deepStrictEqual([sahota.role, sahota.inCabinet, sahota.precedence, sahota.pmSourceUrl], ['secretary_of_state', false, 1, M.PM_SOS_URL]);
  for (const d of docs) {
    for (const f of ['voteId', 'department', 'bio', 'biography', 'photo', 'email', 'phone']) assert.ok(!(f in d), `${d.id} has ${f}`);
    assert.deepStrictEqual(M.validateMinisterDoc(d, { today: TODAY }).errors, []);
  }
  // Display order is the pm.gc.ca order of precedence (the House feed lists cabinet alphabetically after the Prime Minister).
  assert.deepStrictEqual(docs.filter((d) => d.inCabinet).sort((a, b) => a.precedence - b.precedence).slice(0, 4).map((d) => d.lastName), ['Carney', 'LeBlanc', 'Joly', 'Champagne']);
});

test('strict parsing: wrong documents, empty lists, malformed or unpublished cards refuse the whole run', () => {
  assert.throws(() => M.parseMinistryXml('<html></html>'), /not the House of Commons Current Ministry feed/);
  assert.throws(() => M.parseMinistryXml('<ArrayOfMinister></ArrayOfMinister>'), /lists nobody/);
  assert.throws(() => M.parseMinistryXml(XML.replace('<Title>Prime Minister</Title>', '<Title>Prime Minister</Title><Title>x</Title>')), /appears 2 times/);
  assert.throws(() => M.parsePmListPage('<html></html>', 'Cabinet'), /lists nobody/);
  assert.throws(() => M.parsePmListPage(CAB.replace('<div class="role">Minister of Health</div>', '<div class="role">Minister of Health</div><div class="role">x</div>'), 'Cabinet'), /one name and one role/);
  assert.throws(() => M.parsePmListPage(CAB.replace('published-yes', 'published-no'), 'Cabinet'), /not marked published/);
});

test('cross-source refusals: anyone missing, extra, listed twice, two Prime Ministers, order gaps or end dates', () => {
  const refuse = (o, re) => assert.throws(() => build(o), re);
  refuse({ cab: dropCard(CAB, 'Marjorie Michel') }, /Marjorie Michel \(122684\) is in the House Current Ministry but on neither pm\.gc\.ca page/);
  refuse({ xml: dropMinister(XML, 122684) }, /Marjorie Michel is on pm\.gc\.ca but not in the House|not 1\.\.37/);
  refuse({ sos: SOS.replace('</ul>', '<li class="minister-row published-yes"><div class="name">The Honourable Marjorie Michel</div><div class="role">Secretary of State (Health)</div></li></ul>') }, /listed twice on pm\.gc\.ca/);
  refuse({ xml: XML.replace('<Title>President of the Treasury Board</Title>', '<Title>Prime Minister</Title>') }, /exactly one Prime Minister/);
  refuse({ xml: XML.replace('<OrderOfPrecedence>38</OrderOfPrecedence>', '<OrderOfPrecedence>39</OrderOfPrecedence>') }, /without gaps or repeats/);
  refuse({ xml: XML.replace(/<ToDateTime xsi:nil="true" \/>/, '<ToDateTime>2026-01-01T00:00:00</ToDateTime>') }, /end date/);
  refuse({ xml: XML.replace('<PersonId>110339</PersonId>', '<PersonId>28286</PersonId>') }, /listed twice/);
  refuse({ cab: CAB.replace('<div class="role">Prime Minister of Canada</div>', '<div class="role">Prime Minister</div>') }, /does not start with the Prime Minister of Canada/);
  refuse({ sos: SOS.replace('Secretary of State (Sport)', 'Minister of Sport') }, /lists "Minister of Sport"/);
  refuse({ cab: CAB.split('<li class="minister-row').slice(0, 10).join('<li class="minister-row') + '</ul>' }, /failed validation/);
});

test('person-level disagreements are rejected, never guessed', () => {
  const p = build({ sos: SOS.replace('Secretary of State (Seniors)', 'Secretary of State (Older Persons)') });
  assert.deepStrictEqual(p.rejected.map((r) => r.personId), ['123563']);
  assert.match(p.rejected[0].reasons.join(), /Secretary of State titles differ/);
  assert.strictEqual(p.docs.length, 37);
  assert.ok(M.validateMinistrySet(p.docs).length > 0); // a plan with a missing person can never pass the writer's set check
});

test('document validation refuses invented fields, inconsistent roles and wrong links', () => {
  const d = build().docs.find((x) => x.personId === 110339);
  const v = (o) => M.validateMinisterDoc(o, { today: TODAY }).errors.join(' | ');
  assert.strictEqual(v(d), '');
  assert.match(v({ ...d, voteId: 'ca-minister:110339' }), /unexpected field "voteId"/);
  assert.match(v({ ...d, department: 'Treasury' }), /unexpected field "department"/);
  assert.match(v({ ...d, bio: 'generated' }), /unexpected field "bio"/);
  assert.match(v({ ...d, role: 'secretary_of_state' }), /inCabinet must be true exactly/);
  assert.match(v({ ...d, role: 'prime_minister' }), /only the Prime Minister/);
  assert.match(v({ ...d, id: 'ca-min-1' }), /disagree/);
  assert.match(v({ ...d, sourceUrl: 'https://example.com/' }), /official House member page/);
  assert.match(v({ ...d, title: '<b>x</b>' }), /markup/);
  assert.match(v({ ...d, titleStart: '2027-01-01' }), /future/);
  assert.match(v({ ...d, status: 'sitting' }), /status must be "current"/);
});

// ── the read-only run ──────────────────────────────────────────────────────────────────────────────────
const offlineFetch = (o = {}) => async (url) => {
  const u = String(url);
  const body = { [M.HOC_MINISTRY_XML_URL]: o.xml || XML, [M.PM_CABINET_URL]: o.cab || CAB, [M.PM_SOS_URL]: o.sos || SOS }[u];
  if (body == null) throw new Error(`unexpected ${u}`);
  return { ok: true, status: 200, text: async () => body };
};
const OFFICIAL_MPS = build().docs.map((d) => ({ id: d.memberId, officialSource: 'ourcommons', jurisdiction: 'CA', name: d.name, status: 'sitting', voteId: `ca-mp:${d.lastName.toLowerCase()}` }));
const LEGACY_HEADS = [
  { id: 'ca-mark-carney', jurisdiction: 'CA', name: 'Mark Carney', title: 'Prime Minister' },
  { id: 'ca-julie-aviva-dabrusin', jurisdiction: 'CA', name: 'The Honourable Julie Aviva Dabrusin', title: 'Minister of Environment, Climate Change and Nature' },
  { id: 'ca-chrystia-freeland', jurisdiction: 'CA', name: 'The Honourable Chrystia Freeland', title: 'Minister of Transport and Internal Trade' },
  { id: 'ca-steven-guilbeault', jurisdiction: 'CA', name: 'The Honourable Steven Guilbeault', title: 'Minister of Canadian Identity and Culture and Minister responsible for Official Languages' },
];
function fakeReadDb({ ministers = [], members = OFFICIAL_MPS, heads = LEGACY_HEADS, votes = ['ca-mp:ziad_aboultaif', 'ca-pm'], citizen = { 'ca-pm': 7, 'ca-mp:ziad_aboultaif': 11 }, order = [] } = {}) {
  const data = { ministers, members, department_heads: heads };
  const snap = (rows) => ({ docs: rows.map(({ id, ...rest }) => ({ id, data: () => rest })) });
  return { collection: (c) => ({
    where: (f, op, v) => ({ get: async () => { order.push(`get ${c} ${f}==${v}`); return snap((data[c] || []).filter((d) => d[f] === v)); } }),
    select: () => ({ get: async () => { order.push(`select ${c}`); return { docs: Object.entries(citizen).flatMap(([id, n]) => Array.from({ length: n }, () => ({ data: () => ({ politicianId: id }) }))) }; } }),
    get: async () => { order.push(`get ${c}`); return { docs: votes.map((id) => ({ id })) }; },
  }) };
}
const runIt = (dir, o = {}, at = T) => ingest.run({ reportDir: dir, adminDeps: { getDb: () => fakeReadDb(o), verifyProject: async () => { (o.order || []).push('guard'); } }, fetchImpl: o.fetchImpl || offlineFetch(o), now: () => new Date(at), log: silent });

test('the run: project guard first, read-only calls, review package, 38 creates, legacy entries and vote ids reported', async () => {
  const dir = tmp(); const order = []; const calls = [];
  const fetchImpl = async (url, init) => { calls.push(String(url)); return offlineFetch()(url, init); };
  try {
    const r = await runIt(dir, { order, fetchImpl });
    assert.deepStrictEqual(order, ['guard', 'get ministers jurisdiction==CA', 'get members officialSource==ourcommons', 'get department_heads jurisdiction==CA', 'get vote_counts', 'select citizen_votes']);
    assert.deepStrictEqual(calls, [M.HOC_MINISTRY_XML_URL, M.PM_CABINET_URL, M.PM_SOS_URL]);
    for (const f of ['ministry-proposed-docs.json', 'ministry-comparison.json', 'ministry-run-summary.md']) assert.ok(fs.existsSync(path.join(dir, f)), f);
    const p = r.comparison.proposed;
    assert.deepStrictEqual([p.create.length, p.update.length, p.unchanged.length, p.conflicts.length, p.departures.length], [38, 0, 0, 0, 0]);
    assert.strictEqual(r.planSha, FIXTURE_PLAN_SHA);
    assert.deepStrictEqual(r.comparison.memberWarnings, []);
    assert.deepStrictEqual(r.comparison.legacyDepartmentHeads.notInOfficialMinistry.map((l) => l.id), ['ca-chrystia-freeland', 'ca-steven-guilbeault']);
    assert.deepStrictEqual(r.comparison.legacyDepartmentHeads.titleDiffers.map((l) => l.id), ['ca-mark-carney']); // 'Prime Minister' vs 'Prime Minister of Canada'; Dabrusin's missing 'the' is ignored
    assert.deepStrictEqual(r.comparison.voteIds, { proposedNew: 0, primeMinister: { voteId: 'ca-pm', voteCounts: true, citizenVotes: 7 }, ministerLikeExisting: [], citizenVotesChecked: true });
    const plan = JSON.parse(fs.readFileSync(path.join(dir, 'ministry-proposed-docs.json'), 'utf8'));
    assert.deepStrictEqual([plan.docs.length, plan.departures.length, plan.rejectedCount, plan.conflictCount, plan.planSha256], [38, 0, 0, 0, FIXTURE_PLAN_SHA]);
    assert.match(fs.readFileSync(path.join(dir, 'ministry-run-summary.md'), 'utf8'), /\| Cabinet \| 1 \| 28286 \| Mark Carney \|/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('changes, conflicts, departures (status -> former only), MP identity checks and stray documents are reported', async () => {
  const dir = tmp();
  try {
    const docs = build().docs;
    const departed = { ...docs[0], id: 'ca-min-1', personId: 1, memberId: 'ca-mp-1', name: 'Former Minister' };
    const alreadyFormer = { ...departed, id: 'ca-min-2', personId: 2, memberId: 'ca-mp-2', status: 'former' };
    const ministers = [{ ...docs[1], last_updated: 'older' }, { ...docs[2], title: 'Old title' }, { id: docs[3].id, jurisdiction: 'CA', name: 'not official' },
      { ...docs[4], personId: 5 }, departed, alreadyFormer, { id: 'stray', jurisdiction: 'CA', name: 'x' }];
    const members = OFFICIAL_MPS.filter((m) => m.id !== docs[5].memberId).map((m) => (m.id === docs[6].memberId ? { ...m, name: 'Someone Else' } : m));
    const r = await runIt(dir, { ministers, members });
    const p = r.comparison.proposed;
    assert.deepStrictEqual([p.unchanged.length, p.update.length, p.create.length], [1, 1, 34]); // an MP identity conflict blocks the plan; the create stays listed
    assert.deepStrictEqual(p.update[0].fieldChanges, { title: { from: 'Old title', to: docs[2].title } });
    assert.deepStrictEqual(p.conflicts.map((c) => c.id), [docs[3].id, docs[4].id, docs[6].id]);
    assert.deepStrictEqual(p.departures, [{ id: 'ca-min-1', change: 'departure', personId: 1, name: 'Former Minister', status: 'former' }]);
    assert.deepStrictEqual([p.alreadyFormer, p.strays], [['ca-min-2'], ['stray']]);
    assert.deepStrictEqual(r.comparison.memberWarnings.map((w) => w.personId), [docs[5].personId]);
    assert.notStrictEqual(r.planSha, FIXTURE_PLAN_SHA);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the plan hash is stable across runs at different times', async () => {
  const a = tmp(); const b = tmp();
  try {
    assert.strictEqual((await runIt(a, {}, '2026-12-05T00:00:00Z')).planSha, (await runIt(b, {}, '2026-12-12T00:00:00Z')).planSha);
  } finally { fs.rmSync(a, { recursive: true, force: true }); fs.rmSync(b, { recursive: true, force: true }); }
});

test('the ingestion source has no write calls and no AI; the module is pure', () => {
  const code = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.(set|update|create|delete|add|commit)\(|\bbatch\(|FieldValue|anthropic|openai/i.test(code('canada-ministry-ingest.cjs').replace(/fs\.writeFileSync|mkdirSync/g, '')));
  assert.ok(!/firebase|collection\(|\.doc\(|fetch\(|anthropic|openai/i.test(code('lib/ministry-roster.cjs')));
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
async function planFile(dir, { mutate, ministers = [] } = {}) {
  await runIt(dir, { ministers });
  const file = path.join(dir, 'ministry-proposed-docs.json');
  if (mutate) { const j = JSON.parse(fs.readFileSync(file, 'utf8')); mutate(j); fs.writeFileSync(file, JSON.stringify(j)); }
  return file;
}
const apply = (db, plan, hash, extra = {}) => writer.applyPlan({ db, plan, hash, apply: true, approvedHash: hash, fetchImpl: offlineFetch(), now: () => new Date(T), log: silent, ...extra });

test('writer: dry run writes nothing; apply needs the exact hash; then creates only ministers/ca-min-* records', async () => {
  const dir = tmp();
  try {
    const { plan, hash } = writer.loadPlan(await planFile(dir));
    assert.strictEqual(hash, FIXTURE_PLAN_SHA);
    const db = fakeDb();
    assert.strictEqual((await writer.applyPlan({ db, plan, hash, apply: false, log: silent })).written, 0);
    assert.strictEqual(db.writes.length, 0);
    await assert.rejects(apply(db, plan, hash, { approvedHash: 'x' }), /does not equal/);
    assert.strictEqual(db.writes.length, 0);
    const res = await apply(db, plan, hash);
    assert.deepStrictEqual([res.create, res.written], [38, 38]);
    assert.ok(db.writes.every(([op, p, d]) => op === 'create' && /^ministers\/ca-min-\d+$/.test(p) && d.officialSource === 'ourcommons-ministry' && !('voteId' in d)));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: a departure only merges status "former" into the existing official record; nothing is deleted', async () => {
  const dir = tmp();
  try {
    const departed = { ...build().docs[0], id: 'ca-min-1', personId: 1, memberId: 'ca-mp-1', name: 'Former Minister' };
    const { plan, hash } = writer.loadPlan(await planFile(dir, { ministers: [departed] }));
    const db = fakeDb({ 'ministers/ca-min-1': departed });
    const res = await apply(db, plan, hash);
    assert.deepStrictEqual([res.create, res.depart, res.written], [38, 1, 39]);
    assert.deepStrictEqual(db.writes.find(([, p]) => p === 'ministers/ca-min-1'), ['set', 'ministers/ca-min-1', { status: 'former', last_updated: T }, { merge: true }]);
    const missing = fakeDb();
    await assert.rejects(apply(missing, plan, hash), /does not exist/);
    const other = fakeDb({ 'ministers/ca-min-1': { ...departed, officialSource: undefined } });
    await assert.rejects(apply(other, plan, hash), /not the official ministry record/);
    assert.strictEqual(missing.writes.length + other.writes.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: aborts before any write on a non-official doc, a different personId, or sources that changed since review', async () => {
  const dir = tmp();
  try {
    const { plan, hash } = writer.loadPlan(await planFile(dir));
    const d0 = plan.docs[0];
    const conflict = fakeDb({ [`ministers/${d0.id}`]: { jurisdiction: 'CA', name: 'legacy' } });
    await assert.rejects(apply(conflict, plan, hash), /not an official ministry record/);
    const idDrift = fakeDb({ [`ministers/${d0.id}`]: { ...d0, personId: 5 } });
    await assert.rejects(apply(idDrift, plan, hash), /holds personId 5/);
    const changes = [
      { cab: CAB.replace('Minister of Health', 'Minister of Health and Wellness') },
      { cab: dropCard(CAB, 'Marjorie Michel'), xml: dropMinister(XML, 122684).replace(/<OrderOfPrecedence>(\d+)<\/OrderOfPrecedence>/g, (m, n) => (Number(n) > 21 ? `<OrderOfPrecedence>${Number(n) - 1}</OrderOfPrecedence>` : m)) },
      { xml: XML.replace('<ProvinceTerritoryName>Alberta</ProvinceTerritoryName>', '<ProvinceTerritoryName>Manitoba</ProvinceTerritoryName>') },
      { cab: '<html></html>' },
    ];
    const dbs = [];
    for (const c of changes) {
      const db = fakeDb(); dbs.push(db);
      await assert.rejects(apply(db, plan, hash, { fetchImpl: offlineFetch(c) }), /changed since the plan|no longer validate/);
    }
    assert.strictEqual([conflict, idDrift, ...dbs].reduce((n, db) => n + db.writes.length, 0), 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writer: edited plans, rejections, conflicts, incomplete ministries, overlapping departures and strict arguments', async () => {
  const dir = tmp();
  try {
    assert.throws(() => writer.loadPlan(path.join(dir, 'missing.json')));
    const cases = [
      [(j) => { j.docs[0].title = 'Tampered'; }, /modified/],
      [(j) => { j.rejectedCount = 1; }, /rejected/],
      [(j) => { j.conflictCount = 1; }, /conflict/],
      [(j) => { j.docs[0].id = 'ca-mp-1'; }, /invalid/],
      [(j) => { j.docs[0].voteId = 'ca-minister:1'; }, /unexpected field "voteId"/],
      [(j) => { j.docs.splice(3, 1); }, /not a complete ministry/],
      [(j) => { const pm = j.docs.find((d) => d.role === 'prime_minister'); pm.role = 'minister'; }, /invalid|exactly one Prime Minister/],
      [(j) => { j.departures = [{ id: j.docs[0].id, change: 'departure', personId: j.docs[0].personId, name: 'x', status: 'former' }]; }, /both as current and as departed/],
      [(j) => { j.departures = [{ id: 'ca-min-1', change: 'delete', personId: 1, name: 'x', status: 'deleted' }]; }, /only set status "former"/],
    ];
    for (const [mutate, re] of cases) assert.throws(() => writer.loadPlan(planFileSync(dir, mutate)), re);
    assert.throws(() => writer.parseArgs(['--plan=x', '--aply']), /unsupported/);
    assert.throws(() => writer.parseArgs(['--plan=x', '--apply']), /approved-plan-sha256/);
    assert.throws(() => writer.parseArgs(['--plan=x', '--approved-plan-sha256=y']), /only meaningful with --apply/);
    assert.throws(() => ingest.parseArgs([]), /--report-dir/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
/** A plan file written from the pure proposal (no async run needed for the edit cases). */
function planFileSync(dir, mutate) {
  const docs = build().docs;
  const j = { retrievedAt: T, planSha256: M.planHash(docs, []), rejectedCount: 0, conflictCount: 0, docs, departures: [] };
  mutate(j);
  const file = path.join(dir, `plan-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(file, JSON.stringify(j));
  return file;
}

test('writer source: no delete, only the ministers collection, project guard before applying', () => {
  const src = fs.readFileSync(path.join(__dirname, 'canada-ministry-write.cjs'), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.delete\(|FieldValue|batch\(|runTransaction|recursiveDelete|department_heads|'members'|vote_counts|citizen_votes/.test(src));
  assert.strictEqual(writer.COLLECTION, 'ministers');
  assert.ok(src.indexOf('verifyFirestoreProject()') < src.lastIndexOf('applyPlan({ db'));
});

// ── ministers security rule: 1.2 promotion of the reviewed proposal ───────────────────────────────────────
test('rules: firestore.rules 1.2 is the reviewed proposal, which is the frozen 1.1 baseline plus only the read-only ministers block', () => {
  const lf = (s) => s.replace(/\r\n/g, '\n');
  const root = path.join(__dirname, '..');
  const dir = path.join(root, 'docs', 'firestore-rules-proposal', 'ministers');
  // The frozen 1.1 copy is the ruleset verified live on 2026-12-06 (ruleset 4f05b8f5-c2bc-4541-9b66-7bbc72864f30): the rollback file.
  const deployed = lf(fs.readFileSync(path.join(dir, 'firestore.rules.baseline-1.1-deployed'), 'utf8'));
  assert.strictEqual(crypto.createHash('sha256').update(deployed).digest('hex'), 'dd149b36ba206d4bc7644e2196415325055d4f1f4ef840a03cc8b0651d278072');
  const proposed = lf(fs.readFileSync(path.join(dir, 'firestore.rules.ministers-proposed'), 'utf8'));
  // 1.2.1 adds only the Canadian news reactions block on top of 1.2 (pinned by engine/test-firestore-rules-news-reactions.cjs).
  const promoted = lf(fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8'))
    .replace(/ {4}\/\/ ── CANADIAN NEWS REACTIONS[\s\S]*?(?= {4}\/\/ Anonymous usage analytics)/, '');
  assert.ok(!/match \/ministers\//.test(deployed), 'the 1.1 baseline has no ministers rule');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8')).firestore.rules, 'firestore.rules');
  const versionLine = (s) => s.split('\n').filter((l) => /^\/\/ Version:/.test(l));
  const withoutVersion = (s) => s.split('\n').filter((l) => !/^\/\/ Version:/.test(l)).join('\n');
  assert.strictEqual(withoutVersion(promoted), withoutVersion(proposed), 'firestore.rules must equal the reviewed proposal except the version line');
  assert.strictEqual(versionLine(promoted).length, 1);
  assert.ok(versionLine(promoted)[0].startsWith('// Version: 1.2.1 (promoted 2026-12-13 from the reviewed news-reactions proposal; 1.2 plus the Canadian news reactions rule'), versionLine(promoted)[0]);
  const block = proposed.match(/ {4}\/\/ PROPOSED \(ministers\)[\s\S]*?match \/ministers\/\{docId\} \{\n([\s\S]*?)\n {4}\}\n/);
  assert.ok(block, 'ministers block missing');
  assert.deepStrictEqual(block[1].split('\n').map((l) => l.trim()), [
    "allow read:  if resource.data.jurisdiction == 'CA' && resource.data.officialSource == 'ourcommons-ministry';",
    'allow write: if false;',
  ]);
  const banner = (s) => s.split('\n').filter((l) => !/^\/\/ Version:/.test(l)).join('\n');
  assert.strictEqual(banner(proposed.replace(block[0], '')), banner(deployed));
  assert.match(proposed, /^\/\/ Version: 1\.2 PROPOSAL \(NOT DEPLOYED\)/m);
});

(async () => {
  let passed = 0; let failed = 0;
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { failed += 1; console.log(`  FAIL - ${name}\n    ${String(err.message).split('\n').slice(0, 14).join('\n    ')}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (hermetic: fixtures + fakes; no network, no Firestore)`);
  process.exit(failed ? 1 : 0);
})();
