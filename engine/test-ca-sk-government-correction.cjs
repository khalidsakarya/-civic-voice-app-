/**
 * Tests for Saskatchewan's government information correction (engine/correct-ca-sk-government.cjs): the plan, the
 * refusals, and the hash-gated write with backup and read-back. In-memory database only: zero Firestore, zero network.
 *
 *   node engine/test-ca-sk-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-sk-government.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

const J = 'subnational_jurisdictions/CA-SK';
// The 18 stored members (shortened titles, as stored on 2026-12-18), in stored order.
const CABINET = Object.keys(C.CABINET_TITLES).map((name, i) => ({ title: `Old title ${i}`, name, role: i === 0 ? 'premier' : 'minister' }));
// Fields of the stored document as read on 2026-12-18 (long values shortened).
const stored = () => ({
  [J]: {
    name: 'Saskatchewan', capital: 'Regina', leader_name: 'Scott Moe', leader_party: 'Saskatchewan Party', leader_party_short: 'Sask. Party', leader_since: '2018-02-02',
    deputy_leader_name: 'Russell Mirasty', deputy_leader_title: 'Lieutenant Governor', deputy_leader_since: '2019',
    deputy_leader_bio: 'Russell Mirasty was appointed Lieutenant Governor of Saskatchewan in 2019 …',
    legislatureName: 'Saskatchewan Legislative Assembly', cabinet: CABINET.map((m) => ({ ...m })),
    population: 1220553, population_display: '1.2M', needs_manual_review: ['leader_party', 'leader_since', 'population'], area_km2: 651036,
    legislature_seats: { total: 61, vacant: 0, parties: [{ short: 'Sask Party', seats: 34, governing: true }, { short: 'NDP', seats: 27 }] },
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-sk-fix-')), ...extra });

test('plan: Lieutenant Governor McIntyre (installed 2025-01-31, own-words biography from her official page, former LG removed), 33/26/2 standings with seat chart fields, every portfolio from the official cabinet page (same 18 people, order and roles kept, Martens not added), population, official name; Premier and contacts untouched; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const j = Object.fromEntries(ops.map((o) => [o.field, o.to]));
  assert.deepStrictEqual([j.deputy_leader_name, j.deputy_leader_since, j.deputy_leader_source_url], ['Bernadette McIntyre', '2025-01-31', 'https://www.ltgov.sk.ca/her-honour-bernadette-mcintyre']);
  assert.ok(/Bernadette McIntyre/.test(j.deputy_leader_bio) && /24th Lieutenant Governor/.test(j.deputy_leader_bio) && /January 31, 2025/.test(j.deputy_leader_bio));
  assert.ok(!/Mirasty|2019|Rich|Lisa|Shawn/.test(j.deputy_leader_bio), 'no former LG, no family members');
  for (const f of ['leader_name', 'leader_party', 'leader_party_short', 'leader_since', 'leader_bio', 'name', 'capital', 'area_km2', 'deputy_leader_title']) assert.ok(!(f in j), `${f} is kept`);
  assert.deepStrictEqual(j.cabinet, CABINET.map((m) => ({ ...m, title: C.CABINET_TITLES[m.name] })));
  assert.strictEqual(j.cabinet.length, 18);
  assert.ok(!j.cabinet.some((m) => m.name === 'Jamie Martens'));
  assert.deepStrictEqual(Object.keys(j.cabinet[0]), ['title', 'name', 'role']);
  assert.strictEqual(j.cabinet[0].title, 'Premier of Saskatchewan, President of the Executive Council, Minister of Intergovernmental Affairs');
  assert.strictEqual(j.population, 1281014);
  assert.deepStrictEqual(j.legislature_party_breakdown.map((p) => [p.name, p.seats]), [['Sask. Party', 33], ['NDP', 26], ['Independent', 2]]);
  assert.deepStrictEqual([j.legislature_total_seats, j.legislature_seats.total, j.legislature_seats.vacant, j.legislature_seats.parties.reduce((a, p) => a + p.seats, 0)], [61, 61, 0, 61]);
  assert.strictEqual(j.legislatureName, 'Legislative Assembly of Saskatchewan');
  assert.deepStrictEqual(j.needs_manual_review, ['leader_party', 'leader_since']);
  for (const [field, value] of [['leader_name', 'Someone Else'], ['deputy_leader_name', 'Someone Else']]) {
    const s = stored();
    s[J][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
  }
  const s = stored();
  s[J].legislature_seats.total = 58;
  assert.strictEqual(C.buildPlan(s).problems.length, 1, 'seat total');
  for (const change of [(c) => c.pop(), (c) => c.push({ name: 'Jamie Martens', role: 'minister', title: 'Provincial Secretary' }), (c) => { c[3] = { ...c[3], name: 'Someone Else' }; }]) {
    const t = stored();
    change(t[J].cabinet);
    assert.deepStrictEqual(C.buildPlan(t).problems, [`${J}: stored cabinet members differ from the official cabinet page`]);
  }
});

test('dry run writes nothing; a wrong hash writes nothing; the approved hash writes, backs up, reads back; a rerun has nothing to do', async () => {
  const db = fakeDb(stored());
  const dry = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(db.writes(), 0);
  await assert.rejects(C.run({ args: args({ write: true, expectSha: '0'.repeat(64) }), db, verifyProject: async () => {}, log: quiet }), /does not match/);
  assert.strictEqual(db.writes(), 0);
  const res = await C.run({ args: args({ write: true, expectSha: dry.sha }), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(res.written, true);
  assert.strictEqual(db.writes(), 1);
  const backup = JSON.parse(fs.readFileSync(res.backup, 'utf8'));
  assert.strictEqual(backup.documents[J].deputy_leader_name, 'Russell Mirasty');
  assert.deepStrictEqual([db.store[J].deputy_leader_name, db.store[J].leader_name, db.store[J].area_km2, db.store[J].cabinet.length], ['Bernadette McIntyre', 'Scott Moe', 651036, 18]);
  const again = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(again.ops.length, 0);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
