/**
 * House of Commons e-petitions open for signature (Canada): one managed document, member_recent_activity/ca-hoc-petitions,
 * written only by engine/canada-petitions-update.cjs from the public petitions website.
 *
 * Factual metadata and links only: number, subject category and House keywords, opening and closing times (Ottawa time
 * as published), validated signature total, signatures by province or territory as published, and the sponsoring
 * Member. No petition text, no petitioner's name or place, no government response. Petitions are read and signed only
 * on ourcommons.ca; Civic Voice does not collect signatures for them.
 *
 * Pure helpers; no Firestore import, no React.
 */
import { readCache } from './browserCache';

export const CA_PET_COLLECTION = 'member_recent_activity';
export const CA_PET_DOC_ID = 'ca-hoc-petitions';
export const CA_PET_MANAGED_BY = 'civic-voice-app engine/canada-petitions-update.cjs';
export const CA_PET_CACHE_KEY = 'hoc_petitions:CA:v1';
export const CA_PET_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // signature counts move daily
export const HOC_SITE = 'https://www.ourcommons.ca';
export const HOC_PETITIONS_URL = `${HOC_SITE}/petitions/en/Petition/Search?category=Open`;
export const HOC_PETITIONS_ABOUT_URL = `${HOC_SITE}/petitions/en/Home/About`;
export const HOC_NOTICES_URL = `${HOC_SITE}/en/important-notices`;
export const HOC_OPEN_DATA_URL = `${HOC_SITE}/en/open-data`;
export const CERTIFICATION_THRESHOLD = 500;

export const PROVINCE_NAMES = Object.freeze({
  AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador',
  NT: 'Northwest Territories', NS: 'Nova Scotia', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island',
  QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon',
});
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
const NUM_RE = /^e-\d{1,6}$/;

export function isManagedPetitionsDoc(doc) {
  return !!doc && doc.id === CA_PET_DOC_ID && doc.kind === 'hoc_petitions' && doc.jurisdiction === 'CA-HOC'
    && doc.officialSource === 'ourcommons-petitions' && !!doc.data_refresh && doc.data_refresh.managed_by === CA_PET_MANAGED_BY
    && Array.isArray(doc.petitions) && !!doc.people && typeof doc.people === 'object'
    && doc.petitions.every((p) => p && NUM_RE.test(p.number) && TIME_RE.test(p.closes || '') && Number.isInteger(p.signatures));
}

/** Official links (www.ourcommons.ca only). */
export const petitionUrl = (number) => `${HOC_SITE}/petitions/en/Petition/Details?Petition=${encodeURIComponent(number)}`;
export const memberUrl = (personId) => `${HOC_SITE}/members/en/${personId}`;
export const safeHocLink = (url) => (typeof url === 'string' && url.startsWith(`${HOC_SITE}/`) ? url : null);

/** The current Ottawa wall-clock time as "YYYY-MM-DD HH:MM" (comparable with the stored times). */
export function ottawaNow(now = new Date()) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now).map((x) => [x.type, x.value]));
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
  } catch (_) {
    return now.toISOString().slice(0, 16).replace('T', ' ');
  }
}

/** "2027-04-09 13:12" -> "April 9, 2027" (or with the time: "April 9, 2027, 1:12 p.m. ET"); '' when not a stored time. */
export function formatHocTime(t, { time = false } = {}) {
  if (!TIME_RE.test(t || '')) return '';
  const [d, hm] = t.split(' ');
  const date = `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;
  if (!time) return date;
  let h = Number(hm.slice(0, 2));
  const ap = h >= 12 ? 'p.m.' : 'a.m.';
  h %= 12;
  return `${date}, ${h === 0 ? 12 : h}:${hm.slice(3)} ${ap} ET`;
}

const dayNumber = (t) => Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10))) / 86400000;

/** Calendar days left in Ottawa until the closing day (0 = closes today); null once closed. */
export function daysLeft(closes, now = new Date()) {
  if (!TIME_RE.test(closes || '')) return null;
  const local = ottawaNow(now);
  if (closes <= local) return null;
  return dayNumber(closes) - dayNumber(local);
}

/** Petitions with their sponsor and closing state, newest number first (stored order). */
export function petitionList(doc, now = new Date()) {
  if (!isManagedPetitionsDoc(doc)) return [];
  const local = ottawaNow(now);
  return doc.petitions.map((p) => {
    const m = doc.people[p.sponsor] || {};
    const closed = p.closes <= local;
    return {
      ...p,
      member: { personId: p.sponsor, name: m.name || `Member ${p.sponsor}`, riding: m.riding || '', caucus: m.caucus || '', province: m.province || '' },
      closed,
      daysLeft: closed ? null : dayNumber(p.closes) - dayNumber(local),
      reached: p.signatures >= CERTIFICATION_THRESHOLD,
    };
  });
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Filters: q (number, category, keyword or sponsor name contains), category, personId (sponsor), caucus,
 * closing ('7' | '30': closes within that many days), reached ('yes' | 'no': 500 signatures). Sort: 'closing'
 * (soonest first, default), 'signatures' (most first), 'newest' (most recently opened first).
 */
export function filterPetitions(doc, { q = '', category = '', personId = '', caucus = '', closing = '', reached = '', sort = 'closing' } = {}, now = new Date()) {
  const text = norm(q).trim();
  const within = closing ? Number(closing) : null;
  const list = petitionList(doc, now).filter((p) => (!text || [p.number, p.category, p.member.name, ...p.keywords].some((s) => norm(s).includes(text)))
    && (!category || p.category === category)
    && (!personId || p.sponsor === String(personId))
    && (!caucus || p.member.caucus === caucus)
    && (within === null || (p.daysLeft !== null && p.daysLeft <= within))
    && (!reached || (reached === 'yes' ? p.reached : !p.reached)));
  const by = {
    closing: (a, b) => (a.closed - b.closed) || a.closes.localeCompare(b.closes) || a.number.localeCompare(b.number),
    signatures: (a, b) => b.signatures - a.signatures || a.closes.localeCompare(b.closes),
    newest: (a, b) => b.opened.localeCompare(a.opened) || b.number.localeCompare(a.number),
  };
  return list.sort(by[sort] || by.closing);
}

const countBy = (items, key) => {
  const m = new Map();
  for (const it of items) m.set(key(it), (m.get(key(it)) || 0) + 1);
  return m;
};

export function categoryOptions(doc) {
  return [...countBy(petitionList(doc), (p) => p.category)].map(([category, count]) => ({ category, count }))
    .sort((a, b) => a.category.localeCompare(b.category, 'en'));
}

export function sponsorOptions(doc) {
  const list = petitionList(doc);
  return [...countBy(list, (p) => p.sponsor)].map(([personId, count]) => ({ personId, name: (doc.people[personId] || {}).name || personId, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

export function caucusOptions(doc) {
  return [...countBy(petitionList(doc), (p) => p.member.caucus)].filter(([c]) => c).map(([caucus, count]) => ({ caucus, count }))
    .sort((a, b) => b.count - a.count || a.caucus.localeCompare(b.caucus, 'en'));
}

/** Signatures by province or territory, largest first, as published (can add up to less than the total). */
export function provinceBreakdown(p) {
  return Object.entries((p && p.by_province) || {}).filter(([code]) => PROVINCE_NAMES[code])
    .map(([code, n]) => ({ code, name: PROVINCE_NAMES[code], n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'en'));
}

/** Hub card line from the verified document; a neutral line when it has not been loaded in this browser yet. */
export function hubCardMeta(doc) {
  if (!isManagedPetitionsDoc(doc)) return 'Official House of Commons e-petitions';
  const open = petitionList(doc).filter((p) => !p.closed).length;
  return `${open} e-petition${open === 1 ? '' : 's'} open for signature`;
}

/** Global search entries: one per petition, opening the Petitions page searched by its number. */
export function petitionSearchItems(doc) {
  return petitionList(doc).map((p) => ({
    id: `hoc-petition-${p.number}`,
    number: p.number,
    name: `${p.number} · ${p.category}`,
    desc: `${p.keywords.join(', ')} · sponsored by ${p.member.name} · ${p.closed ? 'closed for signature' : `open until ${formatHocTime(p.closes)}`}`,
  }));
}

/** The cached document from this browser (no Firestore read), stale copies included; null when absent or invalid. */
export function peekPetitionsDoc(storage) {
  return readCache(storage, CA_PET_CACHE_KEY, { ttlMs: CA_PET_CACHE_TTL_MS, allowStale: true, validate: isManagedPetitionsDoc });
}
