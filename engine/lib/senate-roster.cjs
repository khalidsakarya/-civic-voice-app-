/**
 * Deterministic parsing, normalisation and validation of the official Senate of Canada roster (sitting senators).
 *
 * Source (public, no key): the senators list served to https://sencanada.ca/en/senators/ by
 *   https://sencanada.ca/umbraco/surface/SenatorsAjax/GetSenators?displayFor=senatorslist&Lang=en
 * plus each senator's official page https://sencanada.ca/en/senators/<slug>/, which carries the Senate's numeric
 * `senatorId` (the stable identifier; slugs can change with a name).
 *
 * Every stored field is copied or mechanically derived from those pages; nothing is generated and nothing is inferred.
 * No photographs, biographies, contact details or gender are stored. Group labels come from the official page itself.
 *
 * Document id `members/ca-sen-<senatorId>`; explicit vote identifier `ca-senator:<senatorId>` (stable across name changes;
 * no civic vote existed for any senator when this pipeline was introduced). Pure module: no network, no Firestore.
 */

'use strict';

const L = require('./legisinfo.cjs'); // fingerprint / planHash / changedFields (shared, identical semantics)

const SENATE_HOST = 'https://sencanada.ca';
const ROSTER_URL = `${SENATE_HOST}/umbraco/surface/SenatorsAjax/GetSenators?displayFor=senatorslist&Lang=en`;
const SENATORS_PAGE = `${SENATE_HOST}/en/senators/`;
const PROFILE_URL = (slug) => `${SENATE_HOST}/en/senators/${slug}/`;
const OFFICIAL_SOURCE = 'sencanada';
const DOC_ID_RE = /^ca-sen-(\d{1,9})$/;
const VOTE_ID_RE = /^ca-senator:(\d{1,9})$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Fixed Senate seats per province/territory (Constitution Act, 1867, ss. 21-22): 105 in total. */
const SEATS_BY_PROVINCE_CODE = Object.freeze({
  ON: 24, QC: 24, NS: 10, NB: 10, PE: 4, MB: 6, BC: 6, SK: 6, AB: 6, NL: 6, YT: 1, NT: 1, NU: 1,
});
const PROVINCE_NAMES = Object.freeze({
  ON: 'Ontario', QC: 'Quebec', NS: 'Nova Scotia', NB: 'New Brunswick', PE: 'Prince Edward Island', MB: 'Manitoba',
  BC: 'British Columbia', SK: 'Saskatchewan', AB: 'Alberta', NL: 'Newfoundland and Labrador', YT: 'Yukon',
  NT: 'Northwest Territories', NU: 'Nunavut',
});
const TOTAL_SEATS = 105;
/** Below this the page is treated as truncated or broken, not as a mass vacancy (lowest in recent decades: ~80). */
const MIN_SENATORS = 70;
const EXPECTED_HEADERS = ['Name', 'Affiliation', 'Province (Designation)', 'Date of nomination', 'Date of retirement', 'Appointed on the advice of'];

const decodeHtml = (s) => String(s)
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const cellText = (html) => decodeHtml(String(html).replace(/<sup[\s\S]*?<\/sup>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const attr = (attrs, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(` ${attrs}`); return m ? decodeHtml(m[1]) : null; };

/** Lower-case, accent-free, punctuation-free text (matching only; never stored). */
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[—–-]/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Parses the official list fragment. Throws (the whole run is refused) if the structure is not exactly the expected one.
 * @returns {{ rows: object[], groups: Record<string,string>, provinces: Record<string,string> }}
 */
function parseRosterHtml(html) {
  if (typeof html !== 'string') throw new Error('not the Senate senators list');
  const tables = html.match(/<table\b[^>]*\bid="senator-list-view-table"[^>]*>[\s\S]*?<\/table>/g) || [];
  if (tables.length !== 1) throw new Error(`not the Senate senators list (expected one senator-list-view-table, found ${tables.length})`);
  const table = tables[0];
  const thead = (/<thead>([\s\S]*?)<\/thead>/.exec(table) || [])[1] || '';
  const headers = [...thead.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) => cellText(m[1]));
  if (JSON.stringify(headers) !== JSON.stringify(EXPECTED_HEADERS)) throw new Error(`unexpected list columns: ${headers.join(' | ')}`);

  // Official labels from the page's own filter list (affiliation and province/territory names).
  const options = [...html.matchAll(/<option\s+value="(aff|province)-([^"]*)"\s*>([\s\S]*?)<\/option>/g)];
  const groups = {};
  const provinces = {};
  for (const [, kind, raw, label] of options) {
    if (kind === 'aff') groups[raw.replace(/-$/, '')] = cellText(label);
    else provinces[raw] = cellText(label);
  }
  if (!Object.keys(groups).length) throw new Error('the official affiliation labels are missing');

  const tbody = (/<tbody>([\s\S]*?)<\/tbody>/.exec(table) || [])[1];
  if (tbody == null) throw new Error('the senators list has no body');
  const trs = [...tbody.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
  const rows = trs.map((tr, i) => {
    const tds = [...tr.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/g)].map((m) => ({ attrs: m[1], html: m[2], text: cellText(m[2]) }));
    if (tds.length !== 6) throw new Error(`row ${i + 1}: expected 6 cells, found ${tds.length}`);
    const links = [...tds[0].html.matchAll(/<a\s+href="\/en\/senators\/([^"/]+)\/"\s*>([\s\S]*?)<\/a>/g)];
    const dates = (s) => (s.match(/\d{4}-\d{2}-\d{2}/g) || []);
    return {
      listName: tds[0].text,
      slug: links.length === 1 ? links[0][1] : null,
      linkText: links.length === 1 ? cellText(links[0][2]) : null,
      affiliationCode: (/^aff-(.+)-$/.exec(attr(tds[1].attrs, 'data-search') || '') || [])[1] || null,
      affiliationText: tds[1].text,
      provinceCode: (/^province-([A-Z]{2})$/.exec(attr(tds[2].attrs, 'data-search') || '') || [])[1] || null,
      provinceText: tds[2].text,
      nominationDates: dates(tds[3].text),
      retirementDates: dates(tds[4].text),
      advisedBy: tds[5].text,
    };
  });
  return { rows, groups, provinces };
}

/** "Harder, Peter, P.C." -> { lastName: 'Harder', firstName: 'Peter', postNominal: 'P.C.' } */
function splitListName(listName) {
  const pc = /,\s*P\.C\.$/.test(listName);
  const base = listName.replace(/,\s*P\.C\.$/, '');
  const parts = base.split(',').map((s) => s.trim());
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { lastName: parts[0], firstName: parts[1], postNominal: pc ? 'P.C.' : null, sortName: base };
}

/** The Senate's numeric identifier on an official senator page. Throws unless exactly one distinct id is present. */
function parseSenatorId(profileHtml) {
  const ids = new Set([...String(profileHtml).matchAll(/(?:&quot;|")senatorId(?:&quot;|"):(\d{1,9})\b/g)].map((m) => Number(m[1])));
  if (ids.size !== 1) throw new Error(`expected one senatorId on the senator page, found ${ids.size}`);
  return [...ids][0];
}

/** The senator page's <title> ("Senator Charles S. Adler"), used only as an identity cross-check. */
const profileTitle = (profileHtml) => { const m = /<title>([\s\S]*?)<\/title>/.exec(String(profileHtml)); return m ? cellText(m[1]) : ''; };

/**
 * @param {object} row parsed list row
 * @param {{ senatorId: number, groups: object, retrievedAt: string }} ctx
 * @returns {{ doc: object|null, errors: string[] }}
 */
function normalizeSenator(row, ctx) {
  const errors = [];
  const n = splitListName(row.listName || '');
  if (!n) errors.push(`name "${row.listName}" is not "Last, First"`);
  if (!row.slug || !SLUG_RE.test(row.slug)) errors.push(`missing or malformed senator page link (${row.slug})`);
  if (row.linkText !== row.listName) errors.push('the link text differs from the name cell');
  if (!row.affiliationCode || row.affiliationCode !== row.affiliationText) errors.push(`affiliation code/text disagree (${row.affiliationCode} / ${row.affiliationText})`);
  else if (!ctx.groups[row.affiliationCode]) errors.push(`affiliation "${row.affiliationCode}" has no official label on the page`);
  const provinceName = PROVINCE_NAMES[row.provinceCode];
  if (!provinceName) errors.push(`unknown province/territory code "${row.provinceCode}"`);
  else if (row.provinceText.replace(/\s*\([^)]*\)$/, '') !== provinceName) errors.push(`province text "${row.provinceText}" does not match ${row.provinceCode}`);
  if (row.nominationDates.length !== 1) errors.push('expected exactly one nomination date');
  if (row.retirementDates.length !== 1) errors.push('expected exactly one retirement date');
  if (!row.advisedBy) errors.push('"appointed on the advice of" is missing');
  if (!Number.isInteger(ctx.senatorId) || ctx.senatorId <= 0) errors.push('senatorId is missing');
  if (errors.length) return { doc: null, errors };
  const id = ctx.senatorId;
  return {
    errors,
    doc: {
      id: `ca-sen-${id}`,
      jurisdiction: 'CA',
      chamber: 'Senate',
      officialSource: OFFICIAL_SOURCE,
      senatorId: id,
      slug: row.slug,
      name: `${n.firstName} ${n.lastName}`,
      firstName: n.firstName,
      lastName: n.lastName,
      sortName: n.sortName,
      postNominal: n.postNominal,
      province: provinceName,
      provinceCode: row.provinceCode,
      affiliation: row.affiliationCode,
      affiliationName: ctx.groups[row.affiliationCode],
      nominationDate: row.nominationDates[0],
      retirementDate: row.retirementDates[0],
      advisedBy: row.advisedBy,
      status: 'sitting',
      sourceUrl: PROFILE_URL(row.slug),
      voteId: `ca-senator:${id}`,
      data_source: {
        name: 'Senate of Canada: senators',
        publisher: 'Senate of Canada',
        url: SENATORS_PAGE,
        note: 'Not an official version. Reuse terms are being confirmed with the Senate of Canada.',
      },
      data_source_retrieved_at: ctx.retrievedAt,
      last_updated: ctx.retrievedAt,
    },
  };
}

const ALLOWED_FIELDS = new Set(['id', 'jurisdiction', 'chamber', 'officialSource', 'senatorId', 'slug', 'name', 'firstName', 'lastName',
  'sortName', 'postNominal', 'province', 'provinceCode', 'affiliation', 'affiliationName', 'nominationDate', 'retirementDate',
  'advisedBy', 'status', 'sourceUrl', 'voteId', 'data_source', 'data_source_retrieved_at', 'last_updated']);

/** @returns {{ errors: string[], warnings: string[] }} */
function validateSenatorDoc(doc, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  const m = DOC_ID_RE.exec(String(doc && doc.id));
  if (!m) err(`document id "${doc && doc.id}" is not ca-sen-<senatorId>`);
  if (m && Number(m[1]) !== doc.senatorId) err('document id and senatorId disagree');
  if (doc.officialSource !== OFFICIAL_SOURCE) err('officialSource must be "sencanada"');
  if (doc.jurisdiction !== 'CA' || doc.chamber !== 'Senate') err('jurisdiction/chamber must be CA / Senate');
  for (const f of ['name', 'firstName', 'lastName', 'sortName', 'affiliation', 'affiliationName', 'advisedBy']) if (!doc[f] || typeof doc[f] !== 'string') err(`${f} is missing`);
  if (doc.postNominal !== null && doc.postNominal !== 'P.C.') err('postNominal must be null or "P.C."');
  if (PROVINCE_NAMES[doc.provinceCode] !== doc.province) err(`province "${doc.province}" / code "${doc.provinceCode}" are not a Senate division`);
  if (!SLUG_RE.test(String(doc.slug))) err('slug is malformed');
  if (!ISO_DAY.test(String(doc.nominationDate))) err('nomination date is missing');
  else if (doc.nominationDate > today) err('nomination date is in the future');
  if (!ISO_DAY.test(String(doc.retirementDate))) err('retirement date is missing');
  else if (doc.retirementDate <= doc.nominationDate) err('retirement date is not after the nomination date');
  else if (doc.retirementDate < today) warnings.push(`retirement date ${doc.retirementDate} has passed but the senator is still listed`);
  if (doc.status !== 'sitting') err('status must be "sitting"');
  if (doc.sourceUrl !== PROFILE_URL(doc.slug)) err('source link is not the official senator page');
  if (doc.voteId !== `ca-senator:${doc.senatorId}`) err('voteId must be ca-senator:<senatorId>');
  for (const k of Object.keys(doc)) if (!ALLOWED_FIELDS.has(k)) err(`unexpected field "${k}"`);
  return { errors, warnings };
}

/** Roster-level checks: the whole run is refused if any fail. */
function validateRoster(rows, docs) {
  const errors = [];
  if (!Array.isArray(rows)) return ['the list is not a list'];
  if (rows.length < MIN_SENATORS || rows.length > TOTAL_SEATS) errors.push(`the list has ${rows.length} senators (expected ${MIN_SENATORS}..${TOTAL_SEATS}); refusing to treat it as complete`);
  const slugs = new Set(); const perProv = {};
  for (const r of rows) {
    if (r.slug && slugs.has(r.slug)) errors.push(`duplicate senator page ${r.slug}`);
    slugs.add(r.slug);
    perProv[r.provinceCode] = (perProv[r.provinceCode] || 0) + 1;
  }
  for (const [p, n] of Object.entries(perProv)) if (SEATS_BY_PROVINCE_CODE[p] != null && n > SEATS_BY_PROVINCE_CODE[p]) errors.push(`${p}: ${n} senators for ${SEATS_BY_PROVINCE_CODE[p]} seats`);
  const ids = new Map(); const voteIds = new Map();
  for (const d of docs || []) {
    if (ids.has(d.senatorId)) errors.push(`senatorId ${d.senatorId} is used by ${ids.get(d.senatorId)} and ${d.slug}`);
    ids.set(d.senatorId, d.slug);
    if (voteIds.has(d.voteId)) errors.push(`voteId collision: ${d.voteId}`);
    voteIds.set(d.voteId, d.id);
  }
  return errors;
}

function seatSummary(docs) {
  const perProv = {};
  docs.forEach((d) => { perProv[d.provinceCode] = (perProv[d.provinceCode] || 0) + 1; });
  const vacantByProvince = Object.fromEntries(Object.entries(SEATS_BY_PROVINCE_CODE).map(([p, s]) => [p, s - (perProv[p] || 0)]).filter(([, v]) => v > 0));
  return { totalSeats: TOTAL_SEATS, sitting: docs.length, vacant: TOTAL_SEATS - docs.length, vacantByProvince };
}

function groupCounts(docs) {
  const out = {};
  docs.forEach((d) => { out[d.affiliation] = (out[d.affiliation] || 0) + 1; });
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * A stored official senator no longer on the list: kept (never deleted, votes untouched); only its status becomes "former".
 * This entry is what the plan hash covers for that document.
 */
const departureEntry = (stored) => ({ id: stored.id, change: 'departure', senatorId: stored.senatorId ?? null, slug: stored.slug || null, name: stored.name || null, status: 'former' });

/** @returns {string[]} problems with a departure entry of a plan */
function validateDeparture(dep) {
  const errors = [];
  const m = DOC_ID_RE.exec(String(dep && dep.id));
  if (!m) errors.push(`departure id "${dep && dep.id}" is not ca-sen-<senatorId>`);
  if (m && Number(m[1]) !== dep.senatorId) errors.push('departure id and senatorId disagree');
  if (dep.change !== 'departure' || dep.status !== 'former') errors.push('a departure may only set status "former"');
  if (!SLUG_RE.test(String(dep.slug))) errors.push('departure slug is malformed');
  for (const k of Object.keys(dep || {})) if (!['id', 'change', 'senatorId', 'slug', 'name', 'status'].includes(k)) errors.push(`unexpected departure field "${k}"`);
  return errors;
}

/** The hash a reviewer approves: every proposed sitting record plus every proposed departure. */
const planHash = (docs, departures = []) => L.planHash([...docs, ...departures]);

module.exports = {
  SENATE_HOST, ROSTER_URL, SENATORS_PAGE, PROFILE_URL, OFFICIAL_SOURCE, DOC_ID_RE, VOTE_ID_RE, SLUG_RE,
  SEATS_BY_PROVINCE_CODE, PROVINCE_NAMES, TOTAL_SEATS, MIN_SENATORS, EXPECTED_HEADERS, ALLOWED_FIELDS,
  decodeHtml, cellText, fold, parseRosterHtml, splitListName, parseSenatorId, profileTitle, normalizeSenator,
  validateSenatorDoc, validateRoster, seatSummary, groupCounts, departureEntry, validateDeparture, planHash,
  fingerprint: L.fingerprint, changedFields: L.changedFields,
};
