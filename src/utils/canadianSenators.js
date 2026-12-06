/**
 * Official Senate of Canada roster in the app (records written by engine/canada-senate-roster-write.cjs).
 *
 * STAGED ACTIVATION. While `CA_SENATE_ACTIVATION` is 'pending' the Senate screens show a "pending official data" notice
 * with a link to sencanada.ca, list no senators and make no Firestore read for the roster. The former hard-coded roster
 * has been removed and is never shown. Switch to 'official' only after the Senate import has been approved, applied and
 * verified in production (see docs/senate-roster-activation.md); even then an empty or unreadable collection shows the
 * unavailable notice, never invented records.
 *
 * Only official records are selected (`jurisdiction == 'CA'` and `officialSource == 'sencanada'`, status 'sitting').
 * Groups and the sitting/vacant counts are derived from those records; the 105 seats per province/territory are fixed by
 * the Constitution Act, 1867. No photographs, biographies or contact details: every senator links to the official page.
 * Votes use the stored `ca-senator:<senatorId>` identifier.
 */

/** 'pending' | 'official' */
export const CA_SENATE_ACTIVATION = 'official';

export const CA_SENATE_FILTERS = [
  ['jurisdiction', '==', 'CA'],
  ['officialSource', '==', 'sencanada'],
];
export const CA_SENATE_LIMIT = 150; // above the 105 seats (departed senators stay stored with status 'former')
export const CA_SENATE_SEATS = 105;
export const CA_SENATE_CACHE_KEY = 'members:CA:sencanada:v1';
export const CA_SENATE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const CA_SENATORS_OFFICIAL_URL = 'https://sencanada.ca/en/senators/';

/** Seats per province/territory (Constitution Act, 1867, ss. 21-22). */
export const CA_SENATE_SEATS_BY_PROVINCE = Object.freeze({
  Ontario: 24, Quebec: 24, 'Nova Scotia': 10, 'New Brunswick': 10, 'Prince Edward Island': 4, Manitoba: 6,
  'British Columbia': 6, Saskatchewan: 6, Alberta: 6, 'Newfoundland and Labrador': 6, Yukon: 1, 'Northwest Territories': 1, Nunavut: 1,
});

const OFFICIAL_ID = /^ca-sen-(\d+)$/;
const OFFICIAL_PAGE = /^https:\/\/sencanada\.ca\/en\/senators\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/;
const VOTE_ID = /^ca-senator:\d+$/;

/** The identifier under which a senator's civic votes are stored, or null when the record has none (no voting then). */
export function senatorVoteId(senator) {
  return senator && typeof senator.voteId === 'string' && VOTE_ID.test(senator.voteId) ? senator.voteId : null;
}

/** True only for an official, sitting Senate record. */
export function isOfficialSenator(doc) {
  if (!doc || doc.officialSource !== 'sencanada' || doc.jurisdiction !== 'CA' || doc.chamber !== 'Senate') return false;
  const m = OFFICIAL_ID.exec(String(doc.id));
  return !!m && Number(m[1]) === doc.senatorId && doc.voteId === `ca-senator:${doc.senatorId}`
    && doc.status === 'sitting' && !!doc.name && doc.province in CA_SENATE_SEATS_BY_PROVINCE;
}

/** Plain-JSON shape the screens use. Keeps the official markers so mapping is idempotent (cache). */
export function mapOfficialSenator(doc) {
  return {
    id: doc.id,
    jurisdiction: 'CA',
    officialSource: 'sencanada',
    chamber: 'Senate',
    senatorId: doc.senatorId,
    name: doc.name,
    sortName: doc.sortName || doc.name,
    province: doc.province,
    affiliation: doc.affiliation || '',
    affiliationName: doc.affiliationName || doc.affiliation || '',
    party: doc.affiliation || '', // group code, used by the shared filter/colour helpers
    nominationDate: doc.nominationDate || null,
    retirementDate: doc.retirementDate || null,
    advisedBy: doc.advisedBy || null,
    status: 'sitting',
    voteId: doc.voteId,
    sourceUrl: OFFICIAL_PAGE.test(String(doc.sourceUrl)) ? doc.sourceUrl : null,
  };
}

/** Official sitting senators only, mapped, sorted as the Senate lists them ("Last, First"). Pure. */
export function prepareOfficialSenators(docs) {
  if (!Array.isArray(docs)) return [];
  return docs.filter(isOfficialSenator).map(mapOfficialSenator)
    .sort((a, b) => a.sortName.localeCompare(b.sortName, 'en', { sensitivity: 'base' }));
}

/** Sitting senators and vacant seats, or null while the roster is not loaded (or empty before the import). */
export function senateSeatSummary(senators) {
  const sitting = Array.isArray(senators) ? senators.length : 0;
  if (!sitting) return null;
  const perProvince = {};
  senators.forEach((s) => { perProvince[s.province] = (perProvince[s.province] || 0) + 1; });
  const vacantByProvince = Object.fromEntries(Object.entries(CA_SENATE_SEATS_BY_PROVINCE)
    .map(([p, n]) => [p, n - (perProvince[p] || 0)]).filter(([, v]) => v > 0));
  return { seats: CA_SENATE_SEATS, sitting, vacant: Math.max(0, CA_SENATE_SEATS - sitting), vacantByProvince };
}

/** Groups present in the official records: [{ code, name, count }], largest first. */
export function senateGroups(senators) {
  const by = new Map();
  (senators || []).forEach((s) => {
    const cur = by.get(s.affiliation) || { code: s.affiliation, name: s.affiliationName || s.affiliation, count: 0 };
    cur.count += 1;
    by.set(s.affiliation, cur);
  });
  return [...by.values()].sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/** "92 sitting senators · 13 vacant seats", or the fixed seat count while the roster is not available. */
export function senateLabel(senators) {
  const s = senateSeatSummary(senators);
  if (!s) return `Senate · ${CA_SENATE_SEATS} seats`;
  return `${s.sitting} senators${s.vacant ? ` · ${s.vacant} vacant seat${s.vacant === 1 ? '' : 's'}` : ''}`;
}

/**
 * Official pages for a senator's records (linked, not copied, while the Senate's reuse terms are being clarified):
 * the senator's profile (biography, committee memberships, contact), Senate votes of the current session, attendance
 * registers, committees, quarterly expense reports, and the Senate Ethics Officer's public registry.
 */
export const CA_SENATE_SESSION = '45-1';
export function caSenatorOfficialLinks(senator, profileUrl) {
  const profile = profileUrl || (senator && senator.sourceUrl) || CA_SENATORS_OFFICIAL_URL;
  const name = (senator && senator.name) || 'Senator';
  return [
    { key: 'profile', label: `${name} on sencanada.ca`, url: profile, note: 'biography, committee memberships, contact details' },
    { key: 'votes', label: `Senate recorded votes, ${CA_SENATE_SESSION.replace('-', 'th Parliament, session ')}`, url: `https://sencanada.ca/en/in-the-chamber/votes/${CA_SENATE_SESSION}` },
    { key: 'attendance', label: 'Senate attendance registers', url: 'https://sencanada.ca/en/attendance/' },
    { key: 'committees', label: 'Senate committees', url: 'https://sencanada.ca/en/committees/' },
    { key: 'expenses', label: 'Senators’ expenses (proactive disclosure)', url: 'https://sencanada.ca/en/proactive/', note: 'quarterly reports' },
    { key: 'ethics', label: 'Senate Ethics Officer public registry', url: 'https://seo-cse.sencanada.ca/en/public-registry/', note: 'declarations under the Ethics and Conflict of Interest Code for Senators' },
  ];
}
