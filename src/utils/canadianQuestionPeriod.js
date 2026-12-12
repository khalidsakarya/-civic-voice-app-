/**
 * House of Commons Question Period and Members' statements (Canada): one managed document,
 * member_recent_activity/ca-hoc-question-period, written only by engine/canada-hansard-update.cjs from the official
 * Debates (Hansard) XML of the 50 most recent sittings.
 *
 * Metadata and links only: sitting, date, topic heading, Hansard time marker, and for each intervention its type as the
 * House labels it, the speaker (House PersonId), the party and riding or role printed in the Debates that day, and
 * whether it was spoken in French. No debate text, quotation or summary is stored or shown, and questions are not
 * paired with answers: interventions are listed in the order of the Debates, each linking to its official passage.
 *
 * Pure helpers; no Firestore import, no React.
 */
import { readCache } from './browserCache';

export const CA_QP_COLLECTION = 'member_recent_activity';
export const CA_QP_DOC_ID = 'ca-hoc-question-period';
export const CA_QP_MANAGED_BY = 'civic-voice-app engine/canada-hansard-update.cjs';
export const CA_QP_CACHE_KEY = 'hoc_question_period:CA:v1';
export const CA_QP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const HOC_SITE = 'https://www.ourcommons.ca';
export const HOC_NOTICES_URL = `${HOC_SITE}/en/important-notices`;
export const HOC_OPEN_DATA_URL = `${HOC_SITE}/en/open-data`;
export const HOC_DEBATES_URL = `${HOC_SITE}/documentviewer/en/house/latest/hansard`;

export const SECTION_LABELS = Object.freeze({ qp: 'Question Period', sm: "Members' statements" });
export const PARTY_NAMES = Object.freeze({ CPC: 'Conservative', 'Lib.': 'Liberal', BQ: 'Bloc Québécois', NDP: 'NDP', GP: 'Green Party', 'Ind.': 'Independent' });
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT_MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

export function isManagedQpDoc(doc) {
  return !!doc && doc.id === CA_QP_DOC_ID && doc.kind === 'hoc_question_period' && doc.jurisdiction === 'CA-HOC'
    && doc.officialSource === 'ourcommons-hansard' && !!doc.data_refresh && doc.data_refresh.managed_by === CA_QP_MANAGED_BY
    && Number.isInteger(doc.parliament) && Number.isInteger(doc.session)
    && Array.isArray(doc.sittings) && Array.isArray(doc.exchanges) && !!doc.people && typeof doc.people === 'object'
    && Array.isArray(doc.roles) && Array.isArray(doc.ridings);
}

/** "December 9, 2026" from an ISO date (or timestamp); '' when not a date. */
export function formatDate(iso, { short = false } = {}) {
  const s = String(iso || '').slice(0, 10);
  if (!ISO_DATE.test(s)) return '';
  const m = Number(s.slice(5, 7)) - 1;
  return short ? `${SHORT_MONTHS[m]} ${Number(s.slice(8, 10))}` : `${MONTHS[m]} ${Number(s.slice(8, 10))}, ${s.slice(0, 4)}`;
}

/** Official links (www.ourcommons.ca only). */
export const sittingUrl = (doc, n) => `${HOC_SITE}/documentviewer/en/${doc.parliament}-${doc.session}/house/sitting-${n}/hansard`;
export const passageUrl = (doc, n, id) => `${sittingUrl(doc, n)}#Int-${id}`;
export const memberUrl = (personId) => `${HOC_SITE}/members/en/${personId}`;
export const safeHocLink = (url) => (typeof url === 'string' && url.startsWith(`${HOC_SITE}/`) ? url : null);

/** "Spoken in French" etc. from the floor-language flag of the English Debates ([Translation]); null when unknown. */
export function languageNote(l) {
  if (l === 'fr') return 'Spoken in French';
  if (l === 'mixed') return 'English and French';
  return null;
}

/**
 * One intervention ready to show: the Member's current official name, and the party and riding or role exactly as
 * printed in the Debates on that day (which can differ from today's).
 */
export function speakerOf(doc, v) {
  const person = (doc.people && doc.people[v.p]) || {};
  const riding = v.ri !== undefined ? doc.ridings[v.ri] : null;
  const role = v.ro !== undefined ? doc.roles[v.ro] : null;
  return {
    personId: v.p, name: person.name || `Member ${v.p}`, party: v.pa || null, partyName: v.pa ? PARTY_NAMES[v.pa] || v.pa : null,
    riding, role, current: !person.left, left: person.left || null, homeRiding: person.riding || null,
  };
}

const dateOf = (doc) => { const m = new Map(); for (const s of doc.sittings) m.set(s.n, s.date); return m; };

/** Topics newest first (stored order), each with its sitting date. */
export function topics(doc) {
  if (!isManagedQpDoc(doc)) return [];
  const dates = dateOf(doc);
  return doc.exchanges.map((e, idx) => ({ ...e, idx, date: dates.get(e.s) || '' }));
}

/**
 * Filters: section ('qp' | 'sm' | ''), topic text (heading contains), personId (spoke in the topic), party (an
 * intervention under that party label), sitting number. Every filter is optional.
 */
export function filterTopics(doc, { section = '', topic = '', personId = '', party = '', sitting = '' } = {}) {
  const q = String(topic || '').trim().toLowerCase();
  const n = sitting === '' || sitting == null ? null : Number(sitting);
  return topics(doc).filter((e) => (!section || e.sec === section)
    && (n === null || e.s === n)
    && (!q || e.t.toLowerCase().includes(q))
    && (!personId || e.v.some((v) => v.p === String(personId)))
    && (!party || e.v.some((v) => v.pa === party)));
}

/** Members who spoke, by name, with their intervention count (filter options). */
export function speakerOptions(doc) {
  if (!isManagedQpDoc(doc)) return [];
  const counts = new Map();
  for (const e of doc.exchanges) for (const v of e.v) counts.set(v.p, (counts.get(v.p) || 0) + 1);
  return [...counts].map(([personId, count]) => ({ personId, name: (doc.people[personId] || {}).name || personId, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** Party labels used in the Debates of the period, most interventions first. */
export function partyOptions(doc) {
  if (!isManagedQpDoc(doc)) return [];
  const counts = new Map();
  for (const e of doc.exchanges) for (const v of e.v) if (v.pa) counts.set(v.pa, (counts.get(v.pa) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([code, count]) => ({ code, name: PARTY_NAMES[code] || code, count }));
}

/** Topic headings by how often they were used (suggestions for the topic filter). */
export function topicOptions(doc, limit = 40) {
  if (!isManagedQpDoc(doc)) return [];
  const counts = new Map();
  for (const e of doc.exchanges) counts.set(e.t, (counts.get(e.t) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en')).slice(0, limit).map(([t, count]) => ({ topic: t, count }));
}

/** One Member's interventions, newest first, with counts per section (MP profile "In the House"). */
export function memberActivity(doc, personId) {
  if (!isManagedQpDoc(doc) || !personId) return null;
  const pid = String(personId);
  const items = [];
  for (const e of topics(doc)) {
    for (const v of e.v) if (v.p === pid) items.push({ block: e.idx, sitting: e.s, date: e.date, section: e.sec, topic: e.t, time: e.h || null, type: v.k, id: v.i, lang: v.l || null, party: v.pa || null });
  }
  const topicKeys = (sec) => new Set(items.filter((x) => x.section === sec).map((x) => x.block)).size; // each topic of the Debates
  // One line per topic of the Debates (a heading can recur in a sitting as separate topics): intervention types as labelled (in order of first use), the first passage's link.
  const groups = [];
  const byKey = new Map();
  for (const x of items) {
    const key = String(x.block);
    let g = byKey.get(key);
    if (!g) {
      g = { key, sitting: x.sitting, date: x.date, section: x.section, topic: x.topic, time: x.time, firstId: x.id, count: 0, types: [], fr: 0 };
      byKey.set(key, g);
      groups.push(g);
    }
    g.count += 1;
    const t = g.types.find((y) => y.type === x.type);
    if (t) t.count += 1; else g.types.push({ type: x.type, count: 1 });
    if (x.lang === 'fr') g.fr += 1; else if (x.lang === 'mixed') g.fr += 0.5;
  }
  for (const g of groups) g.language = g.fr === g.count ? 'Spoken in French' : g.fr > 0 ? 'Partly in French' : null;
  return {
    items,
    groups,
    counts: {
      qp: items.filter((x) => x.section === 'qp').length, qpTopics: topicKeys('qp'),
      sm: items.filter((x) => x.section === 'sm').length,
      sittings: new Set(items.map((x) => x.sitting)).size,
    },
  };
}

export function coverageLine(doc) {
  if (!isManagedQpDoc(doc) || !doc.coverage || !doc.coverage.first || !doc.coverage.last) return '';
  return `${doc.coverage.sittings} sittings, ${formatDate(doc.coverage.first.date)} to ${formatDate(doc.coverage.last.date)}`;
}

/** Hub card line from the verified document; a neutral line when it has not been loaded in this browser yet. */
export function hubCardMeta(doc) {
  if (!isManagedQpDoc(doc) || !doc.coverage) return 'Official House of Commons Debates';
  return `${doc.coverage.sittings} sittings · ${doc.coverage.question_period_topics} Question Period topics`;
}

/** Global search entries: each topic heading once (latest sitting), opening Question Period filtered by that heading. */
export function qpSearchItems(doc) {
  if (!isManagedQpDoc(doc)) return [];
  const seen = new Map();
  for (const e of topics(doc)) {
    const k = `${e.sec}:${e.t}`;
    const prev = seen.get(k);
    if (prev) prev.count += 1; else seen.set(k, { id: `hoc-${e.sec}-${e.t}`, name: e.t, section: e.sec, latest: e.date, count: 1 });
  }
  return [...seen.values()].map((x) => ({ ...x, desc: `${SECTION_LABELS[x.section]} · ${x.count} topic${x.count === 1 ? '' : 's'} · latest ${formatDate(x.latest)}` }));
}

/** The cached document from this browser (no Firestore read), stale copies included; null when absent or invalid. */
export function peekQpDoc(storage) {
  return readCache(storage, CA_QP_CACHE_KEY, { ttlMs: CA_QP_CACHE_TTL_MS, allowStale: true, validate: isManagedQpDoc });
}
