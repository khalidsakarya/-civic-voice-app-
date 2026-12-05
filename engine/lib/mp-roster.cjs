/**
 * Deterministic normalisation and validation of the official House of Commons roster (current Members of Parliament).
 *
 * Source (public, no key): https://www.ourcommons.ca/members/en/search/xml
 * Every field is copied or mechanically derived from that feed; nothing is generated. No photographs, contact details or
 * biographies are stored (v1). Each MP links to the official member page https://www.ourcommons.ca/members/en/<PersonId>.
 *
 * Vote identifiers: MP votes are keyed `ca-mp:<normalised name>` (src/App.js toVoteId). Every document stores an explicit
 * `voteId`. For an MP that already has a legacy Firestore record, the legacy name's identifier is kept so existing votes stay
 * attached; otherwise the official name's identifier is used. Pure module: no network, no Firestore.
 */

'use strict';

const L = require('./legisinfo.cjs'); // fingerprint / planHash / changedFields / toVoteId (shared, identical semantics)

const ROSTER_URL = 'https://www.ourcommons.ca/members/en/search/xml';
const MEMBER_PAGE = (personId) => `https://www.ourcommons.ca/members/en/${personId}`;
const OFFICIAL_SOURCE = 'ourcommons';
const DOC_ID_RE = /^ca-mp-(\d{1,9})$/;
const TOTAL_SEATS = 343; // 2023 Representation Order (45th Parliament)
/** Seats per province/territory, 2023 Representation Order (sum 343). */
const SEATS_BY_PROVINCE = {
  'Newfoundland and Labrador': 7, 'Prince Edward Island': 4, 'Nova Scotia': 11, 'New Brunswick': 10, Quebec: 78, Ontario: 122,
  Manitoba: 14, Saskatchewan: 14, Alberta: 37, 'British Columbia': 43, Yukon: 1, 'Northwest Territories': 1, Nunavut: 1,
};
const MIN_MEMBERS = 300;

const decodeXml = (s) => String(s)
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Parses the feed into raw rows (strings; nil elements become null). Throws if it is not the expected document. */
function parseRosterXml(xml) {
  if (typeof xml !== 'string' || !/<ArrayOfMemberOfParliament[\s>]/.test(xml)) throw new Error('not a House of Commons members feed');
  return [...xml.matchAll(/<MemberOfParliament>([\s\S]*?)<\/MemberOfParliament>/g)].map((m) => {
    const get = (tag) => {
      if (new RegExp(`<${tag}[^>]*xsi:nil="true"[^>]*/>`).test(m[1]) || new RegExp(`<${tag}\\s*/>`).test(m[1])) return null;
      const r = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(m[1]);
      const v = r ? decodeXml(r[1]).trim() : null;
      return v === '' ? null : v;
    };
    return {
      PersonId: get('PersonId'), PersonShortHonorific: get('PersonShortHonorific'),
      PersonOfficialFirstName: get('PersonOfficialFirstName'), PersonOfficialLastName: get('PersonOfficialLastName'),
      ConstituencyName: get('ConstituencyName'), ConstituencyProvinceTerritoryName: get('ConstituencyProvinceTerritoryName'),
      CaucusShortName: get('CaucusShortName'), FromDateTime: get('FromDateTime'), ToDateTime: get('ToDateTime'),
    };
  });
}

/** Lower-case, accent-free, punctuation-free text (for matching only; never stored). */
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[—–-]/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
/** First given name + last word of the surname: "Amanpreet S. Gill" and "Amanpreet Gill" both give "amanpreet|gill". */
const nameKey = (fullName) => { const p = fold(fullName).split(' ').filter(Boolean); return p.length ? `${p[0]}|${p[p.length - 1]}` : ''; };

/**
 * Index of legacy (non-official) Firestore member records for Canada: name key + riding -> the legacy display name.
 * Several legacy copies of the same MP must agree on the name; otherwise the MP is reported as ambiguous.
 */
/** Official records of other Canadian pipelines stored in `members` (never legacy MP records). */
const OTHER_OFFICIAL_SOURCES = Object.freeze(['sencanada']);
/** A Canadian `members` document that is neither an official MP record nor another pipeline's official record. */
const isLegacyMemberDoc = (d) => !!d && d.officialSource !== OFFICIAL_SOURCE && !OTHER_OFFICIAL_SOURCES.includes(d.officialSource);

function legacyNameIndex(legacyDocs) {
  const idx = new Map();
  for (const d of legacyDocs || []) {
    if (!isLegacyMemberDoc(d) || d.jurisdiction !== 'CA' || !d.name) continue;
    const key = `${nameKey(d.name)}#${fold(d.district || d.riding)}`;
    const cur = idx.get(key);
    if (!cur) idx.set(key, { name: d.name, ids: [d.id], ambiguous: false });
    else { cur.ids.push(d.id); if (cur.name !== d.name) cur.ambiguous = true; }
  }
  return idx;
}

const officialDay = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/**
 * @param {object} row raw feed row
 * @param {{ retrievedAt: string, legacy: Map }} ctx
 */
function normalizeMember(row, ctx) {
  const first = row.PersonOfficialFirstName;
  const last = row.PersonOfficialLastName;
  const name = [first, last].filter(Boolean).join(' ');
  const legacy = ctx.legacy ? ctx.legacy.get(`${nameKey(name)}#${fold(row.ConstituencyName)}`) : null;
  const voteName = legacy && !legacy.ambiguous ? legacy.name : name;
  return {
    id: `ca-mp-${row.PersonId}`,
    jurisdiction: 'CA',
    chamber: 'House of Commons',
    officialSource: OFFICIAL_SOURCE,
    personId: Number(row.PersonId),
    name,
    firstName: first,
    lastName: last,
    honorific: row.PersonShortHonorific || null,
    riding: row.ConstituencyName,
    province: row.ConstituencyProvinceTerritoryName,
    party: row.CaucusShortName,
    startDate: officialDay(row.FromDateTime),
    status: 'sitting',
    sourceUrl: MEMBER_PAGE(row.PersonId),
    voteId: L.toVoteId('ca-mp', voteName),
    voteIdSource: legacy && !legacy.ambiguous ? 'legacy-record' : 'official-name',
    data_source: {
      name: 'House of Commons: current Members of Parliament',
      publisher: 'House of Commons of Canada',
      url: ROSTER_URL,
      note: 'Not an official version. Reuse terms are being confirmed with the House of Commons.',
    },
    data_source_retrieved_at: ctx.retrievedAt,
    last_updated: ctx.retrievedAt,
  };
}

const ALLOWED_FIELDS = new Set(['id', 'jurisdiction', 'chamber', 'officialSource', 'personId', 'name', 'firstName', 'lastName', 'honorific',
  'riding', 'province', 'party', 'startDate', 'status', 'sourceUrl', 'voteId', 'voteIdSource', 'data_source', 'data_source_retrieved_at', 'last_updated']);

/** @returns {{ errors: string[], warnings: string[] }} */
function validateMemberDoc(doc) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  const m = DOC_ID_RE.exec(String(doc && doc.id));
  if (!m) err(`document id "${doc && doc.id}" is not ca-mp-<PersonId>`);
  if (m && Number(m[1]) !== doc.personId) err('document id and personId disagree');
  if (doc.officialSource !== OFFICIAL_SOURCE) err('officialSource must be "ourcommons"');
  if (doc.jurisdiction !== 'CA' || doc.chamber !== 'House of Commons') err('jurisdiction/chamber must be CA / House of Commons');
  for (const f of ['name', 'firstName', 'lastName', 'riding', 'party']) if (!doc[f] || typeof doc[f] !== 'string') err(`${f} is missing`);
  if (!(doc.province in SEATS_BY_PROVINCE)) err(`unknown province/territory "${doc.province}"`);
  const today = new Date().toISOString().slice(0, 10);
  if (!doc.startDate) err('start date is missing');
  else if (doc.startDate > today) err('start date is in the future');
  if (doc.status !== 'sitting') err('status must be "sitting"');
  if (doc.sourceUrl !== MEMBER_PAGE(doc.personId)) err('source link is not the official member page for this Person ID');
  if (!/^ca-mp:[a-z0-9_]+$/.test(String(doc.voteId))) err('voteId is missing or malformed');
  if (doc.voteIdSource === 'official-name' && doc.voteId !== L.toVoteId('ca-mp', doc.name)) err('voteId does not match the official name');
  if (doc.voteIdSource === 'legacy-record' && doc.voteId !== L.toVoteId('ca-mp', doc.name)) warnings.push(`voteId kept from the legacy record (${doc.voteId}) differs from the official-name form (${L.toVoteId('ca-mp', doc.name)})`);
  for (const k of Object.keys(doc)) if (!ALLOWED_FIELDS.has(k)) err(`unexpected field "${k}"`);
  return { errors, warnings };
}

/** Feed-level checks: the whole run is refused if any fail. */
function validateRoster(rows, docs) {
  const errors = [];
  if (!Array.isArray(rows)) return ['the feed is not a list'];
  if (rows.length < MIN_MEMBERS || rows.length > TOTAL_SEATS) errors.push(`the feed has ${rows.length} members (expected ${MIN_MEMBERS}..${TOTAL_SEATS}); refusing to treat it as complete`);
  const ids = new Set(); const ridings = new Set(); const perProv = {};
  for (const r of rows) {
    if (!/^\d+$/.test(String(r.PersonId))) errors.push(`invalid PersonId "${r.PersonId}"`);
    if (ids.has(r.PersonId)) errors.push(`duplicate PersonId ${r.PersonId}`);
    ids.add(r.PersonId);
    const rk = `${fold(r.ConstituencyName)}#${r.ConstituencyProvinceTerritoryName}`;
    if (ridings.has(rk)) errors.push(`riding held twice: ${r.ConstituencyName}`);
    ridings.add(rk);
    if (r.ToDateTime) errors.push(`member ${r.PersonId} has an end date in a "current members" feed`);
    perProv[r.ConstituencyProvinceTerritoryName] = (perProv[r.ConstituencyProvinceTerritoryName] || 0) + 1;
  }
  for (const [p, n] of Object.entries(perProv)) if (SEATS_BY_PROVINCE[p] != null && n > SEATS_BY_PROVINCE[p]) errors.push(`${p}: ${n} members for ${SEATS_BY_PROVINCE[p]} seats`);
  const voteIds = new Map();
  for (const d of docs || []) {
    if (voteIds.has(d.voteId)) errors.push(`voteId collision: ${d.voteId} (${voteIds.get(d.voteId)} and ${d.id})`);
    voteIds.set(d.voteId, d.id);
  }
  return errors;
}

function seatSummary(docs) {
  const perProv = {};
  docs.forEach((d) => { perProv[d.province] = (perProv[d.province] || 0) + 1; });
  const vacantByProvince = Object.fromEntries(Object.entries(SEATS_BY_PROVINCE).map(([p, s]) => [p, s - (perProv[p] || 0)]).filter(([, v]) => v > 0));
  return { totalSeats: TOTAL_SEATS, sitting: docs.length, vacant: TOTAL_SEATS - docs.length, vacantByProvince };
}

module.exports = {
  ROSTER_URL, MEMBER_PAGE, OFFICIAL_SOURCE, OTHER_OFFICIAL_SOURCES, DOC_ID_RE, TOTAL_SEATS, SEATS_BY_PROVINCE, MIN_MEMBERS,
  parseRosterXml, decodeXml, fold, nameKey, isLegacyMemberDoc, legacyNameIndex, normalizeMember, validateMemberDoc, validateRoster, seatSummary,
  fingerprint: L.fingerprint, planHash: L.planHash, changedFields: L.changedFields, toVoteId: L.toVoteId,
};
