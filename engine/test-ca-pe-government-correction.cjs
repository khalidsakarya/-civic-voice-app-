/**
 * Tests for Prince Edward Island's government information correction (engine/correct-ca-pe-government.cjs): the plan, the refusals, and the
 * hash-gated write with backup and read-back. In-memory database only: zero Firestore, zero network.
 *
 *   node engine/test-ca-pe-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-pe-government.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

const J = 'subnational_jurisdictions/CA-PE';
const T = 'subnational_leader_transparency/CA-PE';
// Fields of the stored documents as read on 2026-12-19 (long values shortened).
const stored = () => ({
  [J]: {
    name: 'Prince Edward Island', capital: 'Charlottetown', leader_name: 'Rob Lantz', leader_party: 'Progressive Conservative', leader_party_short: 'PC', leader_since: '2026-02-09',
    leader_bio: 'Rob Lantz is a lifelong resident of Charlottetown-Brighton … He and his wife …', leader_office_contact: '159711-1779',
    deputy_leader_name: 'Antoinette Perry', deputy_leader_since: '2022', legislatureName: 'Prince Edward Island Legislative Assembly', area_km2: 5660,
    population: 176113, population_display: '170K', needs_manual_review: ['leader_party', 'leader_since', 'population'],
    legislature_seats: { total: 27, parties: [{ short: 'PC', seats: 22 }, { short: 'Liberal', seats: 3 }, { short: 'Green', seats: 2 }] },
  },
  [T]: {
    jurisdiction_id: 'CA-PE', sections_available: ['financial_disclosure'],
    contact_info: { offices: [{ type: 'premier', phone: '902-368-4400', address: 'PO Box 2000, Charlottetown PE C1A 7N8' }], premier_office: { phone: '902-368-4400', email: 'premier@gov.pe.ca' } },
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-pe-fix-')), ...extra });

test('plan: Lieutenant Governor Wassim Salamoun (2024, exact date and cabinet flagged for review, no whole-government verification date), Premier biography in own words (no family) and contact, 18/4/4/1 standings with seat chart fields, population, official name, review flags cleared, office contact as published; Premier, start date and other fields untouched; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const j = Object.fromEntries(ops.filter((o) => o.doc === J).map((o) => [o.field, o.to]));
  const t = Object.fromEntries(ops.filter((o) => o.doc === T).map((o) => [o.field, o.to]));
  assert.ok(/February 9, 2026/.test(j.leader_bio) && !/\d(st|nd|rd|th) Premier/.test(j.leader_bio), 'no unverified ordinal');
  assert.deepStrictEqual([j.deputy_leader_name, j.deputy_leader_since, j.deputy_leader_source_url], ['Wassim Salamoun', '2024', 'https://www.lgpei.ca/']);
  assert.ok(!/October 17/.test(j.deputy_leader_bio), 'unconfirmed installation date not used');
  assert.ok(!('government_info_verified_at' in j), 'no whole-government verification date while the cabinet is unverified');
  assert.ok(!('cabinet' in j), 'cabinet unchanged until an official cabinet page is saved');
  assert.ok(!/wife|Kelly|sons|Brodie|Ronan/.test(j.leader_bio), 'no family members');
  assert.strictEqual(j.leader_office_contact, '902-368-4400 · premier@gov.pe.ca');
  for (const f of ['leader_name', 'leader_since', 'leader_party', 'leader_party_short', 'deputy_leader_title', 'name', 'capital', 'area_km2']) assert.ok(!(f in j), `${f} is kept`);
  assert.strictEqual(j.population, 183586);
  assert.deepStrictEqual(j.legislature_party_breakdown.map((p) => [p.name, p.seats]), [['PC', 18], ['Liberal', 4], ['Green', 4], ['Independent', 1]]);
  assert.deepStrictEqual([j.legislature_total_seats, j.legislature_seats.total, j.legislature_seats.parties.reduce((a, p) => a + p.seats, 0)], [27, 27, 27]);
  assert.strictEqual(j.legislatureName, 'Legislative Assembly of Prince Edward Island');
  assert.deepStrictEqual(j.needs_manual_review, ['cabinet', 'deputy_leader_since']);
  assert.strictEqual(t.contact_info.premier_office.address, 'Office of the Premier, 5th Floor South, Shaw Building, 95 Rochford Street, PO Box 2000, Charlottetown, PE C1A 7N8');
  for (const [field, value] of [['leader_name', 'Someone Else'], ['leader_since', '2025-02-21'], ['deputy_leader_name', 'Someone Else']]) {
    const s = stored();
    s[J][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
  }
  const s = stored();
  s[J].legislature_seats.total = 28;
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
