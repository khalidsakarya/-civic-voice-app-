/**
 * Tests for Newfoundland and Labrador's government information correction (engine/correct-ca-nl-government.cjs): the
 * plan, the refusals, the hash-gated write with backup and read-back, and the overlay guard. In-memory database only:
 * zero Firestore, zero network.
 *
 *   node engine/test-ca-nl-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-nl-government.cjs');
const { buildLeaderProfileRegistry } = require('./lib/subnational-leader-profile-registry.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

// Fields of the stored documents as read on 2026-12-17 (long values shortened).
const stored = () => ({
  'subnational_jurisdictions/CA-NL': {
    name: 'Newfoundland and Labrador', leader_name: 'Tony Wakeham', leader_party: 'Progressive Conservative', leader_party_short: 'Lib', leader_since: '2025-10-29',
    leader_bio: 'Hand surgeon and community leader Andrew Furey became Premier in 2020 …',
    deputy_leader_name: 'Judy Foote', deputy_leader_title: 'Lieutenant Governor', deputy_leader_since: '2018', deputy_leader_party: 'Crown Representative',
    cabinet: [{ name: 'Tony Wakeham', role: 'premier', title: 'Premier' }], population: 541391, population_display: '530K',
    needs_manual_review: ['population'], legislatureWebsite: 'https://www.assembly.nl.ca/',
    legislature_seats: { total: 40, vacant: 0, parties: [{ seats: 21, short: 'PC', name: 'Progressive Conservative Party of Newfoundland and Labrador' }], source_url: 'https://www.assembly.nl.ca/Members' },
  },
  'subnational_leader_transparency/CA-NL': {
    jurisdiction_id: 'CA-NL', regulatory_body: 'Commissioner for Legislative Standards / Integrity Commissioner (NL)',
    contact_info: { premier_office: { phone: '709-729-3570', mailing: 'Office of the Premier, PO Box 8700, St. John\'s NL A1B 4J6' }, offices: [{ type: 'premier', phone: '709-729-3570' }] },
    recent_official_activity: [{ title: 'Skip to content', url: 'https://www.premier.gov.nl.ca/news/#content' }],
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-nl-fix-')), ...extra });

test('plan: Premier biography and PC, Lieutenant Governor, 14-member cabinet, population, verified standings, contacts, junk activity removed; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const to = Object.fromEntries(ops.map((o) => [`${o.doc.split('/')[0]}.${o.field}`, o.to]));
  assert.strictEqual(to['subnational_jurisdictions.leader_party_short'], 'PC');
  assert.ok(!/Furey/.test(to['subnational_jurisdictions.leader_bio']));
  assert.deepStrictEqual([to['subnational_jurisdictions.deputy_leader_name'], to['subnational_jurisdictions.deputy_leader_since']], ['Joan Marie Aylward', '2023-11-14']);
  assert.strictEqual(to['subnational_jurisdictions.cabinet'].length, 14);
  assert.ok(to['subnational_jurisdictions.cabinet'].some((m) => m.name === 'Paul Dinn'));
  assert.strictEqual(to['subnational_jurisdictions.population'], 553156);
  assert.deepStrictEqual(to['subnational_jurisdictions.legislature_party_breakdown'].map((p) => p.seats), [20, 15, 2, 3]);
  assert.strictEqual(to['subnational_jurisdictions.legislature_total_seats'], 40);
  assert.deepStrictEqual(to['subnational_jurisdictions.legislature_seats'].parties.map((p) => p.seats), [20, 15, 2, 3]);
  assert.deepStrictEqual(to['subnational_jurisdictions.needs_manual_review'], []);
  assert.strictEqual(to['subnational_leader_transparency.contact_info'].premier_office.fax, '709-729-5875');
  assert.strictEqual(to['subnational_leader_transparency.recent_official_activity'], null);
  for (const f of ['leader_name', 'leader_party', 'leader_since', 'deputy_leader_party', 'name', 'regulatory_body']) assert.ok(!ops.some((o) => o.field === f), f);
  for (const [field, value] of [['leader_name', 'Someone Else'], ['deputy_leader_name', 'Someone Else'], ['leader_party', 'Liberal']]) {
    const s = stored();
    s['subnational_jurisdictions/CA-NL'][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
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
  assert.ok(fs.existsSync(res.backup));
  assert.strictEqual(db.store['subnational_jurisdictions/CA-NL'].deputy_leader_name, 'Joan Marie Aylward');
  assert.strictEqual(db.store['subnational_jurisdictions/CA-NL'].leader_party, 'Progressive Conservative');
  const again = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(again.ops.length, 0);
});

test('overlay guard: the sync keeps the Premier name, start and corrected biography', () => {
  const nl = buildLeaderProfileRegistry().find((e) => e.id === 'CA-NL');
  assert.ok(nl, 'CA-NL in the leader-profile registry');
  for (const f of ['leader_name', 'leader_since', 'leader_bio']) assert.ok(nl.verifiedFields.includes(f), f);
  assert.strictEqual(require('./data/subnational-phase3b-overlay.json')['CA-NL'].legislatureWebsite, C.JUR_FIELDS.legislatureWebsite);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
