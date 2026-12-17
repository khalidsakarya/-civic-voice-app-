/**
 * Tests for Ontario's government information correction (engine/correct-ca-on-government.cjs): the plan, the
 * refusals, the hash-gated write with backup and read-back, and the overlay guard. In-memory database only: zero
 * Firestore, zero network.
 *
 *   node engine/test-ca-bc-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-on-government.cjs');
const { buildLeaderProfileRegistry } = require('./lib/subnational-leader-profile-registry.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

// Fields of the stored document as read on 2026-12-17 (long values shortened).
const stored = () => ({
  'subnational_jurisdictions/CA-ON': {
    name: 'Ontario', capital: 'Toronto', leader_name: 'Doug Ford', leader_party: 'Progressive Conservative Party of Ontario', leader_party_short: 'PC',
    leader_since: '2018-06-29', leader_bio: 'Doug Ford is the Premier of Ontario. He was also elected as the',
    leader_office_contact: 'Tel: 416-325-1941 · Email: Premier@ontario.ca',
    deputy_leader_name: 'Edith Dumont', deputy_leader_title: 'Lieutenant Governor', deputy_leader_since: '2023', deputy_leader_party: 'Crown Representative',
    deputy_leader_bio: 'Edith Dumont was appointed … A senior public servant and linguist …',
    cabinet: [{ name: 'Doug Ford', role: 'premier', title: 'Premier of Ontario' }, { name: 'Stan Cho', role: 'minister', title: 'Minister of Tourism, Culture and Gaming' }],
    population: 16258260, population_display: '16.3M', needs_manual_review: ['leader_party', 'leader_since', 'population'],
    legislature_seats: { total: 124, vacant: 1, fetched_at: '2026-05-23T18:02:12.062Z', source_url: 'https://www.ola.org/en/members/current', parties: [{ short: 'PC', governing: true, seats: 79, name: 'Progressive Conservative Party of Ontario' }, { short: 'NDP', governing: false, seats: 26, name: 'New Democratic Party of Ontario' }] },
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-on-fix-')), ...extra });
const J = 'subnational_jurisdictions/CA-ON';

test('plan: Premier kept, biographies completed, 36-member cabinet, population, 79/27/14/2/2 standings, flags cleared; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const to = Object.fromEntries(ops.map((o) => [o.field, o.to]));
  for (const f of ['leader_name', 'leader_party', 'leader_party_short', 'leader_since', 'deputy_leader_name', 'deputy_leader_since', 'leader_office_contact', 'name', 'capital']) assert.ok(!(f in to), `${f} is kept`);
  assert.ok(/Etobicoke North/.test(to.leader_bio) && to.leader_bio.endsWith('.'));
  assert.ok(/first Franco-Ontarian/.test(to.deputy_leader_bio) && !/linguist/.test(to.deputy_leader_bio));
  assert.strictEqual(to.cabinet.length, 36);
  assert.strictEqual(to.cabinet.filter((m) => m.role === 'associate_minister').length, 8);
  assert.strictEqual(new Set(to.cabinet.map((m) => m.name)).size, 36);
  assert.strictEqual(to.population, 16283081);
  assert.deepStrictEqual(to.legislature_party_breakdown.map((p) => p.seats), [79, 27, 14, 2, 2]);
  assert.deepStrictEqual([to.legislature_seats.vacant, to.legislature_seats.parties.reduce((a, p) => a + p.seats, 0)], [0, 124]);
  assert.deepStrictEqual(to.needs_manual_review, []);
  for (const [field, value] of [['leader_name', 'Someone Else'], ['leader_since', '2018'], ['deputy_leader_name', 'Someone Else']]) {
    const s = stored();
    s[J][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
  }
  const s = stored();
  s[J].legislature_seats.total = 107;
  assert.strictEqual(C.buildPlan(s).problems.length, 1, 'seat total');
});

test('dry run writes nothing; a wrong hash writes nothing; the approved hash writes, backs up, reads back; a rerun has nothing to do', async () => {
  const db = fakeDb(stored());
  const dry = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(db.writes(), 0);
  await assert.rejects(C.run({ args: args({ write: true, expectSha: '0'.repeat(64) }), db, verifyProject: async () => {}, log: quiet }), /does not match/);
  assert.strictEqual(db.writes(), 0);
  const res = await C.run({ args: args({ write: true, expectSha: dry.sha }), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(res.written, true);
  assert.ok(fs.existsSync(res.backup));
  assert.deepStrictEqual([db.store[J].leader_name, db.store[J].leader_office_contact], ['Doug Ford', 'Tel: 416-325-1941 · Email: Premier@ontario.ca']);
  const again = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(again.ops.length, 0);
});

test('overlay guard: the sync keeps Premier Ford, his party, start date and the completed biography', () => {
  const on = buildLeaderProfileRegistry().find((e) => e.id === 'CA-ON');
  assert.ok(on, 'CA-ON in the leader-profile registry');
  for (const f of ['leader_name', 'leader_party', 'leader_since', 'leader_bio']) assert.ok(on.verifiedFields.includes(f), f);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
