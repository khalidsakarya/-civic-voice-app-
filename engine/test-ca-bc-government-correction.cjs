/**
 * Tests for British Columbia's government information correction (engine/correct-ca-bc-government.cjs): the plan, the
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

const C = require('./correct-ca-bc-government.cjs');
const { buildLeaderProfileRegistry } = require('./lib/subnational-leader-profile-registry.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

// Fields of the stored documents as read on 2026-12-17 (long values shortened).
const stored = () => ({
  'subnational_jurisdictions/CA-BC': {
    name: 'British Columbia', leader_name: 'David Eby', leader_party: 'NDP', leader_party_short: 'NDP', leader_since: '2022-11-18',
    leader_bio: 'Former civil liberties lawyer and housing minister David Eby succeeded John Horgan as Premier in 2022 …',
    deputy_leader_name: 'Janet Austin', deputy_leader_title: 'Lieutenant Governor', deputy_leader_since: '2018', deputy_leader_party: 'Crown Representative',
    cabinet: [{ name: 'David Eby', role: 'premier', title: 'Premier' }], population: 5787391, population_display: '5.3M',
    needs_manual_review: ['leader_party', 'leader_since', 'population'], capital: 'Victoria',
    legislature_seats: { total: 93, parties: [{ seats: 47, short: 'NDP', governing: true, name: 'BC New Democratic Party' }], source_url: 'https://www.leg.bc.ca/' },
  },
  'subnational_leader_transparency/CA-BC': {
    jurisdiction_id: 'CA-BC', regulatory_body: 'Conflict of Interest Commissioner (BC Legislature)',
    declared_assets: { rows: [{ source_url: 'https://www.leg.bc.ca/…/EBY%202025.pdf' }] },
    stock_holdings: { rows: [{ source_url: 'https://www.leg.bc.ca/…/EBY%202025.pdf' }] },
    salary: { amount: '109838.62', period: 'MLA additional salary — Premier' },
    recent_official_activity: [{ title: 'Premier’s statement on Komagata Maru Remembrance Day', date: 'Sat, 23 May 2026' }],
    sections_available: ['salary', 'financial_disclosure', 'stock_holdings', 'recent_official_activity', 'declared_assets', 'gifts_hospitality', 'lobbying_records'],
    contact_info: { premier_office: { phone: '250-387-1715' }, offices: [{ type: 'premier', phone: '250-387-1715' }] },
    financial_disclosure: { status: 'official_framework' },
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-bc-fix-')), ...extra });

test('plan: Premier Doerkson, Lieutenant Governor Cocchia, 25-member cabinet, population, 64/27/2 standings, contacts; Eby disclosures, activity and salary removed; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const to = Object.fromEntries(ops.map((o) => [`${o.doc.split('/')[0]}.${o.field}`, o.to]));
  const J = (f) => to[`subnational_jurisdictions.${f}`];
  const T = (f) => to[`subnational_leader_transparency.${f}`];
  assert.deepStrictEqual([J('leader_name'), J('leader_party_short'), J('leader_since')], ['Lorne Doerkson', 'Conservative', '2026-11-20']);
  assert.ok(!/Eby/.test(J('leader_bio')));
  assert.deepStrictEqual([J('deputy_leader_name'), J('deputy_leader_since')], ['Wendy Cocchia', '2025-01-30']);
  assert.strictEqual(J('cabinet').length, 25);
  assert.strictEqual(J('cabinet').filter((m) => m.role === 'minister_of_state').length, 6);
  assert.strictEqual(J('population'), 5717969);
  assert.deepStrictEqual(J('legislature_party_breakdown').map((p) => p.seats), [64, 27, 2]);
  assert.deepStrictEqual(J('legislature_seats').parties.map((p) => p.seats), [64, 27, 2]);
  assert.deepStrictEqual(J('needs_manual_review'), []);
  assert.strictEqual(T('contact_info').premier_office.fax, '250-387-0087');
  for (const f of ['declared_assets', 'stock_holdings', 'recent_official_activity', 'salary']) assert.strictEqual(T(f), null, f);
  assert.deepStrictEqual(T('sections_available'), ['financial_disclosure', 'gifts_hospitality', 'lobbying_records']);
  for (const f of ['name', 'capital', 'deputy_leader_party', 'regulatory_body', 'financial_disclosure']) assert.ok(!ops.some((o) => o.field === f), f);
  for (const [field, value] of [['leader_name', 'Someone Else'], ['deputy_leader_name', 'Someone Else']]) {
    const s = stored();
    s['subnational_jurisdictions/CA-BC'][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
  }
  const s = stored();
  s['subnational_jurisdictions/CA-BC'].legislature_seats.total = 87;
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
  assert.strictEqual(db.store['subnational_jurisdictions/CA-BC'].leader_name, 'Lorne Doerkson');
  assert.strictEqual(db.store['subnational_jurisdictions/CA-BC'].capital, 'Victoria');
  const again = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(again.ops.length, 0);
});

test('overlay guard: the sync keeps Premier Doerkson, his start date and the corrected biography', () => {
  const bc = buildLeaderProfileRegistry().find((e) => e.id === 'CA-BC');
  assert.ok(bc, 'CA-BC in the leader-profile registry');
  for (const f of ['leader_name', 'leader_since', 'leader_bio']) assert.ok(bc.verifiedFields.includes(f), f);
  const o = require('./data/subnational-phase3b-overlay.json')['CA-BC'];
  assert.deepStrictEqual([o.leader_name, o.leader_since, o.leader_party], [C.JUR_FIELDS.leader_name, C.JUR_FIELDS.leader_since, C.JUR_FIELDS.leader_party]);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
