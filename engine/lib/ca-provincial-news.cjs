/**
 * Canadian provincial / territorial government news: one managed document per jurisdiction,
 * news_alerts/ca-provincial-news-{xx}. Pure building, merging and validation; downloads go through the federal news
 * downloader (canada-official-news.cjs fetchText: https only, official hosts only on every redirect hop, bounded retries,
 * size limit). Sources are adapters in ca-provincial-news-sources.cjs.
 *
 * What is stored per item: the official title, publisher, department (when the source names one), publication time,
 * the original link (and the official French link when the publisher provides one), and the source's own excerpt,
 * copied word for word (cut at a word boundary to 300 characters). Text stays in the language it was published in.
 * Nothing is generated, summarized, translated, scored or estimated.
 *
 * Merging: feeds list only their latest items (BC 10, Saskatchewan 20), so a refresh keeps stored items that are still
 * inside the window and adds or updates the downloaded ones (same id → the downloaded version wins). Items leave only
 * when they are older than the window. Ids come from the item's canonical link, so the same release never appears twice.
 */
'use strict';

const crypto = require('crypto');
const N = require('./canada-official-news.cjs');
const { SOURCES, EXCERPT_MAX } = require('./ca-provincial-news-sources.cjs');

const COLLECTION = 'news_alerts';
const KIND = 'ca_provincial_news';
const OFFICIAL_SOURCE = 'ca-provincial-gov-news';
const SCHEMA_VERSION = 1;
const PARSER_VERSION = 1;
const WINDOW_DAYS = 60;
const MAX_ITEMS = 400;
const MAX_BYTES = 700000;
const TITLE_MAX = 400;
const FUTURE_SLACK_MS = 60 * 60 * 1000;
const ITEM_FIELDS = Object.freeze(['id', 'type', 'title', 'excerpt', 'publisher', 'department', 'published_at', 'published_date', 'url', 'url_fr']);
const TYPE_LABELS = Object.freeze({ news_release: 'News release', statement: 'Statement', backgrounder: 'Backgrounder', factsheet: 'Factsheet' });

const LICENCE_STORED = 'Official titles, publishers, departments, publication times, original links and the source’s own excerpts, copied word for word in the language of publication.';
const LICENCE_NOT_STORED = 'No translations, generated summaries, impact scores, categories of our own or votes.';

const itemId = (jId, url) => `${jId.toLowerCase()}-${crypto.createHash('sha256').update(url).digest('hex').slice(0, 16)}`;
const addDays = (isoDate, n) => new Date(Date.parse(`${isoDate}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const cmp = (a, b) => (Date.parse(b.published_at) - Date.parse(a.published_at)) || String(a.url).localeCompare(String(b.url));

function sourceFor(jId) {
  const s = SOURCES[jId];
  if (!s) throw new Error(`no news source adapter for ${jId}`);
  return s;
}

/**
 * Raw adapter items → normalized items. Items with no https link on the source's own pages, no title or no valid time
 * are rejected (a structural problem: the run fails rather than storing partial data).
 * @returns {{ items: object[], rejected: string[], future: number }}
 */
function normalize(jId, raw, { retrievedAt }) {
  const src = sourceFor(jId);
  const retrieved = Date.parse(retrievedAt);
  const items = [];
  const rejected = [];
  let future = 0;
  let withheld = 0;
  for (const r of raw) {
    const url = N.canonicalUrl(r.url);
    const when = N.isoWithOffset(r.published_at);
    const title = typeof r.title === 'string' ? r.title.trim() : '';
    if (!url || !src.item_url.test(url)) { rejected.push(`link ${r.url}`); continue; }
    if (!title) { rejected.push(`no title (${url})`); continue; }
    if (!when) { rejected.push(`no valid time (${url})`); continue; }
    if (Date.parse(when.published_at) > retrieved + FUTURE_SLACK_MS) { future += 1; continue; }
    if (src.withhold_title && src.withhold_title.test(title)) { withheld += 1; continue; }
    const urlFr = r.url_fr && src.item_url_fr && src.item_url_fr.test(N.canonicalUrl(r.url_fr) || '') ? N.canonicalUrl(r.url_fr) : null;
    const excerpt = src.excerpts && r.excerpt && r.excerpt.toLowerCase().replace(/[\s.]+$/, '') !== title.toLowerCase().replace(/[\s.]+$/, '') ? N.cutAtWord(r.excerpt, EXCERPT_MAX) : null;
    items.push({
      id: itemId(jId, url),
      type: r.type,
      title: N.cutAtWord(title, TITLE_MAX),
      excerpt,
      publisher: r.publisher || src.publisher,
      department: r.department || null,
      published_at: when.published_at,
      published_date: when.published_date,
      url,
      url_fr: urlFr,
    });
  }
  return { items, rejected, future, withheld };
}

/**
 * The document after a refresh: downloaded items, plus stored items still inside the window that the feed no longer
 * lists. Same id → downloaded wins; same title + date + publisher under a second link → the first (newest) is kept.
 */
function buildDocument(jId, { fresh, stored = null, retrievedAt }) {
  const src = sourceFor(jId);
  const today = N.ottawaDate(new Date(retrievedAt));
  const since = addDays(today, -WINDOW_DAYS);
  const byId = new Map();
  for (const it of fresh) if (!byId.has(it.id)) byId.set(it.id, it);
  const fromStored = new Set();
  const storedItems = stored && Array.isArray(stored.items) ? stored.items : [];
  for (const it of storedItems) {
    if (!byId.has(it.id) && validItem(jId, it).length === 0) { byId.set(it.id, it); fromStored.add(it.id); }
  }
  const seenTitle = new Set();
  const items = [];
  let duplicates = 0;
  let aged = 0;
  for (const it of [...byId.values()].sort(cmp)) {
    if (it.published_date < since) { aged += 1; continue; }
    const key = `${it.publisher}|${it.title.toLowerCase()}|${it.published_date}`;
    if (seenTitle.has(key)) { duplicates += 1; continue; }
    seenTitle.add(key);
    items.push(it);
  }
  const doc = {
    kind: KIND,
    jurisdiction: jId,
    officialSource: OFFICIAL_SOURCE,
    schema_version: SCHEMA_VERSION,
    parser_version: PARSER_VERSION,
    title: `${src.publisher} news`,
    language: src.language,
    window_days: WINDOW_DAYS,
    items: items.slice(0, MAX_ITEMS),
    coverage: coverage(items.slice(0, MAX_ITEMS)),
    source: { name: src.name, publisher: src.publisher, home_url: src.home_url, feed_url: src.feed_url, terms_url: src.terms_url, attribution: src.attribution(String(retrievedAt).slice(0, 4)) },
    type_labels: { ...TYPE_LABELS },
    licence: { stored: LICENCE_STORED, not_stored: LICENCE_NOT_STORED, terms_url: src.terms_url, terms: src.terms_note, note: 'Not an official version. Reassess before any commercial use.' },
    data_source_retrieved_at: new Date(retrievedAt).toISOString(),
  };
  const kept = doc.items.filter((i) => fromStored.has(i.id)).length;
  return { doc, merged: { kept_from_stored: kept, duplicates, aged_out: aged, over_limit: Math.max(0, items.length - MAX_ITEMS) } };
}

function coverage(items) {
  const types = {};
  for (const it of items) types[it.type] = (types[it.type] || 0) + 1;
  return {
    total: items.length,
    types,
    newest: items.length ? items[0].published_date : null,
    oldest: items.length ? items[items.length - 1].published_date : null,
    excerpts: items.filter((i) => i.excerpt).length,
    french_links: items.filter((i) => i.url_fr).length,
  };
}

const MARKUP = /<\/?[a-z!?]/i;
const plainOk = (v, max, nullable) => (v === null && nullable) || (typeof v === 'string' && !!v.trim() && v.length <= max && !MARKUP.test(v) && !/&[a-z]+;|&#\d+;/i.test(v));

/** Problems with one stored or fresh item ([] when valid). */
function validItem(jId, it) {
  const src = SOURCES[jId];
  const p = [];
  if (!it || typeof it !== 'object') return ['not an object'];
  if (Object.keys(it).sort().join(',') !== [...ITEM_FIELDS].sort().join(',')) p.push('fields');
  if (!Object.prototype.hasOwnProperty.call(TYPE_LABELS, it.type)) p.push(`type ${it.type}`);
  if (!src || typeof it.url !== 'string' || !src.item_url.test(it.url)) p.push('link is not an official page of this source');
  if (it.url_fr !== null && !(src && src.item_url_fr && typeof it.url_fr === 'string' && src.item_url_fr.test(it.url_fr))) p.push('French link');
  if (typeof it.url === 'string' && it.id !== itemId(jId, it.url)) p.push('id is not derived from the link');
  if (!plainOk(it.title, TITLE_MAX, false)) p.push('title');
  if (!plainOk(it.excerpt, EXCERPT_MAX, true) || (src && !src.excerpts && it.excerpt !== null)) p.push('excerpt');
  if (src && src.withhold_title && typeof it.title === 'string' && src.withhold_title.test(it.title)) p.push('title concerns an identifiable individual (withheld)');
  if (!plainOk(it.publisher, 160, false)) p.push('publisher');
  if (!plainOk(it.department, 200, true)) p.push('department');
  const w = N.isoWithOffset(it.published_at);
  if (!w || w.published_date !== it.published_date) p.push('published_at/published_date');
  return p;
}

/** Full validation of a document before it is written or approved. */
function validateDocument(jId, doc) {
  const errors = [];
  const warnings = [];
  const src = SOURCES[jId];
  if (!src) return { errors: [`no adapter for ${jId}`], warnings };
  if (!doc || !doc.source || doc.source.attribution !== src.attribution(String(doc.data_source_retrieved_at || '').slice(0, 4))) errors.push('source attribution');
  if (!doc || doc.kind !== KIND || doc.jurisdiction !== jId || doc.officialSource !== OFFICIAL_SOURCE) errors.push('kind, jurisdiction or officialSource is wrong');
  if (!doc || doc.schema_version !== SCHEMA_VERSION || doc.parser_version !== PARSER_VERSION) errors.push('schema or parser version');
  for (const k of ['country', 'date', 'impact_score', 'summary', 'category', 'votes']) if (doc && Object.prototype.hasOwnProperty.call(doc, k)) errors.push(`field "${k}" is not allowed`);
  const retrieved = Date.parse((doc && doc.data_source_retrieved_at) || '');
  if (!Number.isFinite(retrieved)) { errors.push('data_source_retrieved_at'); return { errors, warnings }; }
  const items = Array.isArray(doc.items) ? doc.items : null;
  if (!items) { errors.push('items is not an array'); return { errors, warnings }; }
  if (items.length > MAX_ITEMS) errors.push(`${items.length} items (at most ${MAX_ITEMS})`);
  const today = N.ottawaDate(new Date(retrieved));
  const ids = new Set();
  const urls = new Set();
  let prev = null;
  items.forEach((it, i) => {
    const probs = validItem(jId, it);
    if (probs.length) errors.push(`item ${i} (${it && it.url}): ${probs.join(', ')}`);
    if (!it) return;
    if (ids.has(it.id) || urls.has(it.url)) errors.push(`item ${i}: duplicate`);
    ids.add(it.id);
    urls.add(it.url);
    const t = Date.parse(it.published_at);
    if (t > retrieved + FUTURE_SLACK_MS) errors.push(`item ${i}: published after retrieval`);
    if (it.published_date && daysBetween(it.published_date, today) > WINDOW_DAYS) errors.push(`item ${i}: older than the ${WINDOW_DAYS}-day window`);
    if (prev !== null && t > prev) errors.push(`item ${i}: not newest first`);
    prev = t;
  });
  if (JSON.stringify(coverage(items)) !== JSON.stringify(doc.coverage)) errors.push('coverage does not match the items');
  const newest = doc.coverage && doc.coverage.newest;
  if (!newest) errors.push('no items');
  else if (daysBetween(newest, today) > src.checks.staleErrorDays) errors.push(`stale source: newest item ${newest} is more than ${src.checks.staleErrorDays} days old`);
  else if (daysBetween(newest, today) > src.checks.staleWarnDays) warnings.push(`newest item is from ${newest}`);
  const bytes = Buffer.byteLength(JSON.stringify(doc));
  if (bytes > MAX_BYTES) errors.push(`document is ${bytes} bytes (at most ${MAX_BYTES})`);
  return { errors, warnings };
}

const VOLATILE = ['data_source_retrieved_at', 'data_refresh'];
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
/** Hash of what readers see: everything except retrieval time and refresh bookkeeping. Equal → no write. */
const contentHash = (doc) => sha(JSON.stringify(canonical(Object.fromEntries(Object.entries(doc || {}).filter(([k]) => !VOLATILE.includes(k))))));
/** Approval hash of a reviewed snapshot (covers its retrieval time too). */
const planHash = (jId, doc) => sha(`${sourceFor(jId).docId}:${JSON.stringify(canonical(Object.fromEntries(Object.entries(doc || {}).filter(([k]) => k !== 'data_refresh'))))}`);
const isManaged = (jId, doc, managedBy) => !!doc && doc.kind === KIND && doc.jurisdiction === jId && doc.officialSource === OFFICIAL_SOURCE
  && !!doc.data_refresh && doc.data_refresh.managed_by === managedBy;

/** Downloads one jurisdiction's source(s) and parses them; any failure throws. */
async function fetchSource(jId, { now = new Date(), fetchImpl = globalThis.fetch, log = () => {}, policy = {} } = {}) {
  const src = sourceFor(jId);
  const bodies = [];
  for (const url of src.requests(now)) {
    bodies.push(await N.fetchText(url, { hosts: src.fetch_hosts, expect: src.expect, fetchImpl, log, policy }));
  }
  const raw = src.parse(bodies);
  if (raw.length < src.checks.minimum) throw new Error(`${raw.length} items in the download (at least ${src.checks.minimum} expected)`);
  return { raw, requests: bodies.length };
}

module.exports = {
  COLLECTION, KIND, OFFICIAL_SOURCE, SCHEMA_VERSION, PARSER_VERSION, WINDOW_DAYS, MAX_ITEMS, MAX_BYTES, ITEM_FIELDS, TYPE_LABELS,
  SOURCES, APPROVED: Object.freeze(Object.keys(SOURCES).filter((j) => SOURCES[j].writes_approved)), sourceFor, itemId, normalize, buildDocument, coverage, validItem, validateDocument, contentHash, planHash, isManaged, fetchSource,
};
