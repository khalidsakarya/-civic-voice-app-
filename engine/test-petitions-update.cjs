/**
 * Tests for the House of Commons petitions pipeline (engine/lib/canada-petitions.cjs and
 * engine/canada-petitions-update.cjs). Hermetic. Fixtures are real House of Commons pages of December 11, 2026 with
 * the petitioner's name and place and the petition text removed (engine/fixtures/petitions/): the first rows of the
 * "open for signature" list, an open e-petition (e-7513) and a presented one (e-7863). Firestore is an in-memory fake.
 *
 * Usage: node engine/test-petitions-update.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('./lib/canada-petitions.cjs');
const U = require('./canada-petitions-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-petitions-'));
const NOW = new Date('2026-12-11T15:00:00.000Z'); // 10:00 in Ottawa
const KEY = `${P.COLLECTION}/${P.DOC_ID}`;
const FIX = path.join(__dirname, 'fixtures', 'petitions');
const read = (f) => fs.readFileSync(path.join(FIX, f), 'utf8');
const LIST = JSON.parse(read('open-list-page1-excerpt.json')).html;
const D7513 = read('details-e-7513-excerpt.html');
const D7863 = read('details-e-7863-excerpt.html');
const ROW = LIST.match(/<tr class="Pub" data-id="\d+">[\s\S]*?<\/tr>/)[0]; // e-8067, Elizabeth May, 45 signatures

// ---- a fake site built from the real pages -------------------------------------------------------------------------

const UNTIL = 'December 17, 2026, at 1:59 p.m. (EDT)'; // e-7513's closing time
const num = (i) => `e-${7000 + i}`;
function listRow(p) {
  return ROW.replace(/e-8067/g, p.number)
    .replace(/April 9, 2027,\s+at 1:12 p\.m\. \(EDT\)/, p.until) // the real page has a double space before "at"
    .replace(/<td>Elizabeth May<\/td>/, `<td>${p.member}</td>`)
    .replace(/<td>45<\/td>\s*<\/tr>$/, `<td>${p.signatures}</td>\n</tr>`);
}
function listPage(total, rows) {
  const html = LIST.replace(/114 results found/, `${total} results found`).replace(/<div class="ro-count">114<\/div>/, `<div class="ro-count">${total}</div>`)
    .replace(/<tbody id="montr">[\s\S]*<\/tbody>/, `<tbody id="montr">\n${rows.map(listRow).join('\n')}\n</tbody>`);
  return JSON.stringify({ success: true, html, autoTriggerDownloadCsv: false, autoTriggerDownloadXml: false });
}
function detailPage(p) {
  return D7513.replace(/e-7513/g, p.number).replace('2389 signatures', `${p.signatures} signatures`)
    .replace(`<dd>${UNTIL}</dd>`, `<dd>${p.until}</dd>`);
}
function petitions(n) {
  return Array.from({ length: n }, (_, i) => ({ number: num(n - i), until: UNTIL, member: 'Elizabeth May', signatures: 2389 + i }));
}
function fakeSite({ n = 45, list = null, listAtEnd = null, detailOverrides = {}, totalAtEnd = null, failing = [] } = {}) {
  const rows = list || petitions(n);
  const calls = [];
  let listCalls = 0;
  const fetchImpl = async (url, init = {}) => {
    calls.push(`${init.method || 'GET'} ${url}`);
    const u = new URL(url);
    let body = null;
    if (failing.some((f) => url.includes(f))) return { ok: false, status: 503, url, text: async () => '' };
    if (u.pathname.endsWith('/SearchAsync')) {
      if (init.method !== 'POST' || init.body !== 'reCaptchaAction=SEARCH' || /token/i.test(init.body)) throw new Error('unexpected list request');
      listCalls += 1;
      const page = Number(u.searchParams.get('Page'));
      const atEnd = listCalls > Math.ceil(rows.length / 20); // the second reading of the list, after the petition pages
      const shown = atEnd && listAtEnd ? listAtEnd : rows;
      const total = totalAtEnd !== null && atEnd ? totalAtEnd : shown.length;
      body = listPage(total, shown.slice((page - 1) * 20, page * 20));
    } else if (u.pathname.endsWith('/Details')) {
      const number = u.searchParams.get('Petition');
      const p = rows.find((r) => r.number === number);
      body = detailOverrides[number] !== undefined ? detailOverrides[number] : p ? detailPage(p) : null;
    }
    if (body === null) return { ok: false, status: 404, url, text: async () => '' };
    return { ok: true, status: 200, url, text: async () => body };
  };
  return { calls, fetchImpl };
}

function fakeDb(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, clone(v)]));
  const log = { writes: [], reads: 0 };
  const ref = (col, id) => ({ key: `${col}/${id}`, get: async () => { log.reads += 1; const v = store.get(`${col}/${id}`); return { exists: !!v, data: () => clone(v) }; } });
  return {
    store, log,
    collection: (col) => ({ doc: (id) => ref(col, id), where: () => { throw new Error('no queries expected'); } }),
    runTransaction: async (fn) => {
      const pending = [];
      await fn({ get: (r) => r.get(), create: (r, data) => pending.push(['create', r.key, data]), set: (r, data) => pending.push(['set', r.key, data]) });
      for (const [op, key, data] of pending) {
        if (op === 'create' && store.has(key)) throw new Error('ALREADY_EXISTS');
        store.set(key, clone(data));
        log.writes.push([op, key]);
      }
    },
  };
}
const POLICY = { timeoutMs: 1000, attempts: 2, retryDelayMs: 1, pauseMs: 0 };
const run = (db, opts = {}) => {
  const site = opts.site || fakeSite(opts.siteOptions);
  const backups = [];
  return U.runUpdate({
    reportDir: opts.reportDir || tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async (b) => { backups.push(b); },
    fetchSources: (args) => P.fetchSources({ ...args, fetchImpl: site.fetchImpl, policy: POLICY }), ...opts,
  });
};
/** A check run's proposed document saved to disk, as the reviewer would approve it. */
async function reviewedPlan(db, siteOptions) {
  const dir = tmp();
  const check = await run(db, { reportDir: dir, siteOptions });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  return { check, file: path.join(dir, 'petitions-proposed.json') };
}

// ---- parsing the real pages -----------------------------------------------------------------------------------------

test('times: the published Ottawa time is kept as written (the "(EDT)" label is not trusted)', () => {
  assert.strictEqual(P.parseHocTime('April 9, 2027, at 1:12 p.m. (EDT)'), '2027-04-09 13:12');
  assert.strictEqual(P.parseHocTime('December 10, 2026, at 12:05 a.m. (EDT)'), '2026-12-10 00:05');
  assert.strictEqual(P.parseHocTime('December 10, 2026, at 12:30 p.m. (EDT)'), '2026-12-10 12:30');
  assert.strictEqual(P.parseHocTime('Smarch 1, 2026, at 1:00 p.m.'), null);
  assert.strictEqual(P.parseHocTime('December 10, 2026'), null);
  assert.strictEqual(P.ottawaNow(NOW), '2026-12-11 10:00');
});

test('list page: total, E-petition count and rows from the real JSON', () => {
  const l = P.parseListing(JSON.stringify({ html: LIST }));
  assert.strictEqual(l.total, 114);
  assert.strictEqual(l.eTotal, 114);
  assert.deepStrictEqual(l.rows[0], { number: 'e-8067', status: 'open', until: 'April 9, 2027, at 1:12 p.m. (EDT)', member: 'Elizabeth May', signatures: 45 });
  assert.deepStrictEqual(l.rows.map((r) => r.number), ['e-8067', 'e-8015', 'e-8061']);
  assert.strictEqual(l.rows[1].member, 'Marie-Hélène Gaudreau'); // numeric entities decoded
  assert.throws(() => P.parseListing('<html>blocked</html>'), /not the expected JSON/);
  assert.throws(() => P.parseListing(JSON.stringify({ html: LIST.replace('id="Results"', 'id="Other"') })), /results table/);
  assert.throws(() => P.parseListing(JSON.stringify({ html: LIST.replace(/114 results found/, 'many') })), /results found/);
  assert.throws(() => P.parseListing(JSON.stringify({ html: LIST.replace(/<span class="spOpenFSign">/, '<span class="spClosed">') })), /unexpected row/);
});

test('petition page: category, keywords, history, sponsor (PersonId) and signatures; no petitioner or text', () => {
  const d = P.parseDetails(D7513, 'e-7513');
  assert.strictEqual(d.category, 'Holidays and observances');
  assert.deepStrictEqual(d.keywords, ['A Million Acts of Love Month', 'Community spirit', 'Volunteering and volunteers']);
  assert.strictEqual(d.type, 'E-petition');
  assert.strictEqual(d.opened, '2026-08-19 13:59');
  assert.strictEqual(d.closesRaw, UNTIL);
  assert.deepStrictEqual(d.sponsor, { personId: '2897', name: 'Elizabeth May', riding: 'Saanich—Gulf Islands', caucus: 'Green Party Caucus', province: 'British Columbia' });
  assert.strictEqual(d.signatures, 2389);
  assert.strictEqual(d.byProvince.BC, 1446);
  assert.strictEqual(Object.values(d.byProvince).reduce((a, b) => a + b, 0), 2357); // as published: less than the total
  assert.strictEqual(d.presented, false);
  assert.throws(() => P.parseDetails(D7513, 'e-7514'), /unexpected heading/);
  assert.throws(() => P.parseDetails(D7513.replace('<td>Yukon</td>', '<td>Atlantis</td>'), 'e-7513'), /unknown province/);
  assert.throws(() => P.parseDetails(D7513.replace('id="DetailsMember"', 'id="Other"'), 'e-7513'), /sponsoring Member not found/);
  const presented = P.parseDetails(D7863, 'e-7863');
  assert.strictEqual(presented.presented, true);
  assert.strictEqual(presented.sponsor.personId, '110706');
});

test('list row and page must agree: closing time, sponsor, signatures within the live-signing margin, still open', () => {
  const row = { number: 'e-7513', status: 'open', until: UNTIL, member: 'Elizabeth May', signatures: 2389 };
  const d = P.parseDetails(D7513, 'e-7513');
  const m = P.mergePetition(row, d);
  assert.deepStrictEqual(Object.keys(m.petition), ['number', 'category', 'keywords', 'opened', 'closes', 'signatures', 'by_province', 'sponsor']);
  assert.strictEqual(m.petition.closes, '2026-12-17 13:59');
  assert.deepStrictEqual(m.member, { name: 'Elizabeth May', riding: 'Saanich—Gulf Islands', caucus: 'Green Party Caucus', province: 'British Columbia' });
  assert.ok(P.mergePetition({ ...row, signatures: 2380 }, d)); // people sign between the two requests
  assert.throws(() => P.mergePetition({ ...row, signatures: 2000 }, d), /signatures differ/);
  assert.throws(() => P.mergePetition({ ...row, until: 'December 18, 2026, at 1:59 p.m. (EDT)' }, d), /closing time differs/);
  assert.throws(() => P.mergePetition({ ...row, member: 'Someone Else' }, d), /sponsor differs/);
  assert.throws(() => P.mergePetition({ ...row, number: 'e-7863' }, P.parseDetails(D7863, 'e-7863')), /later stage/);
});

// ---- reading the whole list -----------------------------------------------------------------------------------------

test('fetchSources: every list page, every petition page, then the whole list again; no token is sent', async () => {
  const site = fakeSite({ n: 45 });
  const src = await P.fetchSources({ fetchImpl: site.fetchImpl, policy: POLICY });
  assert.strictEqual(src.merged.length, 45);
  assert.deepStrictEqual(src.stats, { open: 45, list_pages: 3, requests: 3 + 45 + 3 });
  assert.deepStrictEqual(site.calls.filter((c) => c.startsWith('POST')).map((c) => new URL(c.slice(5)).searchParams.get('Page')), ['1', '2', '3', '1', '2', '3']);
  assert.ok(site.calls.every((c) => c.includes('https://www.ourcommons.ca/petitions/en/Petition/')));
  assert.ok(site.calls.every((c) => !/output=|text=|status=|keyword=|sponsor=/.test(c)), 'only unfiltered lists');
});

test('fetchSources fails closed: short page, duplicate number, total changing, count mismatch, unreadable petition', async () => {
  const short = petitions(45);
  short.splice(30, 1);
  const shortSite = fakeSite({ list: short });
  const realFetch = shortSite.fetchImpl;
  // The header still says 45 while one row is missing from page 2.
  const lying = async (url, init) => {
    const res = await realFetch(url, init);
    if (!url.includes('SearchAsync')) return res;
    const body = (await res.text()).replace(/44 results found/, '45 results found').replace(/<div class=\\"ro-count\\">44<\/div>/, '<div class=\\"ro-count\\">45</div>');
    return { ...res, text: async () => body };
  };
  await assert.rejects(P.fetchSources({ fetchImpl: lying, policy: POLICY }), /page 3: 4 rows instead of 5|page 2: 19 rows/);
  const dup = petitions(45);
  dup[25] = { ...dup[25], number: dup[5].number };
  await assert.rejects(P.fetchSources({ fetchImpl: fakeSite({ list: dup }).fetchImpl, policy: POLICY }), /distinct numbers/);
  await assert.rejects(P.fetchSources({ fetchImpl: fakeSite({ n: 45, totalAtEnd: 46 }).fetchImpl, policy: POLICY }), /changed during the run/);
  const mismatch = fakeSite({ n: 30 });
  const mm = async (url, init) => {
    const res = await mismatch.fetchImpl(url, init);
    if (!url.includes('SearchAsync')) return res;
    const body = (await res.text()).replace(/<div class=\\"ro-count\\">30<\/div>/, '<div class=\\"ro-count\\">31</div>');
    return { ...res, text: async () => body };
  };
  await assert.rejects(P.fetchSources({ fetchImpl: mm, policy: POLICY }), /30 results but 31 e-petitions/);
  await assert.rejects(P.fetchSources({ fetchImpl: fakeSite({ n: 30, failing: ['Petition=e-7010'] }).fetchImpl, policy: POLICY }), /e-7010: HTTP 503/);
  await assert.rejects(P.fetchSources({ fetchImpl: fakeSite({ n: 30, detailOverrides: { 'e-7012': '<html>maintenance</html>' } }).fetchImpl, policy: POLICY }), /e-7012: petition heading not found/);
});

test('a petition leaving while another enters (same total) fails the run and writes nothing', async () => {
  const start = petitions(45);
  const swapped = start.map((p) => (p.number === 'e-7010' ? { ...p, number: 'e-7999' } : p)); // still 45 open petitions
  await assert.rejects(P.fetchSources({ fetchImpl: fakeSite({ list: start, listAtEnd: swapped }).fetchImpl, policy: POLICY }),
    /petition list changed during the run \(left: e-7010; entered: e-7999\); run again/);
  const db = fakeDb();
  const r = await run(db, { write: true, siteOptions: { list: start, listAtEnd: swapped } });
  assert.strictEqual(r.status, 'FAILED');
  assert.match(r.error, /left: e-7010; entered: e-7999/);
  assert.deepStrictEqual(db.log.writes, []);
});

test('fetchText: only the petitions site, bounded retries, no retry on 4xx, refuses off-site redirects', async () => {
  await assert.rejects(P.fetchText('https://www.ourcommons.ca/members/en'), /refusing to fetch/);
  await assert.rejects(P.fetchText('https://example.com/petitions/'), /refusing to fetch/);
  let calls = 0;
  const flaky = async (url) => { calls += 1; return calls < 3 ? { ok: false, status: 503, url } : { ok: true, status: 200, url, text: async () => 'ok' }; };
  assert.strictEqual(await P.fetchText(P.URLS.details('e-1'), { fetchImpl: flaky, retryDelayMs: 1 }), 'ok');
  calls = 0;
  const gone = async (url) => { calls += 1; return { ok: false, status: 403, url }; };
  await assert.rejects(P.fetchText(P.URLS.details('e-1'), { fetchImpl: gone, retryDelayMs: 1 }), /HTTP 403 .*not retried/);
  assert.strictEqual(calls, 1);
  const away = async () => ({ ok: true, status: 200, url: 'https://www.google.com/recaptcha/', text: async () => 'x' });
  await assert.rejects(P.fetchText(P.URLS.details('e-1'), { fetchImpl: away, retryDelayMs: 1 }), /redirected/);
});

// ---- document and safeguards ----------------------------------------------------------------------------------------

test('document: metadata only, validated, sorted by number; personal information and text never appear', async () => {
  const src = await P.fetchSources({ fetchImpl: fakeSite({ n: 25 }).fetchImpl, policy: POLICY });
  const doc = P.buildDocument({ merged: src.merged, retrievedAt: NOW.toISOString() });
  assert.deepStrictEqual(P.validateDocument(doc).errors, []);
  assert.deepStrictEqual(doc.petitions.map((p) => p.number).slice(0, 3), ['e-7025', 'e-7024', 'e-7023']);
  assert.deepStrictEqual(Object.keys(doc.people), ['2897']);
  assert.strictEqual(doc.coverage.open, 25);
  assert.strictEqual(doc.coverage.certification_threshold, 500);
  const json = JSON.stringify(doc);
  assert.doesNotMatch(json, /Initiated by|Whereas|undersigned|petitioner_name/i);
  const few = { ...doc, petitions: doc.petitions.slice(0, 5) };
  assert.ok(P.validateDocument(few).errors.some((e) => /5 open petitions/.test(e)));
  const extra = clone(doc);
  extra.petitions[0].text = 'We, the undersigned';
  assert.ok(P.validateDocument(extra).errors.some((e) => /unexpected field/.test(e)));
  const markup = clone(doc);
  markup.petitions[0].keywords = ['<script>x</script>'];
  assert.ok(P.validateDocument(markup).errors.some((e) => /keywords/.test(e)));
});

test('regressions: most petitions gone, several leaving before closing, or lost signatures BLOCK; closing normally does not', async () => {
  const src = await P.fetchSources({ fetchImpl: fakeSite({ n: 40 }).fetchImpl, policy: POLICY });
  const stored = P.buildDocument({ merged: src.merged, retrievedAt: NOW.toISOString() });
  const half = { ...stored, petitions: stored.petitions.slice(0, 15) };
  assert.ok(P.regressions(stored, half, { now: NOW }).blocked.some((b) => /drop from 40 to 15/.test(b)));
  const fourGone = { ...stored, petitions: stored.petitions.slice(4) };
  assert.ok(P.regressions(stored, fourGone, { now: NOW }).blocked.some((b) => /4 petitions left the list before their closing time/.test(b)));
  const oneGone = P.regressions(stored, { ...stored, petitions: stored.petitions.slice(1) }, { now: NOW });
  assert.deepStrictEqual(oneGone.blocked, []);
  assert.match(oneGone.warnings[0], /e-7040/);
  const afterClosing = P.regressions(stored, { ...stored, petitions: stored.petitions.slice(10) }, { now: new Date('2026-12-18T12:00:00Z') });
  assert.deepStrictEqual(afterClosing, { blocked: [], warnings: [] }, 'petitions past their closing time leave quietly');
  const lost = clone(stored);
  lost.petitions[3].signatures = 100;
  assert.ok(P.regressions(stored, lost, { now: NOW }).blocked.some((b) => /signatures would drop/.test(b)));
});

// ---- the guarded refresh ----------------------------------------------------------------------------------------------

test('check mode writes nothing and saves the proposed document with its plan hash', async () => {
  const db = fakeDb();
  const dir = tmp();
  const check = await run(db, { reportDir: dir });
  assert.strictEqual(check.status, 'DRY_RUN', check.error);
  assert.strictEqual(check.document.action, 'create');
  assert.deepStrictEqual(check.counts, { open: 45, signatures: 45 * 2389 + (44 * 45) / 2, sponsors: 1, categories: 1 });
  assert.strictEqual(db.log.writes.length, 0);
  assert.strictEqual(db.log.reads, 1);
  const proposed = JSON.parse(fs.readFileSync(path.join(dir, 'petitions-proposed.json'), 'utf8'));
  assert.strictEqual(P.planHash(proposed), check.plan_sha256);
  assert.match(fs.readFileSync(path.join(dir, 'petitions-summary.md'), 'utf8'), /45 e-petitions open for signature/);
});

test('first import: only the reviewed snapshot with its approved hash, at most 72 hours old', async () => {
  const db = fakeDb();
  const { check, file } = await reviewedPlan(db);
  const noPlan = await run(db, { write: true });
  assert.strictEqual(noPlan.status, 'BLOCKED');
  assert.match(noPlan.error, /first import needs --plan/);
  const wrong = await run(db, { write: true, plan: file, approvedSha256: 'a'.repeat(64) });
  assert.strictEqual(wrong.status, 'BLOCKED');
  assert.match(wrong.error, /does not equal the plan hash/);
  const stale = await run(db, { write: true, plan: file, approvedSha256: check.plan_sha256, now: new Date(NOW.getTime() + 73 * 3600 * 1000) });
  assert.strictEqual(stale.status, 'FAILED');
  assert.match(stale.error, /at most 72 hours old/);
  const site = fakeSite();
  const ok = await run(db, { write: true, plan: file, approvedSha256: check.plan_sha256, site });
  assert.strictEqual(ok.status, 'CREATED', ok.error);
  assert.strictEqual(site.calls.length, 0, 'the snapshot is written as reviewed: nothing downloaded');
  assert.deepStrictEqual(db.log.writes, [['create', KEY]]);
  const stored = db.store.get(KEY);
  assert.strictEqual(stored.data_refresh.managed_by, U.MANAGED_BY);
  assert.strictEqual(P.planHash(stored), check.plan_sha256);
  const again = await run(db, { write: true, plan: file, approvedSha256: check.plan_sha256 });
  assert.strictEqual(again.status, 'BLOCKED');
  assert.match(again.error, /only for the first import/);
});

test('later refreshes: UPDATED after a backup when counts change, UNCHANGED otherwise; unmanaged documents BLOCK', async () => {
  const db = fakeDb();
  const { check, file } = await reviewedPlan(db);
  await run(db, { write: true, plan: file, approvedSha256: check.plan_sha256 });
  const same = await run(db, { write: true });
  assert.strictEqual(same.status, 'UNCHANGED', same.error);
  const moved = petitions(45).map((p, i) => (i === 0 ? { ...p, signatures: p.signatures + 7 } : p));
  const backups = [];
  const upd = await run(db, { write: true, siteOptions: { list: moved }, backupWriter: async (b) => { backups.push(b); } });
  assert.strictEqual(upd.status, 'UPDATED', upd.error);
  assert.strictEqual(upd.backups, 1);
  assert.deepStrictEqual(backups.map((b) => `${b.collection}/${b.docId}`), [KEY]);
  assert.deepStrictEqual(db.log.writes, [['create', KEY], ['set', KEY]]);
  const unmanaged = fakeDb({ [KEY]: { jurisdiction: 'CA-HOC', note: 'hand-made' } });
  const r = await run(unmanaged, { write: true });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.match(r.error, /not managed by this script/);
  assert.deepStrictEqual(unmanaged.log.writes, []);
});

test('a failed or incomplete download writes nothing and keeps the stored document', async () => {
  const db = fakeDb();
  const { check, file } = await reviewedPlan(db);
  await run(db, { write: true, plan: file, approvedSha256: check.plan_sha256 });
  const before = clone(db.store.get(KEY));
  const down = await run(db, { write: true, siteOptions: { failing: ['SearchAsync'] } });
  assert.strictEqual(down.status, 'FAILED');
  const changing = await run(db, { write: true, siteOptions: { totalAtEnd: 46 } });
  assert.strictEqual(changing.status, 'FAILED');
  assert.match(changing.error, /run again/);
  assert.deepStrictEqual(db.store.get(KEY), before);
  assert.strictEqual(db.log.writes.length, 1);
});

test('arguments: check by default; the first import needs --plan and --approved-sha256 together, with --write', () => {
  assert.deepStrictEqual(U.parseArgs([]), { write: false, reportDir: null, approvedSha256: null, plan: null });
  assert.throws(() => U.parseArgs([`--approved-sha256=${'c'.repeat(64)}`, '--plan=x.json']), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--write', `--approved-sha256=${'c'.repeat(64)}`]), /needs both/);
  assert.throws(() => U.parseArgs(['--write', '--plan=x.json']), /needs both/);
  assert.throws(() => U.parseArgs(['--delete']), /unsupported argument/);
  assert.throws(() => U.parseArgs(['--write', '--write']), /twice/);
});

test('the workflow is disabled by default, checks unless asked, and cannot run the first import', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-petitions-update.yml'), 'utf8');
  assert.match(yml, /vars\.CA_PETITIONS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /default: check/);
  assert.match(yml, /node engine\/canada-petitions-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
  const runLines = yml.split('\n').filter((l) => /^\s*run: node /.test(l)).join('\n');
  assert.doesNotMatch(runLines, /approved|--plan/);
  assert.match(yml, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err && err.message ? err.message.split('\n').slice(0, 20).join('\n       ') : err}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
