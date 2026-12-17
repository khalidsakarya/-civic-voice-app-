/**
 * Tests for Nunavut's government information correction (engine/correct-ca-nu-government.cjs): the plan, the
 * refusals, the hash-gated write with backup and read-back, and the overlay guard. In-memory database only: zero
 * Firestore, zero network.
 *
 *   node engine/test-ca-nu-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-nu-government.cjs');
const { buildLeaderProfileRegistry } = require('./lib/subnational-leader-profile-registry.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

// Fields of the stored documents as read on 2026-12-17 (long values shortened).
const stored = () => ({
  'subnational_jurisdictions/CA-NU': {
    name: 'Nunavut', leader_name: 'John Main', leader_party: 'Independent', leader_since: '2025-11-20',
    deputy_leader_name: 'Eva Aariak', deputy_leader_title: 'Commissioner', deputy_leader_since: '2020', deputy_leader_party: 'Federal Appointee',
    deputy_leader_bio: 'Eva Aariak serves as Commissioner of Nunavut, appointed in 2020 …',
    cabinet: [{ name: 'Brian Koonoo', role: 'minister', title: 'Minister' }], population: 40586, population_display: '40K',
    needs_manual_review: ['leader_party', 'population'], legislatureWebsite: 'https://assembly.nu.ca/',
    legislature_seats: { total: 22, parties: [], vacant: 0, notes: 'Consensus government.', source_url: 'https://www.assembly.nu.ca/members/mla' },
  },
  'subnational_leader_transparency/CA-NU': {
    jurisdiction_id: 'CA-NU', regulatory_body: 'Integrity Commissioner (Nunavut)',
    contact_info: { premier_office: { phone: '867-975-5000', mailing: 'Office of the Premier, PO Box 2410, Iqaluit NU X0A 0H0' }, offices: [{ type: 'premier', phone: '867-975-5000' }] },
    salary: { period: 'FY 2022-23 (most recent published rates; annual adjustments apply)' },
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-nu-fix-')), ...extra });

test('plan: Commissioner cleared, 9-member cabinet without Brian Koonoo, population, contacts, salary removed, seats note; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const to = Object.fromEntries(ops.map((o) => [`${o.doc.split('/')[0]}.${o.field}`, o.to]));
  for (const f of ['deputy_leader_name', 'deputy_leader_since', 'deputy_leader_bio', 'deputy_leader_party']) assert.strictEqual(to[`subnational_jurisdictions.${f}`], '', f);
  const names = to['subnational_jurisdictions.cabinet'].map((m) => m.name);
  assert.strictEqual(names.length, 9);
  assert.ok(names.includes('Fred Pedersen') && !names.includes('Brian Koonoo'));
  assert.strictEqual(to['subnational_jurisdictions.population'], 43233);
  assert.deepStrictEqual(to['subnational_jurisdictions.needs_manual_review'], []);
  assert.deepStrictEqual([to['subnational_jurisdictions.legislature_seats'].total, to['subnational_jurisdictions.legislature_seats'].parties], [22, []]);
  assert.deepStrictEqual([to['subnational_leader_transparency.contact_info'].premier_office.phone, to['subnational_leader_transparency.contact_info'].premier_office.fax], ['867-975-5050', '867-975-5051']);
  assert.strictEqual(to['subnational_leader_transparency.salary'], null);
  for (const f of ['leader_name', 'leader_party', 'leader_since', 'deputy_leader_title', 'name', 'regulatory_body']) assert.ok(!ops.some((o) => o.field === f), f);
  for (const [field, value] of [['leader_name', 'Someone Else'], ['deputy_leader_name', 'Someone Else'], ['leader_party', 'Liberal']]) {
    const s = stored();
    s['subnational_jurisdictions/CA-NU'][field] = value;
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
  assert.strictEqual(db.store['subnational_jurisdictions/CA-NU'].deputy_leader_name, '');
  assert.strictEqual(db.store['subnational_leader_transparency/CA-NU'].regulatory_body, 'Integrity Commissioner (Nunavut)');
  const again = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(again.ops.length, 0);
});

test('overlay guard: the sync keeps the Premier name, start and biography, and uses the same official websites', () => {
  const nu = buildLeaderProfileRegistry().find((e) => e.id === 'CA-NU');
  assert.ok(nu, 'CA-NU in the leader-profile registry');
  for (const f of ['leader_name', 'leader_since', 'leader_bio']) assert.ok(nu.verifiedFields.includes(f), f);
  const overlay = require('./data/subnational-phase3b-overlay.json')['CA-NU'];
  assert.strictEqual(overlay.legislatureWebsite, C.JUR_FIELDS.legislatureWebsite);
  assert.strictEqual(overlay.officialWebsite, C.JUR_FIELDS.officialWebsite);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
