/**
 * Canadian News & Announcements: official Government of Canada news releases and statements (Canada.ca and the Office
 * of the Prime Minister), Canada Gazette Part I and II issues, and Royal Assent milestones from the LEGISinfo bills the
 * app already loads. Written by engine/canada-official-news-update.cjs into ONE managed document,
 * news_alerts/ca-official-news; read once per browser per 30 minutes.
 *
 * The page never reads the legacy news_alerts records (AI-enriched, with generated costs and impact scores) and never
 * shows anything that is not in the official sources. Every item is re-checked here; anything that fails is not shown.
 */

export const CA_NEWS_COLLECTION = 'news_alerts';
export const CA_NEWS_DOC_ID = 'ca-official-news';
export const CA_NEWS_MANAGED_BY = 'civic-voice-app engine/canada-official-news-update.cjs';
export const CA_NEWS_CACHE_KEY = 'ca_official_news:CA:v1';
export const CA_NEWS_CACHE_TTL_MS = 30 * 60 * 1000;
/** Older than this, the page says the list may be behind the source. */
export const CA_NEWS_STALE_MS = 3 * 24 * 60 * 60 * 1000;

const ITEM_FIELDS = ['excerpt', 'id', 'kind', 'published_at', 'published_date', 'publisher', 'source', 'title', 'url', 'url_fr'];
const URL_RULES = {
  canada_ca: { en: /^https:\/\/www\.canada\.ca\/en\/[a-z0-9][a-z0-9\-/.%_]*\.html$/, fr: null, kinds: ['news_release', 'statement'] },
  pmo: { en: /^https:\/\/www\.pm\.gc\.ca\/en\/news\/(news-releases|statements)\/\d{4}\/\d{2}\/\d{2}\/[a-z0-9][a-z0-9-]*$/, fr: /^https:\/\/www\.pm\.gc\.ca\/fr\/nouvelles\/[a-z0-9-]+\/\d{4}\/\d{2}\/\d{2}\/[a-z0-9][a-z0-9-]*$/, kinds: ['news_release', 'statement'] },
  // An issue's HTML page, its PDF, or the year's official list of issues.
  canada_gazette: { en: /^https:\/\/gazette\.gc\.ca\/rp-pr\/p[12]\/\d{4}\/(?:\d{4}-\d{2}-\d{2}-?(?:x\d+)?\/(?:html\/[a-z0-9-]+-eng\.html|pdf\/g[12]-[0-9x]+\.pdf)|index-eng\.html)$/, fr: /^https:\/\/gazette\.gc\.ca\/rp-pr\/p[12]\/\d{4}\/(?:\d{4}-\d{2}-\d{2}-?(?:x\d+)?\/(?:html\/[a-z0-9-]+-fra\.html|pdf\/g[12]-[0-9x]+\.pdf)|index-fra\.html)$/, kinds: ['gazette_part1', 'gazette_part2'] },
};
const ISO_OFFSET = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}([+-]\d{2}:\d{2}|Z)$/;
const MARKUP = /<\/?[a-z!?]/i;
const plainText = (v, max, nullable = false) => (v === null && nullable) || (typeof v === 'string' && !!v.trim() && v.length <= max && !MARKUP.test(v));

/** One item is shown only if every field is exactly as the importer writes it and its links are official. */
export function isValidNewsItem(it) {
  if (!it || typeof it !== 'object') return false;
  if (Object.keys(it).sort().join(',') !== ITEM_FIELDS.join(',')) return false;
  const rule = URL_RULES[it.source];
  if (!rule || !rule.kinds.includes(it.kind)) return false;
  if (typeof it.url !== 'string' || !rule.en.test(it.url)) return false;
  if (it.kind === 'gazette_part1' && !it.url.includes('/rp-pr/p1/')) return false;
  if (it.kind === 'gazette_part2' && !it.url.includes('/rp-pr/p2/')) return false;
  if (it.url_fr !== null && !(rule.fr && typeof it.url_fr === 'string' && rule.fr.test(it.url_fr))) return false;
  const m = ISO_OFFSET.exec(it.published_at || '');
  if (!m || m[1] !== it.published_date || !Number.isFinite(Date.parse(it.published_at))) return false;
  return typeof it.id === 'string' && plainText(it.title, 400) && plainText(it.publisher, 160) && plainText(it.excerpt, 300, true);
}

/** The managed document, written by the importer (the legacy records never match: they have no `kind`/`items`). */
export function isManagedCaNewsDoc(doc) {
  return !!doc && doc.id === CA_NEWS_DOC_ID && doc.kind === 'ca_official_news' && doc.jurisdiction === 'CA'
    && doc.officialSource === 'gc-official-news' && !!doc.data_refresh && doc.data_refresh.managed_by === CA_NEWS_MANAGED_BY
    && Array.isArray(doc.items) && Number.isFinite(Date.parse(doc.data_source_retrieved_at || ''));
}

/** The items to show: only valid ones, newest first. */
export function officialNewsItems(doc) {
  if (!isManagedCaNewsDoc(doc)) return [];
  return doc.items.filter(isValidNewsItem).sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
}

/**
 * Royal Assent milestones from the official LEGISinfo bills already loaded by the app: number, title, date and links.
 * Royal Assent is shown as Royal Assent only; whether an Act is in force is never inferred from it.
 */
export function royalAssentItems(bills) {
  if (!Array.isArray(bills)) return [];
  return bills
    .filter((b) => b && /^\d{4}-\d{2}-\d{2}$/.test(String(b.royalAssentDate || '').slice(0, 10)) && b.billNumber && b.title)
    .map((b) => {
      const pub = Array.isArray(b.publications) ? b.publications.find((p) => p && /^royal assent$/i.test(p.type || '') && typeof p.url === 'string' && p.url.startsWith('https://www.parl.ca/')) : null;
      const url = typeof b.url === 'string' && b.url.startsWith('https://www.parl.ca/') ? b.url : null;
      return { id: `ra-${b.id || b.billNumber}`, kind: 'royal_assent', billNumber: b.billNumber, title: b.title, date: String(b.royalAssentDate).slice(0, 10), url, actUrl: pub ? pub.url : null, bill: b };
    })
    .sort((a, b) => (a.date === b.date ? String(a.billNumber).localeCompare(String(b.billNumber)) : a.date < b.date ? 1 : -1));
}

export const NEWS_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'news_release', label: 'News releases' },
  { id: 'statement', label: 'Statements' },
  { id: 'gazette', label: 'Canada Gazette' },
  { id: 'royal_assent', label: 'Royal Assent' },
];

export const KIND_INFO = {
  news_release: { label: 'News release', className: 'bg-blue-50 text-blue-800 border-blue-200' },
  statement: { label: 'Statement', className: 'bg-slate-100 text-slate-800 border-slate-300' },
  gazette_part1: { label: 'Canada Gazette, Part I', className: 'bg-amber-50 text-amber-900 border-amber-200', note: 'Notices and proposed regulations. A proposed regulation is not yet law.' },
  gazette_part2: { label: 'Canada Gazette, Part II', className: 'bg-emerald-50 text-emerald-900 border-emerald-200', note: 'Official regulations and other statutory instruments, as registered. Each regulation states when it comes into force.' },
  royal_assent: { label: 'Royal Assent', className: 'bg-purple-50 text-purple-900 border-purple-200', note: 'Royal Assent makes a bill an Act. It may come into force later, in whole or in part, on a date set in the Act or by order.' },
};

export const matchesFilter = (filter, kind) => filter === 'all' || filter === kind || (filter === 'gazette' && (kind === 'gazette_part1' || kind === 'gazette_part2'));

/** "canada.ca", "pm.gc.ca", "gazette.gc.ca" or "parl.ca", from an official link. */
export function siteName(url) {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch (_) {
    return '';
  }
}

const LONG_DATE = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
/** "2026-12-12" → "December 12, 2026" (the publisher's own calendar date, not shifted to the reader's time zone). */
export function formatDay(isoDate) {
  const t = Date.parse(`${isoDate}T12:00:00Z`);
  return Number.isFinite(t) ? LONG_DATE.format(new Date(t)) : '';
}

/** "December 13, 2026, 2:36 p.m. ET" for the last check (Ottawa time). */
export function formatCheckedAt(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  try {
    return `${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(t))} ET`;
  } catch (_) {
    return new Date(t).toISOString();
  }
}

/** Counts per filter, for the filter buttons. */
export function filterCounts(items, royal) {
  const counts = { all: items.length + royal.length, royal_assent: royal.length };
  for (const f of NEWS_FILTERS) if (!(f.id in counts)) counts[f.id] = items.filter((i) => matchesFilter(f.id, i.kind)).length;
  return counts;
}

export const OFFICIAL_NEWS_SOURCES = [
  { name: 'Canada.ca News Centre', url: 'https://www.canada.ca/en/news.html' },
  { name: 'Prime Minister of Canada — News', url: 'https://www.pm.gc.ca/en/news' },
  { name: 'Canada Gazette', url: 'https://gazette.gc.ca/accueil-home-eng.html' },
  { name: 'LEGISinfo (bills)', url: 'https://www.parl.ca/legisinfo/en/bills' },
];
