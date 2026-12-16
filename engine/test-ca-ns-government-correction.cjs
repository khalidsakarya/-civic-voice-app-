/**
 * Tests for the Nova Scotia government information correction (engine/correct-ca-ns-government.cjs): the plan, the
 * refusals, the hash-gated write with backup and read-back, and the overlay guard that keeps the sync from replacing
 * the corrected biography. In-memory database only: zero Firestore, zero network.
 *
 *   node engine/test-ca-ns-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-ns-government.cjs');
const { buildLeaderProfileRegistry } = require('./lib/subnational-leader-profile-registry.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

// Fields of the stored documents as read on 2026-12-16 (long values shortened).
const stored = () => ({
  'subnational_jurisdictions/CA-NS': {
    name: 'Nova Scotia', leader_name: 'Tim Houston', leader_party: 'Progressive Conservative', leader_party_short: 'PC', leader_since: '2021-08-31',
    leader_bio: 'Tim Houston - Premier of Nova Scotia Skip to main content Honourable Tim Houston … Biography Image …',
    deputy_leader_name: 'Arthur J. LeBlanc', deputy_leader_since: '2017', deputy_leader_bio: 'Arthur J. LeBlanc was appointed …',
    cabinet: [{ name: 'Tim Houston', role: 'premier', title: 'Premier' }], population: 1041286, population_display: '1.0M',
    needs_manual_review: ['leader_party', 'population'], legislature_seats: { total: 55 },
  },
  'subnational_leader_transparency/CA-NS': {
    jurisdiction_id: 'CA-NS', salary: { amount: 235362.96, period: '2025 rates', currency: 'CAD' },
    contact_info: { premier_office: { phone: '902-424-6600' } }, data_status: 'partial',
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-ns-fix-')), ...extra });

test('plan: Lieutenant Governor, biography, 23-member cabinet, population and review flags; other fields untouched', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const to = Object.fromEntries(ops.map((o) => [`${o.doc.split('/')[0]}.${o.field}`, o.to]));
  assert.strictEqual(to['subnational_jurisdictions.deputy_leader_name'], 'Mike Savage');
  assert.strictEqual(to['subnational_jurisdictions.deputy_leader_since'], '2024-12-13');
  assert.ok(!/Skip to main content|Image/.test(to['subnational_jurisdictions.leader_bio']));
  assert.strictEqual(to['subnational_jurisdictions.cabinet'].length, 23);
  assert.strictEqual(to['subnational_jurisdictions.cabinet'].filter((m) => /Minister of Energy/.test(m.title)).map((m) => m.name).join(), 'Tim Houston');
  assert.ok(!to['subnational_jurisdictions.cabinet'].some((m) => /MacLeod/.test(m.name)));
  assert.strictEqual(to['subnational_jurisdictions.population'], 1103419);
  assert.deepStrictEqual(to['subnational_jurisdictions.needs_manual_review'], []);
  assert.strictEqual(to['subnational_jurisdictions.government_info_verified_at'], C.VERIFIED_ON);
  assert.strictEqual(to['subnational_leader_transparency.salary'].amount, 235362.96);
  assert.ok(!/\d{4}/.test(to['subnational_leader_transparency.salary'].period));
  for (const f of ['leader_name', 'leader_since', 'leader_party', 'legislature_seats', 'name']) assert.ok(!ops.some((o) => o.field === f), f);
});

test('refuses when the stored Premier, Lieutenant Governor, party or salary is not what was checked', () => {
  for (const [field, value] of [['leader_name', 'Someone Else'], ['deputy_leader_name', 'Someone Else'], ['leader_party', 'Liberal']]) {
    const s = stored();
    s['subnational_jurisdictions/CA-NS'][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
  }
  const s = stored();
  s['subnational_leader_transparency/CA-NS'].salary.amount = 1;
  assert.strictEqual(C.buildPlan(s).problems.length, 1);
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
  assert.strictEqual(db.store['subnational_jurisdictions/CA-NS'].deputy_leader_name, 'Mike Savage');
  assert.deepStrictEqual(db.store['subnational_jurisdictions/CA-NS'].legislature_seats, { total: 55 });
  const again = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(again.ops.length, 0);
});

test('overlay guard: the leader-profile sync keeps the corrected Nova Scotia name, start date and biography', () => {
  const ns = buildLeaderProfileRegistry().find((e) => e.id === 'CA-NS');
  assert.ok(ns, 'CA-NS in the leader-profile registry');
  for (const f of ['leader_name', 'leader_since', 'leader_bio']) assert.ok(ns.verifiedFields.includes(f), f);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
