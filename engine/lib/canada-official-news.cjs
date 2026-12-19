/**
 * Official Government of Canada news and Canada Gazette notices for the Canadian News & Announcements page: one managed
 * document, news_alerts/ca-official-news. Pure parsing, building and validation, plus a guarded downloader.
 *
 * Sources (all official, all read without authentication, no scraping of news pages):
 *   - Canada.ca News Centre feeds (Atom), as listed on https://www.canada.ca/en/news/web-feeds.html (news releases and
 *     statements of every department): https://api.io.canada.ca/io-server/gc/news/en/v2?type=newsreleases|statements
 *   - Office of the Prime Minister, www.pm.gc.ca, its public JSON:API (the data behind pm.gc.ca/en/news): news releases
 *     and statements only (speeches, readouts, media advisories and backgrounders are left out in v1). The French page
 *     of the same item (same node id) is linked when it exists.
 *   - Canada Gazette RSS, Part I (notices and proposed regulations) and Part II (official regulations), one entry per
 *     published issue: https://gazette.gc.ca/rss/p1-eng.xml, p2-eng.xml. Each link is checked against the year's
 *     official list of issues (rp-pr/p{1,2}/{year}/index-eng.html), which also gives the French page (index-fra.html).
 *
 * What is stored: the official title, publisher, publication time, the original link (and French link), and a short
 * excerpt taken word for word from the source (Canada.ca's own teaser; the first paragraph of a PMO page). Nothing is
 * generated, summarized, scored or estimated: no costs, impact, affected groups, timelines or categories of our own.
 * Royal Assent milestones are NOT stored here: the page derives them from the LEGISinfo bills it already loads.
 *
 * Terms: Canada.ca (https://www.canada.ca/en/transparency/terms.html, which the Canada Gazette site links to) and
 * pm.gc.ca (https://www.pm.gc.ca/en/important-notices) allow non-commercial reproduction with attribution and due
 * diligence for accuracy; commercial redistribution needs written permission (PCO for pm.gc.ca). Reassess before any
 * commercial use. See CV-REG-001 SRC-FED-020 to SRC-FED-022.
 */
'use strict';

const crypto = require('crypto');

const COLLECTION = 'news_alerts';
const DOC_ID = 'ca-official-news';
const KIND = 'ca_official_news';
const JURISDICTION = 'CA';
const OFFICIAL_SOURCE = 'gc-official-news';
const SCHEMA_VERSION = 1;
const PARSER_VERSION = 1;

/** Days kept: news releases and statements; Gazette issues (Part I is weekly, Part II every second week). */
const WINDOW_DAYS = Object.freeze({ news: 30, gazette: 90 });
const MAX_BYTES = 900000; // Firestore's limit is 1 MiB; stay well below it.
const WARN_BYTES = 600000;
const MAX_ITEMS = 700;
const EXCERPT_MAX = 300;
const TITLE_MAX = 400;
const FUTURE_SLACK_MS = 60 * 60 * 1000; // an item dated more than an hour after retrieval is not published yet

const KINDS = Object.freeze(['news_release', 'statement', 'gazette_part1', 'gazette_part2']);
const SOURCE_IDS = Object.freeze(['canada_ca', 'pmo', 'canada_gazette']);
const ITEM_FIELDS = Object.freeze(['id', 'kind', 'source', 'publisher', 'title', 'excerpt', 'published_at', 'published_date', 'url', 'url_fr']);

/** Hosts each source may be fetched from (every redirect hop is checked) and the links its items may carry. */
const SOURCES = Object.freeze({
  canada_ca: {
    name: 'Canada.ca News Centre',
    publisher: 'Government of Canada (the department named on each item)',
    home_url: 'https://www.canada.ca/en/news.html',
    feeds_page: 'https://www.canada.ca/en/news/web-feeds.html',
    terms_url: 'https://www.canada.ca/en/transparency/terms.html',
    fetch_hosts: ['api.io.canada.ca'],
    item_url: /^https:\/\/www\.canada\.ca\/en\/[a-z0-9][a-z0-9\-/.%_]*\.html$/,
    item_url_fr: null,
  },
  pmo: {
    name: 'Prime Minister of Canada — News',
    publisher: 'Office of the Prime Minister',
    home_url: 'https://www.pm.gc.ca/en/news',
    terms_url: 'https://www.pm.gc.ca/en/important-notices',
    fetch_hosts: ['www.pm.gc.ca'],
    item_url: /^https:\/\/www\.pm\.gc\.ca\/en\/news\/(news-releases|statements)\/\d{4}\/\d{2}\/\d{2}\/[a-z0-9][a-z0-9-]*$/,
    item_url_fr: /^https:\/\/www\.pm\.gc\.ca\/fr\/nouvelles\/[a-z0-9-]+\/\d{4}\/\d{2}\/\d{2}\/[a-z0-9][a-z0-9-]*$/,
  },
  canada_gazette: {
    name: 'Canada Gazette',
    publisher: 'Canada Gazette',
    home_url: 'https://gazette.gc.ca/accueil-home-eng.html',
    terms_url: 'https://www.canada.ca/en/transparency/terms.html',
    fetch_hosts: ['gazette.gc.ca', 'www.gazette.gc.ca'],
    // An issue's HTML page, its PDF (bilingual; used when an extra edition has no HTML page), or the year's list of issues.
    item_url: /^https:\/\/gazette\.gc\.ca\/rp-pr\/p[12]\/\d{4}\/(?:\d{4}-\d{2}-\d{2}-?(?:x\d+)?\/(?:html\/[a-z0-9-]+-eng\.html|pdf\/g[12]-[0-9x]+\.pdf)|index-eng\.html)$/,
    item_url_fr: /^https:\/\/gazette\.gc\.ca\/rp-pr\/p[12]\/\d{4}\/(?:\d{4}-\d{2}-\d{2}-?(?:x\d+)?\/(?:html\/[a-z0-9-]+-fra\.html|pdf\/g[12]-[0-9x]+\.pdf)|index-fra\.html)$/,
  },
});

const KIND_SOURCES = Object.freeze({
  news_release: ['canada_ca', 'pmo'],
  statement: ['canada_ca', 'pmo'],
  gazette_part1: ['canada_gazette'],
  gazette_part2: ['canada_gazette'],
});

/** What each kind is, in the words shown to readers (no legal status is inferred beyond what the source states). */
const KIND_LABELS = Object.freeze({
  news_release: 'News release',
  statement: 'Statement',
  gazette_part1: 'Canada Gazette, Part I: notices and proposed regulations',
  gazette_part2: 'Canada Gazette, Part II: official (registered) regulations',
});

const URLS = Object.freeze({
  canadaFeed: (lang, type, sinceDate) => `https://api.io.canada.ca/io-server/gc/news/${lang}/v2?type=${type}&sort=publishedDate&orderBy=desc&publishedDate%3E=${sinceDate}&pick=500&format=atom`,
  pmoList: (lang) => `https://www.pm.gc.ca/${lang}/jsonapi/node/article?sort=-created&page%5Blimit%5D=50&fields%5Bnode--article%5D=title,path,langcode,status,field_date_released,created,body`,
  gazette: (part, lang) => `https://gazette.gc.ca/rss/p${part}-${lang === 'fr' ? 'fra' : 'eng'}.xml`,
  gazetteYear: (part, year, lang) => `https://gazette.gc.ca/rp-pr/p${part}/${year}/index-${lang === 'fr' ? 'fra' : 'eng'}.html`,
});

/**
 * Minimum plausible counts and staleness limits, measured at retrieval time. A count below the minimum or a newest item
 * older than an error limit stops the run (nothing written); the warning limits are reported only (quiet holiday weeks).
 */
const CHECKS = Object.freeze({
  minimum: { canada_ca_news_release: 20, canada_ca_statement: 2, pmo: 3, gazette_part1: 4, gazette_part2: 2 },
  maximum: { canada_ca_news_release: 600, canada_ca_statement: 200, pmo: 120, gazette_part1: 40, gazette_part2: 25 },
  staleErrorDays: { canada_ca_news_release: 7, gazette_part1: 14, gazette_part2: 45 },
  staleWarnDays: { canada_ca_statement: 14, pmo: 14 },
});

const LICENCE = Object.freeze({
  stored: 'Official titles, publishers, publication times, original links and short excerpts copied word for word from each source.',
  not_stored: 'No generated summaries, costs, impact scores, affected groups, timelines or categories.',
  terms: [
    { source: 'canada_ca', url: SOURCES.canada_ca.terms_url, note: 'Non-commercial reproduction permitted with attribution and due diligence for accuracy; commercial redistribution needs written permission from the department responsible.' },
    { source: 'pmo', url: SOURCES.pmo.terms_url, note: 'Non-commercial reproduction permitted; the Office of the Prime Minister must be identified as the author; commercial redistribution needs written permission from the Privy Council Office.' },
    { source: 'canada_gazette', url: SOURCES.canada_gazette.terms_url, note: 'Canada.ca terms apply (linked from the Canada Gazette site). Only the published PDF/HTML issues of the Canada Gazette are official.' },
  ],
  note: 'Not an official version. Reassess before any commercial use (advertising, paid features, sponsorship, resale).',
});

// ---- text helpers --------------------------------------------------------------------------------------------------

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', eacute: 'é', Eacute: 'É', egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê', ocirc: 'ô', icirc: 'î', ucirc: 'û', acirc: 'â' };
function decode(s) {
  return String(s ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => (Object.prototype.hasOwnProperty.call(NAMED, n) ? NAMED[n] : Object.prototype.hasOwnProperty.call(NAMED, n.toLowerCase()) ? NAMED[n.toLowerCase()] : m));
}
const stripCdata = (s) => String(s ?? '').replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '');
/** Markup removed, entities decoded (twice: feeds escape HTML that itself contains entities), whitespace collapsed. */
function plain(s) {
  let t = decode(stripCdata(s));
  t = decode(t.replace(/<[^>]*>/g, ' '));
  return t.replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f ]/g, ' ').replace(/\s+/g, ' ').trim();
}
function cutAtWord(s, max) {
  if (!s || s.length <= max) return s || null;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 30)).replace(/[\s,;:.]+$/, '')}…`;
}
const MARKUP = /<\/?[a-z!?]/i;

// ---- dates ---------------------------------------------------------------------------------------------------------

const ISO_OFFSET = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})([+-]\d{2}:\d{2}|Z)$/;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "2026-12-12T13:00:00-05:00" kept as published (the date part is the publisher's local date). */
function isoWithOffset(s) {
  const t = String(s || '').trim();
  const m = ISO_OFFSET.exec(t);
  if (!m || !Number.isFinite(Date.parse(t))) return null;
  return { published_at: t, published_date: m[1] };
}
/** RFC 822 "Sat, 12 Dec 2026 14:00:00 -0500" → "2026-12-12T14:00:00-05:00". */
function rfc822ToIso(s) {
  const m = /^(?:[A-Za-z]{3},\s*)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s+(\d{2}):(\d{2}):(\d{2})\s+([+-])(\d{2})(\d{2})$/.exec(String(s || '').trim());
  if (!m) return null;
  const mon = MON3.indexOf(m[2].toLowerCase());
  if (mon < 0) return null;
  const iso = `${m[3]}-${String(mon + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}T${m[4]}:${m[5]}:${m[6]}${m[7]}${m[8]}:${m[9]}`;
  return isoWithOffset(iso);
}
/** "December 12, 2026" → "2026-12-12". */
function longDateToIso(s) {
  const m = /^([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})$/.exec(String(s || '').trim());
  if (!m) return null;
  const mon = MONTHS.indexOf(m[1].toLowerCase());
  return mon < 0 ? null : `${m[3]}-${String(mon + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}
const addDays = (isoDate, n) => new Date(Date.parse(`${isoDate}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
/** Ottawa calendar date of an instant. */
const ottawaDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// ---- URLs ----------------------------------------------------------------------------------------------------------

/** Canonical form used for de-duplication: https, lower-case host, no query, fragment or trailing slash. */
function canonicalUrl(u) {
  try {
    const x = new URL(String(u).trim());
    if (x.protocol !== 'https:') return null;
    return `https://${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, '')}`;
  } catch (_) {
    return null;
  }
}
const itemId = (source, url) => `${source}-${crypto.createHash('sha256').update(url).digest('hex').slice(0, 16)}`;

// ---- parsers (pure) ------------------------------------------------------------------------------------------------

const tag = (xml, name) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml); return m ? m[1] : null; };

const CANADA_TYPES = Object.freeze({ newsreleases: { kind: 'news_release', term: 'news releases' }, statements: { kind: 'statement', term: 'statements' } });

/** Canada.ca Atom feed → items. Every entry must carry the expected category, a www.canada.ca link equal to its id, a department and a dated publication time. */
function parseCanadaAtom(xml, { type }) {
  const t = CANADA_TYPES[type];
  if (!t) throw new Error(`unknown Canada.ca feed type ${type}`);
  if (!/<feed\b[^>]*xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/.test(String(xml))) throw new Error(`Canada.ca ${type}: not an Atom feed`);
  const out = [];
  for (const chunk of String(xml).split('<entry>').slice(1)) {
    const entry = chunk.split('</entry>')[0];
    const title = plain(tag(entry, 'title'));
    const id = plain(tag(entry, 'id'));
    const link = (/<link\b[^>]*\bhref="([^"]+)"/.exec(entry) || [])[1];
    const url = link ? decode(link) : null;
    const term = (/<category\b[^>]*\bterm="([^"]*)"/.exec(entry) || [])[1];
    const publisher = plain(tag(entry, 'name'));
    const when = isoWithOffset(plain(tag(entry, 'updated')));
    const where = `Canada.ca ${type} entry "${title.slice(0, 80)}"`;
    if (!title) throw new Error(`${where}: no title`);
    if (!url || !SOURCES.canada_ca.item_url.test(url)) throw new Error(`${where}: link ${url} is not a www.canada.ca English page`);
    if (id !== url) throw new Error(`${where}: id ${id} differs from its link`);
    if (decode(term || '') !== t.term) throw new Error(`${where}: category "${term}" is not "${t.term}"`);
    if (!publisher) throw new Error(`${where}: no department`);
    if (!when) throw new Error(`${where}: publication time "${plain(tag(entry, 'updated'))}" is not an ISO time with offset`);
    out.push({ source: 'canada_ca', kind: t.kind, publisher, title, excerpt: cutAtWord(plain(tag(entry, 'summary')), EXCERPT_MAX), ...when, url, url_fr: null });
  }
  return out;
}

const PMO_KINDS = Object.freeze({ 'news-releases': 'news_release', statements: 'statement' });

/** First paragraph of the official text with at least 40 characters (the page's own opening words), or null. */
function firstParagraph(html) {
  const re = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const t = plain(m[1]);
    if (t.length >= 40) return t;
  }
  return null;
}

/** pm.gc.ca JSON:API page → { items (news releases and statements only), next }. */
function parsePmoJson(json, { lang = 'en' } = {}) {
  if (!json || !Array.isArray(json.data)) throw new Error(`pm.gc.ca ${lang}: no data array`);
  const items = [];
  for (const node of json.data) {
    const a = node && node.attributes ? node.attributes : {};
    if (node.type !== 'node--article') throw new Error(`pm.gc.ca ${lang}: unexpected resource type ${node.type}`);
    if (a.status === false) continue;
    if (a.langcode && a.langcode !== lang) continue;
    const alias = (a.path && a.path.alias) || '';
    const seg = lang === 'fr' ? (/^\/nouvelles\/([a-z0-9-]+)\//.exec(alias) || [])[1] : (/^\/news\/([a-z0-9-]+)\//.exec(alias) || [])[1];
    const url = `https://www.pm.gc.ca/${lang}${alias}`;
    if (lang === 'fr') { items.push({ node_id: String(node.id), url_fr: url, segment: seg }); continue; }
    const kind = PMO_KINDS[seg];
    if (!kind) continue; // speeches, readouts, media advisories, backgrounders: not in v1
    const when = isoWithOffset(a.field_date_released);
    const title = plain(a.title);
    const where = `pm.gc.ca item "${title.slice(0, 80)}"`;
    if (!title) throw new Error(`${where}: no title`);
    if (!SOURCES.pmo.item_url.test(url)) throw new Error(`${where}: link ${url} is not a pm.gc.ca news page`);
    if (!when) throw new Error(`${where}: release time "${a.field_date_released}" is not an ISO time with offset`);
    const body = a.body && (a.body.processed || a.body.value);
    items.push({ node_id: String(node.id), source: 'pmo', kind, publisher: SOURCES.pmo.publisher, title, excerpt: cutAtWord(firstParagraph(body), EXCERPT_MAX), ...when, url, url_fr: null, path_date: (/\/(\d{4})\/(\d{2})\/(\d{2})\//.exec(alias) || []).slice(1).join('-') });
  }
  const next = json.links && json.links.next && json.links.next.href ? String(json.links.next.href) : null;
  return { items, next };
}

/** Issue titles as the feed writes them: "Canada Gazette - Part I, December 12, 2026, volume 160, number 50" (extra editions and older "Vol. N, No. N" wording included). */
const GAZETTE_TITLE = /^Canada Gazette - Part (I|II), ([A-Za-z]+ \d{1,2},? \d{4}), (?:Extra, )?(?:volume|Vol\.) \d+, (?:(?:[Ee]xtra|Extra Edition) )?(?:number|No\.) \d+$/;
/** Links as the RSS feed gives them (an issue's HTML page). */
const GAZETTE_FEED_LINK = /^https:\/\/gazette\.gc\.ca\/rp-pr\/p[12]\/\d{4}\/\d{4}-\d{2}-\d{2}-?(?:x\d+)?\/html\/[a-z0-9.-]+-eng\.html$/;
/** Index entries (quarterly and consolidated indexes) are not issues and are left out. */
const GAZETTE_INDEX = /^Canada Gazette - (?:\d+(?:st|nd|rd|th) Quarterly Index|Consolidated Index of Statutory Instruments\b)/;

/**
 * Canada Gazette RSS → issues of the given part published on or after `sinceDate` (the feed goes back to 2019; older
 * entries are not checked). Index entries are skipped; any other title is an error. The title's date must equal the
 * publication date.
 */
function parseGazetteRss(xml, { part, lang = 'en', sinceDate = '0000-00-00' }) {
  const s = String(xml);
  if (!/<rss\b/.test(s)) throw new Error(`Canada Gazette Part ${part} (${lang}): not an RSS feed`);
  const channelTitle = plain(tag(s.split('<item')[0], 'title'));
  const roman = part === 1 ? 'I' : 'II';
  const expect = lang === 'fr' ? `Gazette du Canada - Partie ${roman}` : `Canada Gazette - Part ${roman}`;
  if (channelTitle !== expect) throw new Error(`Canada Gazette Part ${part} (${lang}): channel is "${channelTitle}"`);
  const out = [];
  for (const chunk of s.split(/<item\b[^>]*>/).slice(1)) {
    const it = chunk.split('</item>')[0];
    const title = plain(tag(it, 'title'));
    const url = plain(tag(it, 'link'));
    const when = rfc822ToIso(plain(tag(it, 'pubDate')));
    if (lang === 'fr') { if (url) out.push({ url }); continue; }
    const where = `Canada Gazette Part ${part} item "${title}"`;
    const m = GAZETTE_TITLE.exec(title);
    const titleDate = m ? longDateToIso(m[2].replace(/(\d),? (\d{4})$/, '$1, $2')) : null;
    // Old entries (some with two-digit years) are skipped by whichever date can be read; only entries in the window are checked.
    if ((when ? when.published_date : titleDate || '9999') < sinceDate) continue;
    if (GAZETTE_INDEX.test(title)) continue;
    if (!when) throw new Error(`${where}: publication date "${plain(tag(it, 'pubDate'))}" cannot be read`);
    if (!m || (m[1] === 'I' ? 1 : 2) !== part) throw new Error(`${where}: unexpected title`);
    if (!GAZETTE_FEED_LINK.test(url) || !url.includes(`/rp-pr/p${part}/`)) throw new Error(`${where}: link ${url} is not a Part ${part} issue page`);
    if (titleDate !== when.published_date) throw new Error(`${where}: title date ${m[2]} differs from the publication date ${when.published_date}`);
    out.push({ source: 'canada_gazette', kind: part === 1 ? 'gazette_part1' : 'gazette_part2', publisher: SOURCES.canada_gazette.publisher, title, excerpt: null, ...when, url, url_fr: null });
  }
  return out;
}

/** Links to issues listed on a year's official list of issues (gazette.gc.ca/rp-pr/p{1,2}/{year}/index-{eng,fra}.html). */
function parseGazetteYearIndex(html, { part, year, lang }) {
  const s = String(html);
  if (/Error 404|Erreur 404/.test(s.slice(0, 3000))) throw new Error(`Canada Gazette Part ${part} ${year} (${lang}) list of issues: page not found`);
  const links = new Set();
  const re = /href="(\/rp-pr\/p([12])\/(\d{4})\/[^"#?]+)"/g;
  let m;
  while ((m = re.exec(s))) if (Number(m[2]) === part && m[3] === String(year)) links.add(`https://gazette.gc.ca${m[1]}`);
  if (links.size < 2) throw new Error(`Canada Gazette Part ${part} ${year} (${lang}) list of issues: no issues found`);
  return links;
}

/**
 * Checks a feed link against the official list of issues. The feed has carried broken links (for example an extra
 * edition linked to "sor-dor242-eng.html" while the page is "sor-dors242-eng.html"), so:
 *   - listed -> kept;
 *   - not listed -> the issue's only HTML page in the list, else its only PDF (corrected: reported);
 *   - nothing found -> the year's list of issues (reported).
 * The French link is the issue's only French HTML page in the French list, else null (no guessing).
 */
function resolveGazetteLinks(url, { part, enLinks, frLinks }) {
  const folder = (/^(https:\/\/gazette\.gc\.ca\/rp-pr\/p[12]\/\d{4}\/[^/]+\/)/.exec(url) || [])[1];
  const inFolder = (set, re) => [...set].filter((u) => u.startsWith(folder) && re.test(u.slice(folder.length)));
  let resolved = url;
  let note = null;
  if (!enLinks.has(url)) {
    const html = inFolder(enLinks, /^html\/[a-z0-9-]+-eng\.html$/);
    const pdf = inFolder(enLinks, /^pdf\/g[12]-[0-9x]+\.pdf$/);
    if (html.length === 1) resolved = html[0];
    else if (pdf.length === 1) resolved = pdf[0];
    else resolved = URLS.gazetteYear(part, folder.split('/')[5], 'en');
    note = `${url} is not on the official list of issues; linked to ${resolved}`;
  }
  const fr = inFolder(frLinks, /^html\/[a-z0-9-]+-fra\.html$/);
  return { url: resolved, url_fr: fr.length === 1 ? fr[0] : null, note };
}

// ---- document ------------------------------------------------------------------------------------------------------

/**
 * Builds the document from parsed items: window, publication-date checks, de-duplication (canonical URL, then the same
 * source, publisher, title, date and excerpt), stable ids, newest first. Returns { doc, dropped }.
 */
function buildDocument({ items, retrievedAt }) {
  const retrieved = new Date(retrievedAt);
  if (!Number.isFinite(retrieved.getTime())) throw new Error('retrievedAt is not a time');
  const today = ottawaDate(retrieved);
  const since = { news: addDays(today, -WINDOW_DAYS.news), gazette: addDays(today, -WINDOW_DAYS.gazette) };
  const dropped = { future: [], outside_window: 0, duplicate_url: 0, duplicate_title: 0 };
  const byUrl = new Set();
  const byTitle = new Set();
  const kept = [];
  const sorted = [...items].sort((a, b) => cmpItems(a, b));
  for (const raw of sorted) {
    const url = canonicalUrl(raw.url);
    if (!url) throw new Error(`item "${raw.title}" has no https link`);
    if (Date.parse(raw.published_at) > retrieved.getTime() + FUTURE_SLACK_MS) { dropped.future.push(raw.url); continue; }
    const isGazette = raw.kind.startsWith('gazette_');
    if (raw.published_date < (isGazette ? since.gazette : since.news)) { dropped.outside_window += 1; continue; }
    if (byUrl.has(url)) { dropped.duplicate_url += 1; continue; }
    // Same item posted under a second address. Departments reuse titles for different items (for example two "Statement
    // from the Canadian Forces Provost Marshal" the same day), so the excerpt must match too.
    const titleKey = `${raw.source}|${raw.publisher}|${raw.title.toLowerCase()}|${raw.published_date}|${(raw.excerpt || '').toLowerCase()}`;
    if (byTitle.has(titleKey)) { dropped.duplicate_title += 1; continue; }
    byUrl.add(url);
    byTitle.add(titleKey);
    // An excerpt that only repeats the title adds nothing (some Canada.ca teasers are the title itself).
    const excerpt = raw.excerpt && raw.excerpt.toLowerCase().replace(/[\s.]+$/, '') !== raw.title.toLowerCase().replace(/[\s.]+$/, '') ? raw.excerpt : null;
    kept.push({ id: itemId(raw.source, url), kind: raw.kind, source: raw.source, publisher: raw.publisher, title: cutAtWord(raw.title, TITLE_MAX), excerpt, published_at: raw.published_at, published_date: raw.published_date, url, url_fr: raw.url_fr || null });
  }
  const doc = {
    kind: KIND,
    jurisdiction: JURISDICTION,
    officialSource: OFFICIAL_SOURCE,
    schema_version: SCHEMA_VERSION,
    parser_version: PARSER_VERSION,
    title: 'Government of Canada news releases and statements, and Canada Gazette issues',
    window_days: { ...WINDOW_DAYS },
    window_start: since,
    items: kept,
    coverage: coverage(kept),
    sources: SOURCE_IDS.map((id) => ({ id, name: SOURCES[id].name, publisher: SOURCES[id].publisher, home_url: SOURCES[id].home_url, terms_url: SOURCES[id].terms_url })),
    kind_labels: { ...KIND_LABELS },
    licence: LICENCE,
    data_source_retrieved_at: retrieved.toISOString(),
    last_updated: retrieved.toISOString(),
  };
  return { doc, dropped };
}

function cmpItems(a, b) {
  const ta = Date.parse(a.published_at);
  const tb = Date.parse(b.published_at);
  if (ta !== tb) return tb - ta;
  return String(a.url).localeCompare(String(b.url));
}

const countKey = (it) => (it.source === 'canada_ca' ? `canada_ca_${it.kind}` : it.source === 'pmo' ? 'pmo' : it.kind);

function coverage(items) {
  const counts = {};
  const newest = {};
  const oldest = {};
  for (const it of items) {
    const k = countKey(it);
    counts[k] = (counts[k] || 0) + 1;
    if (!newest[k] || it.published_date > newest[k]) newest[k] = it.published_date;
    if (!oldest[k] || it.published_date < oldest[k]) oldest[k] = it.published_date;
  }
  for (const k of Object.keys(CHECKS.minimum)) if (!counts[k]) counts[k] = 0;
  return { total: items.length, counts, newest, oldest, french_links: items.filter((i) => i.url_fr).length, excerpts: items.filter((i) => i.excerpt).length };
}

/** Full validation of a document (fresh or a reviewed plan). Times are measured from its retrieval time. Pure. */
function validateDocument(doc) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  if (!doc || typeof doc !== 'object') return { errors: ['not an object'], warnings };
  if (doc.kind !== KIND || doc.jurisdiction !== JURISDICTION || doc.officialSource !== OFFICIAL_SOURCE) err('kind, jurisdiction or officialSource is wrong');
  if (doc.schema_version !== SCHEMA_VERSION || doc.parser_version !== PARSER_VERSION) err('schema or parser version is wrong');
  // The legacy page queried news_alerts by `country`; this document must never match that query.
  for (const k of ['country', 'date', 'impact_score', 'cost', 'cost_local', 'affected_groups', 'timeline', 'summary', 'category']) if (Object.prototype.hasOwnProperty.call(doc, k)) err(`top-level field "${k}" is not allowed`);
  const retrieved = Date.parse(doc.data_source_retrieved_at || '');
  if (!Number.isFinite(retrieved)) { err('data_source_retrieved_at is not a time'); return { errors, warnings }; }
  const today = ottawaDate(new Date(retrieved));
  const items = Array.isArray(doc.items) ? doc.items : null;
  if (!items) { err('items is not an array'); return { errors, warnings }; }
  if (items.length > MAX_ITEMS) err(`${items.length} items (at most ${MAX_ITEMS})`);
  const ids = new Set();
  const urls = new Set();
  let prev = null;
  items.forEach((it, i) => {
    const where = `item ${i} (${it && it.url})`;
    if (!it || typeof it !== 'object') { err(`${where}: not an object`); return; }
    const keys = Object.keys(it).sort();
    if (keys.join(',') !== [...ITEM_FIELDS].sort().join(',')) err(`${where}: fields ${keys.join(',')} are not exactly ${ITEM_FIELDS.join(',')}`);
    if (!KINDS.includes(it.kind)) err(`${where}: kind ${it.kind}`);
    if (!SOURCE_IDS.includes(it.source) || !(KIND_SOURCES[it.kind] || []).includes(it.source)) err(`${where}: source ${it.source} cannot publish ${it.kind}`);
    const src = SOURCES[it.source];
    if (src && !(typeof it.url === 'string' && src.item_url.test(it.url))) err(`${where}: link is not an official ${it.source} page`);
    if (src && it.url_fr !== null && !(src.item_url_fr && typeof it.url_fr === 'string' && src.item_url_fr.test(it.url_fr))) err(`${where}: French link ${it.url_fr} is not an official ${it.source} page`);
    if (src && it.kind && it.kind.startsWith('gazette_') && !String(it.url).includes(`/rp-pr/p${it.kind.endsWith('1') ? 1 : 2}/`)) err(`${where}: Gazette link does not match ${it.kind}`);
    if (it.id !== itemId(it.source, it.url)) err(`${where}: id is not derived from its link`);
    if (ids.has(it.id)) err(`${where}: duplicate id`);
    if (urls.has(it.url)) err(`${where}: duplicate link`);
    ids.add(it.id);
    urls.add(it.url);
    for (const [f, max, nullable] of [['title', TITLE_MAX, false], ['excerpt', EXCERPT_MAX, true], ['publisher', 160, false]]) {
      const v = it[f];
      if (v === null && nullable) continue;
      if (typeof v !== 'string' || !v.trim() || v.length > max || MARKUP.test(v) || /&[a-z]+;|&#\d+;/i.test(v)) err(`${where}: ${f} is not plain text of 1 to ${max} characters`);
    }
    const when = isoWithOffset(it.published_at);
    if (!when || when.published_date !== it.published_date) err(`${where}: published_at/published_date are not a matching ISO time with offset`);
    else {
      const t = Date.parse(it.published_at);
      if (t > retrieved + FUTURE_SLACK_MS) err(`${where}: published after retrieval`);
      const windowDays = it.kind && it.kind.startsWith('gazette_') ? WINDOW_DAYS.gazette : WINDOW_DAYS.news;
      if (daysBetween(it.published_date, today) > windowDays) err(`${where}: older than the ${windowDays}-day window`);
      if (prev !== null && t > prev) err(`${where}: items are not newest first`);
      prev = t;
    }
  });
  const cov = coverage(items);
  for (const [k, min] of Object.entries(CHECKS.minimum)) if ((cov.counts[k] || 0) < min) err(`${k}: ${cov.counts[k] || 0} items (at least ${min} expected)`);
  for (const [k, max] of Object.entries(CHECKS.maximum)) if ((cov.counts[k] || 0) > max) err(`${k}: ${cov.counts[k]} items (at most ${max} plausible)`);
  for (const [k, days] of Object.entries(CHECKS.staleErrorDays)) if (cov.newest[k] && daysBetween(cov.newest[k], today) > days) err(`stale source: newest ${k} is from ${cov.newest[k]} (more than ${days} days old)`);
  for (const [k, days] of Object.entries(CHECKS.staleWarnDays)) if (cov.newest[k] && daysBetween(cov.newest[k], today) > days) warnings.push(`newest ${k} is from ${cov.newest[k]} (more than ${days} days old)`);
  if (JSON.stringify(cov) !== JSON.stringify(doc.coverage)) err('coverage does not match the items');
  const bytes = Buffer.byteLength(JSON.stringify(doc));
  if (bytes > MAX_BYTES) err(`document is ${bytes} bytes (at most ${MAX_BYTES})`);
  else if (bytes > WARN_BYTES) warnings.push(`document is ${bytes} bytes`);
  return { errors, warnings };
}

/** A refresh that would lose most items, or most of one source, is blocked (likely a feed fault, not real news). */
function regressions(stored, doc) {
  const blocked = [];
  if (!stored || !stored.coverage || !doc || !doc.coverage) return blocked;
  const a = stored.coverage.total || 0;
  const b = doc.coverage.total || 0;
  if (a >= 20 && b < a * 0.5) blocked.push(`items would fall from ${a} to ${b}`);
  for (const [k, n] of Object.entries(stored.coverage.counts || {})) {
    const m = (doc.coverage.counts || {})[k] || 0;
    if (n >= 10 && m < n * 0.3) blocked.push(`${k} would fall from ${n} to ${m}`);
  }
  return blocked;
}

const VOLATILE_FIELDS = ['data_source_retrieved_at', 'last_updated', 'data_refresh'];
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
const contentHash = (doc) => sha(JSON.stringify(canonical(Object.fromEntries(Object.entries(doc || {}).filter(([k]) => !VOLATILE_FIELDS.includes(k))))));
/** Approval hash of a reviewed snapshot: covers everything, including when it was retrieved. */
const planHash = (doc) => sha(`${DOC_ID}:${JSON.stringify(canonical(Object.fromEntries(Object.entries(doc || {}).filter(([k]) => k !== 'data_refresh'))))}`);
const decide = (stored, fresh) => (!stored ? 'create' : contentHash(stored) === contentHash(fresh) ? 'unchanged' : 'update');
const isManaged = (doc, managedBy) => !!doc && doc.kind === KIND && doc.jurisdiction === JURISDICTION && doc.officialSource === OFFICIAL_SOURCE
  && !!doc.data_refresh && doc.data_refresh.managed_by === managedBy;

// ---- download ------------------------------------------------------------------------------------------------------

const FETCH_POLICY = Object.freeze({ timeoutMs: 60000, attempts: 3, retryDelayMs: 4000, pauseMs: 500, maxRedirects: 3, maxBytes: 8 * 1024 * 1024 });

/**
 * One GET with a time limit, bounded retries on network errors, 429 and 5xx, and redirects followed by hand: every hop
 * must stay on https and on one of `hosts`. The body must look like XML or JSON as expected.
 */
async function fetchText(url, { hosts, expect, body, fetchImpl = globalThis.fetch, policy = {}, log = () => {} }) {
  const p = { ...FETCH_POLICY, ...policy };
  const allowed = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && hosts.includes(x.host.toLowerCase()); } catch (_) { return false; } };
  if (!allowed(url)) throw new Error(`refusing to fetch ${url}`);
  for (let attempt = 1; ; attempt += 1) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), p.timeoutMs);
    try {
      let current = url;
      let res;
      for (let hop = 0; ; hop += 1) {
        const headers = { 'user-agent': 'civic-voice-canada data refresh', accept: expect === 'json' ? 'application/vnd.api+json, application/json' : expect === 'pdf' ? 'application/pdf' : 'application/atom+xml, application/rss+xml, application/xml, text/xml' };
        // A JSON body (a read-only query such as the BC Legislature's session list) is sent as a POST; otherwise GET.
        const init = body === undefined ? { headers } : { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) };
        res = await fetchImpl(current, { ...init, signal: ac.signal, redirect: 'manual' });
        if (res.status < 300 || res.status >= 400) break;
        const loc = res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : null;
        const nextUrl = loc ? new URL(loc, current).toString() : null;
        if (!nextUrl || !allowed(nextUrl)) { const e = new Error(`redirected to ${nextUrl || 'nowhere'}`); e.retryable = false; throw e; }
        if (hop + 1 > p.maxRedirects) { const e = new Error('too many redirects'); e.retryable = false; throw e; }
        current = nextUrl;
      }
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.retryable = res.status === 429 || res.status >= 500; throw e; }
      if (res.url && !allowed(String(res.url))) { const e = new Error(`answered from ${res.url}`); e.retryable = false; throw e; }
      if (expect === 'pdf') {
        // A PDF (Saskatchewan's Progress of Bills) is returned as bytes.
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > p.maxBytes) { const e = new Error(`response larger than ${p.maxBytes} bytes`); e.retryable = false; throw e; }
        if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') { const e = new Error('response is not a PDF'); e.retryable = false; throw e; }
        return buf;
      }
      const text = await res.text();
      if (Buffer.byteLength(text) > p.maxBytes) { const e = new Error(`response larger than ${p.maxBytes} bytes`); e.retryable = false; throw e; }
      const head = text.trimStart().slice(0, 1);
      if ((expect === 'json' && head !== '{' && head !== '[') || (expect === 'xml' && head !== '<')) { const e = new Error(`response is not ${expect}`); e.retryable = false; throw e; }
      return text;
    } catch (err) {
      const retryable = err.retryable === true || (err.retryable !== false && (err.name === 'TypeError' || err.name === 'AbortError'));
      if (!retryable || attempt >= p.attempts) throw new Error(`${url}: ${err.message} (attempt ${attempt} of ${p.attempts}${retryable ? '' : ', not retried'})`);
      log(`${url}: ${err.message}; retrying`);
      await new Promise((r) => setTimeout(r, p.retryDelayMs * 2 ** (attempt - 1)));
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Follows pm.gc.ca JSON:API "next" links (same host and path only) until items older than `sinceDate` are reached. */
async function fetchPmo(lang, { sinceDate, opts, pause, maxPages = 4 }) {
  const out = [];
  let url = URLS.pmoList(lang);
  let pages = 0;
  while (url && pages < maxPages) {
    if (!url.startsWith(`https://www.pm.gc.ca/${lang}/jsonapi/node/article?`)) throw new Error(`pm.gc.ca ${lang}: unexpected next link ${url}`);
    if (pages) await pause();
    let json;
    try { json = JSON.parse(await fetchText(url, { ...opts, hosts: SOURCES.pmo.fetch_hosts, expect: 'json' })); } catch (err) { throw new Error(`pm.gc.ca ${lang}: ${err.message}`); }
    pages += 1;
    const { items, next } = parsePmoJson(json, { lang });
    out.push(...items);
    const created = json.data.map((n) => String((n.attributes && n.attributes.created) || '').slice(0, 10)).filter(Boolean).sort();
    if (!created.length || created[0] < sinceDate) break;
    url = next;
  }
  return { items: out, pages };
}

/** Downloads and parses every source; any failure throws (nothing is written). About 12 requests (16 in early January). */
async function fetchSources({ now = new Date(), fetchImpl = globalThis.fetch, log = () => {}, policy = {} } = {}) {
  const opts = { fetchImpl, log, policy };
  const pause = () => new Promise((r) => setTimeout(r, policy.pauseMs !== undefined ? policy.pauseMs : FETCH_POLICY.pauseMs));
  const today = ottawaDate(now);
  const sinceNews = addDays(today, -WINDOW_DAYS.news);
  const items = [];
  let requests = 0;

  for (const type of Object.keys(CANADA_TYPES)) {
    const xml = await fetchText(URLS.canadaFeed('en', type, sinceNews), { ...opts, hosts: SOURCES.canada_ca.fetch_hosts, expect: 'xml' });
    requests += 1;
    items.push(...parseCanadaAtom(xml, { type }));
    await pause();
  }

  const en = await fetchPmo('en', { sinceDate: addDays(sinceNews, -2), opts, pause });
  await pause();
  const fr = await fetchPmo('fr', { sinceDate: addDays(sinceNews, -2), opts, pause });
  requests += en.pages + fr.pages;
  const frById = new Map(fr.items.map((x) => [x.node_id, x.url_fr]));
  let pathDateMismatches = 0;
  for (const it of en.items) {
    const urlFr = frById.get(it.node_id);
    if (it.path_date && it.path_date !== it.published_date) pathDateMismatches += 1;
    const { node_id: _n, path_date: _p, ...rest } = it;
    items.push({ ...rest, url_fr: urlFr && SOURCES.pmo.item_url_fr.test(urlFr) ? urlFr : null });
  }

  const gazetteNotes = [];
  for (const part of [1, 2]) {
    await pause();
    const xmlEn = await fetchText(URLS.gazette(part, 'en'), { ...opts, hosts: SOURCES.canada_gazette.fetch_hosts, expect: 'xml' });
    requests += 1;
    const issues = parseGazetteRss(xmlEn, { part, lang: 'en', sinceDate: addDays(today, -WINDOW_DAYS.gazette - 2) });
    const lists = {};
    for (const year of [...new Set(issues.map((it) => it.url.split('/')[5]))].sort()) {
      const en = new Set();
      const frSet = new Set();
      for (const [lang, set] of [['en', en], ['fr', frSet]]) {
        await pause();
        const html = await fetchText(URLS.gazetteYear(part, year, lang), { ...opts, hosts: SOURCES.canada_gazette.fetch_hosts, expect: 'xml' });
        requests += 1;
        for (const u of parseGazetteYearIndex(html, { part, year, lang })) set.add(u);
      }
      lists[year] = { en, fr: frSet };
    }
    for (const it of issues) {
      const { url, url_fr: urlFr, note } = resolveGazetteLinks(it.url, { part, enLinks: lists[it.url.split('/')[5]].en, frLinks: lists[it.url.split('/')[5]].fr });
      if (note) gazetteNotes.push(note);
      items.push({ ...it, url, url_fr: urlFr });
    }
  }
  log(`${items.length} items read (${requests} requests)`);
  return { items, stats: { requests, pmo_pages: { en: en.pages, fr: fr.pages }, pmo_path_date_mismatches: pathDateMismatches, gazette_link_corrections: gazetteNotes } };
}

module.exports = {
  COLLECTION, DOC_ID, KIND, JURISDICTION, OFFICIAL_SOURCE, SCHEMA_VERSION, PARSER_VERSION, WINDOW_DAYS, MAX_BYTES, MAX_ITEMS, EXCERPT_MAX,
  KINDS, KIND_LABELS, SOURCE_IDS, SOURCES, ITEM_FIELDS, URLS, CHECKS, LICENCE, FETCH_POLICY,
  decode, plain, cutAtWord, isoWithOffset, rfc822ToIso, longDateToIso, ottawaDate, canonicalUrl, itemId, firstParagraph,
  parseCanadaAtom, parsePmoJson, parseGazetteRss, parseGazetteYearIndex, resolveGazetteLinks, buildDocument, coverage, validateDocument, regressions,
  contentHash, planHash, decide, isManaged, fetchText, fetchPmo, fetchSources,
};
