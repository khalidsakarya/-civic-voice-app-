/**
 * Tests for the Canadian official news pipeline (engine/lib/canada-official-news.cjs and
 * engine/canada-official-news-update.cjs). Hermetic: the feeds are small Atom/RSS/JSON:API strings with the same
 * structure as api.io.canada.ca, www.pm.gc.ca and gazette.gc.ca; Firestore is an in-memory fake.
 *
 * Usage: node engine/test-official-news-update.cjs
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const N = require('./lib/canada-official-news.cjs');
const U = require('./canada-official-news-update.cjs');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cv-news-'));
const NOW = new Date('2026-12-13T19:00:00.000Z');
const KEY = `${N.COLLECTION}/${N.DOC_ID}`;
const pad = (n) => String(n).padStart(2, '0');
const dayIso = (daysAgo) => new Date(Date.parse('2026-12-13T12:00:00Z') - daysAgo * 86400000).toISOString().slice(0, 10);

// ---- fixtures (same structure as the official feeds) ----------------------------------------------------------------

const atomEntry = ({ title, slug, dept = 'Canadian Heritage', term = 'news releases', when = '2026-12-12T13:00:00-05:00', summary = 'More than $69 million will help 23 organizations &amp; families.' }) => {
  const url = `https://www.canada.ca/en/${dept.toLowerCase().replace(/[^a-z]+/g, '-')}/news/2026/12/${slug}.html`;
  return `<entry><title>${title}</title><id>${url}</id><summary type="html">${summary}</summary><author><name>${dept}</name></author><category term="${term}"/><updated>${when}</updated><link href="${url}"/></entry>`;
};
const atomFeed = (entries) => `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><updated>2026-12-12T18:54:17-05:00</updated><link href="http://localhost:8181/io-server/gc/news/en/v2" rel="self"/><subtitle>Canada News Centre</subtitle><id>https://www.canada.ca/en/news.html</id>${entries.join('')}</feed>`;

const pmNode = ({ id, seg, slug, released, created = released, title, body = '<p>Short.</p><p>The Prime Minister, Mark Carney, today announced a new national strategy for the country.</p>', lang = 'en' }) => ({
  type: 'node--article', id,
  attributes: { title, langcode: lang, status: true, created, field_date_released: released, path: { alias: `/${lang === 'fr' ? 'nouvelles' : 'news'}/${seg}/${released.slice(0, 4)}/${released.slice(5, 7)}/${released.slice(8, 10)}/${slug}` }, body: { value: body, processed: body } },
});

const rssItem = ({ title, link, pubDate }) => `<item><title>${title}</title><link>${link}</link><guid>${link}</guid><pubDate>${pubDate}</pubDate><description>The Canada Gazette, Part I, consists of a weekly issue...</description></item>`;
const rss = (channel, items) => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${channel}</title><link>https://gazette.gc.ca/rss/p1-eng.xml</link><description>x</description>${items.join('')}</channel></rss>`;
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function gazetteIssue(part, iso, n, lang = 'en') {
  const d = new Date(`${iso}T12:00:00Z`);
  const long = `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  const rfc = `${WK[d.getUTCDay()]}, ${pad(d.getUTCDate())} ${MON3[d.getUTCMonth()]} ${d.getUTCFullYear()} 14:00:00 -0500`;
  const p = part === 1 ? 'I' : 'II';
  return rssItem({ title: lang === 'fr' ? `Gazette du Canada - Partie ${p}` : `Canada Gazette - Part ${p}, ${long}, volume 160, number ${n}`, link: `https://gazette.gc.ca/rp-pr/p${part}/${iso.slice(0, 4)}/${iso}/html/index-${lang === 'fr' ? 'fra' : 'eng'}.html`, pubDate: rfc });
}

/** A year's official list of issues: links to each issue's HTML page and PDF. */
const yearIndex = (part, issues, lang) => `<!DOCTYPE html><html><body><main>${issues.map(([iso, n]) => `<a href="/rp-pr/p${part}/${iso.slice(0, 4)}/${iso}/html/index-${lang === 'fr' ? 'fra' : 'eng'}.html">${iso}</a> <a href="/rp-pr/p${part}/${iso.slice(0, 4)}/${iso}/pdf/g${part}-160${n}.pdf">PDF</a>`).join('\n')}<a href="/rp-pr/p${part}/2026/indexq3-eng.html">Index</a></main></body></html>`;

/** A complete fake set of official feeds; options change one part. */
function fakeSite({ releases = 25, statements = 3, pmo = 4, p1 = 6, p2 = 3, overrides = {}, redirects = {} } = {}) {
  const rel = Array.from({ length: releases }, (_, i) => atomEntry({ title: `Release ${i}`, slug: `release-${i}`, when: `${dayIso(i % 20)}T10:${pad(i % 60)}:00-05:00` }));
  const st = Array.from({ length: statements }, (_, i) => atomEntry({ title: `Statement ${i}`, slug: `statement-${i}`, term: 'statements', dept: 'National Defence', when: `${dayIso(i)}T09:00:00-05:00` }));
  const pmEn = Array.from({ length: pmo }, (_, i) => pmNode({ id: `uuid-${i}`, seg: i % 2 ? 'statements' : 'news-releases', slug: `pm-item-${i}`, released: `${dayIso(i)}T11:00:00-05:00`, title: `PM item ${i}` }));
  pmEn.push(pmNode({ id: 'uuid-speech', seg: 'speeches', slug: 'a-speech', released: `${dayIso(0)}T12:00:00-05:00`, title: 'A speech' }));
  const pmFr = pmEn.map((n) => pmNode({ id: n.id, seg: 'communiques', slug: `fr-${n.attributes.path.alias.split('/').pop()}`, released: n.attributes.field_date_released, title: `FR ${n.attributes.title}`, lang: 'fr' }));
  const p1Issues = Array.from({ length: p1 }, (_, i) => [dayIso(1 + i * 7), 50 - i]);
  const p2Issues = Array.from({ length: p2 }, (_, i) => [dayIso(4 + i * 14), 24 - i]);
  const p1Items = p1Issues.map(([iso, n]) => gazetteIssue(1, iso, n));
  const p2Items = p2Issues.map(([iso, n]) => gazetteIssue(2, iso, n));
  const pages = {
    newsreleases: atomFeed(rel),
    statements: atomFeed(st),
    pm_en: JSON.stringify({ data: pmEn, links: {} }),
    pm_fr: JSON.stringify({ data: pmFr, links: {} }),
    p1_en: rss('Canada Gazette - Part I', [...p1Items, rssItem({ title: 'Canada Gazette - 3rd Quarterly Index', link: 'https://gazette.gc.ca/rp-pr/p1/2026/indexq3-eng.html', pubDate: 'Fri, 30 Oct 2026 14:00:00 -0500' }), rssItem({ title: 'Canada Gazette - Part II, July 7, 2021, Vol. 155, Extra Edition No. 5', link: 'https://gazette.gc.ca/rp-pr/p2/2021/2021-07-07-x5/html/sor-dors5-eng.html', pubDate: 'Wed, 07 Jul 21 16:00:00 -0400' })]),
    p2_en: rss('Canada Gazette - Part II', p2Items),
    y1_en: yearIndex(1, p1Issues, 'en'),
    y1_fr: yearIndex(1, p1Issues, 'fr'),
    y2_en: yearIndex(2, p2Issues, 'en'),
    y2_fr: yearIndex(2, p2Issues, 'fr'),
    ...overrides,
  };
  const calls = [];
  const keyOf = (url) => {
    if (url.includes('type=newsreleases')) return 'newsreleases';
    if (url.includes('type=statements')) return 'statements';
    if (url.startsWith('https://www.pm.gc.ca/en/jsonapi')) return 'pm_en';
    if (url.startsWith('https://www.pm.gc.ca/fr/jsonapi')) return 'pm_fr';
    const y = /\/rp-pr\/p([12])\/2026\/index-(eng|fra)\.html$/.exec(url);
    if (y) return `y${y[1]}_${y[2] === 'eng' ? 'en' : 'fr'}`;
    const m = /rss\/p([12])-(eng|fra)\.xml$/.exec(url);
    return m ? `p${m[1]}_${m[2] === 'eng' ? 'en' : 'fr'}` : null;
  };
  const fetchImpl = async (url, init) => {
    calls.push(url);
    assert.strictEqual(init.redirect, 'manual');
    if (redirects[url]) return { status: 302, ok: false, url, headers: { get: (h) => (h === 'location' ? redirects[url] : null) }, text: async () => '' };
    const k = keyOf(url);
    if (!k || pages[k] === undefined) return { status: 404, ok: false, url, headers: { get: () => null }, text: async () => 'not found' };
    if (pages[k] instanceof Error) throw pages[k];
    return { status: 200, ok: true, url, headers: { get: () => null }, text: async () => pages[k] };
  };
  return { fetchImpl, calls, pages };
}

function fakeDb(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, clone(v)]));
  const log = { writes: [], reads: 0 };
  const ref = (col, id) => ({ key: `${col}/${id}`, get: async () => { log.reads += 1; const v = store.get(`${col}/${id}`); return { exists: !!v, data: () => clone(v) }; } });
  return {
    store, log,
    collection: (col) => ({ doc: (id) => ref(col, id), where: () => { throw new Error('no queries expected (the legacy records must never be read)'); } }),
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
  const { site: _s, siteOptions: _o, ...rest } = opts;
  return U.runUpdate({
    reportDir: tmp(), now: NOW, env: {}, getDb: () => db, verifyProject: async () => 'civic-voice-5ea94', backupWriter: async (b) => { backups.push(b); },
    fetchSources: (args) => N.fetchSources({ ...args, fetchImpl: site.fetchImpl, policy: POLICY }), ...rest,
  }).then((r) => Object.assign(r, { backupsTaken: backups }));
};
const freshDoc = async (siteOptions) => {
  const src = await N.fetchSources({ now: NOW, fetchImpl: fakeSite(siteOptions).fetchImpl, policy: POLICY });
  return N.buildDocument({ items: src.items, retrievedAt: NOW.toISOString() });
};

// ---- parsers -------------------------------------------------------------------------------------------------------

test('Canada.ca Atom: official fields kept, entities decoded, excerpt verbatim', () => {
  const [it] = N.parseCanadaAtom(atomFeed([atomEntry({ title: 'Sport &amp; communities', slug: 'sport' })]), { type: 'newsreleases' });
  assert.strictEqual(it.kind, 'news_release');
  assert.strictEqual(it.title, 'Sport & communities');
  assert.strictEqual(it.publisher, 'Canadian Heritage');
  assert.strictEqual(it.excerpt, 'More than $69 million will help 23 organizations & families.');
  assert.strictEqual(it.published_at, '2026-12-12T13:00:00-05:00');
  assert.strictEqual(it.published_date, '2026-12-12');
  assert.strictEqual(it.url, 'https://www.canada.ca/en/canadian-heritage/news/2026/12/sport.html');
});

test('Canada.ca Atom: wrong category, off-site link, id mismatch or bad time stop the run', () => {
  assert.throws(() => N.parseCanadaAtom(atomFeed([atomEntry({ title: 'x', slug: 'x', term: 'statements' })]), { type: 'newsreleases' }), /category/);
  const offsite = atomFeed([atomEntry({ title: 'x', slug: 'x' })]).replace(/https:\/\/www\.canada\.ca\/en\/canadian-heritage\/news\/2026\/12\/x\.html/g, 'https://example.com/x.html');
  assert.throws(() => N.parseCanadaAtom(offsite, { type: 'newsreleases' }), /not a www\.canada\.ca English page/);
  const idMismatch = atomFeed([atomEntry({ title: 'x', slug: 'x' })]).replace('<id>https://www.canada.ca/en/canadian-heritage/news/2026/12/x.html', '<id>https://www.canada.ca/en/other.html');
  assert.throws(() => N.parseCanadaAtom(idMismatch, { type: 'newsreleases' }), /differs from its link/);
  assert.throws(() => N.parseCanadaAtom(atomFeed([atomEntry({ title: 'x', slug: 'x', when: '12 December 2026' })]), { type: 'newsreleases' }), /ISO time/);
  assert.throws(() => N.parseCanadaAtom('<rss></rss>', { type: 'newsreleases' }), /not an Atom feed/);
});

test('pm.gc.ca: news releases and statements only, release date used, first real paragraph as excerpt', () => {
  const json = { data: [
    pmNode({ id: 'a', seg: 'news-releases', slug: 'one', released: '2026-12-12T18:00:00-05:00', created: '2026-12-13T16:47:00+00:00', title: 'One' }),
    pmNode({ id: 'b', seg: 'speeches', slug: 'two', released: '2026-12-12T16:30:00-05:00', title: 'Two' }),
    pmNode({ id: 'c', seg: 'readouts', slug: 'three', released: '2026-12-12T16:30:00-05:00', title: 'Three' }),
  ] };
  const { items } = N.parsePmoJson(json);
  assert.deepStrictEqual(items.map((i) => i.title), ['One']);
  assert.strictEqual(items[0].published_date, '2026-12-12');
  assert.strictEqual(items[0].excerpt, 'The Prime Minister, Mark Carney, today announced a new national strategy for the country.');
  assert.strictEqual(items[0].url, 'https://www.pm.gc.ca/en/news/news-releases/2026/12/12/one');
  assert.throws(() => N.parsePmoJson({ data: [pmNode({ id: 'd', seg: 'statements', slug: 'Bad Slug', released: '2026-12-12T10:00:00-05:00', title: 'x' })] }), /not a pm\.gc\.ca news page/);
  assert.throws(() => N.parsePmoJson({ data: [pmNode({ id: 'e', seg: 'statements', slug: 'ok', released: '2026-12-12', title: 'x' })] }), /release time/);
});

test('Canada Gazette RSS: issues kept, indexes and old entries skipped, title date must equal publication date', () => {
  const site = fakeSite();
  const items = N.parseGazetteRss(site.pages.p1_en, { part: 1, sinceDate: '2026-09-01' });
  assert.strictEqual(items.length, 6);
  assert.ok(items.every((i) => i.kind === 'gazette_part1' && /^Canada Gazette - Part I, /.test(i.title) && i.excerpt === null));
  assert.strictEqual(items[0].published_at, `${dayIso(1)}T14:00:00-05:00`);
  const wrongDate = rss('Canada Gazette - Part I', [rssItem({ title: 'Canada Gazette - Part I, December 5, 2026, volume 160, number 49', link: 'https://gazette.gc.ca/rp-pr/p1/2026/2026-12-12/html/index-eng.html', pubDate: 'Sat, 12 Dec 2026 14:00:00 -0500' })]);
  assert.throws(() => N.parseGazetteRss(wrongDate, { part: 1, sinceDate: '2026-09-01' }), /differs from the publication date/);
  const odd = rss('Canada Gazette - Part I', [rssItem({ title: 'Canada Gazette - Something new', link: 'https://gazette.gc.ca/rp-pr/p1/2026/2026-12-12/html/index-eng.html', pubDate: 'Sat, 12 Dec 2026 14:00:00 -0500' })]);
  assert.throws(() => N.parseGazetteRss(odd, { part: 1, sinceDate: '2026-09-01' }), /unexpected title/);
  const wrongPart = rss('Canada Gazette - Part I', [gazetteIssue(2, '2026-12-09', 24)]);
  assert.throws(() => N.parseGazetteRss(wrongPart, { part: 1, sinceDate: '2026-09-01' }), /unexpected title/);
  assert.throws(() => N.parseGazetteRss(site.pages.p2_en, { part: 1 }), /channel/);
});

test('Canada Gazette links are checked against the official list of issues; a broken feed link is corrected, never guessed', async () => {
  const iso = dayIso(6);
  const folder = `https://gazette.gc.ca/rp-pr/p2/2026/${iso}-x2/`;
  const enLinks = new Set([`${folder}html/sor-dors242-eng.html`, `${folder}pdf/g2-160x2.pdf`]);
  const frLinks = new Set([`${folder}pdf/g2-160x2.pdf`]);
  const r = N.resolveGazetteLinks(`${folder}html/sor-dor242-eng.html`, { part: 2, enLinks, frLinks });
  assert.strictEqual(r.url, `${folder}html/sor-dors242-eng.html`);
  assert.strictEqual(r.url_fr, null); // the French list has no French page for it: no guessed link
  assert.match(r.note, /not on the official list of issues/);
  const pdfOnly = N.resolveGazetteLinks(`${folder}html/x-eng.html`, { part: 2, enLinks: new Set([`${folder}pdf/g2-160x2.pdf`, 'https://gazette.gc.ca/rp-pr/p2/2026/2026-01-07/html/index-eng.html']), frLinks: new Set() });
  assert.strictEqual(pdfOnly.url, `${folder}pdf/g2-160x2.pdf`);
  const none = N.resolveGazetteLinks(`${folder}html/x-eng.html`, { part: 2, enLinks: new Set(['https://gazette.gc.ca/rp-pr/p2/2026/2026-01-07/html/index-eng.html']), frLinks: new Set() });
  assert.strictEqual(none.url, 'https://gazette.gc.ca/rp-pr/p2/2026/index-eng.html');
  assert.throws(() => N.parseGazetteYearIndex('<html><title>We couldn\'t find that Web page (Error 404)</title></html>', { part: 2, year: '2026', lang: 'en' }), /page not found/);

  const site = fakeSite();
  site.pages.p2_en = rss('Canada Gazette - Part II', [gazetteIssue(2, iso, 2).split(`/${iso}/html/index-eng.html`).join(`/${iso}-x2/html/sor-dor242-eng.html`).replace('number 2<', 'Extra number 2<'), gazetteIssue(2, dayIso(20), 23)]);
  site.pages.y2_en = `<a href="/rp-pr/p2/2026/${iso}-x2/html/sor-dors242-eng.html">x</a><a href="/rp-pr/p2/2026/${dayIso(20)}/html/index-eng.html">y</a>`;
  site.pages.y2_fr = `<a href="/rp-pr/p2/2026/${iso}-x2/pdf/g2-160x2.pdf">x</a><a href="/rp-pr/p2/2026/${dayIso(20)}/html/index-fra.html">y</a>`;
  const src = await N.fetchSources({ now: NOW, fetchImpl: site.fetchImpl, policy: POLICY });
  const extra = src.items.find((i) => i.title.includes('Extra number 2'));
  assert.strictEqual(extra.url, `${folder}html/sor-dors242-eng.html`);
  assert.strictEqual(extra.url_fr, null);
  assert.strictEqual(src.stats.gazette_link_corrections.length, 1);
  assert.strictEqual(src.items.find((i) => i.published_date === dayIso(20) && i.kind === 'gazette_part2').url_fr, `https://gazette.gc.ca/rp-pr/p2/2026/${dayIso(20)}/html/index-fra.html`);
});

test('dates: RFC 822 and ISO with offset are read exactly; anything else is refused', () => {
  assert.deepStrictEqual(N.rfc822ToIso('Sat, 12 Dec 2026 14:00:00 -0500'), { published_at: '2026-12-12T14:00:00-05:00', published_date: '2026-12-12' });
  assert.strictEqual(N.rfc822ToIso('Wed, 07 Jul 21 16:00:00 -0400'), null);
  assert.strictEqual(N.isoWithOffset('2026-12-12T13:00:00'), null);
  assert.strictEqual(N.isoWithOffset('2026-13-12T13:00:00-05:00'), null);
});

// ---- document ------------------------------------------------------------------------------------------------------

test('document: deduplicated, windowed, newest first, factual fields only, never matches the legacy country query', async () => {
  const { doc, dropped } = await freshDoc();
  const { errors } = N.validateDocument(doc);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(doc.coverage.counts.canada_ca_news_release, 25);
  assert.strictEqual(doc.coverage.counts.pmo, 4);
  assert.strictEqual(doc.coverage.counts.gazette_part1, 6);
  assert.strictEqual(doc.coverage.french_links, 4 + 6 + 3);
  assert.strictEqual(dropped.future.length, 0);
  for (const k of ['country', 'date', 'impact_score', 'cost_local', 'affected_groups', 'timeline', 'summary', 'category']) assert.ok(!(k in doc), k);
  for (const it of doc.items) assert.deepStrictEqual(Object.keys(it).sort(), [...N.ITEM_FIELDS].sort());
  const times = doc.items.map((i) => Date.parse(i.published_at));
  assert.deepStrictEqual(times, [...times].sort((a, b) => b - a));
  assert.ok(!doc.items.some((i) => i.title === 'A speech'));
});

test('de-duplication: same link (query, trailing slash) or same title+excerpt removed; same title with different text kept', () => {
  const base = { source: 'canada_ca', kind: 'statement', publisher: 'National Defence', title: 'Statement from the Canadian Forces Provost Marshal', published_at: '2026-12-02T10:00:04-05:00', published_date: '2026-12-02', url_fr: null };
  const items = [
    { ...base, excerpt: 'On November 30, 2026, a charge was laid.', url: 'https://www.canada.ca/en/department-national-defence/news/2026/12/statement-from-the-canadian-forces-provost-marshal.html' },
    { ...base, excerpt: 'On December 1, 2026, a charge was laid.', url: 'https://www.canada.ca/en/department-national-defence/news/2026/12/statement-from-the-canadian-forces-provost-marshal0.html', published_at: '2026-12-02T10:32:15-05:00' },
    { ...base, excerpt: 'On November 30, 2026, a charge was laid.', url: 'https://www.canada.ca/en/department-national-defence/news/2026/12/statement-from-the-canadian-forces-provost-marshal.html?utm=x' },
    { ...base, excerpt: 'On December 1, 2026, a charge was laid.', url: 'https://www.canada.ca/en/department-national-defence/news/2026/12/copy.html', published_at: '2026-12-02T10:32:15-05:00' },
  ];
  const { doc, dropped } = N.buildDocument({ items, retrievedAt: NOW.toISOString() });
  assert.strictEqual(doc.items.length, 2);
  assert.strictEqual(dropped.duplicate_url, 1);
  assert.strictEqual(dropped.duplicate_title, 1);
  assert.ok(doc.items.every((i) => !i.url.includes('?')));
});

test('an excerpt that only repeats the title is not stored', () => {
  const it = { source: 'canada_ca', kind: 'statement', publisher: 'Treasury Board of Canada Secretariat', title: 'Government of Canada Surpasses 2025 Target', excerpt: 'Government of Canada Surpasses 2025 Target.', published_at: '2026-12-11T10:35:05-05:00', published_date: '2026-12-11', url: 'https://www.canada.ca/en/treasury-board-secretariat/news/2026/12/x.html', url_fr: null };
  assert.strictEqual(N.buildDocument({ items: [it], retrievedAt: NOW.toISOString() }).doc.items[0].excerpt, null);
  assert.strictEqual(N.buildDocument({ items: [{ ...it, excerpt: 'Federal operations cut emissions by 40%.' }], retrievedAt: NOW.toISOString() }).doc.items[0].excerpt, 'Federal operations cut emissions by 40%.');
});

test('publication dates: future items left out, items outside the window left out, Gazette keeps 90 days', () => {
  const mk = (kind, source, date, slug) => ({ source, kind, publisher: 'P', title: slug, excerpt: null, published_at: `${date}T10:00:00-05:00`, published_date: date, url: source === 'canada_gazette' ? `https://gazette.gc.ca/rp-pr/p1/${date.slice(0, 4)}/${date}/html/index-eng.html` : `https://www.canada.ca/en/x/${slug}.html`, url_fr: null });
  const { doc, dropped } = N.buildDocument({ retrievedAt: NOW.toISOString(), items: [
    mk('news_release', 'canada_ca', '2026-12-15', 'future'),
    mk('news_release', 'canada_ca', dayIso(31), 'old'),
    mk('news_release', 'canada_ca', dayIso(29), 'recent'),
    mk('gazette_part1', 'canada_gazette', dayIso(80), 'gz'),
  ] });
  assert.deepStrictEqual(doc.items.map((i) => i.title), ['recent', 'gz']);
  assert.strictEqual(dropped.future.length, 1);
  assert.strictEqual(dropped.outside_window, 1);
});

test('validation: too few items, stale sources, extra fields, off-site links, markup and size are errors', async () => {
  const errs = (mut) => { const { doc } = mut.base; const d = clone(doc); mut.fn(d); return N.validateDocument(d).errors.join(' | '); };
  const base = await freshDoc();
  assert.match(errs({ base, fn: (d) => { d.items = d.items.filter((i) => i.source !== 'pmo'); d.coverage = N.coverage(d.items); } }), /pmo: 0 items/);
  assert.match(errs({ base, fn: (d) => { d.items[0].impact_score = 5; } }), /fields/);
  assert.match(errs({ base, fn: (d) => { d.country = 'CA'; } }), /"country" is not allowed/);
  assert.match(errs({ base, fn: (d) => { d.items[0].url = 'https://evil.example/x'; } }), /not an official/);
  assert.match(errs({ base, fn: (d) => { d.items[0].title = '<b>x</b>'; } }), /plain text/);
  assert.match(errs({ base, fn: (d) => { d.items[0].published_date = '2026-01-01'; } }), /matching ISO/);
  assert.match(errs({ base, fn: (d) => { d.items.reverse(); } }), /newest first/);
  assert.match(errs({ base, fn: (d) => { d.coverage.total += 1; } }), /coverage does not match/);
  assert.match(errs({ base, fn: (d) => { d.items.forEach((i) => { if (i.excerpt) i.excerpt = 'x'.repeat(300); }); d.padding = 'x'.repeat(N.MAX_BYTES); } }), /bytes/);
  const stale = await freshDoc();
  const late = clone(stale.doc);
  late.data_source_retrieved_at = new Date(NOW.getTime() + 10 * 86400000).toISOString();
  assert.match(N.validateDocument(late).errors.join(' | '), /stale source: newest canada_ca_news_release/);
});

// ---- download safeguards -------------------------------------------------------------------------------------------

test('downloads: redirects are followed only on the official host; anything else stops the run', async () => {
  const feed = N.URLS.gazette(1, 'en');
  const offsite = fakeSite({ redirects: { [feed]: 'https://evil.example/p1.xml' } });
  await assert.rejects(N.fetchText(feed, { hosts: N.SOURCES.canada_gazette.fetch_hosts, expect: 'xml', fetchImpl: offsite.fetchImpl, policy: POLICY }), /redirected to https:\/\/evil\.example/);
  const http = fakeSite({ redirects: { [feed]: 'http://gazette.gc.ca/rss/p1-eng.xml' } });
  await assert.rejects(N.fetchText(feed, { hosts: N.SOURCES.canada_gazette.fetch_hosts, expect: 'xml', fetchImpl: http.fetchImpl, policy: POLICY }), /redirected/);
  const www = 'https://www.gazette.gc.ca/rss/p1-eng.xml';
  const same = fakeSite({ redirects: { [www]: feed } });
  const text = await N.fetchText(www, { hosts: N.SOURCES.canada_gazette.fetch_hosts, expect: 'xml', fetchImpl: same.fetchImpl, policy: POLICY });
  assert.match(text, /Canada Gazette - Part I/);
  await assert.rejects(N.fetchText('https://example.com/feed', { hosts: N.SOURCES.canada_gazette.fetch_hosts, expect: 'xml', fetchImpl: same.fetchImpl, policy: POLICY }), /refusing to fetch/);
  await assert.rejects(N.fetchText(feed, { hosts: N.SOURCES.canada_gazette.fetch_hosts, expect: 'json', fetchImpl: same.fetchImpl, policy: POLICY }), /not json/);
});

test('fetchSources: about ten requests, only to the three official hosts', async () => {
  const site = fakeSite();
  await N.fetchSources({ now: NOW, fetchImpl: site.fetchImpl, policy: POLICY });
  assert.ok(site.calls.length <= 12, `${site.calls.length} requests`);
  for (const u of site.calls) assert.ok(['api.io.canada.ca', 'www.pm.gc.ca', 'gazette.gc.ca'].includes(new URL(u).host), u);
});

// ---- guarded update ------------------------------------------------------------------------------------------------

test('check mode: one read, nothing written, proposed snapshot and plan hash reported', async () => {
  const db = fakeDb();
  const dir = tmp();
  const r = await run(db, { reportDir: dir });
  assert.strictEqual(r.status, 'DRY_RUN', r.error);
  assert.strictEqual(db.log.reads, 1);
  assert.strictEqual(db.log.writes.length, 0);
  assert.match(r.plan_sha256, /^[0-9a-f]{64}$/);
  assert.strictEqual(r.document.action, 'create');
  const proposed = JSON.parse(fs.readFileSync(path.join(dir, 'official-news-proposed.json'), 'utf8'));
  assert.strictEqual(N.planHash(proposed), r.plan_sha256);
  assert.match(fs.readFileSync(path.join(dir, 'official-news-summary.md'), 'utf8'), /Plan SHA-256/);
});

test('first import: refused without the reviewed plan, or with a different hash; writes exactly the snapshot', async () => {
  const dir = tmp();
  const check = await run(fakeDb(), { reportDir: dir });
  const plan = path.join(dir, 'official-news-proposed.json');
  const db = fakeDb();
  assert.strictEqual((await run(db, { write: true })).status, 'BLOCKED');
  assert.strictEqual((await run(db, { write: true, plan, approvedSha256: 'f'.repeat(64) })).status, 'BLOCKED');
  assert.strictEqual(db.log.writes.length, 0);
  const later = new Date(NOW.getTime() + 2 * 3600000);
  const ok = await run(db, { write: true, plan, approvedSha256: check.plan_sha256, now: later, fetchSources: () => { throw new Error('must not download'); } });
  assert.strictEqual(ok.status, 'CREATED', ok.error);
  const saved = db.store.get(KEY);
  assert.strictEqual(saved.data_refresh.managed_by, U.MANAGED_BY);
  assert.strictEqual(N.planHash(saved), check.plan_sha256);
  assert.ok(!('country' in saved));
  const old = await run(fakeDb(), { write: true, plan, approvedSha256: check.plan_sha256, now: new Date(NOW.getTime() + 73 * 3600000) });
  assert.strictEqual(old.status, 'FAILED');
  assert.match(old.error, /72 hours/);
});

test('refresh: unchanged content is not rewritten; changes are written after a backup; unmanaged or collapsing data is blocked', async () => {
  const db = fakeDb();
  const dir = tmp();
  const check = await run(db, { reportDir: dir });
  await run(db, { write: true, plan: path.join(dir, 'official-news-proposed.json'), approvedSha256: check.plan_sha256 });
  const same = await run(db, { write: true });
  assert.strictEqual(same.status, 'UNCHANGED', same.error);
  const changed = await run(db, { write: true, siteOptions: { releases: 26 } });
  assert.strictEqual(changed.status, 'UPDATED', changed.error);
  assert.strictEqual(changed.backupsTaken.length, 1);
  const collapse = await run(db, { write: true, siteOptions: { releases: 20, statements: 3 }, fetchSources: async (args) => { const s = await N.fetchSources({ ...args, fetchImpl: fakeSite({ releases: 22 }).fetchImpl, policy: POLICY }); return { ...s, items: s.items.filter((i, k) => i.source !== 'canada_ca' || k % 4 === 0 || i.kind === 'statement') }; } });
  assert.ok(['BLOCKED', 'FAILED'].includes(collapse.status), collapse.status);
  const unmanaged = fakeDb({ [KEY]: { kind: N.KIND, jurisdiction: 'CA', officialSource: N.OFFICIAL_SOURCE, items: [] } });
  const r = await run(unmanaged, { write: true });
  assert.strictEqual(r.status, 'BLOCKED');
  assert.match(r.error, /not managed/);
  assert.strictEqual(unmanaged.log.writes.length, 0);
});

test('regressions: most items, or most of one source, disappearing is blocked', async () => {
  const { doc } = await freshDoc();
  const fewer = clone(doc);
  fewer.coverage = { ...doc.coverage, total: 10, counts: { ...doc.coverage.counts, canada_ca_news_release: 2 } };
  assert.ok(N.regressions(doc, fewer).length >= 1);
  assert.deepStrictEqual(N.regressions(doc, doc), []);
});

test('a feed that cannot be read or changes structure leaves the stored document untouched', async () => {
  const db = fakeDb();
  const broken = await run(db, { site: fakeSite({ overrides: { pm_en: '<html>maintenance</html>' } }) });
  assert.strictEqual(broken.status, 'FAILED');
  assert.match(broken.error, /pm\.gc\.ca en/);
  const empty = await run(db, { site: fakeSite({ statements: 0 }) });
  assert.strictEqual(empty.status, 'FAILED');
  assert.match(empty.error, /canada_ca_statement: 0 items/);
  assert.strictEqual(db.log.writes.length, 0);
});

test('arguments: check by default; --plan and --approved-sha256 only together and only with --write', () => {
  assert.deepStrictEqual(U.parseArgs([]), { write: false, reportDir: null, approvedSha256: null, plan: null });
  assert.throws(() => U.parseArgs(['--approved-sha256=' + 'a'.repeat(64)]), /only meaningful with --write/);
  assert.throws(() => U.parseArgs(['--write', '--plan=x.json']), /both/);
  assert.throws(() => U.parseArgs(['--delete']), /unsupported/);
});

// ---- workflow and rules ---------------------------------------------------------------------------------------------

test('workflow: disabled until CA_NEWS_AUTO_UPDATE_ENABLED, manual runs default to check, no approval hash, credentials removed', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'canada-official-news-update.yml'), 'utf8');
  assert.match(yml, /vars\.CA_NEWS_AUTO_UPDATE_ENABLED == 'true'/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /default: check/);
  assert.match(yml, /node engine\/canada-official-news-update\.cjs --report-dir="\$REPORT_DIR" \$FLAGS/);
  const runLines = yml.split('\n').filter((l) => /^\s*run: node /.test(l)).join('\n');
  assert.doesNotMatch(runLines, /approved|--plan/);
  assert.match(yml, /rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/);
});

test('rules: news_alerts stays public-read and client-write-denied (no rules change needed)', () => {
  const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
  assert.match(rules, /match \/news_alerts\/\{docId\}\s*\{\s*allow read: if true;\s*allow write: if false;\s*\}/);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err && err.message ? err.message.split('\n').slice(0, 20).join('\n       ') : err}`); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
