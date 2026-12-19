/**
 * Tests for Yukon's government information correction (engine/correct-ca-yt-government.cjs): the plan, the refusals, and the
 * hash-gated write with backup and read-back. In-memory database only: zero Firestore, zero network.
 *
 *   node engine/test-ca-yt-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-yt-government.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

const J = 'subnational_jurisdictions/CA-YT';
const T = 'subnational_leader_transparency/CA-YT';
// Fields of the stored documents as read on 2026-12-19 (long values shortened).
const stored = () => ({
  [J]: {
    name: 'Yukon', capital: 'Whitehorse', leader_name: 'Currie Dixon', leader_party: 'Yukon Party', leader_since: '2025-11-22', leaderTitle: 'Premier',
    deputy_leader_name: 'Angélique Bernard', deputy_leader_title: 'Commissioner', deputy_leader_since: '2020', deputy_leader_bio: 'Angélique Bernard serves as Commissioner of Yukon, appointed in 2020 …',
    legislatureName: 'Yukon Legislative Assembly', cabinet: C.CABINET.map((m) => ({ ...m, title: 'Old title' })), area_km2: 482443,
    population: 46655, population_display: '43K', needs_manual_review: ['leader_party', 'population'],
    legislature_seats: { total: 21, parties: [{ short: 'Yukon Party', seats: 14 }, { short: 'NDP', seats: 6 }, { short: 'Liberal', seats: 1 }] },
  },
  [T]: {
    jurisdiction_id: 'CA-YT', salary: { amount: 1 }, sections_available: ['financial_disclosure'],
    contact_info: { fetched_at: 'x', offices: [{ type: 'premier', phone: '867-393-7100', address: '2071 Second Ave, Whitehorse YT Y1A 2C6' }], premier_office: { phone: '867-393-7100', email: 'premier@gov.yk.ca', mailing: 'Office of the Premier, 2071 Second Ave, Whitehorse YT Y1A 2C6' } },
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-yt-fix-')), ...extra });

test('plan: Commissioner Adeline Webber (2023, own-words biography, no family), Premier biography, 9 cabinet members as published, 14/6/1 standings with seat chart fields, population; email premier@yukon.ca with phone and address kept; Premier, start date, name and other fields untouched; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const j = Object.fromEntries(ops.filter((o) => o.doc === J).map((o) => [o.field, o.to]));
  const t = Object.fromEntries(ops.filter((o) => o.doc === T).map((o) => [o.field, o.to]));
  assert.deepStrictEqual([j.deputy_leader_name, j.deputy_leader_since], ['Adeline Webber', '2023']);
  assert.ok(/37th Commissioner/.test(j.deputy_leader_bio) && /12th Premier/.test(j.leader_bio));
  assert.ok(!/June 9/.test(j.deputy_leader_bio), 'unverified swearing-in date not used');
  for (const f of ['leader_name', 'leader_since', 'leader_party', 'deputy_leader_title', 'legislatureName', 'name', 'capital', 'area_km2']) assert.ok(!(f in j), `${f} is kept`);
  assert.deepStrictEqual(j.cabinet.map((m) => m.name), C.CABINET.map((m) => m.name));
  assert.strictEqual(j.cabinet.length, 9);
  assert.strictEqual(j.cabinet[8].title, "Minister of Justice and Attorney General; Minister responsible for the French Language Services Directorate; Minister responsible for the Women and Gender Equity Directorate; Minister responsible for the Workers' Safety and Compensation Board");
  assert.strictEqual(j.population, 50602);
  assert.deepStrictEqual(j.legislature_party_breakdown.map((p) => [p.name, p.seats]), [['Yukon Party', 14], ['NDP', 6], ['Liberal', 1]]);
  assert.deepStrictEqual([j.legislature_total_seats, j.legislature_seats.total, j.legislature_seats.vacant], [21, 21, 0]);
  assert.deepStrictEqual(j.needs_manual_review, []);
  const p = t.contact_info.premier_office;
  assert.deepStrictEqual([p.email, p.phone, p.mailing, t.contact_info.offices[0].address], ['premier@yukon.ca', '867-393-7100', 'Office of the Premier, 2071 Second Ave, Whitehorse YT Y1A 2C6', '2071 Second Ave, Whitehorse YT Y1A 2C6']);
  assert.deepStrictEqual(Object.keys(t), ['contact_info']);
  for (const [field, value] of [['leader_name', 'Someone Else'], ['deputy_leader_name', 'Someone Else']]) {
    const s = stored();
    s[J][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
  }
  const s = stored();
  s[J].legislature_seats.total = 19;
  assert.strictEqual(C.buildPlan(s).problems.length, 1, 'seat total');
  const u = stored();
  u[J].cabinet.push({ name: 'Former Minister', role: 'minister', title: 'x' });
  assert.deepStrictEqual(C.buildPlan(u).problems, [`${J}: stored cabinet members not on the official cabinet page: Former Minister`]);
});

test('dry run writes nothing; a wrong hash writes nothing; the approved hash writes, backs up, reads back; a rerun has nothing to do', async () => {
  const db = fakeDb(stored());
  const dry = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(db.writes(), 0);
  await assert.rejects(C.run({ args: args({ write: true, expectSha: '0'.repeat(64) }), db, verifyProject: async () => {}, log: quiet }), /does not match/);
  assert.strictEqual(db.writes(), 0);
  const res = await C.run({ args: args({ write: true, expectSha: dry.sha }), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(res.written, true);
  assert.strictEqual(db.writes(), 2);
  assert.ok(JSON.parse(fs.readFileSync(res.backup, 'utf8')).documents[J]);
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
