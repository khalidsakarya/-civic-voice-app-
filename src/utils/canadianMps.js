/**
 * Official House of Commons roster in the app (records written by engine/canada-mp-roster-write.cjs).
 *
 * Only official records are selected (`jurisdiction == 'CA'` and `officialSource == 'ourcommons'`), so the 60 legacy
 * openparliament documents are never shown and can never use up the limit. No photographs (v1); every MP links to the
 * official member page. Votes use each MP's explicit `voteId`; the name-based identifier is only a fallback.
 */

export const CA_MP_FILTERS = [
  ['jurisdiction', '==', 'CA'],
  ['officialSource', '==', 'ourcommons'],
];
export const CA_MP_LIMIT = 400; // above the 343 seats of the House of Commons
export const CA_COMMONS_SEATS = 343; // 2023 Representation Order (45th Parliament)
// v2: entries written by the first release held mapped records that the publish filter rejected; they are ignored.
export const CA_MP_CACHE_KEY = 'members:CA:ourcommons:v2';
export const CA_MP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const CA_MPS_OFFICIAL_URL = 'https://www.ourcommons.ca/members/en';

const OFFICIAL_ID = /^ca-mp-\d+$/;
const OFFICIAL_PAGE = /^https:\/\/www\.ourcommons\.ca\/members\/en\/\d+$/;

/** Same transformation as toVoteId in App.js (a test keeps them identical). */
export const toVoteIdCompat = (type, name) => `${type}:${String(name).toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '')}`;

/** The identifier under which an MP's civic votes are stored: the explicit voteId, else the legacy name-based one. */
export function mpVoteId(mp) {
  if (mp && typeof mp.voteId === 'string' && /^ca-mp:[a-z0-9_]+$/.test(mp.voteId)) return mp.voteId;
  return toVoteIdCompat('ca-mp', (mp && mp.name) || '');
}

/** True only for an official roster record (never a legacy document). */
export function isOfficialMp(doc) {
  return !!doc && doc.officialSource === 'ourcommons' && doc.jurisdiction === 'CA' && OFFICIAL_ID.test(String(doc.id)) && !!doc.name;
}

/** Plain-JSON shape the screens use (no photo fields). Keeps the official markers so mapping is idempotent (cache). */
export function mapOfficialMp(doc) {
  return {
    id: doc.id,
    jurisdiction: 'CA',
    officialSource: 'ourcommons',
    chamber: 'House of Commons',
    personId: doc.personId,
    name: doc.name,
    firstName: doc.firstName || '',
    lastName: doc.lastName || '',
    riding: doc.riding || '',
    province: doc.province || '',
    party: doc.party || '',
    startDate: doc.startDate || null,
    status: doc.status || 'sitting',
    voteId: mpVoteId(doc),
    sourceUrl: OFFICIAL_PAGE.test(String(doc.sourceUrl)) ? doc.sourceUrl : null,
  };
}

/** Official records only, mapped, sorted by last name then first name. Pure. */
export function prepareOfficialMps(docs) {
  if (!Array.isArray(docs)) return [];
  return docs.filter(isOfficialMp).map(mapOfficialMp)
    .sort((a, b) => a.lastName.localeCompare(b.lastName, 'en', { sensitivity: 'base' }) || a.firstName.localeCompare(b.firstName, 'en', { sensitivity: 'base' }));
}

/** Sitting members and vacant seats, or null while the roster is not loaded (or empty before the import). */
export function commonsSeatSummary(mps) {
  const sitting = Array.isArray(mps) ? mps.length : 0;
  if (!sitting) return null;
  return { sitting, vacant: Math.max(0, CA_COMMONS_SEATS - sitting), seats: CA_COMMONS_SEATS };
}

/** Short label for cards: "336 MPs · 7 vacant seats", or the seat count while the roster is unknown. */
export function commonsLabel(mps) {
  const s = commonsSeatSummary(mps);
  if (!s) return `House of Commons · ${CA_COMMONS_SEATS} seats`;
  return `${s.sitting} MPs${s.vacant ? ` · ${s.vacant} vacant seat${s.vacant === 1 ? '' : 's'}` : ''}`;
}
