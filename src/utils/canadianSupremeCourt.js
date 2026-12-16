/**
 * Supreme Court of Canada (Canadian court page): one managed document, supreme_court_cases/ca-scc-overview, written only
 * by engine/canada-supreme-court-update.cjs from the Court's own site. It holds factual metadata and official links
 * only: current judges, judgments since 2024 (citation, date, dockets, panel, the outcome line recorded by the
 * Registry) and upcoming hearings. No Case in Brief text, judgment text or biography is stored or shown.
 *
 * The 61 legacy court records (jurisdiction 'CA') are not read for Canada and are not changed.
 * Pure helpers; no Firestore import, no React.
 */
import { readCache } from './browserCache';

export const CA_COURT_COLLECTION = 'supreme_court_cases';
export const CA_COURT_DOC_ID = 'ca-scc-overview';
export const CA_COURT_MANAGED_BY = 'civic-voice-app engine/canada-supreme-court-update.cjs';
export const CA_COURT_CACHE_KEY = 'supreme_court:CA:v1';
export const CA_COURT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const SCC_TERMS_URL = 'https://www.scc-csc.ca/resources-ressources/terms-avis/';
export const SCC_JUDGMENTS_URL = 'https://www.scc-csc.ca/judgments-jugements/';
export const SCC_HEARINGS_URL = 'https://www.scc-csc.ca/cases-dossiers/hearings-audiences/scheduled-prevues/';
export const SCC_JUDGES_URL = 'https://www.scc-csc.ca/about-apropos/judges-juges/list-liste/';
export const SCC_DECISIONS_URL = 'https://decisions.scc-csc.ca/scc-csc/scc-csc/en/nav_date.do';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const OUTCOME_CATEGORIES = ['allowed', 'allowed_in_part', 'dismissed'];
const SCC_LINK = /^https:\/\/(www|decisions)\.scc-csc\.ca\//;

export function isManagedCourtDoc(doc) {
  return !!doc && doc.id === CA_COURT_DOC_ID && doc.kind === 'scc_overview' && doc.jurisdiction === 'CA-SCC' && doc.officialSource === 'scc-csc'
    && !!doc.data_refresh && doc.data_refresh.managed_by === CA_COURT_MANAGED_BY
    && Array.isArray(doc.justices) && Array.isArray(doc.judgments) && Array.isArray(doc.hearings);
}

/** "December 2, 2026" from an ISO date (or timestamp); '' when not a date. */
export function formatDate(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!ISO_DATE.test(s)) return '';
  return `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}, ${s.slice(0, 4)}`;
}

/** "December 9 to 10, 2026" / "December 30, 2026 to January 2, 2027" / one date. */
export function formatDateRange(start, end) {
  if (!end || end === start) return formatDate(start);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${MONTHS[Number(start.slice(5, 7)) - 1]} ${Number(start.slice(8, 10))} to ${Number(end.slice(8, 10))}, ${start.slice(0, 4)}`;
  return `${formatDate(start)} to ${formatDate(end)}`;
}

/** Today's date in Ottawa (YYYY-MM-DD), so hearings that have ended are hidden even between updates. */
export function ottawaToday(now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch (_) {
    return now.toISOString().slice(0, 10);
  }
}

/** The Ottawa calendar day of a timestamp (YYYY-MM-DD); '' when it is not a valid time. */
export function ottawaDateOf(iso) {
  const t = Date.parse(String(iso || ''));
  return Number.isFinite(t) ? ottawaToday(new Date(t)) : '';
}

/** Judges by page slug: current judges first, then former judges (panels of earlier judgments). */
export function judgeIndex(doc) {
  const m = new Map();
  for (const j of (doc && doc.former_justices) || []) m.set(j.slug, { ...j, current: false });
  for (const j of (doc && doc.justices) || []) m.set(j.slug, { ...j, current: true });
  return m;
}

/** Panel names in the Registry's order (the Chief Justice first); null when the panel was not recorded. */
export function panelNames(doc, judgment, index = judgeIndex(doc)) {
  if (!judgment || !Array.isArray(judgment.panel) || judgment.panel.length === 0) return null;
  return judgment.panel.map((slug) => (index.get(slug) || {}).name || slug);
}

/** The outcome exactly as the Registry recorded it, or null when it was not stated in a recognised form. */
export function outcomeOf(judgment) {
  const o = judgment && judgment.outcome;
  if (!o || !OUTCOME_CATEGORIES.includes(o.category) || typeof o.text !== 'string' || !o.text) return null;
  return { category: o.category, text: o.text };
}

/** Only links to the Court's own sites are shown. */
export const safeCourtLink = (url) => (typeof url === 'string' && SCC_LINK.test(url) ? url : null);

export function judgmentYears(doc) {
  return [...new Set(((doc && doc.judgments) || []).map((j) => j.year).filter(Number.isFinite))].sort((a, b) => b - a);
}

/** Judgments of one year (or all), filtered by case name, citation or docket number; newest first as stored. */
export function filterJudgments(doc, { year = null, query = '' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  return ((doc && doc.judgments) || []).filter((j) => (year == null || j.year === year)
    && (!q || `${j.title} ${j.citation} ${(j.dockets || []).join(' ')}`.toLowerCase().includes(q)));
}

/** Hearings that have not ended yet (Ottawa time), earliest first. */
export function upcomingHearings(doc, now = new Date()) {
  const today = ottawaToday(now);
  return ((doc && doc.hearings) || []).filter((h) => ISO_DATE.test(h.end_date || '') && h.end_date >= today)
    .sort((a, b) => (a.start_date + a.docket < b.start_date + b.docket ? -1 : 1));
}

/** Hub card line from the verified document; a neutral line when it has not been loaded in this browser yet. */
export function hubCardMeta(doc) {
  if (!isManagedCourtDoc(doc)) return 'Official Supreme Court records';
  const first = doc.coverage && doc.coverage.first_year;
  return `${doc.justices.length} justices · ${doc.judgments.length} judgments${first ? ` since ${first}` : ''}`;
}

/** Global search entries (case name, citation, date), each opening the Canadian court page. */
export function courtSearchItems(doc) {
  if (!isManagedCourtDoc(doc)) return [];
  return doc.judgments.map((j) => ({ id: `scc-${j.citation}`, name: j.title, desc: `${j.citation} · ${formatDate(j.date)}`, citation: j.citation }));
}

/** The cached document from this browser (no Firestore read), stale copies included; null when absent or invalid. */
export function peekCourtDoc(storage) {
  return readCache(storage, CA_COURT_CACHE_KEY, { ttlMs: CA_COURT_CACHE_TTL_MS, allowStale: true, validate: isManagedCourtDoc });
}
