/**
 * AI summaries for Canadian official news: a separate managed document (news_alerts/ca-official-news-summaries) that
 * never changes the official document. A summary is shown only when its entry is valid AND its source_url equals the
 * official item's url; otherwise the card shows the official title and excerpt alone (the fallback). Canada Gazette
 * issue contents lists are extracted from the official table of contents (not AI) and are labelled as such.
 *
 * Off unless REACT_APP_CA_NEWS_SUMMARIES is exactly 'true' at build time; off, nothing is read.
 */
export const CA_NEWS_SUMMARIES_DOC_ID = 'ca-official-news-summaries';
export const CA_NEWS_SUMMARIES_MANAGED_BY = 'civic-voice-app engine/ca-news-summaries-import.cjs';
export const CA_NEWS_SUMMARIES_CACHE_KEY = 'ca_official_news_summaries:CA:v1';
export const CA_NEWS_SUMMARIES_CACHE_TTL_MS = 30 * 60 * 1000;
export const MAX_SUMMARY_WORDS = 100;

export function caNewsSummariesEnabled(env = process.env) {
  return env.REACT_APP_CA_NEWS_SUMMARIES === 'true';
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const plain = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max && !/[<>]/.test(s);
const wordCount = (s) => s.trim().split(/\s+/).filter(Boolean).length;

export function isManagedSummariesDoc(doc) {
  return isObj(doc) && doc.id === CA_NEWS_SUMMARIES_DOC_ID && doc.kind === 'ca_official_news_summaries' && doc.jurisdiction === 'CA'
    && doc.schema_version === 2 && isObj(doc.summaries) && isObj(doc.contents_lists)
    && isObj(doc.data_refresh) && doc.data_refresh.managed_by === CA_NEWS_SUMMARIES_MANAGED_BY;
}

/** The approved AI summary for an official item, or null (then the official excerpt stands alone). */
export function summaryFor(doc, item) {
  if (!isManagedSummariesDoc(doc) || !item || !item.id) return null;
  const e = doc.summaries[item.id];
  if (!isObj(e) || e.source_url !== item.url || e.generated_by !== 'ai' || e.editorial_review !== 'founder_approved') return null;
  if (!plain(e.summary, 1000) || wordCount(e.summary) > MAX_SUMMARY_WORDS || !plain(e.status_label, 80)) return null;
  return { summary: e.summary, statusLabel: e.status_label, sourceUrl: e.source_url };
}

/** The official contents list for a Canada Gazette issue, or null. Never AI-generated. */
export function contentsListFor(doc, item) {
  if (!isManagedSummariesDoc(doc) || !item || !item.id) return null;
  const c = doc.contents_lists[item.id];
  if (!isObj(c) || c.source_url !== item.url || c.generated_by !== 'none' || !Array.isArray(c.sections)) return null;
  const sections = c.sections.filter((s) => isObj(s) && plain(s.name, 120) && Number.isInteger(s.count) && s.count >= 0);
  const list = (k) => (Array.isArray(c[k]) ? c[k].filter((t) => plain(t, 400)).slice(0, 60) : []);
  if (!sections.length) return null;
  return { sections, proposedRegulations: list('proposed_regulations'), regulations: list('regulations'), otherInstruments: list('other_instruments') };
}
