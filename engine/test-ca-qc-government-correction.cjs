/**
 * Tests for Quebec's government information correction (engine/correct-ca-qc-government.cjs): the plan, the refusals,
 * the hash-gated two-document write with backup and read-back, and the guards that keep the former Premier from coming
 * back (leader-profile overlay, party short label, activity configuration). In-memory database only: zero Firestore,
 * zero network.
 *
 *   node engine/test-ca-qc-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-qc-government.cjs');
const { buildLeaderProfileRegistry } = require('./lib/subnational-leader-profile-registry.cjs');
const { getProvincialConfig } = require('./lib/canadian-provincial-leader-transparency-config.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

const J = 'subnational_jurisdictions/CA-QC';
const T = 'subnational_leader_transparency/CA-QC';
const SOURCES = { stock_holdings: 'https://www.ccei.qc.ca/fr/declarations/declarations-des-deputes/' };
// Fields of the stored documents as read on 2026-12-18 (long values shortened).
const stored = () => ({
  [J]: {
    name: 'Quebec', capital: 'Quebec City', leader_name: 'Christine Fréchette', leader_party: 'Coalition Avenir Québec', leader_party_short: 'CAQ',
    leader_since: '2026-04-15', leader_bio: 'Former airline executive and co-founder of Air Transat, François Legault founded the CAQ …',
    leader_source_url: 'https://www.quebec.ca/en/premier', legislatureName: 'Quebec Legislative Assembly',
    deputy_leader_name: 'Manon Jeannotte', deputy_leader_title: 'Lieutenant Governor', deputy_leader_since: '2022',
    deputy_leader_bio: 'Manon Jeannotte was appointed Lieutenant Governor of Quebec in 2022 …',
    cabinet: [{ role: 'premier', title: 'Premier of Quebec', name: 'Christine Fréchette' }],
    population: 9020460, population_display: '8.8M', needs_manual_review: ['population'], area_km2: 1542056,
    legislature_seats: { total: 125, parties: [{ short: 'CAQ', seats: 90, governing: true }, { short: 'Liberal', seats: 21 }, { short: 'QS', seats: 11 }, { short: 'PQ', seats: 3 }] },
  },
  [T]: {
    contact_info: { fetched_at: '2026-05-23T20:39:12.079Z', offices: [{ type: 'premier', phone: '418-643-5321', address: '835, boul. René-Lévesque Est, 3e étage, Québec QC G1A 1B4' }], premier_office: { phone: '418-643-5321', mailing: 'Cabinet de la Première ministre, …', email: 'premier@premier.gouv.qc.ca' } },
    recent_official_activity: [{ event: 'Cérémonie de désignation', date: '2026-05-22', source_url: 'https://www.quebec.ca/…/christine-frechette' }],
    sections_available: ['financial_disclosure', 'stock_holdings', 'recent_official_activity'],
    field_sources: SOURCES,
    salary: { amount: 270120 },
  },
});

function fakeDb(initial) {
  const store = JSON.parse(JSON.stringify(initial));
  let writes = 0;
  const snap = (p) => ({ exists: p in store, data: () => JSON.parse(JSON.stringify(store[p])) });
  const ref = (c, id) => ({ path: `${c}/${id}`, get: async () => snap(`${c}/${id}`) });
  return {
    store, writes: () => writes,
    collection: (c) => ({ doc: (id) => ref(c, id) }),
    runTransaction: async (fn) => {
      const pending = [];
      await fn({ get: async (r) => snap(r.path), update: (r, u) => pending.push([r.path, u]) });
      for (const [p, u] of pending) { Object.assign(store[p], u); writes += 1; }
    },
  };
}
const quiet = () => {};
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-qc-fix-')), ...extra });

test('plan: new Premier and party, own-words biographies, LG date, 23-member cabinet, population, 60/39/19/9 standings, contacts without email, copied activity removed with an agenda link; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const to = (doc) => Object.fromEntries(ops.filter((o) => o.doc === doc).map((o) => [o.field, o.to]));
  const j = to(J);
  const t = to(T);
  assert.deepStrictEqual([j.leader_name, j.leader_party, j.leader_party_short, j.leader_since], ['Paul St-Pierre Plamondon', 'Parti québécois', 'PQ', '2026-10-21']);
  assert.ok(/Premier of Québec on October 21, 2026/.test(j.leader_bio) && !/Legault|Fréchette|CAQ/.test(j.leader_bio));
  assert.strictEqual(j.deputy_leader_since, '2024-01-25');
  assert.ok(/30th Lieutenant Governor on January 25, 2024/.test(j.deputy_leader_bio) && !/2022/.test(j.deputy_leader_bio));
  for (const f of ['deputy_leader_name', 'name', 'capital', 'area_km2']) assert.ok(!(f in j), `${f} is kept`);
  assert.strictEqual(j.legislatureName, 'National Assembly of Québec');
  assert.strictEqual(j.cabinet.length, 23);
  assert.strictEqual(new Set(j.cabinet.map((m) => m.name)).size, 23);
  assert.deepStrictEqual(j.cabinet.slice(0, 2).map((m) => [m.name, m.title.split(';')[0]]), [['Paul St-Pierre Plamondon', 'Premier'], ['Catherine Gentilcore', 'Deputy Premier']]);
  assert.ok(!j.cabinet.some((m) => /Fréchette|Lafrenière|Girard, Eric|Eric Girard/.test(m.name)));
  assert.strictEqual(j.population, 9071046);
  assert.deepStrictEqual(j.legislature_party_breakdown.map((p) => [p.name, p.seats]), [['PQ', 60], ['Liberal', 39], ['Conservative', 19], ['Québec solidaire (sitting as independents)', 9]]);
  assert.deepStrictEqual([j.legislature_total_seats, j.legislature_seats.total, j.legislature_seats.vacant, j.legislature_seats.parties.reduce((a, p) => a + p.seats, 0)], [127, 127, 0, 127]);
  assert.deepStrictEqual(j.needs_manual_review, []);
  assert.ok(!('email' in t.contact_info.premier_office) && /514-873-3411/.test(t.contact_info.premier_office.note) && /Honoré-Mercier/.test(t.contact_info.premier_office.address));
  assert.strictEqual(t.recent_official_activity, null);
  assert.deepStrictEqual(t.sections_available, ['financial_disclosure', 'stock_holdings']);
  assert.strictEqual(t.official_agenda_url, C.AGENDA_URL);
  assert.ok(!('field_sources' in t), 'field_sources kept');
  assert.ok(!('salary' in t), 'salary kept');
  for (const [field, value] of [['leader_name', 'Someone Else'], ['deputy_leader_name', 'Someone Else']]) {
    const s = stored();
    s[J][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
  }
  const s = stored();
  s[J].legislature_seats.total = 126;
  assert.strictEqual(C.buildPlan(s).problems.length, 1, 'seat total');
});

test('dry run writes nothing; a wrong hash writes nothing; the approved hash writes both documents, backs up, reads back; a rerun has nothing to do', async () => {
  const db = fakeDb(stored());
  const dry = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(db.writes(), 0);
  await assert.rejects(C.run({ args: args({ write: true, expectSha: '0'.repeat(64) }), db, verifyProject: async () => {}, log: quiet }), /does not match/);
  assert.strictEqual(db.writes(), 0);
  const res = await C.run({ args: args({ write: true, expectSha: dry.sha }), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(res.written, true);
  assert.strictEqual(db.writes(), 2);
  const backup = JSON.parse(fs.readFileSync(res.backup, 'utf8'));
  assert.strictEqual(backup.documents[J].leader_name, 'Christine Fréchette');
  assert.deepStrictEqual([db.store[J].leader_name, db.store[J].area_km2, db.store[T].salary.amount], ['Paul St-Pierre Plamondon', 1542056, 270120]);
  const again = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(again.ops.length, 0);
});

test('guards: the leader-profile sync keeps the new Premier, party, start date and biography; party label PQ; activity matches the new Premier and is never copied', () => {
  const qc = buildLeaderProfileRegistry().find((e) => e.id === 'CA-QC');
  assert.ok(qc, 'CA-QC in the leader-profile registry');
  for (const f of ['leader_name', 'leader_party', 'leader_since', 'leader_bio']) assert.ok(qc.verifiedFields.includes(f), f);
  const overlay = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'subnational-phase3b-overlay.json'), 'utf8'))['CA-QC'];
  assert.deepStrictEqual([overlay.leader_name, overlay.leader_party, overlay.leader_since], ['Paul St-Pierre Plamondon', 'Parti québécois', '2026-10-21']);
  assert.match(fs.readFileSync(path.join(__dirname, 'enrich-subnational-jurisdictions-phase3b.cjs'), 'utf8'), /'CA-QC': 'PQ',/);
  const cfg = getProvincialConfig('CA-QC');
  assert.strictEqual(cfg.copy_activity, false);
  assert.ok(cfg.leader_match.test('Paul St-Pierre Plamondon') && !cfg.leader_match.test('Christine Fréchette'));
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
