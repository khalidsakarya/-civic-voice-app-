/**
 * Tests for New Brunswick's government information correction (engine/correct-ca-nb-government.cjs): the plan, the
 * refusals, the hash-gated two-document write with backup and read-back, and the overlay guard. In-memory database
 * only: zero Firestore, zero network.
 *
 *   node engine/test-ca-nb-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-nb-government.cjs');
const { buildLeaderProfileRegistry } = require('./lib/subnational-leader-profile-registry.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

const J = 'subnational_jurisdictions/CA-NB';
const T = 'subnational_leader_transparency/CA-NB';
// Fields of the stored documents as read on 2026-12-17 (long values shortened).
const stored = () => ({
  [J]: {
    name: 'New Brunswick', capital: 'Fredericton', leader_name: 'Susan Holt', leader_party: 'Liberal', leader_party_short: 'Lib',
    leader_since: '2024-11-02', leader_bio: 'Susan Holt became the 35th Premier of New Brunswick …', leader_salary: 'C$187,920',
    deputy_leader_name: 'Brenda L. Murphy', deputy_leader_title: 'Lieutenant Governor', deputy_leader_since: '2019',
    deputy_leader_bio: 'Brenda L. Murphy was appointed Lieutenant Governor of New Brunswick in 2019 …',
    cabinet: [{ name: 'Susan Holt', role: 'premier', title: 'Premier' }, { name: 'Alyson Townsend', role: 'minister', title: 'Minister of Post-Secondary Education, Training and Labour' }],
    population: 847198, population_display: '820K', needs_manual_review: ['leader_party', 'population'],
    legislature_seats: { total: 49, vacant: 0, source_url: 'https://www.legnb.ca/en/members/current', parties: [{ short: 'Liberal', seats: 31 }, { short: 'PC', seats: 16 }, { short: 'Green', seats: 2 }] },
  },
  [T]: {
    leader_name: 'Susan Holt',
    contact_info: { fetched_at: '2026-05-23T20:39:12.079Z', offices: [{ type: 'premier', phone: '506-453-2144', address: 'P.O. Box 6000, Fredericton NB E3B 5H1' }], premier_office: { phone: '506-453-2144', email: 'premier@gnb.ca' } },
    recent_official_activity: [{ title: 'Skip to main content', url: 'https://gnb.ca/en/org/office-of-the-premier.html#main', date: '' }],
    sections_available: ['financial_disclosure', 'recent_official_activity', 'lobbying_records'],
    financial_disclosure: { note: 'kept' },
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-nb-fix-')), ...extra });

test('plan: Premier kept; Imbeault, Liberal label, 19-member cabinet, population, 31/16/2 standings, address, junk activity removed; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const to = (doc) => Object.fromEntries(ops.filter((o) => o.doc === doc).map((o) => [o.field, o.to]));
  const j = to(J);
  const t = to(T);
  for (const f of ['leader_name', 'leader_since', 'leader_bio', 'leader_salary', 'deputy_leader_title', 'name', 'capital', 'legislature_seats']) assert.ok(!(f in j), `${f} is kept`);
  assert.deepStrictEqual([j.leader_party_short, j.deputy_leader_name, j.deputy_leader_since], ['Liberal', 'Louise Imbeault', '2025-01-22']);
  assert.ok(/33rd Lieutenant Governor/.test(j.deputy_leader_bio) && !/Murphy/.test(j.deputy_leader_bio));
  assert.strictEqual(j.cabinet.length, 19);
  assert.strictEqual(new Set(j.cabinet.map((m) => m.name)).size, 19);
  assert.strictEqual(j.cabinet.find((m) => m.name === 'Alyson Townsend').title, 'Minister responsible for Labour');
  assert.strictEqual(j.population, 886694);
  assert.deepStrictEqual(j.legislature_party_breakdown.map((p) => [p.name, p.seats]), [['Liberal', 31], ['PC', 16], ['Green', 2]]);
  assert.deepStrictEqual(j.needs_manual_review, []);
  assert.ok(/675 King Street/.test(t.contact_info.premier_office.address));
  assert.ok(/PO Box 6000/.test(t.contact_info.offices[0].address));
  assert.deepStrictEqual([t.recent_official_activity, t.sections_available], [null, ['financial_disclosure', 'lobbying_records']]);
  assert.ok(!('financial_disclosure' in t));
  for (const [field, value] of [['leader_name', 'Someone Else'], ['leader_since', '2024'], ['deputy_leader_name', 'Someone Else']]) {
    const s = stored();
    s[J][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
  }
  const s = stored();
  s[J].legislature_seats.total = 55;
  assert.strictEqual(C.buildPlan(s).problems.length, 1, 'seat total');
  const missing = stored();
  delete missing[T];
  assert.strictEqual(C.buildPlan(missing).problems.length, 1, 'transparency document');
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
  assert.deepStrictEqual([db.store[J].leader_name, db.store[J].leader_salary, db.store[T].financial_disclosure.note], ['Susan Holt', 'C$187,920', 'kept']);
  const again = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(again.ops.length, 0);
});

test('overlay guard: the sync keeps Premier Holt, her party and start date', () => {
  const nb = buildLeaderProfileRegistry().find((e) => e.id === 'CA-NB');
  assert.ok(nb, 'CA-NB in the leader-profile registry');
  for (const f of ['leader_name', 'leader_party', 'leader_since']) assert.ok(nb.verifiedFields.includes(f), f);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
