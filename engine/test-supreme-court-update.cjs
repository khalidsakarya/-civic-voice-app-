/**
 * Tests for the Supreme Court of Canada pipeline (engine/lib/canada-supreme-court.cjs and
 * engine/canada-supreme-court-update.cjs). Hermetic: the Court's pages are small HTML/JSON/XML strings with the same
 * markup as www.scc-csc.ca (judges list, scheduled-hearings.json, sitemap, Case in Brief, case information); Firestore
 * is an in-memory fake.
 *
 * Usage: node engine/test-supreme-court-update.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('./lib/canada-supreme-court.cjs');
const U = require('./canada-supreme-court-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-scc-'));
const NOW = new Date('2026-12-10T15:00:00.000Z');
const KEY = `${S.COLLECTION}/${S.DOC_ID}`;
const SUMMARY_SENTENCE = 'The Supreme Court of Canada returns the case of a man charged with impaired driving to the trial court.';
const BREAKDOWN_SENTENCE = 'A majority of the Court allowed the appeal';

// ---- fixtures (same markup as the Court's pages) -------------------------------------------------------------------

const judgeRow = (slug, label, dates, departed) => `<tr>\n<td>\n<a href="/about-apropos/judges-juges/list-liste/${slug}/">${label}</a>\n</td>\n<td>${dates}</td>${departed ? `\n<td>${departed}</td>` : ''}\n</tr>`;
const CURRENT = [
  ['richard-wagner', 'The Right Honourable Richard Wagner, P.C., Chief Justice of Canada', '2012-10-05<br>2017-12-18<sup><a class="footnote-link" href="#footnote-1">1</a></sup>'],
  ['andromache-karakatsanis', 'The Honourable Andromache Karakatsanis', '2011-10-21'],
  ['suzanne-cote', 'The Honourable Suzanne Côté', '2014-12-01'],
  ['malcolm-rowe', 'The Honourable Malcolm Rowe', '2016-10-28'],
  ['nicholas-kasirer', 'The Honourable Nicholas Kasirer', '2019-09-16'],
  ['mahmud-jamal', 'The Honourable Mahmud Jamal', '2021-07-01'],
  ['michelle-obonsawin', 'The Honourable Michelle O&#39;Bonsawin', '2022-09-01'],
  ['mary-t-moreau', 'The Honourable Mary T. Moreau', '2023-11-06'],
  ['glenn-d-joyal', 'The Honourable Glenn D. Joyal', '2026-07-15'],
];
const judgesPage = (current = CURRENT) => `<html><body><main>
<h2 id="current-judges">Current judges</h2>
<table class="scc-table-simple"><caption>List of current Supreme Court of Canada judges</caption>
<thead><tr><th>Judge</th><th>Date of appointment</th></tr></thead>
${current.map(([s, l, d]) => judgeRow(s, l, d)).join('\n')}
</table>
<h2 id="former-judges">Former judges</h2>
<table id="former-judges-table"><caption>List of former Supreme Court of Canada judges</caption>
<thead><tr><th>Judge</th><th>Date of appointment</th><th>Date of departure</th></tr></thead><tbody>
${judgeRow('sheilah-l-martin', 'The Honourable Sheilah L. Martin', '2017-12-18', '2026-05-30')}
${judgeRow('russell-brown', 'The Honourable Russell Brown', '2015-08-31', '2023-06-12')}
${judgeRow('louis-lebel', 'The Honourable Louis LeBel', '2000-01-07', '2014-11-29')}
</tbody></table>
<dl><dd id="footnote-1"><p>Tenure as Chief Justice</p></dd></dl></main></body></html>`;

const hearingsJson = () => ({
  scheduled_hearings: [
    { start_date: '2026-12-09', end_date: '2026-12-09', case_no: '41000', broadcast_live: true, case_name: { en: 'Past v. Hearing (Ontario) (Civil) (By Leave) 41000', fr: 'x' }, status: { en: 'Heard', fr: 'x' }, webcast_info: { en: 'Webcast archived', fr: 'x' }, contact_registry: 'false' },
    { start_date: '2026-12-10', end_date: '2026-12-10', case_no: '41923', broadcast_live: true, case_name: { en: 'Nicholas Rhoden v. His Majesty the King (Ontario) (Criminal) (As of Right) 41923', fr: 'x' }, status: { en: 'Scheduled for 9:30&nbsp;a.m.', fr: 'x' }, webcast_info: { en: 'Will be webcast live', fr: 'x' }, contact_registry: 'false' },
    { start_date: '2027-01-13', end_date: '2027-01-14', case_no: '42169', broadcast_live: false, case_name: { en: 'Attorney General of Quebec v. A.B. (Quebec) (Civil) (By Leave) 42169', fr: 'x' }, status: { en: 'Scheduled for 9:30&nbsp;a.m.', fr: 'x' }, webcast_info: { en: 'Will not be webcast live', fr: 'x' }, contact_registry: 'false' },
  ],
});

/** Judgments of the fixture: [year, number, slug, date, title, appeal from, panel abbreviations, outcome line]. */
function judgmentList() {
  const out = [];
  let docket = 40000;
  for (const year of [2024, 2025, 2026]) {
    const count = year === 2026 ? 5 : 21;
    for (let n = 1; n <= count; n += 1) {
      docket += 1;
      const month = String(1 + ((n - 1) % 11)).padStart(2, '0');
      const panel = year === 2026 && n > 3 ? 'CJ Côt Row Kas Ob Mor Jo' : 'CJ Ka Côt Row Mar Kas Ja';
      const outcome = n % 7 === 0 ? 'Allowed in part' : n % 2 ? 'Dismissed, without costs' : 'Allowed';
      out.push({ year, number: n, slug: String(docket), date: `${year}-${month}-${String(10 + (n % 15)).padStart(2, '0')}`, title: `Case ${year}-${n} v. Canada (Attorney General)`, from: 'the Court of Appeal for Ontario', panel, outcome });
    }
  }
  // Joined appeals (several dockets in one Case in Brief).
  out.push({ year: 2026, number: 6, slug: '41923-41925', date: '2026-11-20', title: 'R. v. Rhoden', from: 'the Court of Appeal for Ontario', panel: 'CJ Côt Row Kas Ob Mor Jo', outcome: 'Dismissed' });
  return out;
}

const cbUrl = (j) => `https://www.scc-csc.ca/judgments-jugements/cb/${j.year}/${j.slug}/`;
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (iso) => `${LONG[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;

function cbPage(j, { citation = `${j.year} SCC ${j.number}`, dockets = j.slug.split('-') } = {}) {
  const caseInfo = dockets.length === 1
    ? `<li>\n<a href="/cases-dossiers/search-recherche/${dockets[0]}/">\nCase information (${dockets[0]})\n</a>\n</li>`
    : `<li>\n<strong>Case information</strong>:\n<ul>\n${dockets.map((d) => `<li>\n<a href="/cases-dossiers/search-recherche/${d}/">\n${d}\n</a>\n</li>`).join('\n')}\n</ul>\n</li>`;
  return `<html><head><title>Supreme Court of Canada | ${j.title}</title></head><body><main class="container" id="main-cont">
<h1>Case in Brief</h1>
<p>A <em>Case in Brief</em> is a short summary of a written decision of the Court.</p>
<h2>${j.title}</h2>
<div class="float-box"><ul class="ps-0">
<li>\n<a href="https://decisions.scc-csc.ca/scc-csc/scc-csc/en/item/${20000 + j.number + (j.year - 2024) * 100}/index.do">\nSee full decision\n</a>\n</li>
<li>\n<strong>Date</strong>:\n${longDate(j.date)}\n</li>
<li>\n<strong>Neutral citation</strong>:\n${citation}\n</li>
<li>\n<strong>Breakdown of the decision</strong>:\n<ul>\n<li>${BREAKDOWN_SENTENCE} (Chief Justice <a href="/about-apropos/judges-juges/list-liste/richard-wagner/">Wagner</a>)</li>\n</ul>\n</li>
<li>On appeal from ${j.from}</li>
${caseInfo}
<li>\n<a href="/cases-dossiers/search-recherche/${dockets[0]}/#webcasts">\nWebcast of hearing (${dockets[0]})\n</a>\n</li>
</ul></div>
<h3>Case summary</h3><p>${SUMMARY_SENTENCE}</p>
</main></body></html>`;
}

function docketPage(docket, rows) {
  return `<html><body><main><h1>Case information</h1>
<h2 id="case-no">${docket}</h2>
<p id="soc" class="fs-5 fw-500">Parties</p>
<table><caption>List of proceedings</caption>
<thead><tr><th class="col-2">Date</th><th class="col-7">Proceeding</th><th class="col-3">Filed By<br> (if applicable)</th></tr></thead>
${rows.map(([d, p]) => `<tr>\n<td>\n${d}\n</td>\n<td>\n${p}\n</td>\n<td>\n</td>\n</tr>`).join('\n')}
</table></main></body></html>`;
}
const judgmentRow = (j) => [j.date, `Judgment on the appeal rendered, ${j.panel}, The appeal from the judgment of the Court of Appeal, heard on a date, is ${j.outcome.toLowerCase()}.<br><br>${j.outcome}`];

function sitemapXml(list = judgmentList(), extra = '') {
  const urls = list.map((j) => `<url>\n<loc>${cbUrl(j)}</loc>\n<lastmod>${j.date}T00:00:00+00:00</lastmod>\n</url>`);
  urls.push('<url>\n<loc>https://www.scc-csc.ca/judgments-jugements/cb/2026/41231-p/</loc>\n<lastmod>2026-03-01T00:00:00+00:00</lastmod>\n</url>');
  urls.push('<url>\n<loc>https://www.scc-csc.ca/judgments-jugements/cb/2023/39999/</loc>\n<lastmod>2023-03-01T00:00:00+00:00</lastmod>\n</url>');
  urls.push('<url>\n<loc>https://www.scc-csc.ca/cases-dossiers/search-recherche/40001/</loc>\n</url>');
  return `<?xml version="1.0" encoding="utf-8"?><urlset>${urls.join('\n')}${extra}</urlset>`;
}

/** A fake fetch serving the whole site from the fixtures; counts requests. */
function fakeSite({ list = judgmentList(), override = {} } = {}) {
  const pages = new Map();
  pages.set(S.URLS.judges, judgesPage());
  pages.set(S.URLS.hearingsJson, JSON.stringify(hearingsJson()));
  pages.set(S.URLS.sitemap, sitemapXml(list));
  for (const j of list) {
    pages.set(cbUrl(j), cbPage(j));
    const first = j.slug.split('-')[0];
    pages.set(S.docketUrl(first), docketPage(first, [[j.date, 'Appeal closed'], judgmentRow(j), ['2023-01-01', 'Notice of appeal']]));
  }
  for (const [k, v] of Object.entries(override)) pages.set(k, v);
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(url);
    if (!pages.has(url)) return { ok: false, status: 404, url, text: async () => 'not found' };
    const body = pages.get(url);
    return { ok: true, status: 200, url, text: async () => body };
  };
  return { fetchImpl, requests };
}
const POLICY = { pauseMs: 0, retryDelayMs: 1 };
const sources = async (opts = {}) => {
  const site = fakeSite(opts);
  return S.fetchSources({ today: '2026-12-10', fetchImpl: site.fetchImpl, policy: POLICY, stored: opts.stored || null });
};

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
const run = (db, opts = {}) => U.runUpdate({
  reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async () => {},
  fetchSources: (args) => S.fetchSources({ ...args, fetchImpl: fakeSite(opts.site || {}).fetchImpl, policy: POLICY }), ...opts,
});

// ---- tests ---------------------------------------------------------------------------------------------------------

test('judges: nine current judges with official dates and links; former judges since 2023; no titles or biographies', () => {
  const j = S.parseJudges(judgesPage());
  assert.strictEqual(j.current.length, 9);
  assert.deepStrictEqual(j.current[0], { slug: 'richard-wagner', name: 'Richard Wagner', role: 'Chief Justice of Canada', appointed: '2012-10-05', chief_justice_since: '2017-12-18', bio_url: 'https://www.scc-csc.ca/about-apropos/judges-juges/list-liste/richard-wagner/' });
  assert.strictEqual(j.current.find((x) => x.slug === 'michelle-obonsawin').name, "Michelle O'Bonsawin");
  assert.strictEqual(j.current.find((x) => x.slug === 'glenn-d-joyal').appointed, '2026-07-15');
  assert.deepStrictEqual(j.former.map((x) => [x.slug, x.departed]), [['sheilah-l-martin', '2026-05-30'], ['russell-brown', '2023-06-12']]);
  assert.throws(() => S.parseJudges('<html>redesigned</html>'), /tables were not found/);
});

test('hearings: ended hearings dropped, names, times and webcast status decoded, docket links built', () => {
  const h = S.parseHearings(hearingsJson(), { today: '2026-12-10' });
  assert.deepStrictEqual(h.map((x) => x.docket), ['41923', '42169']);
  assert.deepStrictEqual(h[0], {
    docket: '41923', start_date: '2026-12-10', end_date: '2026-12-10', case_name: 'Nicholas Rhoden v. His Majesty the King', descriptor: '(Ontario) (Criminal) (As of Right)',
    status: 'Scheduled for 9:30 a.m.', webcast: 'Will be webcast live', broadcast_live: true, case_url: 'https://www.scc-csc.ca/cases-dossiers/search-recherche/41923/',
  });
  assert.throws(() => S.parseHearings({ scheduled_hearings: [{ start_date: '2026-12-10', end_date: '2026-12-09', case_no: '1', case_name: { en: 'x' } }] }, { today: '2026-12-01' }), /unexpected entry/);
  assert.throws(() => S.parseHearings({}, { today: '2026-12-01' }), /no scheduled_hearings/);
});

test('hearing status: the Court\'s line breaks become plain spacing; notices kept; other markup stops the run', async () => {
  // The exact status strings in scheduled-hearings.json on 2026-12-11.
  const real = {
    '42169': 'Scheduled for 9:30&nbsp;a.m.<br />(Publication ban in case)<br />(Sealing order)',
    '41976': 'Scheduled for 9:30&nbsp;a.m.<br />(Publication ban in case)<br />(Sealing order)<br />(Certain information not available to the public)',
    '42383': 'Scheduled<br />(Publication ban in case)',
    '42170': 'Scheduled for 9:30&nbsp;a.m.',
    '42075': 'Scheduled',
  };
  const expected = {
    '42169': 'Scheduled for 9:30 a.m. (Publication ban in case) (Sealing order)',
    '41976': 'Scheduled for 9:30 a.m. (Publication ban in case) (Sealing order) (Certain information not available to the public)',
    '42383': 'Scheduled (Publication ban in case)',
    '42170': 'Scheduled for 9:30 a.m.',
    '42075': 'Scheduled',
  };
  const entry = (docket, status) => ({ start_date: '2027-01-13', end_date: '2027-01-13', case_no: docket, broadcast_live: false, case_name: { en: `A v. B (Quebec) (Civil) (By Leave) ${docket}`, fr: 'x' }, status: { en: status, fr: 'x' }, webcast_info: { en: 'Will not be webcast live', fr: 'x' }, contact_registry: 'false' });
  const parsed = S.parseHearings({ scheduled_hearings: Object.entries(real).map(([d, s]) => entry(d, s)) }, { today: '2026-12-11' });
  assert.deepStrictEqual(Object.fromEntries(parsed.map((h) => [h.docket, h.status])), expected);
  // Every form of line break: <br>, <br/>, <br />, <BR>, with attributes, HTML-encoded.
  for (const br of ['<br>', '<br/>', '<br />', '<BR>', '<Br >', '<br class="x">', '&lt;br /&gt;']) {
    assert.strictEqual(S.hearingStatus(`Scheduled for 9:30&nbsp;a.m.${br}(Sealing order)`, '1'), 'Scheduled for 9:30 a.m. (Sealing order)', br);
  }
  assert.strictEqual(S.hearingStatus('', '1'), null);
  assert.strictEqual(S.hearingStatus(undefined, '1'), null);
  assert.strictEqual(S.hearingStatus('Scheduled (time < 10 a.m.)', '1'), 'Scheduled (time < 10 a.m.)');
  // Anything else that looks like markup stops the run.
  for (const bad of ['Scheduled<p>(Sealing order)</p>', 'Scheduled <b>9:30</b>', 'Scheduled<script>x</script>', 'Scheduled <!-- x -->', 'Scheduled &lt;a href="x"&gt;', 'Scheduled <span']) {
    assert.throws(() => S.hearingStatus(bad, '42169'), /unexpected markup in the status of 42169/, bad);
    assert.throws(() => S.parseHearings({ scheduled_hearings: [entry('42169', bad)] }, { today: '2026-12-11' }), /unexpected markup/, bad);
  }
  // The document check refuses stored status text with markup (defence in depth).
  const doc = S.buildDocument({ ...(await sources()), retrievedAt: NOW.toISOString() });
  assert.deepStrictEqual(S.validateDocument(doc).errors, []);
  const tainted = { ...doc, hearings: doc.hearings.map((h, i) => (i === 0 ? { ...h, status: 'Scheduled for 9:30 a.m.<br />(Sealing order)' } : h)) };
  assert.ok(S.validateDocument(tainted).errors.some((e) => /status contains markup/.test(e)));
});

test('sitemap: Case in Brief pages from 2024 on, Case Pre-Briefs and older years excluded, joined appeals kept', () => {
  const p = S.parseSitemap(sitemapXml());
  assert.strictEqual(p.length, judgmentList().length);
  assert.ok(!p.some((x) => /-p\/$/.test(x.url) || x.year < 2024));
  assert.ok(p.some((x) => x.slug === '41923-41925'));
  assert.strictEqual(p.find((x) => x.slug === '40001').lastmod, judgmentList()[0].date);
});

test('Case in Brief: facts only (no summary or breakdown text); joined dockets; inconsistencies stop the run', () => {
  const list = judgmentList();
  const one = S.parseCaseInBrief(cbPage(list[0]), { url: cbUrl(list[0]) });
  assert.deepStrictEqual(Object.keys(one).sort(), ['appeal_from', 'citation', 'date', 'decision_url', 'dockets', 'title']);
  assert.deepStrictEqual([one.citation, one.date, one.dockets, one.appeal_from], ['2024 SCC 1', list[0].date, ['40001'], 'the Court of Appeal for Ontario']);
  assert.ok(!JSON.stringify(one).includes(SUMMARY_SENTENCE) && !JSON.stringify(one).includes(BREAKDOWN_SENTENCE));
  const joined = list.find((j) => j.slug === '41923-41925');
  assert.deepStrictEqual(S.parseCaseInBrief(cbPage(joined), { url: cbUrl(joined) }).dockets, ['41923', '41925']);
  assert.throws(() => S.parseCaseInBrief(cbPage(list[0], { citation: '2024 SCC' }), { url: cbUrl(list[0]) }), /neutral citation/);
  assert.throws(() => S.parseCaseInBrief(cbPage(list[0], { dockets: ['49999'] }), { url: cbUrl(list[0]) }), /do not match the address/);
  assert.throws(() => S.parseCaseInBrief('<h1>Case Pre-Brief</h1>', { url: 'u' }), /not a Case in Brief page/);
});

test('docket: panel and the outcome line of the judgment entry; anything else gives no outcome', () => {
  const j = { date: '2026-12-02', panel: 'CJ Côt Row Kas Ob Mor Jo', outcome: 'Allowed' };
  const d = S.parseDocketJudgment(docketPage('42331', [['2026-12-03', 'Appeal closed'], judgmentRow(j)]), { date: '2026-12-02', docket: '42331' });
  assert.deepStrictEqual(d.panel_abbreviations, ['CJ', 'Côt', 'Row', 'Kas', 'Ob', 'Mor', 'Jo']);
  assert.deepStrictEqual(d.outcome, { category: 'allowed', text: 'Allowed' });
  const dismissed = S.parseDocketJudgment(docketPage('1', [judgmentRow({ ...j, outcome: 'Dismissed, without costs' })]), { date: j.date, docket: '1' });
  assert.deepStrictEqual(dismissed.outcome, { category: 'dismissed', text: 'Dismissed, without costs' });
  const partly = S.parseDocketJudgment(docketPage('1', [judgmentRow({ ...j, outcome: 'Allowed in part, with costs' })]), { date: j.date, docket: '1' });
  assert.strictEqual(partly.outcome.category, 'allowed_in_part');
  const opinion = S.parseDocketJudgment(docketPage('1', [[j.date, 'Judgment on the reference rendered, CJ Ka Côt, The questions are answered as follows<br>See reasons']]), { date: j.date, docket: '1' });
  assert.strictEqual(opinion.outcome, null);
  assert.strictEqual(S.parseDocketJudgment(docketPage('1', [['2026-01-01', 'Appeal closed']]), { date: j.date, docket: '1' }), null);
  // Reasons that follow an oral judgment, and judgments on re-hearing (both forms appear in the Court's dockets).
  const reasons = S.parseDocketJudgment(docketPage('1', [[j.date, 'Written reasons rendered after oral judgment, CJ Ka Côt Row Mar Kas Ja Ob Mor<br>Allowed']]), { date: j.date, docket: '1' });
  assert.deepStrictEqual([reasons.panel_abbreviations.length, reasons.outcome.text], [9, 'Allowed']);
  const rehearing = S.parseDocketJudgment(docketPage('1', [[j.date, 'Judgment on re-hearing rendered, CJ Ka Côt Row Mar Kas Ja Ob Mor, The appeal is allowed.<br>Allowed']]), { date: j.date, docket: '1' });
  assert.strictEqual(rehearing.outcome.category, 'allowed');
  const both = S.parseDocketJudgment(docketPage('1', [[j.date, 'Written reasons rendered after oral judgment, Row Mar Kas<br>Granted'], judgmentRow(j)]), { date: j.date, docket: '1' });
  assert.strictEqual(both.panel_abbreviations.length, 7, 'the judgment entry is preferred over written reasons');
  const granted = S.parseDocketJudgment(docketPage('1', [[j.date, 'Written reasons rendered after oral judgment, CJ Ka Côt<br>Granted']]), { date: j.date, docket: '1' });
  assert.strictEqual(granted.outcome, null, '"Granted" is not an appeal outcome');
  const accordingly = S.parseDocketJudgment(docketPage('1', [[j.date, 'Judgment on the appeal rendered, CJ Ka Côt Br Row, The questions are answered.<br>Judgment accordingly']]), { date: j.date, docket: '1' });
  assert.strictEqual(accordingly.outcome, null);
  assert.throws(() => S.parseDocketJudgment(docketPage('2', []), { date: j.date, docket: '1' }), /page is for 2/);
});

test('panels: CJ is the Chief Justice on the judgment date; an unknown abbreviation or judge stops the run', () => {
  const judges = S.parseJudges(judgesPage());
  assert.deepStrictEqual(S.resolvePanel(['CJ', 'Mar', 'Jo'], { date: '2026-01-01', judges }), ['richard-wagner', 'sheilah-l-martin', 'glenn-d-joyal']);
  assert.deepStrictEqual(S.resolvePanel(['CJ', 'Br', 'Ka'], { date: '2024-02-09', judges }), ['richard-wagner', 'russell-brown', 'andromache-karakatsanis']);
  assert.throws(() => S.resolvePanel(['CJ', 'Zz'], { date: '2026-01-01', judges }), /"Zz" .* not known/);
  const noJoyal = { current: judges.current.filter((j) => j.slug !== 'glenn-d-joyal'), former: judges.former };
  assert.throws(() => S.resolvePanel(['Jo'], { date: '2026-01-01', judges: noJoyal }), /not in the official judges list/);
  assert.strictEqual(S.resolvePanel(null, { date: '2026-01-01', judges }), null);
});

test('the document: valid, newest first, coverage counted, gaps listed, and only facts and links', async () => {
  const src = await sources();
  const doc = S.buildDocument({ ...src, retrievedAt: NOW.toISOString() });
  assert.deepStrictEqual(S.validateDocument(doc).errors, []);
  assert.strictEqual(doc.jurisdiction, 'CA-SCC');
  assert.strictEqual(doc.judgments.length, judgmentList().length);
  assert.deepStrictEqual(doc.coverage.judgments_by_year, { 2024: 21, 2025: 21, 2026: 6 });
  assert.deepStrictEqual(doc.coverage.citation_gaps, { 2024: [], 2025: [], 2026: [] });
  assert.strictEqual(doc.coverage.outcomes_stated, doc.judgments.length);
  for (let i = 1; i < doc.judgments.length; i += 1) assert.ok(doc.judgments[i - 1].date >= doc.judgments[i].date);
  const rhoden = doc.judgments.find((j) => j.citation === '2026 SCC 6');
  assert.deepStrictEqual(rhoden.dockets, ['41923', '41925']);
  assert.deepStrictEqual(rhoden.panel, ['richard-wagner', 'suzanne-cote', 'malcolm-rowe', 'nicholas-kasirer', 'michelle-obonsawin', 'mary-t-moreau', 'glenn-d-joyal']);
  const text = JSON.stringify(doc);
  assert.ok(!text.includes(SUMMARY_SENTENCE) && !text.includes(BREAKDOWN_SENTENCE), 'no Case in Brief text is stored');
  assert.ok(!/Honourable|biography text/i.test(text.replace(/"bio_url":"[^"]*"/g, '')));
  assert.strictEqual(doc.hearings.length, 2);
  assert.throws(() => S.buildDocument({ ...src, judgments: [...src.judgments, src.judgments[0]], retrievedAt: NOW.toISOString() }), /appears twice/);
});

test('validation stops thin, inconsistent or unsafe documents', async () => {
  const src = await sources();
  const good = S.buildDocument({ ...src, retrievedAt: NOW.toISOString() });
  const bad = (mut) => { const d = clone(good); mut(d); return S.validateDocument(d).errors.join('; '); };
  assert.match(bad((d) => { d.judgments = d.judgments.filter((j) => j.year !== 2025); }), /only 0 judgments for 2025/);
  assert.match(bad((d) => { d.justices.pop(); d.justices.pop(); d.justices.pop(); }), /7 to 9 current judges/);
  assert.match(bad((d) => { d.justices[1].role = 'Chief Justice of Canada'; }), /exactly one Chief Justice/);
  assert.match(bad((d) => { d.judgments[0].links.decision = 'https://example.com/x'; }), /decision link/);
  assert.match(bad((d) => { d.judgments[0].outcome = { category: 'allowed', text: 'Dismissed' }; }), /outcome/);
  assert.match(bad((d) => { d.judgments[0].date = '2019-01-01'; }), /not in 2026/);
  assert.match(bad((d) => { d.judgments.reverse(); }), /not in date order/);
  const eight = clone(good); eight.justices.pop();
  assert.deepStrictEqual(S.validateDocument(eight).errors, []);
  assert.match(S.validateDocument(eight).warnings.join(), /vacancy/);
});

test('first import needs the approved hash; then UNCHANGED; only its own document is written', async () => {
  const db = fakeDb();
  const check = await run(db);
  assert.strictEqual(check.status, 'DRY_RUN');
  assert.strictEqual(check.document.action, 'create');
  assert.strictEqual(db.log.writes.length, 0);
  const refused = await run(db, { write: true });
  assert.strictEqual(refused.status, 'BLOCKED');
  assert.match(refused.error, /approved-sha256/);
  const wrong = await run(db, { write: true, approvedSha256: 'a'.repeat(64) });
  assert.strictEqual(wrong.status, 'BLOCKED');
  const ok = await run(db, { write: true, approvedSha256: check.plan_sha256 });
  assert.strictEqual(ok.status, 'CREATED');
  assert.deepStrictEqual(db.log.writes, [['create', KEY]]);
  const stored = db.store.get(KEY);
  assert.strictEqual(stored.data_refresh.managed_by, U.MANAGED_BY);
  assert.strictEqual(S.planHash(stored), check.plan_sha256);
  const again = await run(db, { write: true });
  assert.strictEqual(again.status, 'UNCHANGED');
  assert.deepStrictEqual(again.changed.new_judgments, []);
});

test('later refreshes reuse unchanged judgments (no downloads) and add new ones', async () => {
  const db = fakeDb();
  const first = await run(db);
  await run(db, { write: true, approvedSha256: first.plan_sha256 });
  const site = fakeSite();
  const stored = db.store.get(KEY);
  const reused = await S.fetchSources({ stored, today: '2026-12-10', fetchImpl: site.fetchImpl, policy: POLICY });
  assert.strictEqual(reused.stats.downloaded, 0);
  assert.strictEqual(site.requests.length, 3, 'judges, hearings and sitemap only');
  const list = [...judgmentList(), { year: 2026, number: 7, slug: '42400', date: '2026-12-05', title: 'R. v. New', from: 'the Court of Appeal of Alberta', panel: 'CJ Ka Côt Row Kas Ja Ob Mor Jo', outcome: 'Allowed' }];
  const r = await run(db, { write: true, site: { list } });
  assert.strictEqual(r.status, 'UPDATED');
  assert.deepStrictEqual(r.changed.new_judgments, ['2026 SCC 7']);
  assert.strictEqual(r.downloads.downloaded, 1);
  assert.strictEqual(db.store.get(KEY).judgments[0].citation, '2026 SCC 7');
});

test('a judgment that would disappear, or a document not written by this script, blocks the write', async () => {
  const db = fakeDb();
  const first = await run(db);
  await run(db, { write: true, approvedSha256: first.plan_sha256 });
  const shorter = judgmentList().filter((j) => !(j.year === 2025 && j.number === 3));
  const r = await run(db, { write: true, site: { list: shorter } });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.match(r.error, /2025 SCC 3 would be removed/);
  const foreign = fakeDb({ [KEY]: { jurisdiction: 'CA', title: 'hand-entered' } });
  const f = await run(foreign, { write: true });
  assert.strictEqual(f.status, 'BLOCKED');
  assert.match(f.error, /not managed by this script/);
  assert.strictEqual(foreign.log.writes.length, 0);
});

test('any unreadable or changed page stops the run before anything is written', async () => {
  for (const override of [
    { [S.URLS.hearingsJson]: '<html>maintenance</html>' },
    { [S.URLS.judges]: '<html>new design</html>' },
    { [cbUrl(judgmentList()[4])]: '<h1>Case in Brief</h1><h2>x</h2>' },
    { [S.docketUrl('40001')]: docketPage('40001', [[judgmentList()[0].date, 'Judgment on the appeal rendered, CJ Xy Row, x<br>Allowed']]) },
  ]) {
    const db = fakeDb();
    const r = await run(db, { write: true, approvedSha256: 'b'.repeat(64), site: { override } });
    assert.strictEqual(r.status, 'FAILED', JSON.stringify(Object.keys(override)));
    assert.strictEqual(db.log.writes.length, 0);
  }
  // A judge named in the Case in Brief who is not on the docket panel: the panel cannot be trusted.
  const first = judgmentList()[0];
  const noChief = await run(fakeDb(), { site: { override: { [S.docketUrl('40001')]: docketPage('40001', [judgmentRow({ ...first, panel: 'Ka Côt Row Mar Kas' })]) } } });
  assert.strictEqual(noChief.status, 'FAILED');
  assert.match(noChief.error, /2024 SCC 1: judges named in the Case in Brief \(richard-wagner\) are not on the docket panel/);
  assert.deepStrictEqual(S.caseInBriefJudges(cbPage(first)), ['richard-wagner']);
  const touched = await U.runUpdate({ reportDir: tmp(), now: NOW, env: {}, getDb: () => null, fetchSources: async () => { throw new Error('HTTP 503'); } });
  assert.strictEqual(touched.status, 'FAILED');
});

test('fetchText: only www.scc-csc.ca, bounded retries, no retry on 4xx, refuses off-site redirects', async () => {
  await assert.rejects(S.fetchText('https://decisions.scc-csc.ca/scc-csc/scc-csc/en/item/1/index.do'), /refusing to fetch/);
  let calls = 0;
  const flaky = async (url) => { calls += 1; return calls < 3 ? { ok: false, status: 503, url } : { ok: true, status: 200, url, text: async () => 'ok' }; };
  assert.strictEqual(await S.fetchText(S.URLS.judges, { fetchImpl: flaky, retryDelayMs: 1 }), 'ok');
  calls = 0;
  const gone = async (url) => { calls += 1; return { ok: false, status: 404, url }; };
  await assert.rejects(S.fetchText(S.URLS.judges, { fetchImpl: gone, retryDelayMs: 1 }), /HTTP 404 .*not retried/);
  assert.strictEqual(calls, 1);
  const away = async () => ({ ok: true, status: 200, url: 'https://example.com/', text: async () => 'x' });
  await assert.rejects(S.fetchText(S.URLS.judges, { fetchImpl: away, retryDelayMs: 1 }), /redirected/);
});

test('arguments: check by default; --approved-sha256 only with --write; unknown flags refused', () => {
  assert.deepStrictEqual(U.parseArgs([]), { write: false, reportDir: null, approvedSha256: null });
  assert.throws(() => U.parseArgs([`--approved-sha256=${'c'.repeat(64)}`]), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--delete']), /unsupported argument/);
  assert.throws(() => U.parseArgs(['--write', '--write']), /twice/);
});

test('the workflow is disabled by default, checks unless asked, and never passes an approval hash', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-supreme-court-update.yml'), 'utf8');
  assert.match(yml, /vars\.CA_SUPREME_COURT_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /default: check/);
  assert.match(yml, /node engine\/canada-supreme-court-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
  const runLines = yml.split('\n').filter((l) => /^\s*run: node /.test(l)).join('\n');
  assert.doesNotMatch(runLines, /approved/);
  assert.match(yml, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err && err.message ? err.message.split('\n').slice(0, 20).join('\n       ') : err}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
