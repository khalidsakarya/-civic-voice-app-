/**
 * Official federal ministry (Prime Minister, cabinet ministers, Secretaries of State) in the app: records written by
 * engine/canada-ministry-write.cjs into `ministers/ca-min-<PersonId>`.
 *
 * STAGED ACTIVATION. While `CA_CABINET_ACTIVATION` is 'pending' the Prime Minister screen shows a "pending official data"
 * notice with links to pm.gc.ca and makes no Firestore read for the cabinet. It no longer reads the obsolete Canadian
 * `department_heads` records (they stay in Firestore, unchanged). Switch to 'official' only after the ministry import and the
 * read-only `ministers` security rule have both been approved, applied and verified in production; even then an empty or
 * unreadable collection shows the unavailable notice, never invented records.
 *
 * Only official records are selected (`jurisdiction == 'CA'` and `officialSource == 'ourcommons-ministry'`, the filters the
 * proposed rule requires; status 'current'). Cabinet members and Secretaries of State are listed separately in the official
 * order of precedence. No departments, photographs, biographies or contact details; no voting on ministers (opinions about
 * a person stay on their MP record, and the Prime Minister's office vote stays `ca-pm`).
 */

/** 'pending' | 'official' */
// 'official' since 2026-12-06: import verified (CV-REC-001-2026-12-05-MINISTRY-IMPORT-CA) and rules 1.2 deployed and verified.
// Rollback: set back to 'pending' (no data change needed).
export const CA_CABINET_ACTIVATION = 'official';

export const CA_MINISTRY_COLLECTION = 'ministers';
export const CA_MINISTRY_FILTERS = [
  ['jurisdiction', '==', 'CA'],
  ['officialSource', '==', 'ourcommons-ministry'],
];
export const CA_MINISTRY_LIMIT = 150; // above any ministry size (departed ministers stay stored with status 'former')
export const CA_CABINET_OFFICIAL_URL = 'https://www.pm.gc.ca/en/cabinet';
export const CA_SECRETARIES_OFFICIAL_URL = 'https://www.pm.gc.ca/en/secretaries-state';
export const CA_MINISTRY_HOC_URL = 'https://www.ourcommons.ca/members/en/ministries';

const OFFICIAL_ID = /^ca-min-(\d+)$/;
const MEMBER_PAGE = /^https:\/\/www\.ourcommons\.ca\/members\/en\/\d+$/;
const ROLES = ['prime_minister', 'minister', 'secretary_of_state'];

/** True only for an official, current ministry record. */
export function isOfficialMinister(doc) {
  if (!doc || doc.officialSource !== 'ourcommons-ministry' || doc.jurisdiction !== 'CA' || doc.status !== 'current') return false;
  const m = OFFICIAL_ID.exec(String(doc.id));
  return !!m && Number(m[1]) === doc.personId && ROLES.includes(doc.role) && doc.inCabinet === (doc.role !== 'secretary_of_state')
    && typeof doc.name === 'string' && !!doc.name && typeof doc.title === 'string' && !!doc.title && Number.isInteger(doc.precedence);
}

/** Plain shape the screen uses: official fields only. */
export function mapOfficialMinister(doc) {
  return {
    id: doc.id,
    personId: doc.personId,
    name: doc.name,
    honorific: doc.honorific === 'Right Hon.' || doc.honorific === 'Hon.' ? doc.honorific : null,
    role: doc.role,
    inCabinet: doc.inCabinet,
    title: doc.title,
    province: doc.province || null,
    precedence: doc.precedence,
    sourceUrl: MEMBER_PAGE.test(String(doc.sourceUrl)) ? doc.sourceUrl : null,
    retrievedAt: typeof doc.data_source_retrieved_at === 'string' ? doc.data_source_retrieved_at : null,
  };
}

/** Official current records -> { cabinet, secretaries, retrievedAt }, each list in order of precedence. Pure. */
export function prepareMinistry(docs) {
  const list = Array.isArray(docs) ? docs.filter(isOfficialMinister).map(mapOfficialMinister) : [];
  const byPrecedence = (a, b) => a.precedence - b.precedence || a.name.localeCompare(b.name);
  const retrievedAt = list.map((m) => m.retrievedAt).filter(Boolean).sort().pop() || null;
  return {
    cabinet: list.filter((m) => m.inCabinet).sort(byPrecedence),
    secretaries: list.filter((m) => !m.inCabinet).sort(byPrecedence),
    retrievedAt,
  };
}

/**
 * Verified Prime Minister header fields. The name is the House of Commons official name (PersonId 28286); the riding,
 * province and party come from the `term_information` record sourced from the House member profile. Fields that are not
 * present are omitted, never filled with defaults; no biography line.
 */
export function caPmHeaderFields(termInformation) {
  const ti = termInformation && typeof termInformation === 'object' ? termInformation : {};
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const riding = str(ti.riding);
  const province = str(ti.province);
  const party = str(ti.political_party);
  return {
    name: 'Mark Carney',
    riding: riding && province ? `${riding}, ${province}` : riding,
    party: party ? party.replace(/ Party of Canada$/, '') : null,
    termStart: str(ti.term_start) || str(ti.date_sworn_pm),
  };
}
