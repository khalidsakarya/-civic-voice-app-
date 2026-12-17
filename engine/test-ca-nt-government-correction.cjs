/**
 * Tests for the Northwest Territories government information correction (engine/correct-ca-nt-government.cjs): the
 * plan, the refusals, the hash-gated write with backup and read-back, and the overlay guard. In-memory database only:
 * zero Firestore, zero network.
 *
 *   node engine/test-ca-nt-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-nt-government.cjs');
const { buildLeaderProfileRegistry } = require('./lib/subnational-leader-profile-registry.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

// Fields of the stored documents as read on 2026-12-16 (long values shortened).
const stored = () => ({
  'subnational_jurisdictions/CA-NT': {
    name: 'Northwest Territories', leader_name: 'R.J. Simpson', leader_party: 'Independent', leader_since: '2023-12-08',
    leader_bio: 'Operating under a consensus (non-partisan) model, R.J. Simpson was selected Premier …',
    deputy_leader_name: 'Jodie Ferris', deputy_leader_title: 'Commissioner', deputy_leader_since: '2021', deputy_leader_party: 'Federal Appointee',
    cabinet: [{ name: 'Lesa Semmler', role: 'minister', title: 'Minister' }], population: 44888, population_display: '45K',
    needs_manual_review: ['leader_party', 'leader_since', 'population'], legislatureWebsite: 'https://www.ntassembly.ca/',
    legislature_seats: { total: 19, parties: [], notes: 'Consensus government.', source_url: 'https://www.ntlegislativeassembly.ca/meet-members' },
  },
  'subnational_leader_transparency/CA-NT': {
    jurisdiction_id: 'CA-NT', contact_info: { premier_office: { phone: '867-767-9145', source: 'https://www.gov.nt.ca/en/department/premier' }, offices: [{ type: 'premier', phone: '867-767-9145' }] },
    regulatory_body: 'Integrity Commissioner (NWT)',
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-nt-fix-')), ...extra });

test('plan: Commissioner, Premier start and biography, 7-member cabinet, population, seats note, contacts removed; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const to = Object.fromEntries(ops.map((o) => [`${o.doc.split('/')[0]}.${o.field}`, o.to]));
  assert.strictEqual(to['subnational_jurisdictions.deputy_leader_name'], 'Gerald W. Kisoun');
  assert.strictEqual(to['subnational_jurisdictions.deputy_leader_since'], '2024-05-14');
  assert.strictEqual(to['subnational_jurisdictions.leader_since'], '2023-12');
  assert.deepStrictEqual(to['subnational_jurisdictions.cabinet'].map((m) => m.name).sort(), ['Caitlin Cleveland', 'Caroline Wawzonek', 'Denny Rodgers', 'Jay MacDonald', 'Lucy Kuptana', 'R.J. Simpson', 'Vince McKay']);
  assert.strictEqual(to['subnational_jurisdictions.population'], 45973);
  assert.deepStrictEqual(to['subnational_jurisdictions.needs_manual_review'], []);
  assert.deepStrictEqual(to['subnational_jurisdictions.legislature_seats'].parties, []);
  assert.strictEqual(to['subnational_jurisdictions.legislature_seats'].total, 19);
  assert.strictEqual(to['subnational_leader_transparency.contact_info'].premier_office, null);
  assert.deepStrictEqual(to['subnational_leader_transparency.contact_info'].offices, []);
  for (const f of ['leader_name', 'leader_party', 'deputy_leader_party', 'name', 'regulatory_body']) assert.ok(!ops.some((o) => o.field === f), f);
  for (const [field, value] of [['leader_name', 'Someone Else'], ['deputy_leader_name', 'Someone Else'], ['leader_party', 'Liberal']]) {
    const s = stored();
    s['subnational_jurisdictions/CA-NT'][field] = value;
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
  assert.strictEqual(db.store['subnational_jurisdictions/CA-NT'].deputy_leader_name, 'Gerald W. Kisoun');
  assert.strictEqual(db.store['subnational_leader_transparency/CA-NT'].regulatory_body, 'Integrity Commissioner (NWT)');
  const again = await C.run({ args: args(), db, verifyProject: async () => {}, log: quiet });
  assert.strictEqual(again.ops.length, 0);
});

test('overlay guard: the sync keeps the corrected name, start and biography, and uses the current official websites', () => {
  const nt = buildLeaderProfileRegistry().find((e) => e.id === 'CA-NT');
  assert.ok(nt, 'CA-NT in the leader-profile registry');
  for (const f of ['leader_name', 'leader_since', 'leader_bio']) assert.ok(nt.verifiedFields.includes(f), f);
  const overlay = require('./data/subnational-phase3b-overlay.json')['CA-NT'];
  assert.strictEqual(overlay.leader_since, C.JUR_FIELDS.leader_since);
  assert.strictEqual(overlay.legislatureWebsite, C.JUR_FIELDS.legislatureWebsite);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
