/**
 * Tests for the Yukon / Nunavut premier correction (engine/correct-ca-yt-nu-premier.cjs) and the guards that keep it
 * from being undone (overlay, party-short map, leader-profile sync). In-memory database only: zero Firestore, zero network.
 *
 *   node engine/test-ca-yt-nu-premier-correction.cjs
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-yt-nu-premier.cjs');
const { omitVerifiedFields } = require('./sync-subnational-leader-profiles.cjs');
const { buildLeaderProfileRegistry } = require('./lib/subnational-leader-profile-registry.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

// Leader fields of the stored documents as read on 2026-12-15 (other fields shortened to two representative ones).
const storedYT = () => ({
  name: 'Yukon', leader_name: 'Currie Dixon', leader_party: 'Yukon Party', leader_party_short: 'Lib', leader_since: '2024-12-03',
  leader_bio: "Former Minister of Economic Development Ranj Pillai became Yukon's Premier in 2023. He has focused on strengthening Indigenous government partnerships.",
  leader_source_url: 'https://yukon.ca/en/your-government/office-premier/meet-premiers-team',
  needs_manual_review: ['leader_name', 'leader_party', 'leader_since', 'population'],
  deputy_leader_name: 'Angélique Bernard', cabinet: [{ name: 'A', title: 'Minister' }],
});
const storedNU = () => ({
  name: 'Nunavut', leader_name: 'John Main', leader_party: 'Independent', leader_since: '2025-11-17',
  leader_bio: 'Experienced Inuit leader and former President of the Qikiqtani Inuit Association, P.J. Akeeagok leads Nunavut under the consensus model.',
  leader_source_url: 'https://www.premier.gov.nu.ca/en/home',
  needs_manual_review: ['leader_name', 'leader_party', 'leader_since', 'population'],
  deputy_leader_name: 'Eva Aariak', cabinet: [{ name: 'B', title: 'Minister' }],
});

const DELETE = Symbol('delete');
const FieldValue = { delete: () => DELETE };
function fakeDb(initial) {
  const store = JSON.parse(JSON.stringify(initial));
  let writes = 0;
  const snap = (id) => ({ exists: id in store, data: () => JSON.parse(JSON.stringify(store[id])) });
  const ref = (id) => ({ id, get: async () => snap(id) });
  return {
    store, writes: () => writes,
    collection: (name) => { assert.strictEqual(name, 'subnational_jurisdictions'); return { doc: ref }; },
    runTransaction: async (fn) => {
      const pending = [];
      await fn({ get: async (r) => snap(r.id), update: (r, u) => pending.push([r.id, u]) });
      for (const [id, u] of pending) {
        for (const [k, v] of Object.entries(u)) { if (v === DELETE) delete store[id][k]; else store[id][k] = v; }
        writes += 1;
      }
    },
  };
}
const quiet = () => {};
const io = (db) => ({ db, FieldValue, verifyProject: async () => {}, log: quiet });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-yt-nu-'));

test('plan: the stored records produce exactly the reviewed changes', () => {
  const { ops, problems } = C.buildPlan({ 'CA-YT': storedYT(), 'CA-NU': storedNU() });
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(ops.map((o) => `${o.id} ${o.action} ${o.field}${o.to !== undefined ? ` = ${JSON.stringify(o.to)}` : ''}`), [
    'CA-YT set leader_since = "2025-11-22"',
    'CA-YT set leader_since_source_url = "https://yukon.ca/en/news/currie-dixon-sworn-yukons-12th-premier"',
    'CA-YT set needs_manual_review = ["leader_party","population"]',
    'CA-YT delete leader_bio',
    'CA-YT delete leader_party_short',
    'CA-NU set leader_since = "2025-11-20"',
    'CA-NU set leader_since_source_url = "https://www.gov.nu.ca/en/department-executive-and-intergovernmental-affairs/our-minister"',
    'CA-NU set needs_manual_review = ["leader_party","population"]',
    'CA-NU delete leader_bio',
  ]);
  assert.strictEqual(ops[0].from, '2024-12-03');
  assert.strictEqual(ops[5].from, '2025-11-17');
});

test('plan: --dates-only leaves bios and the party label alone', () => {
  const { ops } = C.buildPlan({ 'CA-YT': storedYT(), 'CA-NU': storedNU() }, { datesOnly: true });
  assert.deepStrictEqual(ops.map((o) => `${o.id} ${o.field}`), [
    'CA-YT leader_since', 'CA-YT leader_since_source_url', 'CA-YT needs_manual_review',
    'CA-NU leader_since', 'CA-NU leader_since_source_url', 'CA-NU needs_manual_review',
  ]);
});

test('plan: a different premier name stops that document; a bio or label that is not stale is kept', () => {
  const yt = { ...storedYT(), leader_name: 'Someone Else' };
  const nu = { ...storedNU(), leader_bio: 'John Main is Premier of Nunavut.' };
  const { ops, problems, notes } = C.buildPlan({ 'CA-YT': yt, 'CA-NU': nu });
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /CA-YT: leader_name is "Someone Else"/);
  assert.ok(ops.every((o) => o.id === 'CA-NU'));
  assert.ok(!ops.some((o) => o.field === 'leader_bio'));
  assert.match(notes[0], /CA-NU: leader_bio does not name the former premier/);
  const { ops: ops2 } = C.buildPlan({ 'CA-YT': { ...storedYT(), leader_party_short: 'YP' }, 'CA-NU': storedNU() });
  assert.ok(!ops2.some((o) => o.field === 'leader_party_short'));
  assert.deepStrictEqual(C.buildPlan({ 'CA-YT': null, 'CA-NU': storedNU() }).problems, ['CA-YT: document not found']);
});

test('dry run writes nothing; --write needs the matching plan hash', async () => {
  const db = fakeDb({ 'CA-YT': storedYT(), 'CA-NU': storedNU() });
  const dry = await C.run({ args: C.parseArgs([]), ...io(db) });
  assert.strictEqual(dry.written, false);
  assert.strictEqual(dry.ops.length, 9);
  assert.strictEqual(db.writes(), 0);
  await assert.rejects(C.run({ args: C.parseArgs(['--write', `--backup-dir=${tmp()}`]), ...io(db) }), /does not match/);
  await assert.rejects(C.run({ args: C.parseArgs(['--write', `--expect-plan-sha256=${'0'.repeat(64)}`, `--backup-dir=${tmp()}`]), ...io(db) }), /does not match/);
  assert.strictEqual(db.writes(), 0);
});

test('write: applies the plan, keeps IDs and every other field, saves a backup, and a re-run finds nothing to do', async () => {
  const db = fakeDb({ 'CA-YT': storedYT(), 'CA-NU': storedNU() });
  const { sha } = await C.run({ args: C.parseArgs([]), ...io(db) });
  const dir = tmp();
  const res = await C.run({ args: C.parseArgs(['--write', `--expect-plan-sha256=${sha}`, `--backup-dir=${dir}`]), ...io(db) });
  assert.strictEqual(res.written, true);
  assert.deepStrictEqual(Object.keys(db.store).sort(), ['CA-NU', 'CA-YT']);
  const yt = db.store['CA-YT'];
  assert.strictEqual(yt.leader_since, '2025-11-22');
  assert.strictEqual(yt.leader_name, 'Currie Dixon');
  assert.ok(!('leader_bio' in yt) && !('leader_party_short' in yt));
  assert.deepStrictEqual(yt.needs_manual_review, ['leader_party', 'population']);
  for (const k of ['name', 'leader_party', 'leader_source_url', 'deputy_leader_name', 'cabinet']) assert.deepStrictEqual(yt[k], storedYT()[k]);
  assert.strictEqual(db.store['CA-NU'].leader_since, '2025-11-20');
  assert.strictEqual(db.store['CA-NU'].leader_party, 'Independent');
  const backup = JSON.parse(fs.readFileSync(res.backup, 'utf8'));
  assert.deepStrictEqual(backup.documents['CA-YT'], storedYT());
  const again = await C.run({ args: C.parseArgs([]), ...io(db) });
  assert.deepStrictEqual(again.ops, []);
});

test('write: a document changed after the dry run → nothing written', async () => {
  const db = fakeDb({ 'CA-YT': storedYT(), 'CA-NU': storedNU() });
  const { sha } = await C.run({ args: C.parseArgs([]), ...io(db) });
  db.store['CA-NU'].leader_since = '2025-11-18';
  await assert.rejects(C.run({ args: C.parseArgs(['--write', `--expect-plan-sha256=${sha}`, `--backup-dir=${tmp()}`]), ...io(db) }), /does not match/);
  assert.strictEqual(db.writes(), 0);
});

test('arguments: anything unsupported stops the script before it connects', () => {
  assert.throws(() => C.parseArgs(['--force']), /unsupported/);
  assert.throws(() => C.parseArgs(['--expect-plan-sha256=abc']), /unsupported/);
});

test('sources: overlay has the verified Yukon and Nunavut premiers; the "Lib" label is gone from the enrichment map', () => {
  const overlay = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'subnational-phase3b-overlay.json'), 'utf8'));
  assert.strictEqual(overlay['CA-YT'].leader_name, 'Currie Dixon');
  assert.strictEqual(overlay['CA-YT'].leader_party, 'Yukon Party');
  assert.strictEqual(overlay['CA-YT'].leader_since, '2025-11-22');
  assert.strictEqual(overlay['CA-NU'].leader_name, 'John Main');
  assert.strictEqual(overlay['CA-NU'].leader_since, '2025-11-20');
  assert.ok(!JSON.stringify(overlay['CA-YT']).includes('"leader_name":"Ranj Pillai"'));
  assert.deepStrictEqual(overlay['CA-YT']._verified_fields, ['leader_name', 'leader_since']);
  // Nunavut's Premier biography was verified in Stage C (engine/correct-ca-nu-government.cjs) and is protected too.
  assert.deepStrictEqual(overlay['CA-NU']._verified_fields, ['leader_name', 'leader_since', 'leader_bio']);
  const enrich = fs.readFileSync(path.join(__dirname, 'enrich-subnational-jurisdictions-phase3b.cjs'), 'utf8');
  assert.ok(!/'CA-YT':\s*'Lib'/.test(enrich));
  assert.strictEqual(overlay['CA-YT'].leader_since, C.CORRECTIONS['CA-YT'].leader_since);
  assert.strictEqual(overlay['CA-NU'].leader_since, C.CORRECTIONS['CA-NU'].leader_since);
});

test('leader-profile sync: hand-verified fields are never taken from a scraped page', () => {
  const reg = buildLeaderProfileRegistry('2026-12-15T00:00:00.000Z');
  const byId = Object.fromEntries(reg.map((r) => [r.id, r]));
  assert.deepStrictEqual(byId['CA-YT'].verifiedFields, ['leader_name', 'leader_since']);
  assert.deepStrictEqual(byId['CA-NU'].verifiedFields, ['leader_name', 'leader_since', 'leader_bio']);
  assert.deepStrictEqual(byId['CA-QC'].verifiedFields, []);
  const patch = { leader_name: 'Scraped Name', leader_since: '2024-12-03', leader_bio: 'x', leader_profile_live: true };
  assert.deepStrictEqual(omitVerifiedFields(patch, byId['CA-YT'].verifiedFields), ['leader_name', 'leader_since']);
  assert.deepStrictEqual(Object.keys(patch), ['leader_bio', 'leader_profile_live']);
  const other = { leader_name: 'N' };
  assert.deepStrictEqual(omitVerifiedFields(other, []), []);
  assert.deepStrictEqual(other, { leader_name: 'N' });
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
