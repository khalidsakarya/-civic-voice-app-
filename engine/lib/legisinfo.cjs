/**
 * Deterministic LEGISinfo (Library of Parliament / Parliament of Canada) bill normalisation and validation.
 *
 * Every field below is copied or mechanically derived from the official LEGISinfo JSON. NO AI is involved and nothing
 * here invents or infers a legislative fact: a value that LEGISinfo does not supply is stored as null.
 *
 * Official sources (public JSON, no key):
 *   list   https://www.parl.ca/legisinfo/en/bills/json?parlsession=45-1
 *   detail https://www.parl.ca/legisinfo/en/bill/45-1/c-5/json        (sponsor and summary availability live here)
 *   page   https://www.parl.ca/legisinfo/en/bill/45-1/c-5
 *
 * This module is pure (no network, no Firestore). See canada-legisinfo-ingest.cjs (read-only run + comparison) and
 * canada-legisinfo-write.cjs (guarded writer; not run without explicit approval).
 */

'use strict';

const crypto = require('crypto');

const LEGISINFO_HOST = 'www.parl.ca';
const LEGISINFO_BASE = `https://${LEGISINFO_HOST}/legisinfo/en`;
const OFFICIAL_SOURCE = 'legisinfo';
const DOC_ID_RE = /^legisinfo-(\d{1,3})-(\d{1,2})-([cs])-(\d{1,4})$/;
const NUMBER_CODE_RE = /^([CS])-(\d{1,4})$/;
const SESSION_RE = /^(\d{1,3})-(\d{1,2})$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Fields that change on every run and must never influence "has this bill changed?" or the plan hash. */
const VOLATILE_FIELDS = ['last_updated', 'fetched_at', 'data_source_retrieved_at', 'data_refresh'];

const CHAMBERS = ['House of Commons', 'Senate'];
const MAX_STAGES = 30;
const MAX_PUBLICATIONS = 20;
/**
 * Bill-text publication types whose parl.ca DocumentViewer address was checked against the live site (2026-12-06, C-5):
 * /DocumentViewer/en/45-1/bill/C-5/first-reading | third-reading | royal-assent, and S-2 and S-205 third-reading. "As passed
 * by the House of Commons" (or "by the Senate") is the third-reading text only for a bill of that chamber (C- or S-), so the
 * mapping is limited to those. Any other type ("As amended by committee") is listed without a direct link (the LEGISinfo page
 * links every version).
 */
const PUBLICATION_SLUGS = [
  { type: 'first reading', slug: 'first-reading' },
  { type: 'as passed by the house of commons', slug: 'third-reading', prefix: 'C' },
  { type: 'as passed by the senate', slug: 'third-reading', prefix: 'S' },
  { type: 'royal assent', slug: 'royal-assent' },
];
const PUBLICATION_URL_RE = /^https:\/\/www\.parl\.ca\/DocumentViewer\/en\/\d{1,3}-\d{1,2}\/bill\/[CS]-\d{1,4}\/(first-reading|third-reading|royal-assent)$/;

/** Official status wording -> a closed set of categories used by the UI counters. Unknown wording becomes 'other' (and a warning). */
const STATUS_CATEGORY = new Map([
  ['royal assent received', 'royal_assent'],
  ['awaiting royal assent', 'in_progress'],
  ['bill defeated', 'ended'],
  ['bill not proceeded with', 'ended'],
  ['outside the order of precedence', 'outside_order_of_precedence'],
  ['introduced as pro forma bill', 'in_progress'],
  ['senate bill awaiting first reading in the house of commons', 'in_progress'],
]);
const STATUS_PREFIX_IN_PROGRESS = /^at (second reading|third reading|report stage|consideration in committee) in the (house of commons|senate)$/i;
// Inter-chamber stages (seen in LEGISinfo 2026-12): a bill waiting for first reading in the other chamber, or the first
// chamber considering the other chamber's amendments. Both mean the bill is still before Parliament.
const STATUS_INTERCHAMBER_IN_PROGRESS = /^((house of commons|senate) bill awaiting first reading in the (house of commons|senate)|at consideration in the (house of commons|senate) of amendments made by the (house of commons|senate))$/i;

function parseSession(session) {
  const m = SESSION_RE.exec(String(session || ''));
  if (!m) throw new Error(`Invalid parliament-session "${session}" (expected e.g. 45-1).`);
  return { parliament: Number(m[1]), session: Number(m[2]) };
}

const listUrl = (session) => `${LEGISINFO_BASE}/bills/json?parlsession=${encodeURIComponent(session)}`;
const billSlug = (numberCode) => String(numberCode).toLowerCase();
const billPageUrl = (session, numberCode) => `${LEGISINFO_BASE}/bill/${session}/${billSlug(numberCode)}`;
const billDetailUrl = (session, numberCode) => `${billPageUrl(session, numberCode)}/json`;
const docIdFor = (session, numberCode) => `legisinfo-${session}-${billSlug(numberCode)}`;

/** Same transformation as toVoteId in src/App.js (kept identical; a test reads App.js to prove it). */
function toVoteId(type, name) {
  return `${type}:${String(name).toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '')}`;
}
const voteIdForDoc = (docId) => toVoteId('ca-bill', docId);

function statusCategory(statusName) {
  const s = String(statusName || '').trim().toLowerCase();
  if (STATUS_CATEGORY.has(s)) return { category: STATUS_CATEGORY.get(s), known: true };
  if (STATUS_PREFIX_IN_PROGRESS.test(s)) return { category: 'in_progress', known: true };
  if (STATUS_INTERCHAMBER_IN_PROGRESS.test(s)) return { category: 'in_progress', known: true };
  return { category: 'other', known: false };
}

/** "2025-06-06T08:11:36.473-04:00" -> "2025-06-06"; "0001-01-01T00:00:00", null, '' -> null. The date is the one LEGISinfo states. */
function officialDate(value) {
  if (typeof value !== 'string') return null;
  const day = value.slice(0, 10);
  if (!ISO_DATE_RE.test(day) || day.startsWith('0001')) return null;
  return Number.isNaN(Date.parse(`${day}T00:00:00Z`)) ? null : day;
}

const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * The bill's stages in each chamber, as LEGISinfo lists them (BillStages.HouseBillStages / SenateBillStages): the stage
 * name, its state ("Completed", ...) and the date of that state. The chamber of origin comes first. null when the detail
 * record carries no stage list (never guessed).
 */
function normalizeStages(detail, originatingChamber) {
  const st = detail && detail.BillStages;
  if (!st || typeof st !== 'object') return null;
  const map = (list, chamber) => (Array.isArray(list) ? list : [])
    .map((s) => ({ chamber, stage: text(s && s.BillStageNameEn), state: text(s && s.StateNameEn), date: officialDate(s && s.StateAsOfDate) }))
    .filter((s) => s.stage);
  const house = map(st.HouseBillStages, 'House of Commons');
  const senate = map(st.SenateBillStages, 'Senate');
  return originatingChamber === 'Senate' ? [...senate, ...house] : [...house, ...senate];
}

/** Published versions of the bill's text: [{ type, url }], url only for the address patterns verified above. */
function normalizePublications(detail, session, numberCode) {
  const list = detail && Array.isArray(detail.Publications) ? detail.Publications : null;
  if (!list) return null;
  const prefix = String(numberCode).charAt(0);
  return list.map((p) => {
    const type = text(p && p.PublicationTypeNameEn);
    const known = PUBLICATION_SLUGS.find((x) => type && x.type === type.toLowerCase() && (!x.prefix || x.prefix === prefix));
    return { type, url: known ? `https://${LEGISINFO_HOST}/DocumentViewer/en/${session}/bill/${numberCode}/${known.slug}` : null };
  }).filter((p) => p.type);
}

/**
 * @param {object} row   one element of the official list feed
 * @param {object|null} detail  the matching per-bill JSON element (sponsor etc.), or null if it could not be fetched
 * @param {{ session: string, retrievedAt: string }} ctx
 */
function normalizeBill(row, detail, ctx) {
  const numberCode = String(row.NumberCode || '').trim().toUpperCase();
  const longTitle = text(row.LongTitleEn);
  const shortTitle = text(row.ShortTitleEn);
  const status = text(row.StatusNameEn);
  const cat = statusCategory(status);

  const firstReading = row.IsSenateBill
    ? officialDate(row.PassedSenateFirstReadingDateTime) || officialDate(row.PassedHouseFirstReadingDateTime)
    : officialDate(row.PassedHouseFirstReadingDateTime) || officialDate(row.PassedSenateFirstReadingDateTime);
  const activity = [
    row.LatestBillEventDateTime, row.LatestCompletedBillStageDateTime,
    row.PassedHouseFirstReadingDateTime, row.PassedHouseSecondReadingDateTime, row.PassedHouseThirdReadingDateTime,
    row.PassedSenateFirstReadingDateTime, row.PassedSenateSecondReadingDateTime, row.PassedSenateThirdReadingDateTime,
    row.ReceivedRoyalAssentDateTime,
  ].map(officialDate).filter(Boolean).sort();

  const d = detail || {};
  const sponsorName = text(d.SponsorPersonName);
  const url = billPageUrl(ctx.session, numberCode);
  const originatingChamber = row.IsSenateBill ? 'Senate' : row.IsHouseBill ? 'House of Commons' : null;

  return {
    id: docIdFor(ctx.session, numberCode),
    country: 'CA',
    jurisdiction: 'CA',
    officialSource: OFFICIAL_SOURCE,
    parliament: row.ParliamentNumber,
    session: row.SessionNumber,
    parliamentSession: ctx.session,
    billNumber: numberCode,
    sourceId: numberCode,
    legisinfoId: row.Id,
    title: shortTitle || longTitle,
    shortTitle,
    longTitle,
    status,
    statusCategory: cat.category,
    latestStage: text(row.LatestCompletedMajorStageNameEn),
    billType: text(row.BillDocumentTypeNameEn),
    originatingChamber,
    sponsor: sponsorName
      ? { name: sponsorName, constituency: text(d.SponsorConstituencyNameEn), title: text(d.SponsorAffiliationTitleEn) }
      : null,
    introducedDate: firstReading,
    latestStageDate: activity.length ? activity[activity.length - 1] : null,
    royalAssentDate: officialDate(row.ReceivedRoyalAssentDateTime),
    hasLegislativeSummary: d.IsFullLegislativeSummaryAvailable === true || !!text(d.ShortLegislativeSummaryEn),
    stages: normalizeStages(detail, originatingChamber),
    publications: normalizePublications(detail, ctx.session, numberCode),
    url,
    sourceUrl: url,
    data_source: {
      name: 'LEGISinfo',
      publisher: 'Library of Parliament, Parliament of Canada',
      url: `${LEGISINFO_BASE}/bills`,
    },
    data_source_retrieved_at: ctx.retrievedAt,
    last_updated: ctx.retrievedAt,
  };
}

/** @returns {{ errors: string[], warnings: string[] }} — errors make the record unfit to write. */
function validateBillDoc(doc, { session } = {}) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  if (!doc || typeof doc !== 'object') return { errors: ['not an object'], warnings };

  const want = session ? parseSession(session) : null;
  const idm = DOC_ID_RE.exec(String(doc.id || ''));
  if (!idm) err(`document id "${doc.id}" is not legisinfo-<parliament>-<session>-<c|s>-<number>`);
  const nm = NUMBER_CODE_RE.exec(String(doc.billNumber || ''));
  if (!nm) err(`bill number "${doc.billNumber}" is not C-<n> or S-<n>`);
  if (idm && nm && (idm[3] !== nm[1].toLowerCase() || Number(idm[4]) !== Number(nm[2]))) err('document id and bill number disagree');
  if (idm && (Number(idm[1]) !== doc.parliament || Number(idm[2]) !== doc.session)) err('document id and parliament/session disagree');
  if (want && (doc.parliament !== want.parliament || doc.session !== want.session)) err(`parliament/session ${doc.parliament}-${doc.session} is not the requested ${session}`);
  if (doc.parliamentSession !== `${doc.parliament}-${doc.session}`) err('parliamentSession disagrees with parliament/session');
  if (doc.officialSource !== OFFICIAL_SOURCE) err('officialSource must be "legisinfo"');
  if (doc.country !== 'CA' || doc.jurisdiction !== 'CA') err('country and jurisdiction must be "CA"');
  if (!Number.isInteger(doc.legisinfoId) || doc.legisinfoId <= 0) err('legisinfoId must be a positive integer');
  if (!text(doc.title)) err('title is missing');
  if (!text(doc.longTitle)) err('longTitle is missing');
  if (!text(doc.status)) err('status is missing');
  if (!['House of Commons', 'Senate'].includes(doc.originatingChamber)) err('originatingChamber is missing');
  if (idm && nm && doc.originatingChamber && ((nm[1] === 'C') !== (doc.originatingChamber === 'House of Commons'))) err('bill prefix and originating chamber disagree');
  if (statusCategory(doc.status).category !== doc.statusCategory) err('statusCategory is not the deterministic mapping of status');
  if (doc.statusCategory === 'other') warnings.push(`unrecognised official status "${doc.status}" (stored as category "other")`);

  // Source link: official host, exact path for this bill, and url === sourceUrl.
  try {
    const u = new URL(doc.url);
    const expected = idm ? billPageUrl(`${idm[1]}-${idm[2]}`, `${idm[3]}-${idm[4]}`) : null;
    if (u.protocol !== 'https:' || u.hostname !== LEGISINFO_HOST) err('source link is not an https parl.ca link');
    if (expected && doc.url !== expected) err('source link does not point at this bill');
    if (doc.sourceUrl !== doc.url) err('sourceUrl and url differ');
  } catch (_) {
    err('source link is not a valid URL');
  }

  // Dates: ISO days, not in the future, in order.
  const today = new Date().toISOString().slice(0, 10);
  for (const f of ['introducedDate', 'latestStageDate', 'royalAssentDate']) {
    if (doc[f] == null) continue;
    if (!ISO_DATE_RE.test(doc[f])) err(`${f} is not YYYY-MM-DD`);
    else if (doc[f] > today) err(`${f} is in the future`);
  }
  if (doc.introducedDate && doc.latestStageDate && doc.latestStageDate < doc.introducedDate) err('latestStageDate is before introducedDate');
  if (doc.statusCategory === 'royal_assent' && !doc.royalAssentDate) warnings.push('status says royal assent but no royal assent date was supplied');
  if (doc.royalAssentDate && doc.statusCategory !== 'royal_assent') err('royal assent date present but status is not "Royal assent received"');
  if (!doc.introducedDate) warnings.push('no first-reading date supplied');
  if (!doc.sponsor) warnings.push('no sponsor supplied by LEGISinfo');

  // Legislative history and bill-text versions (optional: records written before they existed have neither).
  if (doc.stages != null) {
    if (!Array.isArray(doc.stages)) err('stages must be a list');
    else {
      if (doc.stages.length > MAX_STAGES) err(`stages lists ${doc.stages.length} entries (maximum ${MAX_STAGES})`);
      doc.stages.forEach((s, i) => {
        const keys = s && typeof s === 'object' ? Object.keys(s).sort().join(',') : '';
        if (keys !== 'chamber,date,stage,state') { err(`stage ${i + 1} has unexpected fields`); return; }
        if (!CHAMBERS.includes(s.chamber)) err(`stage ${i + 1} has an unknown chamber`);
        if (!text(s.stage)) err(`stage ${i + 1} has no name`);
        if (s.state != null && !text(s.state)) err(`stage ${i + 1} has an empty state`);
        if (s.date != null && !ISO_DATE_RE.test(s.date)) err(`stage ${i + 1} date is not YYYY-MM-DD`);
        else if (s.date != null && s.date > today) err(`stage ${i + 1} date is in the future`);
      });
    }
  }
  if (doc.publications != null) {
    if (!Array.isArray(doc.publications)) err('publications must be a list');
    else {
      if (doc.publications.length > MAX_PUBLICATIONS) err(`publications lists ${doc.publications.length} entries (maximum ${MAX_PUBLICATIONS})`);
      doc.publications.forEach((p, i) => {
        const keys = p && typeof p === 'object' ? Object.keys(p).sort().join(',') : '';
        if (keys !== 'type,url') { err(`publication ${i + 1} has unexpected fields`); return; }
        if (!text(p.type)) err(`publication ${i + 1} has no type`);
        if (p.url != null) {
          if (!PUBLICATION_URL_RE.test(p.url)) err(`publication ${i + 1} link is not a parl.ca bill-text address`);
          else if (doc.billNumber && !p.url.includes(`/${doc.parliamentSession}/bill/${doc.billNumber}/`)) err(`publication ${i + 1} link is for another bill`);
        }
      });
    }
  }

  // Only these keys may exist (nothing generated, nothing unvetted).
  const allowed = new Set([
    'id', 'country', 'jurisdiction', 'officialSource', 'parliament', 'session', 'parliamentSession', 'billNumber', 'sourceId',
    'legisinfoId', 'title', 'shortTitle', 'longTitle', 'status', 'statusCategory', 'latestStage', 'billType', 'originatingChamber',
    'sponsor', 'introducedDate', 'latestStageDate', 'royalAssentDate', 'hasLegislativeSummary', 'stages', 'publications', 'url',
    'sourceUrl', 'data_source', 'data_source_retrieved_at', 'last_updated', 'data_refresh',
  ]);
  for (const k of Object.keys(doc)) if (!allowed.has(k)) err(`unexpected field "${k}"`);
  return { errors, warnings };
}

/** Run-level checks over the whole list feed. Returns problems that make the whole run unfit. */
function validateFeed(rows, { session, minBills = 20 } = {}) {
  const errors = [];
  const want = parseSession(session);
  if (!Array.isArray(rows)) return ['the list feed is not an array'];
  if (rows.length < minBills) errors.push(`the list feed has only ${rows.length} bills (minimum ${minBills}); refusing to treat it as complete`);
  const codes = new Set();
  const ids = new Set();
  for (const r of rows) {
    if (r.ParliamentNumber !== want.parliament || r.SessionNumber !== want.session) errors.push(`bill ${r.NumberCode} belongs to ${r.ParliamentNumber}-${r.SessionNumber}, not ${session}`);
    if (codes.has(r.NumberCode)) errors.push(`duplicate bill number ${r.NumberCode}`);
    if (ids.has(r.Id)) errors.push(`duplicate LEGISinfo id ${r.Id}`);
    codes.add(r.NumberCode); ids.add(r.Id);
  }
  return errors;
}

/** The detail record must be the same bill as the list row (this is what proves the source link resolves to the right bill). */
function detailMatchesRow(row, detail) {
  const problems = [];
  if (!detail) return ['detail record missing'];
  if (detail.Id !== row.Id) problems.push('detail Id differs from list Id');
  if (detail.NumberCode !== row.NumberCode) problems.push('detail bill number differs from list bill number');
  if (detail.ParliamentNumber !== row.ParliamentNumber || detail.SessionNumber !== row.SessionNumber) problems.push('detail parliament/session differs');
  if ((detail.LongTitleEn || '') !== (row.LongTitleEn || '')) problems.push('detail title differs from list title');
  return problems;
}

/** Stable JSON (sorted keys) of a doc without volatile fields. */
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonicalize(value[k])]));
  }
  return value;
}
function stableDoc(doc) {
  const copy = { ...doc };
  for (const f of VOLATILE_FIELDS) delete copy[f];
  return canonicalize(copy);
}
const fingerprint = (doc) => crypto.createHash('sha256').update(JSON.stringify(stableDoc(doc))).digest('hex');

function changedFields(stored, proposed) {
  const a = stableDoc(stored || {});
  const b = stableDoc(proposed || {});
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();
}

/** The hash a reviewer approves: ids and fingerprints of every proposed document, in id order. */
function planHash(docs) {
  const lines = docs.map((d) => `${d.id}:${fingerprint(d)}`).sort();
  return crypto.createHash('sha256').update(lines.join('\n')).digest('hex');
}

module.exports = {
  LEGISINFO_HOST, LEGISINFO_BASE, OFFICIAL_SOURCE, DOC_ID_RE, VOLATILE_FIELDS, PUBLICATION_URL_RE,
  parseSession, listUrl, billPageUrl, billDetailUrl, docIdFor, toVoteId, voteIdForDoc,
  statusCategory, officialDate, normalizeStages, normalizePublications, normalizeBill, validateBillDoc, validateFeed, detailMatchesRow,
  stableDoc, fingerprint, changedFields, planHash,
};
