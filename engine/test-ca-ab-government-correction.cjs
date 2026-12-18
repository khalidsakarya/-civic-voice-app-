/**
 * Tests for Alberta's government information correction (engine/correct-ca-ab-government.cjs): the plan, the
 * refusals, the hash-gated two-document write with backup and read-back, and the overlay guard. In-memory database
 * only: zero Firestore, zero network.
 *
 *   node engine/test-ca-ab-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-ab-government.cjs');
const { buildLeaderProfileRegistry } = require('./lib/subnational-leader-profile-registry.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

const J = 'subnational_jurisdictions/CA-AB';
const T = 'subnational_leader_transparency/CA-AB';
const ACTIVITY = [{ title: 'Premier’s address to the province', url: 'https://www.alberta.ca/announcements.cfm?xID=9622100359804-AAFD-3DCF-FD789FEBD21FA946', date: '' }];
// Fields of the stored documents as read on 2026-12-18 (long values shortened).
const stored = () => ({
  [J]: {
    name: 'Alberta', capital: 'Edmonton', leader_name: 'Danielle Smith', leader_party: 'United Conservative Party', leader_party_short: 'UCP',
    leader_since: '2022-10-11', leader_bio: 'Former radio host and Wildrose Party leader Danielle Smith won the UCP leadership …',
    deputy_leader_name: 'Salma Lakhani', deputy_leader_title: 'Lieutenant Governor', deputy_leader_since: '2020',
    deputy_leader_bio: 'Salma Lakhani was appointed Lieutenant Governor of Alberta in 2020 … A physician and philanthropist …',
    cabinet: [{ name: 'Danielle Smith', role: 'premier', title: 'Premier; Minister of Intergovernmental and International Relations' }],
    population: 4939592, population_display: '4.6M', needs_manual_review: ['population'], area_km2: 661848,
    legislature_seats: { total: 87, vacant: 0, parties: [{ short: 'UCP', seats: 49 }, { short: 'NDP', seats: 38 }] },
  },
  [T]: {
    contact_info: { fetched_at: '2026-05-23T20:39:12.079Z', offices: [{ type: 'premier', phone: '780-427-2711', address: '9th Fl., Federal Building, 9820 107 St NW, Edmonton AB T5K 2B6' }], premier_office: { phone: '780-427-2711', email: 'premier@gov.ab.ca' } },
    recent_official_activity: ACTIVITY,
    sections_available: ['financial_disclosure', 'recent_official_activity'],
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-ab-fix-')), ...extra });

test('plan: Premier kept; biographies, LG date, 26-member cabinet, population, 45/39/1/2 standings, contacts; activity kept; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const to = (doc) => Object.fromEntries(ops.filter((o) => o.doc === doc).map((o) => [o.field, o.to]));
  const j = to(J);
  const t = to(T);
  for (const f of ['leader_name', 'leader_party', 'leader_party_short', 'leader_since', 'deputy_leader_name', 'name', 'capital', 'area_km2']) assert.ok(!(f in j), `${f} is kept`);
  assert.ok(/19th Premier/.test(j.leader_bio) && /Brooks-Medicine Hat/.test(j.leader_bio));
  assert.ok(/Clinical Biochemistry/.test(j.deputy_leader_bio) && !/physician/.test(j.deputy_leader_bio));
  assert.strictEqual(j.deputy_leader_since, '2020-08-26');
  assert.strictEqual(j.cabinet.length, 26);
  assert.strictEqual(new Set(j.cabinet.map((m) => m.name)).size, 26);
  assert.deepStrictEqual(j.cabinet.filter((m) => m.role === 'associate_minister').map((m) => m.name), ['Muhammad Yaseen']);
  assert.strictEqual(j.population, 5117816);
  assert.deepStrictEqual(j.legislature_party_breakdown.map((p) => [p.name, p.seats]), [['UCP', 45], ['NDP', 39], ['Progressive Tory Party', 1], ['Vacant', 2]]);
  assert.deepStrictEqual([j.legislature_seats.total, j.legislature_seats.vacant, j.legislature_seats.parties.reduce((a, p) => a + p.seats, 0)], [87, 2, 85]);
  assert.deepStrictEqual(j.needs_manual_review, []);
  assert.ok(/307 Legislature Building/.test(t.contact_info.premier_office.address));
  assert.ok(!('recent_official_activity' in t) && !('sections_available' in t), 'activity kept');
  for (const [field, value] of [['leader_name', 'Someone Else'], ['leader_party', 'Wildrose'], ['leader_since', '2022'], ['deputy_leader_name', 'Someone Else']]) {
    const s = stored();
    s[J][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
  }
  const s = stored();
  s[J].legislature_seats.total = 83;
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
  assert.ok(fs.existsSync(res.backup));
  assert.deepStrictEqual([db.store[J].leader_name, db.store[J].area_km2, db.store[T].recent_official_activity], ['Danielle Smith', 661848, ACTIVITY]);
  const again = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(again.ops.length, 0);
});

test('overlay guard: the sync keeps Premier Smith, her party, start date and the official biography', () => {
  const ab = buildLeaderProfileRegistry().find((e) => e.id === 'CA-AB');
  assert.ok(ab, 'CA-AB in the leader-profile registry');
  for (const f of ['leader_name', 'leader_party', 'leader_since', 'leader_bio']) assert.ok(ab.verifiedFields.includes(f), f);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
