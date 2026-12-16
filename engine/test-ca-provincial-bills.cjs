/**
 * Tests for provincial bills (engine/lib/ca-provincial-bills.cjs, engine/ca-provincial-bills-update.cjs): Nova Scotia
 * index parsing and stage mapping, validation that stops the run, change detection, the approved first import and
 * later refreshes. Generated pages in the structure of the official index and an in-memory database only: zero
 * network, zero Firestore.
 *
 *   node engine/test-ca-provincial-bills.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const B = require('./lib/ca-provincial-bills.cjs');
const U = require('./ca-provincial-bills-update.cjs');

const NOW = new Date('2026-12-16T12:00:00Z');
const PATH = '/legislative-business/bills-statutes/bills/assembly-65-session-1/bill-';

/** One row in the structure of the official Nova Scotia index. */
const row = ({ n, title = `Test Act ${n}`, key = '1', date = 'March 9, 2026', href = `${PATH}${n}` }) => `
          <tr  class="odd">
                  <td  class="views-field views-field-field-short-title-1">
            <a href="${href}">${title}</a><br>
Private Member's Bill          </td>
                  <td  class="views-field views-field-field-bill-number">
            <a href="https://nslegislature.ca/legc/bills/65th_1st/1st_read/b${String(n).padStart(3, '0')}.htm">${n}</a>          </td>
                  <td  class="views-field views-field-field-status-key">
            <span class="bill-status-key">${key}</span>          </td>
                  <td  class="views-field views-field-field-latest-status-change">
            ${date}          </td>
                  <td  class="views-field views-field-field-political-affiliation">
            NDP          </td>
              </tr>`;
const page = (rows, session = 'Assembly 65, Session 1') => `<!DOCTYPE html><html><head><title>Nova Scotia Legislature - ${session}</title></head><body>
<table class="views-table cols-5"><thead><tr><th>Name</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></body></html>`;
const rows = (count, over = {}) => Array.from({ length: count }, (_, i) => ({ n: i, ...(over[i] || {}) }));

function fakeDb(initial = {}, { onTransaction = null } = {}) {
  const store = new Map(Object.entries(initial));
  const docRef = (p) => ({
    id: p.split('/').pop(), path: p,
    get: async () => snap(p),
  });
  const snap = (p) => ({ id: p.split('/').pop(), exists: store.has(p), data: () => JSON.parse(JSON.stringify(store.get(p))) });
  const colRef = (p) => ({
    doc: (id) => Object.assign(docRef(`${p}/${id}`), { collection: (c) => colRef(`${p}/${id}/${c}`) }),
    get: async () => ({ docs: [...store.keys()].filter((k) => k.startsWith(`${p}/`) && !k.slice(p.length + 1).includes('/')).map(snap) }),
  });
  return {
    store,
    collection: colRef,
    runTransaction: async (fn) => {
      if (onTransaction) onTransaction(store);
      const writes = [];
      await fn({
        get: async (ref) => snap(ref.path),
        create: (ref, d) => writes.push(() => { if (store.has(ref.path)) throw new Error('exists'); store.set(ref.path, d); }),
        set: (ref, d) => writes.push(() => store.set(ref.path, d)),
        update: (ref, d) => writes.push(() => store.set(ref.path, { ...store.get(ref.path), ...d })),
      });
      writes.forEach((w) => w());
    },
    terminate: async () => {},
  };
}
const BILLS = 'subnational_bills/CA-NS/bills';
const stored = (n, extra = {}) => ({ bill_number: `Bill ${n}`, title: `Test Act ${n}`, status: 'in_progress', last_action_date: '2026-03-09', introduced_date: '', session: 1, legislature: 65, sponsor: '', jurisdiction: 'CA-NS', source_url: `https://nslegislature.ca${PATH}${n}`, last_updated: '2026-06-01T22:06:44.371Z', ...extra });

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-bills-test-'));
const run = (db, html, opts = {}) => U.runUpdate({
  now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94',
  backupWriter: async () => ({ path: 'backup' }), fetchImpl: async () => ({ ok: true, status: 200, url: 'https://nslegislature.ca/x', headers: { get: () => null }, text: async () => html }),
  reportDir: tmp(), ...opts,
});

let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });

test('arguments: only the documented ones', () => {
  assert.throws(() => U.parseArgs(['--force']), /unsupported/);
  assert.throws(() => U.parseArgs(['--plan=x']), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--write', '--plan=x']), /needs both/);
  assert.strictEqual(U.parseArgs(['--write']).write, true);
});

test('Nova Scotia index: every stage key maps to a status the app labels; links, dates and entities are read', () => {
  const keys = ['1', '2', 'LA', 'PB', 'PL', 'WH', '3', 'RA'];
  const parsed = B.parseNsIndex(page(keys.map((key, n) => ({ n, key, title: n === 0 ? 'Crown &amp; People&#039;s Act' : `Test Act ${n}` }))));
  const { bills, rejected } = B.normalize('CA-NS', parsed);
  assert.deepStrictEqual(rejected, []);
  assert.deepStrictEqual(keys.map((_, n) => bills[`bill-${n}`].status), ['first_reading', 'second_reading', 'law_amendments_committee', 'public_bills_committee', 'private_local_bills_committee', 'committee_of_the_whole_house', 'third_reading', 'royal_assent']);
  for (const s of Object.values(B.NS_STATUS)) assert.ok(['first_reading', 'second_reading', 'third_reading', 'royal_assent'].includes(s) || s.includes('committee'), s);
  assert.strictEqual(bills['bill-0'].title, "Crown & People's Act");
  assert.strictEqual(bills['bill-0'].last_action_date, '2026-03-09');
  assert.strictEqual(bills['bill-3'].source_url, `https://nslegislature.ca${PATH}3`);
});

test('Nova Scotia index: a numeric address suffix (bill-120-0) is kept; other mismatches, unknown stages, bad dates and duplicates are rejected', () => {
  const ok = B.normalize('CA-NS', B.parseNsIndex(page([{ n: 120, href: `${PATH}120-0` }])));
  assert.deepStrictEqual(ok.rejected, []);
  assert.strictEqual(ok.bills['bill-120'].source_url, `https://nslegislature.ca${PATH}120-0`);
  const bad = B.normalize('CA-NS', B.parseNsIndex(page([{ n: 1, href: `${PATH}12` }, { n: 2, key: 'XX' }, { n: 3, date: 'Someday' }, { n: 4 }, { n: 4 }])));
  assert.strictEqual(bad.rejected.length, 4);
  assert.match(B.normalize('CA-NS', B.parseNsIndex(page([{ n: 1 }], 'Assembly 65, Session 2'))).rejected[0], /new session needs review/);
  assert.throws(() => B.parseNsIndex('<html><title>x</title></html>'), /expected one bill table/);
});

test('validation stops the run: a stored bill disappears, Royal Assent is lost, implausible count, future date', () => {
  const fresh = B.normalize('CA-NS', B.parseNsIndex(page(rows(260)))).bills;
  assert.deepStrictEqual(B.validate('CA-NS', fresh, { 'bill-1': stored(1) }, { today: '2026-12-16' }).errors, []);
  assert.match(B.validate('CA-NS', fresh, { 'bill-999': stored(999) }, { today: '2026-12-16' }).errors[0], /no longer listed/);
  assert.match(B.validate('CA-NS', fresh, { 'bill-1': stored(1, { status: 'royal_assent' }) }, { today: '2026-12-16' }).errors[0], /had Royal Assent/);
  assert.match(B.validate('CA-NS', B.normalize('CA-NS', B.parseNsIndex(page(rows(10)))).bills, {}, { today: '2026-12-16' }).errors[0], /10 bills/);
  assert.match(B.validate('CA-NS', fresh, {}, { today: '2026-03-01' }).errors[0], /in the future/);
});

test('_source has no status or last_action_date, so the bills and laws queries cannot return it', () => {
  const fresh = B.normalize('CA-NS', B.parseNsIndex(page(rows(260)))).bills;
  const s = B.sourceDoc('CA-NS', fresh, { checkedAt: NOW.toISOString() });
  assert.strictEqual(s.status, undefined);
  assert.strictEqual(s.last_action_date, undefined);
  assert.strictEqual(B.SOURCE_DOC_ID, '_source');
  assert.match(s.attribution, /non-commercial/);
  assert.strictEqual(s.terms_url, 'https://nslegislature.ca/legal/copyright');
});

test('check mode writes nothing and proposes a plan with a hash; first write without the plan is refused', async () => {
  const db = fakeDb({ [`${BILLS}/bill-1`]: stored(1) });
  const before = JSON.stringify([...db.store]);
  const r = await run(db, page(rows(260)));
  assert.strictEqual(r.status, 'DRY_RUN');
  assert.strictEqual(r.creates, 259);
  assert.strictEqual(r.updates, 1);
  assert.match(r.plan_sha256, /^[0-9a-f]{64}$/);
  assert.strictEqual(JSON.stringify([...db.store]), before);
  const w = await run(db, page(rows(260)), { write: true });
  assert.strictEqual(w.status, 'BLOCKED');
  assert.match(w.error, /first import needs --plan/);
  assert.strictEqual(JSON.stringify([...db.store]), before);
});

test('first import applies exactly the approved plan, keeps other fields, then later runs write only changes', async () => {
  const db = fakeDb({ [`${BILLS}/bill-1`]: stored(1, { sponsor: 'Kept' }) });
  const dir = tmp();
  const check = await run(db, page(rows(260)), { reportDir: dir });
  const planFile = path.join(dir, 'provincial-bills-proposed.json');
  const wrong = await run(db, '', { write: true, plan: planFile, approvedSha256: '0'.repeat(64) });
  assert.strictEqual(wrong.written, 0);
  assert.match(wrong.error, /does not equal the plan hash/);

  const imp = await run(db, '', { write: true, plan: planFile, approvedSha256: check.plan_sha256 });
  assert.strictEqual(imp.status, 'IMPORTED', imp.error);
  assert.strictEqual(db.store.get(`${BILLS}/bill-1`).status, 'first_reading');
  assert.strictEqual(db.store.get(`${BILLS}/bill-1`).sponsor, 'Kept');
  assert.strictEqual(db.store.get(`${BILLS}/bill-200`).bill_number, 'Bill 200');
  assert.strictEqual(db.store.get(`${BILLS}/_source`).data_refresh.managed_by, U.MANAGED_BY);

  const again = await run(db, '', { write: true, plan: planFile, approvedSha256: check.plan_sha256 });
  assert.match(again.error, /only for the first import/);

  const later = await run(db, page(rows(260, { 7: { key: 'RA', date: 'September 18, 2026' } })), { write: true });
  assert.strictEqual(later.status, 'UPDATED', later.error);
  assert.strictEqual(later.written, 2);
  assert.strictEqual(db.store.get(`${BILLS}/bill-7`).status, 'royal_assent');
  const quiet = await run(db, page(rows(260, { 7: { key: 'RA', date: 'September 18, 2026' } })), { write: true });
  assert.strictEqual(quiet.status, 'CHECKED');
  assert.strictEqual(quiet.written, 1);
});

test('a plan is refused when a bill it updates changed after it was made', async () => {
  const db = fakeDb({ [`${BILLS}/bill-1`]: stored(1) });
  const dir = tmp();
  const check = await run(db, page(rows(260)), { reportDir: dir });
  db.store.set(`${BILLS}/bill-1`, stored(1, { title: 'Edited elsewhere' }));
  const r = await run(db, '', { write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.written, 0);
  assert.match(r.error, /changed since the plan was made/);
});

test('atomic: a bill changed by someone else just before the commit stops the whole write; zero bills and no _source are written', async () => {
  const initial = {};
  for (let n = 0; n < 260; n += 1) initial[`${BILLS}/bill-${n}`] = stored(n);
  const dir = tmp();
  const check = await run(fakeDb(initial), page(rows(260, { 5: { key: 'RA' } })), { reportDir: dir });
  assert.strictEqual(check.updates, 260);
  // The last bill in the plan is edited elsewhere after the comparison, when the transaction starts.
  const db = fakeDb(initial, { onTransaction: (store) => store.set(`${BILLS}/bill-259`, stored(259, { title: 'Edited elsewhere' })) });
  const before = JSON.stringify([...db.store].filter(([k]) => k !== `${BILLS}/bill-259`));
  const r = await run(db, '', { write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /bill-259 changed after it was compared; nothing written/);
  assert.strictEqual(JSON.stringify([...db.store].filter(([k]) => k !== `${BILLS}/bill-259`)), before);
  assert.strictEqual(db.store.get(`${BILLS}/bill-5`).status, 'in_progress');
  assert.strictEqual(db.store.has(`${BILLS}/_source`), false);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
