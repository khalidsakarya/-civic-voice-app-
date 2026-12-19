/**
 * Tests for provincial bills (engine/lib/ca-provincial-bills.cjs, engine/ca-provincial-bills-update.cjs): Nova Scotia
 * and Northwest Territories index parsing and stage mapping, validation that stops the run, change detection, the approved first import and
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

// ── Northwest Territories ──────────────────────────────────────────────────────────────────────────────────────────
const NT_SESSIONS = { 134: '1st Session (20th)', 144: '0th Session (20th)', 132: '2nd Session (19th)', 130: '1st Session (19th)', 129: '3rd Session (18th)' };
const NT_STEP_NAMES = ['First Reading', 'Second Reading', 'Committee Review', 'Third Reading', 'Assent'];
/** One row in the structure of the official Northwest Territories index; steps: dates in step order (null = Not completed). */
const ntRow = ({ num, title = `Test Act ${num}`, href = `/documents-proceedings/bills/test-act-${num.replace(/\D+/g, '-')}`, steps }) => `
  <tr>
    <td headers="view-field-bill-number-table-column" class="views-field views-field-field-bill-number">${num}        </td>
    <td class="media-name-with-edit-link views-field views-field-title"><em><a href="${href}" hreflang="en">${title}</a></em>        </td>
    <td class="views-field views-field-bnl-progress-views-field"><div class="bills-and-legislation--progress-bar"><span class="visually-hidden">
      Progress: 1 steps completed out of 5.
          Current step: Committee Review.
        <br>
    Steps:${NT_STEP_NAMES.map((n, i) => `
          <br>${n} -
              ${steps[i] ? `Completed on ${steps[i]}` : 'Not completed'}`).join('')}
            </span></div></td>
  </tr>`;
const ntPage = (key, rows, sessions = NT_SESSIONS) => `<!DOCTYPE html><html><body><form><select name="assembly_session" class="form-select"><option value="All">- Any -</option>${Object.entries(sessions).map(([k, l]) => `<option value="${k}"${String(k) === String(key) ? ' selected="selected"' : ''}>${l}</option>`).join('')}</select></form>
${rows.length ? `<table class="views-table"><thead><tr><th>No.</th></tr></thead><tbody>${rows.map(ntRow).join('')}</tbody></table>` : '<div class="view-empty"><div class="empty">No content found.</div></div>'}</body></html>`;
const FULL = ['January 05, 2026', 'January 06, 2026', 'January 07, 2026', 'January 08, 2026', 'January 09, 2026'];
/** Pages by URL for the four sessions read: 20 rows a page, then an empty page. */
function ntSite(bySession, sessions = NT_SESSIONS) {
  const pages = {};
  for (const [key, rows] of Object.entries(bySession)) {
    const n = Math.ceil(rows.length / 20);
    for (let p = 0; p <= n; p += 1) pages[`${B.SOURCES['CA-NT'].index_url}?assembly_session=${key}&page=${p}`] = ntPage(key, rows.slice(p * 20, p * 20 + 20), sessions);
  }
  return pages;
}
const ntFetch = (pages) => async (url) => {
  if (!(url in pages)) throw new Error(`unexpected request ${url}`);
  return { ok: true, status: 200, url, headers: { get: () => null }, text: async () => pages[url] };
};
const ntBills = (count, suffix) => Array.from({ length: count }, (_, i) => ({ num: `${i + 1} - ${suffix}`, steps: FULL }));

test('Northwest Territories index: stage = furthest completed step (never "Current step"), no invented dates, /content links, unpassed closed-session bills, new session stops', async () => {
  const cur = [
    { num: '1 - 20(1)', steps: FULL },
    { num: '2 - 20(1)', steps: [FULL[0], FULL[1], null, FULL[3], FULL[4]] }, // committee skipped
    { num: '3 - 20(1)', steps: [FULL[0], FULL[1], FULL[2], null, FULL[4]] }, // third reading missing: a warning, left empty
    { num: '4 - 20(1)', steps: [FULL[0], FULL[1], FULL[2], null, null] },
    { num: '5 - 20(1)', steps: [FULL[0], null, null, null, null], href: '/content/test-act-5-0', title: 'T&#039;s &amp; Act' },
  ];
  const pages = ntSite({ 134: cur, 132: [{ num: '29 - 19(2)', steps: [FULL[0], FULL[1], null, null, null] }, { num: '30 - 19(2)', steps: FULL }], 130: [{ num: '1 - 19(1)', steps: FULL }], 129: [{ num: '44 - 18(3)', steps: FULL }] });
  const parsed = await B.fetchParsed('CA-NT', { fetchText: async (u) => (await ntFetch(pages)(u)).text(), sleep: async () => {} });
  const { bills, rejected, warnings } = B.normalize('CA-NT', parsed);
  assert.deepStrictEqual(rejected, []);
  assert.deepStrictEqual(warnings, ['bill-3_-_20_1_: Assent completed but no date for Third Reading']);
  const st = Object.fromEntries(Object.entries(bills).map(([id, b]) => [id, b.status]));
  assert.deepStrictEqual(st, { 'bill-1_-_20_1_': 'royal_assent', 'bill-2_-_20_1_': 'royal_assent', 'bill-3_-_20_1_': 'royal_assent', 'bill-4_-_20_1_': 'committee_review', 'bill-5_-_20_1_': 'first_reading', 'bill-29_-_19_2_': 'not_passed', 'bill-30_-_19_2_': 'royal_assent', 'bill-1_-_19_1_': 'royal_assent', 'bill-44_-_18_3_': 'royal_assent' });
  assert.deepStrictEqual(bills['bill-4_-_20_1_'], { bill_number: '4 - 20(1)', title: 'Test Act 4 - 20(1)', status: 'committee_review', last_action_date: '2026-01-07', introduced_date: '2026-01-05', jurisdiction: 'CA-NT', legislature: 20, session: 1, source_url: 'https://www.ntlegislativeassembly.ca/documents-proceedings/bills/test-act-4-20-1-' });
  assert.strictEqual(bills['bill-5_-_20_1_'].source_url, 'https://www.ntlegislativeassembly.ca/content/test-act-5-0');
  assert.strictEqual(bills['bill-5_-_20_1_'].title, "T's & Act");
  assert.deepStrictEqual([bills['bill-44_-_18_3_'].legislature, bills['bill-44_-_18_3_'].session], [18, 3]);
  // A session option not seen before (a new session or assembly) stops the update for review.
  const next = ntSite({ 134: cur, 132: ntBills(1, '19(2)'), 130: ntBills(1, '19(1)'), 129: ntBills(1, '18(3)') }, { 145: '2nd Session (20th)', ...NT_SESSIONS });
  const p2 = await B.fetchParsed('CA-NT', { fetchText: async (u) => (await ntFetch(next)(u)).text(), sleep: async () => {} });
  assert.match(B.normalize('CA-NT', p2).rejected.join(), /not seen before \(2nd Session \(20th\)\)/);
});

test('Northwest Territories run: existing ids and other fields kept, wrong session labels and dates corrected in one approved import; a rerun writes only _source', async () => {
  assert.strictEqual(U.parseArgs(['--jurisdiction=CA-NT']).jurisdiction, 'CA-NT');
  assert.throws(() => U.parseArgs(['--jurisdiction=CA-XX']), /unsupported/);
  const NT = 'subnational_bills/CA-NT/bills';
  const legacy = (id, num, extra = {}) => [`${NT}/${id}`, { title: `TEST ACT ${num}`, bill_number: num, status: 'in_progress', last_action_date: '', introduced_date: '', sponsor: '', jurisdiction: 'CA-NT', legislature: 20, session: 1, source_url: 'https://www.ntlegislativeassembly.ca/old', last_updated: '2026-06-01T22:06:48.503Z', ...extra }];
  const site = ntSite({ 134: ntBills(60, '20(1)'), 132: ntBills(100, '19(2)'), 130: ntBills(2, '19(1)'), 129: ntBills(1, '18(3)') });
  const initial = Object.fromEntries([legacy('bill-1_-_20_1_', '1 - 20(1)'), legacy('bill-7_-_19_2_', '7 - 19(2)', { status: 'royal_assent' })]);
  const dir = tmp();
  const opts = { jurisdiction: 'CA-NT', fetchImpl: ntFetch(site), sleep: async () => {} };
  const check = await run(fakeDb(initial), '', { ...opts, reportDir: dir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.deepStrictEqual([check.bills, check.creates, check.updates], [163, 161, 2]);
  const db = fakeDb(initial);
  const r = await run(db, '', { ...opts, write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.status, 'IMPORTED', r.error);
  assert.strictEqual(r.written, 164);
  const b7 = db.store.get(`${NT}/bill-7_-_19_2_`);
  assert.deepStrictEqual([b7.legislature, b7.session, b7.introduced_date, b7.last_action_date, b7.sponsor], [19, 2, '2026-01-05', '2026-01-09', '']);
  assert.strictEqual(db.store.get(`${NT}/bill-60_-_20_1_`).introduced_date, '2026-01-05');
  assert.strictEqual(db.store.get(`${NT}/_source`).source_id, 'SRC-NT-001');
  assert.strictEqual(db.store.get(`${NT}/_source`).terms_url, null);
  const again = await run(db, '', { ...opts, write: true });
  assert.deepStrictEqual([again.status, again.written], ['CHECKED', 1]);
});

const NU_COLS = ['field-date-of-notice', 'field-first-reading', 'field-second-reading', 'field-reported', 'field-reported-whole', 'field-third-reading', 'field-date-of-assent'];
const nuCell = (c, d) => `<td headers="view-${c}-table-column" class="views-field">${d ? `<time datetime="x" class="datetime">${d}</time>` : ''} </td>`;
const nuRow = (n, dates) => `<tr><td headers="view-title-table-column" class="views-field views-field-title"><strong> BILL ${n}<br> <span><a href="/sites/default/files/2026-10/Bill_${n}_EF.pdf" type="application/pdf">AN ACT ${n}</a></span> </strong> </td>${NU_COLS.map((c, i) => nuCell(c, dates[i])).join('')}<td class="views-field views-field-edit-node"> </td></tr>`;
const nuPage = (rows) => `<html><body><table class="views-table cols-9"><thead><tr><th id="view-title-table-column">Bill</th>${NU_COLS.map((c) => `<th id="view-${c}-table-column">x</th>`).join('')}<th></th></tr></thead><tbody>${rows.join('')}</tbody></table></body></html>`;

test('Nunavut: stage = furthest dated step, introduced = first reading (not notice), ids bill-<n>; a reused bill number stops later runs', async () => {
  const NU = 'subnational_bills/CA-NU/bills';
  const D = ['May 22, 2026', 'May 25, 2026', 'May 26, 2026', 'June 02, 2026', 'June 10, 2026', 'June 11, 2026', 'June 11, 2026'];
  const page = nuPage([nuRow(1, D), nuRow(2, [D[0], D[1], D[2]]), nuRow(3, [D[0]])]);
  const p = B.normalize('CA-NU', B.parseNuIndex(page));
  assert.deepStrictEqual(p.rejected, []);
  assert.deepStrictEqual(Object.keys(p.bills), ['bill-1', 'bill-2', 'bill-3']);
  assert.deepStrictEqual(['bill-1', 'bill-2', 'bill-3'].map((id) => p.bills[id].status), ['royal_assent', 'second_reading', 'notice_given']);
  assert.deepStrictEqual([p.bills['bill-1'].introduced_date, p.bills['bill-1'].last_action_date, p.bills['bill-3'].introduced_date], ['2026-05-25', '2026-06-11', '']);
  assert.deepStrictEqual([p.bills['bill-1'].legislature, p.bills['bill-1'].session], [7, null]);
  assert.strictEqual(p.bills['bill-1'].source_url, 'https://www.assembly.nu.ca/sites/default/files/2026-10/Bill_1_EF.pdf');
  assert.throws(() => B.parseNuIndex(page.replace('field-third-reading', 'field-other')), /columns changed/);
  // Stored seed record (notice date as introduced, in progress, extra field) is corrected; the other field is kept.
  const initial = { [`${NU}/bill-1`]: { bill_number: 'Bill 1', title: 'AN ACT 1', status: 'in_progress', introduced_date: '2026-05-22', last_action_date: '2026-05-22', jurisdiction: 'CA-NU', legislature: null, session: null, sponsor: '', source_url: 'https://www.assembly.nu.ca/sites/default/files/2026-10/Bill_1_EF.pdf', last_updated: '2026-06-01T00:00:00Z' } };
  const fetchImpl = async () => ({ ok: true, status: 200, url: 'https://www.assembly.nu.ca/bills-and-legislation', headers: { get: () => null }, text: async () => page });
  const dir = tmp();
  const check = await run(fakeDb(initial), '', { jurisdiction: 'CA-NU', fetchImpl, reportDir: dir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.deepStrictEqual([check.bills, check.creates, check.updates], [3, 2, 1]);
  const db = fakeDb(initial);
  const r = await run(db, '', { jurisdiction: 'CA-NU', fetchImpl, write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.status, 'IMPORTED', r.error);
  const b1 = db.store.get(`${NU}/bill-1`);
  assert.deepStrictEqual([b1.status, b1.introduced_date, b1.sponsor], ['royal_assent', '2026-05-25', '']);
  assert.strictEqual(db.store.get(`${NU}/_source`).source_id, 'SRC-NU-001');
  // New session: "Bill 2" is now a different bill (first reading changed): the run stops and writes nothing.
  const next = nuPage([nuRow(1, D), nuRow(2, ['February 20, 2027', 'February 21, 2027']), nuRow(3, [D[0]])]);
  const stop = await run(db, '', { jurisdiction: 'CA-NU', write: true, fetchImpl: async () => ({ ok: true, status: 200, url: 'https://www.assembly.nu.ca/bills-and-legislation', headers: { get: () => null }, text: async () => next }) });
  assert.strictEqual(stop.status, 'FAILED');
  assert.match(stop.error, /bill-2: first reading changed/);
  assert.strictEqual(db.store.get(`${NU}/bill-2`).introduced_date, '2026-05-25');
});

const NL_BASE = 'https://www.assembly.nl.ca/HouseBusiness/Bills/';
const nlIndex = (sessions) => `<html><body>${sessions.map((k) => `<a href="${k}/">${k}</a>`).join(' ')}</body></html>`;
const nlRow = (n, link, title, d) => `<td>${n}.</td> <td>${link ? `<a href="${link}" target="_blank">${title}</a>` : title}</td> ${[d[0], d[1], d[2], d[0] ? 'No.' : '', d[3], d[4], d[4] ? 'c.1' : ''].map((x) => `<td>${x || ''}</td>`).join(' ')} </tr>`;
// As published: the header row, then rows without opening <tr> tags, then an empty template row.
const nlSession = (rows) => `<table class="bills table"> <thead> <th>No.</th> <th>Bill</th> <th>First Reading</th> <th>Second Reading</th> <th>Committee*</th> <th>Amendments</th> <th>Third Reading</th> <th>Royal Assent</th> <th>Act</th> </thead> <tr> ${rows.join(' ')} ${'<td></td>'.repeat(9)} </tr></table>`;

test('Newfoundland and Labrador: rows without <tr>, links kept as published (misspelled or missing), notice-only bill, known date misspelling; a newer session stops the run', async () => {
  const NLB = 'subnational_bills/CA-NL/bills';
  const RA = ['March 3, 2026', 'June 1, 2026', 'June 1, 2026', 'June 2, 2026', 'June 2, 2026'];
  const session = nlSession([
    nlRow(2, 'bill2602.htm', 'Seniors\' Advocate Act', RA),
    nlRow(32, 'billl2632.htm', 'Workplace Act No. 3 (Amdt.)', RA),
    nlRow(35, 'bill2635.htm', 'Tobacco Act (Amdt.)', ['November 16, 2026', 'Novemeber 17, 2026', 'November 17, 2026']),
    nlRow(37, '', 'Highway Traffic Act (Amdt.)', ['November 16, 2026']),
    nlRow(44, '', 'Police Act', []),
  ]);
  const pages = (sessions) => ({ [NL_BASE]: nlIndex(sessions), [`${NL_BASE}ga51session1/`]: session });
  const fetchFor = (p) => async (url) => ({ ok: true, status: 200, url, headers: { get: () => null }, text: async () => p[url] });
  const p = B.normalize('CA-NL', await B.fetchParsed('CA-NL', { fetchText: async (u) => pages(['ga50session2', 'ga51session1'])[u], sleep: async () => {} }));
  assert.deepStrictEqual(p.rejected, []);
  assert.deepStrictEqual(Object.keys(p.bills), ['bill-2', 'bill-32', 'bill-35', 'bill-37', 'bill-44']);
  assert.deepStrictEqual(Object.values(p.bills).map((b) => b.status), ['royal_assent', 'royal_assent', 'committee_of_the_whole_house', 'first_reading', 'notice_given']);
  assert.strictEqual(p.bills['bill-32'].source_url, `${NL_BASE}ga51session1/billl2632.htm`);
  assert.strictEqual(p.bills['bill-37'].source_url, `${NL_BASE}ga51session1/`);
  assert.deepStrictEqual([p.bills['bill-35'].last_action_date, p.bills['bill-44'].introduced_date, p.bills['bill-44'].last_action_date], ['2026-11-17', '', '']);
  assert.deepStrictEqual([p.bills['bill-2'].introduced_date, p.bills['bill-2'].last_action_date, p.bills['bill-2'].legislature, p.bills['bill-2'].session], ['2026-03-03', '2026-06-02', 51, 1]);
  assert.throws(() => B.parseNlSession(session.replace('<th>Act</th>', '<th>Chapter</th>')), /columns changed/);
  // Stored seed record (malformed link, in progress, sponsor) is corrected; the sponsor field is kept.
  const initial = { [`${NLB}/bill-2`]: { bill_number: 'Bill 2', title: 'Seniors\' Advocate Act', status: 'in_progress', introduced_date: '2026-03-03', last_action_date: '2026-03-03', jurisdiction: 'CA-NL', legislature: 51, session: 1, sponsor: '', source_url: 'https://www.assembly.nl.cabill2602.htm', last_updated: '2026-06-01T22:06:48.007Z' } };
  const dir = tmp();
  const opts = { jurisdiction: 'CA-NL', fetchImpl: fetchFor(pages(['ga51session1'])), sleep: async () => {} };
  const check = await run(fakeDb(initial), '', { ...opts, reportDir: dir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.deepStrictEqual([check.bills, check.creates, check.updates], [5, 4, 1]);
  const db = fakeDb(initial);
  const r = await run(db, '', { ...opts, write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.status, 'IMPORTED', r.error);
  const b2 = db.store.get(`${NLB}/bill-2`);
  assert.deepStrictEqual([b2.status, b2.source_url, b2.sponsor], ['royal_assent', `${NL_BASE}ga51session1/bill2602.htm`, '']);
  assert.strictEqual(db.store.get(`${NLB}/_source`).source_id, 'SRC-NL-001');
  // A newer session on the index: the run stops and writes nothing.
  const stop = await run(db, '', { ...opts, write: true, fetchImpl: fetchFor(pages(['ga51session1', 'ga51session2'])) });
  assert.strictEqual(stop.status, 'FAILED');
  assert.match(stop.error, /newer session \(ga51session2\)/);
});

test('British Columbia: JSON feed with strict checks; ended session (not passed / Royal Assent); members\' bill ids; links from document paths; a newer session or changed feed stops the run', async () => {
  const BCB = 'subnational_bills/CA-BC/bills';
  const GQL = 'https://api.lims.leg.bc.ca/graphql';
  const FEED = 'https://api.lims.leg.bc.ca/pdms/bills/progress-of-bills/206';
  const LINK = 'https://www.leg.bc.ca/parliamentary-business/overview/43rd-parliament/2nd-session/bills/';
  const session = (s) => JSON.stringify({ data: { allSessions: { nodes: [{ id: 206, number: 2, parliamentId: 43, startDate: '2026-02-12', endDate: '2026-09-22', ...s }] } } });
  const steps = (d) => ({ firstReading: null, secondReading: null, committeeReading: null, reportReading: null, thirdReading: null, royalAssent: null, ...d });
  const file = (p) => ({ readingTypeId: 1, readingDate: null, fileName: p.split('/').pop(), path: `/ldp/43rd2nd/${p}` });
  const row = (type, n, title, d, files, extra = {}) => ({ billId: n, billNumber: n, billTypeId: type, title, ...steps(d), chapterNumber: d.royalAssent ? 5 : null, ruledOutOfOrder: false, reinstated: false, memberAlias: 'Someone', files: { nodes: files.map(file) }, ...extra });
  const feed = [
    row(1, 1, 'An Act to Ensure the Supremacy of Parliament', { firstReading: '2026-02-12' }, ['1st_read/gov01-1.htm']),
    // Third reading appears only on its document, as published for bill 2.
    row(1, 2, 'Budget Measures Implementation Act, 2026', { firstReading: '2026-02-17', secondReading: '2026-03-09', committeeReading: '2026-04-01', reportReading: '2026-04-01', royalAssent: '2026-04-16' }, ['1st_read/gov02-1.htm', '3rd_read/gov02-3.htm']),
    row(2, 217, 'Dashboard Cameras in Commercial Vehicles Act', { firstReading: '2025-10-23', secondReading: '2025-11-24', committeeReading: '2026-05-19', reportReading: '2026-05-25', thirdReading: '2026-05-25', royalAssent: '2026-05-28' }, ['1st_read/m217-1.htm', 'amend/m217-2.htm', '3rd_read/m217-3.htm'], { reinstated: true }),
    row(2, 235, 'Drug Recovery and Community Safety Act', { firstReading: '2026-03-05' }, ['1st_read/m235-1.htm'], { ruledOutOfOrder: true }),
    // Padding to the source's plausible count (40–60): members' bills that died after first reading.
    ...Array.from({ length: 40 }, (_, i) => row(2, 250 + i, `Example Act No. ${i + 1}`, { firstReading: '2026-04-20' }, [`1st_read/m${250 + i}-1.htm`])),
  ];
  const calls = [];
  const fetchFor = (sess, body) => async (url, init = {}) => { calls.push([url, init.method || 'GET']); return { ok: true, status: 200, url, headers: { get: () => null }, text: async () => (url === GQL ? sess : body) }; };
  const opts = (sess = session(), body = JSON.stringify(feed)) => ({ jurisdiction: 'CA-BC', fetchImpl: fetchFor(sess, body), sleep: async () => {} });
  const p = B.normalize('CA-BC', await B.fetchParsed('CA-BC', { fetchText: async (u) => (u === GQL ? session() : JSON.stringify(feed)), sleep: async () => {} }));
  assert.deepStrictEqual(p.rejected, []);
  assert.deepStrictEqual(Object.keys(p.bills).slice(0, 5), ['bill-1', 'bill-2', 'bill-m217', 'bill-m235', 'bill-m250']);
  assert.deepStrictEqual(Object.values(p.bills).slice(0, 4).map((b) => [b.bill_number, b.status]), [['Bill 1', 'not_passed'], ['Bill 2', 'royal_assent'], ['Bill M 217', 'royal_assent'], ['Bill M 235', 'not_passed']]);
  assert.deepStrictEqual([p.bills['bill-m217'].introduced_date, p.bills['bill-m217'].last_action_date, p.bills['bill-m217'].source_url], ['2025-10-23', '2026-05-28', `${LINK}3rd_read/m217-3.htm`]);
  assert.deepStrictEqual([p.bills['bill-2'].source_url, p.bills['bill-2'].legislature, p.bills['bill-2'].session], [`${LINK}3rd_read/gov02-3.htm`, 43, 2]);
  assert.ok(!('chapter' in p.bills['bill-2']) && !('sponsor' in p.bills['bill-2']));
  // An unexpected document path rejects the run; a changed field type stops it before anything is compared.
  const badPath = B.normalize('CA-BC', B.parseBcFeed(JSON.stringify([row(1, 3, 'X Act', { firstReading: '2026-02-17' }, ['../evil/gov03-1.htm'])])));
  assert.strictEqual(badPath.rejected.length, 1);
  assert.throws(() => B.parseBcFeed(JSON.stringify([{ ...feed[0], firstReading: 'Feb 12, 2026' }])), /unexpected data/);
  assert.throws(() => B.parseBcFeed(JSON.stringify([{ ...feed[0], billTypeId: 9 }])), /billTypeId/);
  // First import (POST for the session list, then GET for the feed), hash-gated.
  const dir = tmp();
  const check = await run(fakeDb({}), '', { ...opts(), reportDir: dir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.deepStrictEqual(calls.slice(0, 2), [[GQL, 'POST'], [FEED, 'GET']]);
  assert.deepStrictEqual([check.bills, check.creates, check.updates], [44, 44, 0]);
  const db = fakeDb({});
  const r = await run(db, '', { ...opts(), write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.status, 'IMPORTED', r.error);
  assert.strictEqual(db.store.get(`${BCB}/bill-m235`).status, 'not_passed');
  assert.strictEqual(db.store.get(`${BCB}/_source`).source_id, 'SRC-BC-001');
  // A newer session (the 44th Parliament's first), or the configured session no longer ended: the run stops, nothing written.
  const snapshot = () => JSON.stringify([...db.store.entries()]);
  const before = snapshot();
  const newer = await run(db, '', { ...opts(session({ id: 230, number: 1, parliamentId: 76, startDate: '2027-02-09', endDate: null })), write: true });
  assert.strictEqual(newer.status, 'FAILED');
  assert.match(newer.error, /newer session/);
  const reopened = await run(db, '', { ...opts(session({ endDate: null })), write: true });
  assert.strictEqual(reopened.status, 'FAILED');
  assert.match(reopened.error, /end date/);
  assert.strictEqual(snapshot(), before);
});

test('Ontario: read only from a saved official page (never downloaded); stages from the event history; session, completeness and bill-number reuse stop the run', async () => {
  const ONB = 'subnational_bills/CA-ON/bills';
  const SESSION = '/en/legislative-business/bills/parliament-44/session-1/';
  const NOTE = 'The 44th Parliament, 1st Session began on April 14, 2025.';
  const ev = (date, stage, event, outcome = '-', committee = '-') => ({ date, stage, event, outcome, committee });
  const fr = (date) => [ev(date, 'First Reading', 'Ordered for Second Reading'), ev(date, 'First Reading', 'Vote', 'Carried')];
  const block = ({ id, title, events, href = SESSION + id }) => '<div class="views-row"> <div class="views-field views-field-field-frontend-title"><h2 class="field-content"><a href="' + href + '" hreflang="en">Bill ' + id.slice(5).toUpperCase() + ', ' + title + '</a></h2></div>'
    + '<div class="views-field views-field-field-sponsor"><div class="field-content"><ul><li>Someone, Member</li></ul></div></div><div class="views-field views-field-field-status-table"><div class="field-content"><table><thead><tr><th>Date</th><th>Bill stage</th><th>Event</th><th>Outcome</th><th>Committee</th></tr></thead><tbody>'
    + events.map((e) => '<tr><td>' + [e.date, e.stage, e.event, e.outcome, e.committee].join('</td><td>') + '</td></tr>').join('') + '</tbody></table></div></div> </div>';
  const page = (bills, note = NOTE) => '<!DOCTYPE html><html><body><article class="node node--type-page"><div class="node__content"><div class="clearfix text-formatted field field--name-field-contextual-note field__item"><p>' + note + '</p></div></div></article>' + bills.map(block).join('\n') + '</body></html>';
  const special = {
    1: { title: 'An Act to perpetuate an ancient parliamentary right', events: fr('April 15, 2025') },
    2: { title: 'Protect Ontario Act, 2025', events: [ev('June 5, 2025', 'Royal Assent', 'Royal Assent received'), ev('June 4, 2025', 'Third Reading', 'Vote', 'Carried on division'), ev('May 1, 2025', 'Second Reading', 'Vote', 'Carried'), ...fr('April 16, 2025')] },
    3: { title: 'Defeated Example Act, 2025', events: [ev('October 23, 2025', 'Second Reading', 'Vote', 'Lost on division'), ...fr('October 2, 2025')] },
    4: { title: 'Committee Example Act, 2025', events: [ev('May 8, 2025', 'Second Reading', 'Ordered referred to Standing Committee', '-', 'Standing Committee on the Interior'), ...fr('April 17, 2025')] },
    5: { title: 'Christopher’s Law Amendment Act &amp; More, 2025', events: [ev('December 11, 2025', 'First Reading', 'Ruled out of order', 'Removed from the Orders and Notices Paper'), ...fr('November 20, 2025')] },
    6: { title: 'Debated Example Act, 2026', events: [ev('December 2, 2026', 'Second Reading', 'Debated', 'Debate adjourned'), ...fr('November 30, 2026')] },
  };
  // 232 public bills (1–232, no gaps) and two private bills with a gap in their numbering, as on the official page.
  const bills = () => [
    ...Array.from({ length: 232 }, (_, i) => ({ id: 'bill-' + (i + 1), title: 'Example Act No. ' + (i + 1), events: fr('May 5, 2026'), ...(special[i + 1] || {}) })),
    { id: 'bill-pr1', title: 'Example Capital Inc. Act, 2025', events: [ev('June 5, 2025', 'Royal Assent', 'Royal Assent received'), ...fr('May 1, 2025')] },
    { id: 'bill-pr3', title: 'Example Farms Limited Act, 2026', events: fr('May 6, 2026'), href: 'https://www.ola.org' + SESSION + 'bill-pr3' },
  ];
  const dir = tmp();
  const save = (name, list, note) => { const f = path.join(dir, name); fs.writeFileSync(f, page(list, note), 'utf8'); return f; };
  const p = B.normalize('CA-ON', B.parseFile('CA-ON', page(bills())));
  // The official HTML leaves rows unclosed (no </tr>), as saved with "HTML only"; both forms parse the same.
  assert.deepStrictEqual(B.normalize('CA-ON', B.parseFile('CA-ON', page(bills()).replace(/<\/tr>/g, ''))).bills, p.bills);
  assert.deepStrictEqual(p.rejected, []);
  assert.strictEqual(Object.keys(p.bills).length, 234);
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map((n) => p.bills['bill-' + n].status), ['first_reading', 'royal_assent', 'defeated', 'committee', 'ruled_out_of_order', 'second_reading']);
  assert.deepStrictEqual([p.bills['bill-2'].introduced_date, p.bills['bill-2'].last_action_date, p.bills['bill-2'].bill_number], ['2025-04-16', '2025-06-05', 'Bill 2']);
  assert.strictEqual(p.bills['bill-5'].title, 'Christopher’s Law Amendment Act & More, 2025');
  assert.deepStrictEqual([p.bills['bill-pr3'].bill_number, p.bills['bill-pr3'].source_url, p.bills['bill-pr1'].status], ['Bill PR3', 'https://www.ola.org' + SESSION + 'bill-pr3', 'royal_assent']);
  assert.ok(!('sponsor' in p.bills['bill-2']));
  // Never downloaded: no --from-file is refused, and a run with a saved page makes no request.
  await assert.rejects(B.fetchParsed('CA-ON', { fetchText: async () => '' }), /never downloaded/);
  assert.throws(() => U.parseArgs(['--jurisdiction=CA-ON']), /--from-file/);
  assert.throws(() => B.parseFile('CA-NS', ''), /not from a file/);
  const noFetch = async () => { throw new Error('no request expected'); };
  const opts = (fromFile, extra = {}) => ({ jurisdiction: 'CA-ON', fromFile, fetchImpl: noFetch, ...extra });
  const planDir = tmp();
  const check = await run(fakeDb({}), '', { ...opts(save('a.html', bills())), reportDir: planDir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.deepStrictEqual([check.bills, check.royal_assent, check.creates], [234, 2, 234]);
  assert.match(check.input_file_sha256, /^[0-9a-f]{64}$/);
  const db = fakeDb({});
  const r = await run(db, '', { jurisdiction: 'CA-ON', fetchImpl: noFetch, write: true, plan: path.join(planDir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.status, 'IMPORTED', r.error);
  assert.strictEqual(db.store.get(ONB + '/_source').source_id, 'SRC-ON-001');
  // A later saved page: bill 6 advances to committee; only that bill (and _source) is written.
  const next = bills();
  next[5].events = [ev('December 8, 2026', 'Second Reading', 'Ordered referred to Standing Committee', '-', 'Standing Committee on Social Policy'), ...next[5].events];
  const up = await run(db, '', { ...opts(save('b.html', next)), write: true, now: new Date('2026-12-17T12:00:00Z') });
  assert.deepStrictEqual([up.status, up.updates, up.creates], ['UPDATED', 1, 0], up.error);
  assert.strictEqual(db.store.get(ONB + '/bill-6').status, 'committee');
  // Stops with nothing written: prorogation / new session, an incomplete save (public bill missing), a reused bill number.
  const snapshot = () => JSON.stringify([...db.store.entries()]);
  const before = snapshot();
  const newSession = await run(db, '', { ...opts(save('c.html', next, 'The 44th Parliament, 2nd Session began on March 1, 2027.')), write: true });
  assert.match(newSession.error, /reviewed decision/);
  const gap = await run(db, '', { ...opts(save('d.html', next.filter((b) => b.id !== 'bill-100'))), write: true });
  assert.match(gap.error, /not all on the saved page/);
  const reused = bills();
  reused[0].events = fr('March 3, 2027');
  const reuse = await run(db, '', { ...opts(save('e.html', reused)), write: true, now: new Date('2027-03-04T12:00:00Z') });
  assert.match(reuse.error, /first reading changed/);
  const otherSession = bills();
  otherSession[9].href = '/en/legislative-business/bills/parliament-43/session-1/bill-10';
  const wrongLink = await run(db, '', { ...opts(save('f.html', otherSession)), write: true });
  assert.match(wrongLink.error, /not a bill of/);
  assert.strictEqual(snapshot(), before);
});

test('New Brunswick: session list pages and bill timelines, 10 seconds apart; Motion Defeated is defeated; dates from the timeline; a new or closed session stops the run', async () => {
  const NBB = 'subnational_bills/CA-NB/bills';
  const LIST = 'https://www.legnb.ca/en/legislation/bills?legsession=36';
  const opts = (newest = ['36', '61<sup>st</sup> Legislature - 3<sup>rd</sup>&nbsp;Session (2026-)']) => '<select class="form-control" name="legsession" id="LegislativeSessionId"> <option>All Legislative Sessions</option> <option value="' + newest[0] + '"> ' + newest[1] + ' </option> <option value="35"> 61<sup>st</sup> Legislature - 2<sup>nd</sup>&nbsp;Session (2025-2026) </option></select>';
  const item = (b) => '<article class="list-item bill-list-item"> <a href="/en/legislation/bills/61/3/' + b.n + '/example-act-' + b.n + '"> <div> <span class="bill-number">Bill No. ' + b.n + '</span> </div> <div class="bill-list-item-content"> <span> 61<sup>st</sup> Legislature - 3<sup>rd</sup> Session </span> <header class="bill-list-item-header"> <span class="bill-title">' + b.title + '</span> </header> <div> <ul class="bill-list-item-meta"> <li> <span><i class="far fa-fw fa-calendar"></i>Introduced:</span> <span>' + b.intro + '</span> </li> <li> <span><i class="fas fa-fw fa-tag"></i>Bill Type:</span> <span>Government Bill</span> </li> <li> <span><i class="far fa-fw fa-user"></i>Sponsored by:</span> <span>Hon. Someone</span> </li> <li> <span><i class="fas fa-fw fa-spinner"></i>Status:</span> <span>' + b.status + '</span> </li> </ul> </div> </div> </a> </article>';
  const listPage = (bills, { newest, pages = 1 } = {}) => '<html><body><form>' + opts(newest) + '</form>' + bills.map(item).join('') + (pages > 1 ? '<a href="?legsession=36&amp;page=2">2</a>' : '') + '</body></html>';
  const seg = (stage, date, actions) => '<li class="timeline-segment"> <div class="timeline-segment-content"> <div class="timeline-segment-header"> <h4> <a href="/en/house-business/sessions/61/3"> ' + stage + ' </a> </h4> </div> <ul class="timeline-segment-events"> <li class="timeline-segment-event"> <div class="timeline-segment-event-meta"> <div class="timeline-segment-event-date"> <span>' + date + '</span> </div> <div class="timeline-segment-event-actions"> ' + actions.map((a) => '<span class="timeline-segment-event-action green"> ' + a + ' </span>').join(' ') + ' </div> </div> </li> </ul> </div> </li>';
  const billPage = (segs) => '<html><body><h2>Progression Timeline</h2> <ul id="legislation-timeline"> ' + segs.map((x) => seg(...x)).join(' ') + ' </ul></body></html>';
  const bills = [
    { n: 1, title: 'An Act to Perpetuate a Certain Ancient Right', intro: '10/20/2026', status: 'First Reading', segs: [['First Reading', 'October 20, 2026', ['Introduced']]] },
    { n: 10, title: 'An Act to Amend the Education Act', intro: '10/28/2026', status: 'Royal Assent', segs: [['First Reading', 'October 28, 2026', ['Introduced']], ['Second Reading', 'November 3, 2026', ['Debated', 'Passed']], ['Standing Committee on Economic Policy', 'November 18, 2026', ['Debated', 'Passed']], ['Third Reading', 'November 20, 2026', ['Passed']], ['Royal Assent', 'December 11, 2026', ['Passed']]] },
    { n: 13, title: 'An Act to Amend the Universit&#xE9; de Moncton Act', intro: '11/3/2026', status: 'Royal Assent', segs: [['First Reading', 'November 3, 2026', ['Introduced']], ['Royal Assent', 'December 11, 2026', ['Passed']]] },
    { n: 20, title: 'An Act to Amend the Gasoline and Motive Fuel Tax Act', intro: '12/8/2026', status: 'Second Reading (Motion Defeated)', segs: [['First Reading', 'December 8, 2026', ['Introduced']], ['Second Reading', 'December 10, 2026', ['Debated', 'Defeated']]] },
  ];
  const site = (list, { newest, page2 = [] } = {}) => {
    const pages = { [LIST]: listPage(list, { newest, pages: page2.length ? 2 : 1 }), [LIST + '&page=2']: listPage(page2, { newest }) };
    for (const b of [...list, ...page2]) pages['https://www.legnb.ca/en/legislation/bills/61/3/' + b.n + '/example-act-' + b.n] = billPage(b.segs);
    return pages;
  };
  const gaps = [];
  const calls = [];
  const fetchFor = (pages) => async (url) => { calls.push(url); if (!pages[url]) throw new Error('unexpected request ' + url); return { ok: true, status: 200, url, headers: { get: () => null }, text: async () => pages[url] }; };
  const pages = site(bills.slice(0, 3), { page2: bills.slice(3) });
  const p = B.normalize('CA-NB', await B.fetchParsed('CA-NB', { fetchText: async (u) => pages[u], sleep: async (ms) => gaps.push(ms) }));
  assert.deepStrictEqual(p.rejected, []);
  assert.deepStrictEqual(gaps, [10000, 10000, 10000, 10000, 10000], 'every request after the first waits 10 seconds');
  assert.deepStrictEqual(['bill-1', 'bill-10', 'bill-13', 'bill-20'].map((k) => p.bills[k].status), ['first_reading', 'royal_assent', 'royal_assent', 'defeated']);
  assert.deepStrictEqual([p.bills['bill-10'].introduced_date, p.bills['bill-10'].last_action_date, p.bills['bill-10'].bill_number, p.bills['bill-10'].session], ['2026-10-28', '2026-12-11', 'Bill 10', 3]);
  assert.strictEqual(p.bills['bill-13'].title, 'An Act to Amend the Université de Moncton Act');
  assert.strictEqual(p.bills['bill-20'].source_url, 'https://www.legnb.ca/en/legislation/bills/61/3/20/example-act-20');
  assert.ok(!('sponsor' in p.bills['bill-10']));
  // Disagreements between the list and the bill page are rejected.
  const bad = (over) => B.normalize('CA-NB', { rows: [{ href: '/en/legislation/bills/61/3/5/x', number: 'Bill No. 5', session: '61st Legislature - 3rd Session', title: 'X Act', introduced: '10/27/2026', status: 'Royal Assent', timeline: [{ stage: 'First Reading', events: [{ date: 'October 27, 2026', actions: ['Introduced'] }] }], ...over }] }).rejected.length;
  assert.strictEqual(bad({}), 1, 'Royal Assent status without an assent date');
  assert.strictEqual(bad({ status: 'First Reading', introduced: '10/28/2026' }), 1, 'introduced date differs from First Reading');
  assert.strictEqual(bad({ status: 'Withdrawn' }), 1, 'unknown status');
  assert.strictEqual(bad({ status: 'First Reading', href: '/en/legislation/bills/61/2/5/x' }), 1, 'other session');
  // First import (hash-gated), then a later run with a new session or the session closing stops with nothing written.
  const sleep = async () => {};
  const dir = tmp();
  const check = await run(fakeDb({}), '', { jurisdiction: 'CA-NB', fetchImpl: fetchFor(pages), sleep, reportDir: dir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.deepStrictEqual([check.bills, check.royal_assent, check.creates], [4, 2, 4]);
  assert.ok(calls.every((u) => u.startsWith('https://www.legnb.ca/')));
  const db = fakeDb({});
  const r = await run(db, '', { jurisdiction: 'CA-NB', fetchImpl: fetchFor(pages), sleep, write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.status, 'IMPORTED', r.error);
  assert.strictEqual(db.store.get(NBB + '/bill-20').status, 'defeated');
  assert.strictEqual(db.store.get(NBB + '/_source').source_id, 'SRC-NB-001');
  const snapshot = () => JSON.stringify([...db.store.entries()]);
  const before = snapshot();
  for (const newest of [['37', '62<sup>nd</sup> Legislature - 1<sup>st</sup>&nbsp;Session (2027-)'], ['36', '61<sup>st</sup> Legislature - 3<sup>rd</sup>&nbsp;Session (2026-2027)']]) {
    const stop = await run(db, '', { jurisdiction: 'CA-NB', fetchImpl: fetchFor(site(bills, { newest })), sleep, write: true });
    assert.strictEqual(stop.status, 'FAILED');
    assert.match(stop.error, /reviewed decision/);
  }
  assert.strictEqual(snapshot(), before);
});

test('Alberta: session list then one Assembly Dashboard; statuses (defeated, committee, withdrawn); markers stripped; legacy records updated in place with sponsors cleared and backed up; a new session stops the run', async () => {
  const ABB = 'subnational_bills/CA-AB/bills';
  const LIST = 'https://www.assembly.ab.ca/assembly-business/bills/bills-by-legislature';
  const DASH = 'https://www.assembly.ab.ca/assembly-business/assembly-dashboard?legl=31&session=2&sectionb=d';
  const list = (selected = 'Legislature 31, Session 2 (2025-2026)', extra = '') => '<div class="lao-menu"><div class="lao-menu-top">' + selected + '</div><div class="lao-menu-content"><div class="lao-selected">' + selected + '</div>' + extra + '<div><a href="/assembly-business/bills/bills-by-legislature?legl=31&session=1#m">Legislature 31, Session 1 (2023-2025)</a></div></div></div>';
  const entry = ([r, date, result]) => '<div class="b_entry b_' + r + '">\n<div class="b_reading">\n<span class="reading">' + r + '</span>\n</div>\n<div class="b_date"><a href="#">' + date + '</a> pm</div>\n<div class="b_status">' + result + '</div>\n<div class="b_hansard"></div>\n</div>\n';
  const bill = ([infoid, num, title, events]) => '<a id="g' + infoid + '"></a><div class="bill billgt"><div><div><div class="item billgt"><div><a data-toggle="collapse" data-target="#h' + infoid + '">Bill&nbsp;' + num + '</a></div>           <div>' + title + '</div></div></div></div><div id="h' + infoid + '" class="collapse"><div><div class="details"><div class="detail">\n  <div>Legislature</div>  <div>Legislature 31, Session 2</div></div><div class="detail"><div>Sponsor</div><div>Someone</div></div></div></div><div>' + events.map(entry).join('') + '</div></div>';
  const RA = [['1R', 'Oct 23, 2025', 'passed'], ['2R', 'Oct 30, 2025', 'passed'], ['CW', 'Nov 4, 2025', 'passed with amendments'], ['3R', 'Nov 6, 2025', 'passed'], ['RA', 'Nov 26, 2025', 'outside of House sitting'], ['CF', 'on proclamation', 'SA 2025 c17']];
  const bills = [
    ['12086', '1', 'International Agreements Act*', RA],
    ['12102', '2', 'Financial Statutes Amendment Act, 2025 (No. 2) ($)*', RA],
    ['12107', '3', 'Traveller Protection Act', [['1R', 'Dec 1, 2026', 'passed'], ['2R', 'Dec 2, 2026', 'passed on division'], ['CW', 'Dec 3, 2026', 'adjourned']]],
    ['12092', '201', 'Employment Standards Amendment Act, 2025', [['1R', 'Oct 30, 2025', 'passed'], ['2R', 'Nov 17, 2025', 'defeated on division']]],
    ['12111', '202', 'Non-Disclosure Agreements Act', [['1R', 'Mar 19, 2026', 'passed'], ['2R', 'Mar 23, 2026', 'referred to Standing Committee on Families and Communities']]],
    ['12132', '203', 'Pharmacy Statutes Amendment Act, 2026', [['1R', 'May 13, 2026', 'passed'], ['2R', 'Nov 16, 2026', 'withdrawn']]],
    ['12116', 'Pr1', 'The Ranchmen’s Club Ordinance Amendment Act, 2026', [['1R', 'Mar 26, 2026', 'passed; referred to the Standing Committee on Private Bills'], ['1R', 'Apr 20, 2026', 'reported to Assembly; proceeded with']]],
    // Enough bills to pass the source's minimum count (the session has 66).
    ...Array.from({ length: 60 }, (_, k) => [String(13000 + k), String(4 + k), `Example Act ${4 + k}`, [['1R', 'Dec 1, 2026', 'passed']]]),
  ];
  const dash = (bs) => '<div class="accordion" id="accordionBill"><a id="anchorbillgt"></a><div class="head">Government Bills</div>' + bs.map(bill).join('') + '</div>';
  const site = (over = {}) => ({ [LIST]: list(), [DASH]: dash(bills), ...over });
  const gaps = [];
  const p = B.normalize('CA-AB', await B.fetchParsed('CA-AB', { fetchText: async (u) => site()[u], sleep: async (ms) => gaps.push(ms) }));
  assert.deepStrictEqual(p.rejected, []);
  assert.deepStrictEqual(gaps, [5000]);
  assert.deepStrictEqual(['bill-1', 'bill-3', 'bill-201', 'bill-202', 'bill-203', 'bill-pr1'].map((k) => p.bills[k].status), ['royal_assent', 'second_reading', 'defeated', 'committee', 'withdrawn', 'first_reading']);
  assert.deepStrictEqual([p.bills['bill-1'].title, p.bills['bill-2'].title], ['International Agreements Act', 'Financial Statutes Amendment Act, 2025 (No. 2)']);
  assert.deepStrictEqual([p.bills['bill-1'].introduced_date, p.bills['bill-1'].last_action_date, p.bills['bill-pr1'].bill_number, p.bills['bill-1'].sponsor], ['2025-10-23', '2025-11-26', 'Bill Pr1', '']);
  assert.strictEqual(p.bills['bill-1'].source_url, 'https://www.assembly.ab.ca/assembly-business/bills/bill?billinfoid=12086&from=bills');
  // A gap in a numbering series or a bill from another session is rejected.
  assert.ok(B.normalize('CA-AB', { bills: B.parseAbDashboard(dash(bills.filter((b) => b[1] !== '2'))) }).rejected.some((x) => /2 is missing/.test(x)));
  assert.ok(B.normalize('CA-AB', { bills: B.parseAbDashboard(dash(bills).replace('Legislature 31, Session 2</div>', 'Legislature 31, Session 1</div>')) }).rejected.length);
  // First import over the legacy records: updated in place (ids, links and other fields kept), sponsors cleared, backed up.
  const legacy = { bill_number: 'Bill 201', title: 'Employment Standards Amendment Act, 2025', status: 'in_progress', last_action_date: '2025-11-17', introduced_date: '2025-10-30', session: 2, legislature: 31, sponsor: 'Ellingson', jurisdiction: 'CA-AB', source_url: 'https://www.assembly.ab.ca/assembly-business/bills/bill?billinfoid=12092&from=bills', last_updated: '2026-05-31T20:32:14.148Z' };
  const db = fakeDb({ [ABB + '/bill-201']: legacy });
  const backups = [];
  const fetchFor = (pages) => async (url) => { if (!pages[url]) throw new Error('unexpected request ' + url); return { ok: true, status: 200, url, headers: { get: () => null }, text: async () => pages[url] }; };
  const dir = tmp();
  const check = await run(db, '', { jurisdiction: 'CA-AB', fetchImpl: fetchFor(site()), sleep: async () => {}, reportDir: dir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.deepStrictEqual([check.bills, check.creates, check.updates], [67, 66, 1]);
  const r = await run(db, '', { jurisdiction: 'CA-AB', fetchImpl: fetchFor(site()), sleep: async () => {}, write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256, backupWriter: async (a) => { backups.push(a); return { path: 'backup' }; } });
  assert.strictEqual(r.status, 'IMPORTED', r.error);
  const after = db.store.get(ABB + '/bill-201');
  assert.deepStrictEqual([after.status, after.sponsor, after.source_url, after.introduced_date], ['defeated', '', legacy.source_url, '2025-10-30']);
  assert.strictEqual(backups.length, 1);
  assert.strictEqual(backups[0].data.bills['bill-201'].sponsor, 'Ellingson');
  // A newer session selected or linked stops a later refresh with nothing written.
  const before = JSON.stringify([...db.store.entries()]);
  for (const pages of [site({ [LIST]: list('Legislature 31, Session 3 (2026-2027)') }), site({ [LIST]: list(undefined, '<div><a href="/assembly-business/bills/bills-by-legislature?legl=32&session=1#m">Legislature 32, Session 1</a></div>') })]) {
    const stop = await run(db, '', { jurisdiction: 'CA-AB', fetchImpl: fetchFor(pages), sleep: async () => {}, write: true });
    assert.strictEqual(stop.status, 'FAILED');
    assert.match(stop.error, /reviewed decision/);
  }
  assert.strictEqual(JSON.stringify([...db.store.entries()]), before);
});

test('Quebec: English list (session check) then the French progress report; statuses from dated stages; committee still sitting; unknown stage, missing bill, carried-over bill and a new session stop the run', async () => {
  const QCB = 'subnational_bills/CA-QC/bills';
  const LIST = 'https://www.assnat.qc.ca/en/travaux-parlementaires/projets-loi/projets-loi-44-1.html';
  const REPORT = 'https://www.assnat.qc.ca/fr/travaux-parlementaires/projets-loi/rapport/projets-loi-44-1.html';
  const CURRENT = 'Current session - 44th Legislature, 1st Session (December 1, 2026 - )';
  const list = (rows, first = [LIST, CURRENT]) => '<select name="x" id="ctl00_ColCentre_ContenuColonneGauche_ddlChoixSession"> <option value="' + first[0] + '" title="t">' + first[1] + '</option> <option selected="selected" value="' + LIST + '" title="t">' + CURRENT + '</option> <option value="https://www.assnat.qc.ca/en/travaux-parlementaires/projets-loi/projets-loi-43-3.html">43rd Legislature, 3rd Session (May 5, 2026 - August 27, 2026)</option> </select>'
    + '<table id="tblListeProjetLoi" class="tableTriable"><thead><tr><th>No.</th></tr></thead> <tbody> ' + rows.map(([n, title, last, sess = '44-1']) => '<tr> <td> ' + n + ' </td> <td> <span style="display:none;">' + title + '</span> <p class="lienAssocie"><a href=\'https://www.assnat.qc.ca/Media/Process.aspx?x\'>' + title + ' (PDF)</a></p> <ul class="ListeLien"> <li><a href=\'/en/travaux-parlementaires/projets-loi/projet-loi-' + n + '-' + sess + '.html\'> Stages in the consideration of Bill ' + n + '</a></li></ul> </td> <td> Government bills </td> <td> ' + last + ' </td> <td> </td> <td> </td> </tr> ').join('') + '</tbody> </table>';
  const report = (bills, session = '44<sup>e</sup> législature, 1<sup>re</sup> session (1 décembre 2026 - )') => '<h1>Cheminement des projets de loi</h1><p>Cheminement des projets de loi présentés à l\'Assemblée nationale du Québec</p><p>' + session + '</p><p>Choisir une autre session : </p>'
    + '<table style="width:100%;" id="listeProjetLoi"><tbody>' + bills.map(([n, stages]) => '<tr style="width:100%;"><th><div><div style="width:50px;float:left;">N&deg;' + n + '</div><div>Loi</div></div><div><b>Type :</b> Public du gouvernement </div><table><caption>&Eacute;tapes</caption>' + stages.map(([name, value]) => '<tr> <th style="width:200px;" scope="row">' + name + ' : </th> <td style="background-color:#FFFFFF;"> ' + value + ' </td> </tr>').join('') + '</table></th></tr>').join('') + '</tbody></table>';
  const RA = [['Présentation', '24 octobre 2025 (à la majorité des voix)'], ['Adoption du principe', '24 octobre 2025'], ['Étude détaillée en commission', '24 octobre 2025 (en commission plénière)'], ['Prise en considération du rapport de commission', '24 octobre 2025 (Cette étape a été franchie le 25 octobre 2025)'], ['Adoption', '24 octobre 2025 (Cette étape a été franchie le 25 octobre 2025 (Vote: Pour 63, Contre 27, Abstention 0))'], ['Sanction', '25 octobre 2025'], ['Chapitre dans le Recueil annuel des lois du Québec :', '2025, chapitre 25'], ["Mode d'entrée en vigueur", 'le 25 octobre 2025']];
  const rows = [
    ['2', 'An Act to extend the limitation on lessors’ right of eviction', 'Sanction'],
    ['1', 'An Act respecting indemnities', 'Présentation'],
    ['4', 'An Act respecting sovereignty', 'Adoption du principe'],
    ['5', 'An Act respecting vacations', 'Présentation'],
    ['6', 'An Act respecting mines', 'Adoption'],
    ['7', 'An Act respecting forests', 'Prise en considération du rapport de commission'],
    ['190', 'Parliamentary Budget Officer Act', 'Présentation'],
    ['200', 'An Act respecting Ville de Québec', 'Dépôt du rapport de commission'],
    ['201', 'An Act respecting a private company', 'Présentation'],
  ];
  const stages = {
    2: RA,
    1: [['Présentation', '3 décembre 2026']],
    // Adoption in principle completed; detailed study still sitting (the list's last stage completed lags behind).
    4: [['Présentation', '1er décembre 2026'], ['Adoption du principe', '9 décembre 2026'], ['Consultations particulières', 'Commission des institutions le 10 décembre 2026, le 11 décembre 2026'], ['Étude détaillée en commission', 'Commission des institutions le 15 décembre 2026']],
    5: [['Présentation', '11 décembre 2026']],
    6: [['Présentation', '2 décembre 2026'], ['Adoption du principe', '3 décembre 2026'], ['Étude détaillée en commission', '4 décembre 2026 (en commission plénière)'], ['Prise en considération du rapport de commission', '8 décembre 2026'], ['Adoption', '9 décembre 2026']],
    7: [['Présentation', '2 décembre 2026'], ['Adoption du principe', '3 décembre 2026'], ['Étude détaillée en commission', 'Commission des finances publiques le 4 décembre 2026'], ['Prise en considération du rapport de commission', '10 décembre 2026']],
    190: [['Présentation', '4 décembre 2026 (Vote : Pour 122, Contre 0, Abstention 2)']],
    // A private bill goes to committee before adoption in principle.
    200: [['Présentation', '2 décembre 2026'], ['Étude détaillée en commission', 'Commission de l\'économie et du travail le 8 décembre 2026'], ['Dépôt du rapport de commission', '9 décembre 2026 (amendements)']],
    // Sent to a committee that has not sat yet: named with no date.
    201: [['Présentation', '9 décembre 2026'], ['Étude détaillée en commission', 'Commission de l\'aménagement du territoire le']],
  };
  const rep = (over = {}) => Object.entries({ ...stages, ...over }).map(([n, s]) => [n, s]);
  const site = (over = {}) => ({ [LIST]: list(rows), [REPORT]: report(rep()), ...over });
  const gaps = [];
  const p = B.normalize('CA-QC', await B.fetchParsed('CA-QC', { fetchText: async (u) => site()[u], sleep: async (ms) => gaps.push(ms) }));
  assert.deepStrictEqual(p.rejected, []);
  assert.deepStrictEqual(gaps, [10000]);
  assert.deepStrictEqual(['bill-2', 'bill-1', 'bill-4', 'bill-6', 'bill-7', 'bill-200', 'bill-201'].map((k) => p.bills[k].status), ['royal_assent', 'introduced', 'committee', 'passed', 'report_stage', 'committee', 'committee']);
  assert.deepStrictEqual([p.bills['bill-2'].introduced_date, p.bills['bill-2'].last_action_date, p.bills['bill-4'].introduced_date, p.bills['bill-4'].last_action_date, p.bills['bill-201'].last_action_date], ['2025-10-24', '2025-10-25', '2026-12-01', '2026-12-15', '2026-12-09']);
  assert.deepStrictEqual([p.bills['bill-2'].title, p.bills['bill-2'].bill_number, p.bills['bill-2'].source_url], ['An Act to extend the limitation on lessors’ right of eviction', 'Bill 2', 'https://www.assnat.qc.ca/en/travaux-parlementaires/projets-loi/projet-loi-2-44-1.html']);
  assert.ok(!('sponsor' in p.bills['bill-2']));
  assert.ok(p.warnings.some((w) => /bill-201: .*not yet dated/.test(w)));
  // Unknown stage, a bill missing from the report, a disagreeing last stage, a carried-over bill and stages out of date order are rejected.
  const bad = (listRows, over) => B.normalize('CA-QC', { rows: B.parseQcList(list(listRows)).rows, report: B.parseQcReport(report(rep(over))).bills }).rejected;
  assert.ok(bad(rows, { 5: [['Présentation', '11 décembre 2026'], ['Retrait', '12 décembre 2026']] }).some((x) => /bill-5: unknown stage "Retrait"/.test(x)));
  assert.ok(bad([...rows, ['8', 'An Act', 'Présentation']], {}).some((x) => /bill-8: not in the progress report/.test(x)));
  assert.ok(bad(rows.map((r) => (r[0] === '1' ? ['1', r[1], 'Sanction'] : r)), {}).some((x) => /bill-1: the list's last stage/.test(x)));
  assert.ok(bad(rows.map((r) => (r[0] === '5' ? [...r, '43-2'] : r)), {}).some((x) => /bill-5: link .*43-2/.test(x)));
  assert.ok(bad(rows, { 6: [['Présentation', '9 décembre 2026'], ['Adoption du principe', '3 décembre 2026']] }).length);
  assert.ok(bad(rows, { 1: [['Présentation', 'date inconnue']] }).some((x) => /bill-1: Présentation has no valid date/.test(x)));
  // Check mode, then the approved first import; a new session in the list or the report stops a refresh with nothing written.
  const db = fakeDb({});
  const fetchFor = (pages) => async (url) => { if (!pages[url]) throw new Error('unexpected request ' + url); return { ok: true, status: 200, url, headers: { get: () => null }, text: async () => pages[url] }; };
  const dir = tmp();
  const check = await run(db, '', { jurisdiction: 'CA-QC', fetchImpl: fetchFor(site()), sleep: async () => {}, reportDir: dir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.deepStrictEqual([check.bills, check.creates, check.updates], [9, 9, 0]);
  const r = await run(db, '', { jurisdiction: 'CA-QC', fetchImpl: fetchFor(site()), sleep: async () => {}, write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.status, 'IMPORTED', r.error);
  assert.strictEqual(db.store.get(QCB + '/bill-2').status, 'royal_assent');
  const before = JSON.stringify([...db.store.entries()]);
  const NEW = 'https://www.assnat.qc.ca/en/travaux-parlementaires/projets-loi/projets-loi-44-2.html';
  for (const pages of [site({ [LIST]: list(rows, [NEW, 'Current session - 44th Legislature, 2nd Session (March 2, 2027 - )']) }), site({ [REPORT]: report(rep(), '44<sup>e</sup> législature, 2<sup>e</sup> session (2 mars 2027 - )') })]) {
    const stop = await run(db, '', { jurisdiction: 'CA-QC', fetchImpl: fetchFor(pages), sleep: async () => {}, write: true });
    assert.strictEqual(stop.status, 'FAILED');
    assert.match(stop.error, /reviewed decision|progress report shows/);
  }
  assert.strictEqual(JSON.stringify([...db.store.entries()]), before);
});

// A minimal PDF (Helvetica, WinAnsi) with text at given positions and link annotations, for the Saskatchewan adapter.
function makePdf(pages, links = []) {
  const esc = (x) => String(x).replace(/[\\()]/g, (c) => '\\' + c).replace(/’/g, '\\222');
  const objs = [];
  const add = (body) => { objs.push(body); return objs.length; };
  const catalog = add(null);
  const pagesId = add(null);
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const annots = links.map((u) => add('<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] /Border [0 0 0] /A << /S /URI /URI (' + u + ') >> >>'));
  const kids = pages.map((items, k) => {
    const stream = items.map(([x, y, str]) => 'BT /F1 8 Tf ' + x + ' ' + y + ' Td (' + esc(str) + ') Tj ET').join('\n');
    const content = add('<< /Length ' + Buffer.byteLength(stream, 'latin1') + ' >>\nstream\n' + stream + '\nendstream');
    return add('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 792 612] /Resources << /Font << /F1 ' + font + ' 0 R >> >> /Contents ' + content + ' 0 R' + (k === 0 && annots.length ? ' /Annots [' + annots.map((a) => a + ' 0 R').join(' ') + ']' : '') + ' >>');
  });
  objs[catalog - 1] = '<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>';
  objs[pagesId - 1] = '<< /Type /Pages /Kids [' + kids.map((k) => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>';
  let out = '%PDF-1.4\n';
  const offsets = objs.map((body, i) => { const o = Buffer.byteLength(out, 'latin1'); out += (i + 1) + ' 0 obj\n' + body + '\nendobj\n'; return o; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + catalog + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}

test('Saskatchewan: Bills page then the Progress of Bills PDF read by column; statuses from dated stages; split dates, bilingual and wrapped titles; unknown entries, gaps, missing links, private bills, changed headings and a new session stop the run', async () => {
  const SKB = 'subnational_bills/CA-SK/bills';
  const PAGE = 'https://www.legassembly.sk.ca/legislative-business/bills/';
  const PDF = 'https://www.legassembly.sk.ca/media/abc123/progress-of-bills.pdf';
  const LINK = (n) => 'https://docs.legassembly.sk.ca/legdocs/Bills/30L3S/Bill30-' + n + '.pdf';
  const billsPage = (previous = '2nd Session 30th Legislature') => '<div class="navigation insert"> <br /> <h3>Current Bills before the Assembly:</h3> <h3> <a href="/media/abc123/progress-of-bills.pdf"> Progress of Bills </a> </h3> <h3> <a href="/media/def/alpha-list-of-bills.pdf"> Alphabetical List of Bills </a> </h3> <br /> <h3>Progress of Bills charts from previous sessions of the Legislature:</h3> <h3><a href="/media/x/progress-of-bills.pdf">' + previous + '</a></h3> <p>2025-2026</p></div>';
  const HEAD = [[24, 339, 'No.'], [54, 339, 'EN'], [77, 339, '*'], [150, 339, 'Title'], [242, 339, 'Member'], [298, 339, 'Reading'], [363, 339, 'Rec.'], [412, 339, 'Comm.'], [464, 339, 'Reading'], [521, 339, 'Comm.'], [578, 339, 'Date'], [625, 339, 'Reading'], [682, 339, 'Assent'], [728, 339, 'Force On'],
    [309, 349, '1st'], [359, 349, 'Royal'], [472, 349, '2nd'], [572, 349, 'Amend'], [634, 349, '3rd'], [683, 349, 'Royal'], [723, 349, 'Comes Into']];
  const X = { first_reading: 293, royal_recommendation: 349, first_committee: 412, second_reading: 457, committee: 530, committee_report: 512, amendment: 564, third_reading: 619, royal_assent: 681, force: 739 };
  // rows: [n, titleLines, member, { column: text | [text, dy] }]
  const page = (rows, { heading = ['30th Legislature', '3rd Session'], section = 'Government Bills', head = HEAD, of = '1 of 1' } = {}) => {
    const items = [[107, 542, heading[0]], [250, 542, heading[1]], [77, 565, 'Progress of Bills'], [17, 370, section], ...head, [546, 21, 'Page ' + of], [19, 21, 'December 10, 2026']];
    rows.forEach(([n, title, member, cells], k) => {
      const y = 320 - k * 30;
      items.push([27, y, String(n)], [77, y, '*'], [237, y, member]);
      title.forEach((line, j) => items.push([88, y - j * 10, line]));
      for (const [col, v] of Object.entries(cells)) { const [text, dy = 0] = Array.isArray(v) ? v : [v]; items.push([X[col], y + dy, text]); }
    });
    return items;
  };
  const RA = { first_reading: 'Oct 29, 2026', second_reading: 'Dec 01, 2026', committee: 'IAJ', committee_report: ['Dec 07, 2026', -9], third_reading: 'Dec 08, 2026', royal_assent: 'Dec 09,', force: 'A-SE' };
  const gov = [
    [61, ['The Statute Law Amendment Act, 2026'], 'McLeod, Tim', RA],
    [62, ['The Enforcement of Maintenance', 'Orders Amendment Act, 2026 / Loi', 'modificative de 2026'], 'McLeod, Tim', { first_reading: 'Nov 04, 2026', royal_recommendation: 'Nov 09, 2026' }],
    [63, ['The Workers’ Compensation Amendment', 'Act, 2026'], 'Cheveldayoff, Ken', { first_reading: 'Nov 10, 2026', second_reading: 'Nov 20, 2026', committee: 'HUS' }],
    [64, ['The Coroners Amendment Act, 2026'], 'McLeod, Tim', { first_reading: 'Nov 03, 2026', second_reading: 'Nov 18, 2026' }],
    [65, ['The Mineral Resources Act'], 'Beaudry, Chris', { first_reading: 'Nov 17, 2026', second_reading: 'Nov 18, 2026', committee: 'ECO', committee_report: ['Dec 01, 2026', -9], amendment: 'Dec 02, 2026' }],
    [66, ['The Appropriation Act, 2026 (No. 2)'], 'Reiter, Jim', { first_reading: 'Dec 08, 2026', second_reading: 'Dec 08, 2026', third_reading: 'Dec 08, 2026' }],
  ];
  const pmb = [[631, ['The Rent Control Act, 2026'], 'Sarauer, Nicole', { first_reading: 'Nov 02, 2026' }]];
  // Royal Assent dates are printed over two lines ("Dec 09," above "2026").
  const yearFor = (rows) => rows.flatMap(([, , , c], k) => (c.royal_assent === 'Dec 09,' ? [[687, 320 - k * 30 - 9, '2026']] : []));
  const pdfOf = (govRows, pmbRows = pmb, opts = {}, links = [...govRows, ...pmbRows].map((r) => LINK(r[0]))) => makePdf([
    [...page(govRows, { of: '1 of 2', ...opts }), ...yearFor(govRows)],
    page(pmbRows, { section: "Private Members' Public Bills", of: '2 of 2', ...opts }),
  ], links);
  const site = (pdf = pdfOf(gov), html = billsPage()) => ({ [PAGE]: html, [PDF]: pdf });
  const gaps = [];
  const fetchText = (pages) => async (u, o = {}) => { if (!pages[u]) throw new Error('unexpected ' + u); assert.strictEqual(o.expect === 'pdf', u === PDF); return pages[u]; };
  const p = B.normalize('CA-SK', await B.fetchParsed('CA-SK', { fetchText: fetchText(site()), sleep: async (ms) => gaps.push(ms) }));
  assert.deepStrictEqual(p.rejected, []);
  assert.deepStrictEqual(gaps, [10000]);
  assert.deepStrictEqual(Object.keys(p.bills).map((k) => [k, p.bills[k].status]), [['bill-61', 'royal_assent'], ['bill-62', 'first_reading'], ['bill-63', 'committee'], ['bill-64', 'second_reading'], ['bill-65', 'report_stage'], ['bill-66', 'third_reading'], ['bill-631', 'first_reading']]);
  assert.deepStrictEqual([p.bills['bill-61'].introduced_date, p.bills['bill-61'].last_action_date, p.bills['bill-62'].last_action_date, p.bills['bill-65'].last_action_date], ['2026-10-29', '2026-12-09', '2026-11-04', '2026-12-02']);
  assert.deepStrictEqual([p.bills['bill-62'].title, p.bills['bill-63'].title, p.bills['bill-631'].title], ['The Enforcement of Maintenance Orders Amendment Act, 2026', 'The Workers’ Compensation Amendment Act, 2026', 'The Rent Control Act, 2026']);
  assert.deepStrictEqual([p.bills['bill-61'].bill_number, p.bills['bill-61'].source_url, p.bills['bill-61'].legislature, p.bills['bill-61'].session], ['Bill 61', LINK(61), 30, 3]);
  assert.ok(!('sponsor' in p.bills['bill-61']));
  // Each of these stops the update.
  const bad = async (pdf, html) => B.normalize('CA-SK', await B.fetchParsed('CA-SK', { fetchText: fetchText(site(pdf, html)), sleep: async () => {} })).rejected;
  const withCells = (n, cells) => gov.map((r) => (r[0] === n ? [r[0], r[1], r[2], cells] : r));
  assert.ok((await bad(pdfOf(withCells(64, { first_reading: 'Nov 03, 2026', third_reading: 'Withdrawn' })))).some((x) => /bill-64: third_reading entry "Withdrawn" is not a date/.test(x)));
  assert.ok((await bad(pdfOf(withCells(64, { first_reading: 'Nov 03, 2026', first_committee: 'Nov 04, 2026' })))).some((x) => /bill-64: an entry under the first committee column/.test(x)));
  assert.ok((await bad(pdfOf(withCells(64, { first_reading: 'Nov 03, 2026', second_reading: 'Nov 01, 2026' })))).some((x) => /bill-64: stage dates out of order/.test(x)));
  assert.ok((await bad(pdfOf(withCells(64, { first_reading: 'Nov 03, 2026', committee: 'XYZ' })))).some((x) => /bill-64: committee entry "XYZ"/.test(x)));
  assert.ok((await bad(pdfOf(gov.filter((r) => r[0] !== 63)))).some((x) => /government bills: 63 is missing/.test(x)));
  assert.ok((await bad(pdfOf(gov, pmb, {}, [LINK(61), LINK(62), LINK(63), LINK(64), LINK(65), LINK(631)]))).some((x) => /bill-66: no link/.test(x)));
  assert.ok((await bad(makePdf([page([[901, ['The Private Act'], 'Doe, Jo', { first_reading: 'Nov 02, 2026' }]], { section: 'Private Bills' })], [LINK(901)]))).some((x) => /private bills need a reviewed decision/.test(x)));
  assert.ok((await bad(pdfOf(gov, pmb, { heading: ['30th Legislature', '4th Session'] }))).some((x) => /is not headed "30th Legislature 3rd Session"/.test(x)));
  assert.ok((await bad(pdfOf(gov, pmb, { head: HEAD.filter((h) => h[2] !== 'Rec.') }))).some((x) => /column headings changed/.test(x)));
  // Check mode then the approved first import (38 bills: the configured minimum); a new session stops a later run with nothing written.
  const many = Array.from({ length: 19 }, (_, k) => [61 + k, ['The Test Act ' + (61 + k)], 'McLeod, Tim', { first_reading: 'Nov 02, 2026' }]);
  const manyPmb = Array.from({ length: 19 }, (_, k) => [631 + k, ['The Member Act ' + (631 + k)], 'Beck, Carla', { first_reading: 'Nov 02, 2026' }]);
  const big = makePdf([page(many.slice(0, 10), { of: '1 of 4' }), page(many.slice(10), { of: '2 of 4' }), page(manyPmb.slice(0, 10), { section: "Private Members' Public Bills", of: '3 of 4' }), page(manyPmb.slice(10), { section: "Private Members' Public Bills", of: '4 of 4' })], [...many, ...manyPmb].map((r) => LINK(r[0])));
  const db = fakeDb({});
  const fetchFor = (pages) => async (url) => { if (!pages[url]) throw new Error('unexpected request ' + url); const v = pages[url]; return { ok: true, status: 200, url, headers: { get: () => null }, text: async () => String(v), arrayBuffer: async () => v.buffer.slice(v.byteOffset, v.byteOffset + v.length) }; };
  const dir = tmp();
  const check = await run(db, '', { jurisdiction: 'CA-SK', fetchImpl: fetchFor(site(big)), sleep: async () => {}, reportDir: dir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.deepStrictEqual([check.bills, check.creates, check.updates], [38, 38, 0]);
  const r = await run(db, '', { jurisdiction: 'CA-SK', fetchImpl: fetchFor(site(big)), sleep: async () => {}, write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.status, 'IMPORTED', r.error);
  assert.strictEqual(db.store.get(SKB + '/bill-631').title, 'The Member Act 631');
  const before = JSON.stringify([...db.store.entries()]);
  const stop = await run(db, '', { jurisdiction: 'CA-SK', fetchImpl: fetchFor(site(big, billsPage('3rd Session 30th Legislature'))), sleep: async () => {}, write: true });
  assert.strictEqual(stop.status, 'FAILED');
  assert.match(stop.error, /reviewed decision/);
  const notPdf = await run(db, '', { jurisdiction: 'CA-SK', fetchImpl: fetchFor(site(Buffer.from('<html>moved</html>'))), sleep: async () => {}, write: true });
  assert.match(notPdf.error || '', /not a PDF/);
  assert.strictEqual(JSON.stringify([...db.store.entries()]), before);
});

test('Manitoba: never downloaded; the saved bills page and the saved Status of Bills PDF must agree bill for bill; titles and links from the page, stages from the PDF columns; the formal bill is skipped; unknown entries, a different session, changed headings, private bills and mismatched files stop the run', async () => {
  const MBB = 'subnational_bills/CA-MB/bills';
  const listPage = (rows, { session = '43 - 4', heading = 'Fourth Session, Forty-third Legislature' } = {}) => '<html><body><p>Current Session:</p><p>' + session + ' (2026- )</p><h2>' + heading + '</h2><table>'
    + '<tr><td>1</td><td>Hon. Mr. Kinew</td><td>An Act respecting the Administration of Oaths of Office &mdash; FORMAL BILL (not printed)</td></tr>'
    + rows.map(([n, title]) => { const b = 'b' + String(n).padStart(3, '0'); return '<tr><td>' + n + '</td><td>Hon. Member</td><td>' + title + '</td><td><a href="' + b + 'e.php">PDF</a> <a href="pdf/' + b + '.pdf">PDF</a></td><td>&nbsp;</td></tr>'; }).join('') + '</table></body></html>';
  const X = { first_reading: 305, second_reading: 365, committee: 410, amended: 482, report_stage: 531, third_reading: 581, royal_assent: 644, in_effect: 703 };
  const HEAD = [[63, 493, 'Bill'], [155, 493, 'Title'], [242, 493, 'Sponsor'], [410, 493, 'Committee/'], [482, 493, 'Amended'], [531, 493, 'Report'], [581, 493, 'Concurrence'], [644, 493, 'Royal'], [703, 493, 'In'],
    [63, 483, 'No.'], [305, 483, 'Reading'], [365, 483, 'Reading'], [410, 483, 'Reported'], [644, 483, 'Assent'], [703, 483, 'Effect']];
  // sections: [[heading, rows]]; rows: [n, { column: text | [text lines] }]
  const pdfPage = (sections, { first = true, head = HEAD, updated = 'December 3, 2026', heading = 'FOURTH SESSION, FORTY-THIRD LEGISLATURE, 2026-2027' } = {}) => {
    const items = [...(first ? [[272, 579, 'LEGISLATIVE ASSEMBLY OF MANITOBA'], [240, 551, heading]] : []), ...head, [36, 33, 'Bill Status 2026-27 - Last updated: ' + updated], [716, 33, 'Page 1']];
    let y = 449;
    for (const [sec, rows] of sections) {
      if (sec) { items.push([350, y, sec]); y -= 25; }
      for (const [n, cells] of rows) {
        items.push([63, y, String(n)], [94, y, 'Title of ' + n + '/French title'], [242, y, 'Hon. Member']);
        for (const [col, v] of Object.entries(cells)) [].concat(v).forEach((line, j) => items.push([X[col], y - j * 9, line]));
        y -= 37;
      }
    }
    return items;
  };
  const GOV = 'GOVERNMENT BILLS';
  const PMB = "PRIVATE MEMBERS' - PUBLIC BILLS";
  const formal = [1, { first_reading: 'Nov. 17, 2026', committee: ['FORMAL BILL', '(not printed)'] }];
  const gov = [
    [2, { first_reading: 'Nov. 19, 2026', second_reading: ['Nov. 26,', '2026'], committee: ['Agriculture and', 'Food', 'Dec. 3, 2026'], amended: 'No' }],
    [3, { first_reading: 'Nov. 19, 2026' }],
    [4, { first_reading: 'Nov. 19, 2026', second_reading: ['Dec 1,', '2026'] }],
    [5, { first_reading: 'Nov. 30, 2026', second_reading: 'Dec. 2, 2026', committee: ['Social and', 'Economic Development'] }],
    [6, { first_reading: 'Nov. 20, 2026', second_reading: 'Nov. 24, 2026', committee: ['Justice', 'Nov. 27, 2026'], amended: 'Yes', report_stage: 'Nov. 30, 2026', third_reading: 'Dec. 1, 2026', royal_assent: 'Dec. 3, 2026', in_effect: 'RA' }],
  ];
  const pmb = [[200, { first_reading: 'Nov. 19, 2026' }], [204, { first_reading: 'Nov. 19, 2026' }]];
  const titles = (rows) => rows.map(([n]) => [n, n === 204 ? 'The Criminal Trespassers Act and Amendments to The Occupiers&#39; Liability Act' : 'The Test Act ' + n]);
  const files = (govRows = gov, pmbRows = pmb, { list = titles([...govRows, ...pmbRows]), listOpts, pdfOpts, page2 = {} } = {}) => [
    { name: 'bills.html', buffer: Buffer.from(listPage(list, listOpts)) },
    { name: 'billstatus.pdf', buffer: makePdf([pdfPage([[GOV, [formal, ...govRows]]], pdfOpts), pdfPage([[PMB, pmbRows]], { first: false, ...pdfOpts, ...page2 })]) },
  ];
  const p = B.normalize('CA-MB', await B.parseFile('CA-MB', files()));
  assert.deepStrictEqual(p.rejected, []);
  assert.deepStrictEqual(p.warnings, ['Status of Bills last updated 2026-12-03']);
  assert.deepStrictEqual(Object.keys(p.bills).map((k) => [k, p.bills[k].status, p.bills[k].introduced_date, p.bills[k].last_action_date]), [
    ['bill-2', 'report_stage', '2026-11-19', '2026-12-03'], ['bill-3', 'first_reading', '2026-11-19', '2026-11-19'], ['bill-4', 'second_reading', '2026-11-19', '2026-12-01'],
    ['bill-5', 'committee', '2026-11-30', '2026-12-02'], ['bill-6', 'royal_assent', '2026-11-20', '2026-12-03'], ['bill-200', 'first_reading', '2026-11-19', '2026-11-19'], ['bill-204', 'first_reading', '2026-11-19', '2026-11-19']]);
  assert.deepStrictEqual([p.bills['bill-204'].title, p.bills['bill-204'].source_url, p.bills['bill-2'].bill_number, p.bills['bill-2'].legislature, p.bills['bill-2'].session], ["The Criminal Trespassers Act and Amendments to The Occupiers' Liability Act", 'https://web2.gov.mb.ca/bills/43-4/b204e.php', 'Bill 2', 43, 4]);
  assert.ok(!('sponsor' in p.bills['bill-2']) && !p.bills['bill-1']);
  // Each of these stops the update.
  const bad = async (f) => B.normalize('CA-MB', await B.parseFile('CA-MB', f)).rejected;
  const withCells = (n, cells) => gov.map((r) => (r[0] === n ? [n, cells] : r));
  assert.ok((await bad(files(withCells(3, { first_reading: 'Nov. 19, 2026', third_reading: 'Withdrawn' })))).some((x) => /bill-3: third_reading entry "Withdrawn" is not a date/.test(x)));
  assert.ok((await bad(files(withCells(3, { first_reading: 'Nov. 19, 2026', second_reading: 'Nov. 2, 2026' })))).some((x) => /bill-3: stage dates out of order/.test(x)));
  assert.ok((await bad(files(withCells(3, { first_reading: 'Nov. 19, 2026', amended: 'Maybe' })))).some((x) => /bill-3: amended entry "Maybe"/.test(x)));
  assert.ok((await bad(files(withCells(3, { first_reading: 'Nov. 19, 2026', committee: 'Justice' })))).some((x) => /bill-3: a stage is dated without the stage before it/.test(x)));
  assert.ok((await bad(files(gov, pmb, { list: titles([...gov, ...pmb]).filter(([n]) => n !== 4) }))).some((x) => /bill-4 is in the PDF but not on the saved bills page/.test(x)));
  assert.ok((await bad(files(gov, pmb, { list: [...titles([...gov, ...pmb]), [205, 'The Other Act']] }))).some((x) => /bill-205 is on the saved bills page but not in the PDF/.test(x)));
  assert.ok((await bad(files(gov, pmb, { listOpts: { session: '43 - 5' } }))).some((x) => /saved bills page is not the Fourth Session/.test(x)));
  assert.ok((await bad(files(gov, pmb, { pdfOpts: { heading: 'FIFTH SESSION, FORTY-THIRD LEGISLATURE' } }))).some((x) => /page 1 is not headed/.test(x)));
  assert.ok((await bad(files(gov, pmb, { pdfOpts: { head: HEAD.filter((h) => h[2] !== 'Concurrence') } }))).some((x) => /column headings changed/.test(x)));
  assert.ok((await bad(files(gov, pmb, { page2: { updated: 'December 10, 2026' } }))).some((x) => /different "Last updated" dates/.test(x)));
  const priv = files(gov, pmb);
  priv[1].buffer = makePdf([pdfPage([[GOV, [formal, ...gov]]]), pdfPage([[PMB, pmb], ["PRIVATE MEMBERS' - PRIVATE BILLS", [[300, { first_reading: 'Nov. 19, 2026' }]]]], { first: false })]);
  priv[0].buffer = Buffer.from(listPage([...titles([...gov, ...pmb]), [300, 'The Private Act']]));
  assert.ok((await bad(priv)).some((x) => /bill-300: private bills need a reviewed decision/.test(x)));
  await assert.rejects(B.parseFile('CA-MB', files().slice(0, 1)), /two saved files/);
  await assert.rejects(B.parseFile('CA-MB', [files()[0], files()[0]]), /one saved web page and one PDF/);
  // Never downloaded; --from-file is given twice. Check mode then the approved first import (33 bills: the configured minimum), no request made.
  await assert.rejects(B.fetchParsed('CA-MB', { fetchText: async () => '' }), /never downloaded/);
  assert.throws(() => U.parseArgs(['--jurisdiction=CA-MB']), /--from-file/);
  assert.throws(() => U.parseArgs(['--jurisdiction=CA-MB', '--from-file=a.html']), /needs --from-file 2 times/);
  assert.throws(() => U.parseArgs(['--jurisdiction=CA-ON', '--from-file=a.html', '--from-file=b.html']), /needs --from-file once/);
  assert.strictEqual(U.parseArgs(['--jurisdiction=CA-MB', '--from-file=a.html', '--from-file=b.pdf']).fromFile.length, 2);
  const many = Array.from({ length: 33 }, (_, k) => [200 + k, { first_reading: 'Nov. 19, 2026' }]);
  const dir = tmp();
  const big = [{ name: 'bills.html', buffer: Buffer.from(listPage(titles(many))) }, { name: 'billstatus.pdf', buffer: makePdf([pdfPage([[GOV, [formal]], [PMB, many.slice(0, 5)]]), ...[5, 15, 25].map((k) => pdfPage([[null, many.slice(k, k + 10)]], { first: false }))]) }];
  const [htmlFile, pdfFile] = big.map((f) => { const out = path.join(dir, f.name); fs.writeFileSync(out, f.buffer); return out; });
  const noFetch = async () => { throw new Error('no request expected'); };
  const db = fakeDb({});
  const check = await run(db, '', { jurisdiction: 'CA-MB', fromFile: [htmlFile, pdfFile], fetchImpl: noFetch, reportDir: dir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.deepStrictEqual([check.bills, check.creates, check.updates, check.written], [33, 33, 0, 0]);
  const plan = JSON.parse(fs.readFileSync(path.join(dir, 'provincial-bills-proposed.json'), 'utf8'));
  assert.deepStrictEqual(plan.input_files.map((f) => [f.name, /^[0-9a-f]{64}$/.test(f.sha256)]), [['bills.html', true], ['billstatus.pdf', true]]);
  const r = await run(db, '', { jurisdiction: 'CA-MB', fetchImpl: noFetch, write: true, plan: path.join(dir, 'provincial-bills-proposed.json'), approvedSha256: check.plan_sha256 });
  assert.strictEqual(r.status, 'IMPORTED', r.error);
  assert.deepStrictEqual([db.store.get(MBB + '/bill-232').source_url, db.store.get(MBB + '/_source').source_id], ['https://web2.gov.mb.ca/bills/43-4/b232e.php', 'SRC-MB-001']);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); } catch (e) { failed += 1; console.log(`  ✗ ${name}\n    ${e.stack}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed (zero network, zero Firestore)`);
  process.exit(failed ? 1 : 0);
})();
