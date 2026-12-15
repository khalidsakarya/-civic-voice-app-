/**
 * Provincial government news: one managed document per province in news_alerts, written by
 * engine/ca-provincial-news-update.cjs (Ontario and Saskatchewan so far). The page reads the selected province's
 * document only when its News tab opens, re-checks every item, and shows nothing that is not in it.
 *
 * Official text only, in the language it was published in: titles, dates, departments, links, and (Ontario only) the
 * source's own excerpts and official French links. Saskatchewan items never carry excerpts.
 */

export const CA_PROVINCIAL_NEWS_COLLECTION = 'news_alerts';
export const CA_PROVINCIAL_NEWS_MANAGED_BY = 'civic-voice-app engine/ca-provincial-news-update.cjs';
/** Older than this, the page says the list may be behind the source. */
export const CA_PROVINCIAL_NEWS_STALE_MS = 3 * 24 * 60 * 60 * 1000;

/** Imported provinces: document id, which links an item may carry, and whether excerpts may be shown. */
export const CA_PROVINCIAL_NEWS_SOURCES = Object.freeze({
  'CA-ON': {
    docId: 'ca-provincial-news-on',
    excerpts: true,
    url: /^https:\/\/news\.ontario\.ca\/en\/(release|statement|backgrounder)\/\d+\/[a-z0-9][a-z0-9-]*$/,
    urlFr: /^https:\/\/news\.ontario\.ca\/fr\/(release|statement|backgrounder)\/\d+\/[a-z0-9][a-z0-9-]*$/,
  },
  'CA-SK': {
    docId: 'ca-provincial-news-sk',
    excerpts: false,
    url: /^https:\/\/www\.saskatchewan\.ca\/government\/news-and-media\/\d{4}\/[a-z]+\/\d{1,2}\/[a-z0-9][a-z0-9-]*$/,
    urlFr: null,
  },
});

export const provincialNewsDocId = (jId) => (CA_PROVINCIAL_NEWS_SOURCES[jId] ? CA_PROVINCIAL_NEWS_SOURCES[jId].docId : null);

const TYPE_LABELS = { news_release: 'News release', statement: 'Statement', backgrounder: 'Backgrounder', factsheet: 'Factsheet' };
const ITEM_FIELDS = ['department', 'excerpt', 'id', 'published_at', 'published_date', 'publisher', 'title', 'type', 'url', 'url_fr'];
const ISO_OFFSET = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}([+-]\d{2}:\d{2}|Z)$/;
const MARKUP = /<\/?[a-z!?]/i;
const plainText = (v, max, nullable = false) => (v === null && nullable) || (typeof v === 'string' && !!v.trim() && v.length <= max && !MARKUP.test(v));

export const newsTypeLabel = (type) => TYPE_LABELS[type] || null;

/** One item is shown only if every field is exactly as the importer writes it and its links are official. */
export function isValidProvincialNewsItem(jId, it) {
  const src = CA_PROVINCIAL_NEWS_SOURCES[jId];
  if (!src || !it || typeof it !== 'object') return false;
  if (Object.keys(it).sort().join(',') !== ITEM_FIELDS.join(',')) return false;
  if (!TYPE_LABELS[it.type]) return false;
  if (typeof it.url !== 'string' || !src.url.test(it.url)) return false;
  if (it.url_fr !== null && !(src.urlFr && typeof it.url_fr === 'string' && src.urlFr.test(it.url_fr))) return false;
  if (!src.excerpts && it.excerpt !== null) return false;
  const m = ISO_OFFSET.exec(it.published_at || '');
  if (!m || m[1] !== it.published_date || !Number.isFinite(Date.parse(it.published_at))) return false;
  return typeof it.id === 'string' && plainText(it.title, 400) && plainText(it.publisher, 160)
    && plainText(it.department, 200, true) && plainText(it.excerpt, 300, true);
}

/** The managed document for this province, as written by the importer. */
export function isManagedProvincialNewsDoc(jId, doc) {
  return !!doc && !!CA_PROVINCIAL_NEWS_SOURCES[jId] && doc.id === CA_PROVINCIAL_NEWS_SOURCES[jId].docId
    && doc.kind === 'ca_provincial_news' && doc.jurisdiction === jId && doc.officialSource === 'ca-provincial-gov-news'
    && !!doc.data_refresh && doc.data_refresh.managed_by === CA_PROVINCIAL_NEWS_MANAGED_BY
    && Array.isArray(doc.items) && !!doc.source && Number.isFinite(Date.parse(doc.data_source_retrieved_at || ''));
}

/** The items to show: only valid ones, newest first. */
export function provincialNewsItems(jId, doc) {
  if (!isManagedProvincialNewsDoc(jId, doc)) return [];
  return doc.items.filter((it) => isValidProvincialNewsItem(jId, it))
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || String(a.url).localeCompare(String(b.url)));
}

const httpsOn = (u, host) => typeof u === 'string' && new RegExp(`^https://${host.replace(/\./g, '\\.')}/`).test(u);
const HOSTS = { 'CA-ON': ['news.ontario.ca', 'www.ontario.ca'], 'CA-SK': ['www.saskatchewan.ca'] };

/** Source name, credit line, links to the newsroom and its terms, and when the list was last checked. */
export function provincialNewsSource(jId, doc, now = new Date()) {
  if (!isManagedProvincialNewsDoc(jId, doc)) return null;
  const s = doc.source;
  const official = (u) => (HOSTS[jId].some((h) => httpsOn(u, h)) ? u : null);
  const checked = Date.parse(doc.data_refresh.checked_at || doc.data_refresh.refreshed_at || doc.data_source_retrieved_at);
  return {
    name: plainText(s.name, 120) ? s.name : null,
    attribution: plainText(s.attribution, 120) ? s.attribution : null,
    homeUrl: official(s.home_url),
    termsUrl: official(s.terms_url),
    checkedAt: Number.isFinite(checked) ? new Date(checked).toISOString() : null,
    stale: !Number.isFinite(checked) || now.getTime() - checked > CA_PROVINCIAL_NEWS_STALE_MS,
  };
}
