/**
 * Tests for Manitoba's government information correction (engine/correct-ca-mb-government.cjs): the plan, the refusals,
 * and the hash-gated write with backup and read-back. In-memory database only: zero Firestore, zero network.
 *
 *   node engine/test-ca-mb-government-correction.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const C = require('./correct-ca-mb-government.cjs');

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

const J = 'subnational_jurisdictions/CA-MB';
const T = 'subnational_leader_transparency/CA-MB';
// The 18 stored members (stored titles shortened); the official page adds David Pankratz and Carla Compton.
const STORED_CABINET = C.CABINET.filter((m) => !['David Pankratz', 'Carla Compton'].includes(m.name)).map((m, i) => ({ role: m.role, title: `Old title ${i}`, name: m.name }));
// Fields of the stored documents as read on 2026-12-18 (long values shortened).
const stored = () => ({
  [J]: {
    name: 'Manitoba', capital: 'Winnipeg', leader_name: 'Wab Kinew', leader_party: 'NDP', leader_party_short: 'NDP', leader_since: '2023-10-18',
    leader_bio: 'Wab Kinew Wab Kinew President of the Executive Council …', leader_office_contact: '204-945-3714 · premier@manitoba.ca · dmexc@manitoba.ca',
    deputy_leader_name: 'Anita Neville', deputy_leader_title: 'Lieutenant Governor', deputy_leader_since: '2021', deputy_leader_bio: 'Anita Neville was appointed Lieutenant Governor of Manitoba in 2021 …',
    legislatureName: 'Manitoba Legislative Assembly', cabinet: STORED_CABINET.map((m) => ({ ...m })), area_km2: 647797,
    population: 1445779, population_display: '1.4M', needs_manual_review: ['leader_party', 'leader_since', 'population'],
    legislature_seats: { total: 57, vacant: 0, parties: [{ short: 'NDP', seats: 34 }, { short: 'PC', seats: 22 }, { short: 'Liberal', seats: 1 }] },
  },
  [T]: {
    jurisdiction_id: 'CA-MB', salary: { amount: 1 }, sections_available: ['contact_info', 'recent_official_activity', 'salary'],
    contact_info: { premier_office: { phone: '204-945-3714', email: 'premier@leg.gov.mb.ca', mailing: 'Office of the Premier, Room 204 …' } },
    recent_official_activity: [{ date: '<![CDATA[Tue, 12', url: '<![CDATA[https://news.gov.mb.ca/news/index.html?item=73822]]>', title: 'x' }],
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
const args = (extra = {}) => ({ write: false, expectSha: null, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cv-mb-fix-')), ...extra });

test('plan: Lieutenant Governor installed 2022-10-24 (own-words biography, no family), Premier party/biography/contact, 20 cabinet members as published, 34/19/1/3 standings with seat chart fields, population, official name; news entries removed; Premier, start date and other fields untouched; refusals', () => {
  const { ops, problems } = C.buildPlan(stored());
  assert.deepStrictEqual(problems, []);
  const j = Object.fromEntries(ops.filter((o) => o.doc === J).map((o) => [o.field, o.to]));
  const t = Object.fromEntries(ops.filter((o) => o.doc === T).map((o) => [o.field, o.to]));
  assert.deepStrictEqual([j.deputy_leader_since, j.deputy_leader_source_url], ['2022-10-24', 'https://manitobalg.ca/role/biography-of-lieutenant-governor/']);
  assert.ok(/26th Lieutenant Governor/.test(j.deputy_leader_bio) && /October 24, 2022/.test(j.deputy_leader_bio));
  assert.ok(!/Esther|Lisa|children|grand|husband|wife|sons?\b|boys/i.test(j.deputy_leader_bio + j.leader_bio), 'no family members');
  assert.ok(/25th Premier/.test(j.leader_bio) && !/Wab Kinew Wab Kinew/.test(j.leader_bio));
  assert.deepStrictEqual([j.leader_party, j.leader_office_contact], ['New Democratic Party', '204-945-3714 · premier@manitoba.ca']);
  for (const f of ['leader_name', 'leader_since', 'leader_party_short', 'deputy_leader_name', 'deputy_leader_title', 'name', 'capital', 'area_km2']) assert.ok(!(f in j), `${f} is kept`);
  assert.strictEqual(j.cabinet.length, 20);
  assert.deepStrictEqual(j.cabinet.slice(-2).map((m) => [m.name, m.title]), [['David Pankratz', 'Minister responsible for First Responder Initiatives'], ['Carla Compton', 'Minister responsible for Accessibility']]);
  assert.deepStrictEqual([j.cabinet[0].role, j.cabinet[1].title], ['premier', 'Minister of Health, Seniors and Long-Term Care; Deputy Premier']);
  assert.strictEqual(j.population, 1519968);
  assert.deepStrictEqual(j.legislature_party_breakdown.map((p) => [p.name, p.seats]), [['NDP', 34], ['PC', 19], ['Liberal', 1], ['Independent', 3]]);
  assert.deepStrictEqual([j.legislature_total_seats, j.legislature_seats.total, j.legislature_seats.parties.reduce((a, p) => a + p.seats, 0)], [57, 57, 57]);
  assert.strictEqual(j.legislatureName, 'Legislative Assembly of Manitoba');
  assert.deepStrictEqual(j.needs_manual_review, ['leader_since']);
  assert.deepStrictEqual([t.contact_info.premier_office.email, t.recent_official_activity, t.sections_available], ['premier@manitoba.ca', null, ['contact_info', 'salary']]);
  assert.ok(!('salary' in t));
  for (const [field, value] of [['leader_name', 'Someone Else'], ['deputy_leader_name', 'Someone Else']]) {
    const s = stored();
    s[J][field] = value;
    assert.strictEqual(C.buildPlan(s).problems.length, 1, field);
  }
  const s = stored();
  s[J].legislature_seats.total = 56;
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
  const backup = JSON.parse(fs.readFileSync(res.backup, 'utf8'));
  assert.strictEqual(backup.documents[J].deputy_leader_since, '2021');
  assert.deepStrictEqual([db.store[J].leader_name, db.store[J].leader_since, db.store[J].area_km2, db.store[J].cabinet.length, db.store[T].salary.amount], ['Wab Kinew', '2023-10-18', 647797, 20, 1]);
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
