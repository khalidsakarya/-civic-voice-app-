/**
 * Deterministic parsing, cross-checking and validation of the official federal ministry (Prime Minister, ministers and
 * Secretaries of State).
 *
 * Sources (public, no key):
 *   - House of Commons "Current Ministry" XML  https://www.ourcommons.ca/members/en/ministries/xml
 *       identity: the House PersonId (the same id as `members/ca-mp-<PersonId>`), official names, honorific, province,
 *       the House's title for each person and the date that title started.
 *   - Office of the Prime Minister, Cabinet     https://www.pm.gc.ca/en/cabinet
 *       cabinet membership, the full official titles (the House lists one title per person) and the order of precedence.
 *   - Office of the Prime Minister, Secretaries of State  https://www.pm.gc.ca/en/secretaries-state
 *       Secretaries of State (members of the ministry, not of cabinet), their titles and order.
 *
 * The three sources must describe exactly the same people, or the whole run is refused. Every stored field is copied or
 * mechanically derived from them; nothing is generated or inferred (no departments, biographies, photographs or contact
 * details). Document id `ministers/ca-min-<PersonId>`. Ministers carry NO vote identifier: civic opinion about a person stays
 * on their MP record (`ca-mp:...`) and the Prime Minister's office vote stays `ca-pm`. Pure module: no network, no Firestore.
 */

'use strict';

const L = require('./legisinfo.cjs'); // fingerprint / planHash / changedFields (shared, identical semantics)
const MP = require('./mp-roster.cjs'); // decodeXml / fold / nameKey / MEMBER_PAGE (same House identifiers)

const HOC_MINISTRY_XML_URL = 'https://www.ourcommons.ca/members/en/ministries/xml';
const HOC_MINISTRY_PAGE = 'https://www.ourcommons.ca/members/en/ministries';
const PM_CABINET_URL = 'https://www.pm.gc.ca/en/cabinet';
const PM_SOS_URL = 'https://www.pm.gc.ca/en/secretaries-state';
const MEMBER_PAGE = MP.MEMBER_PAGE;
const OFFICIAL_SOURCE = 'ourcommons-ministry';
const COLLECTION = 'ministers';
const DOC_ID_RE = /^ca-min-(\d{1,9})$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ROLES = Object.freeze(['prime_minister', 'minister', 'secretary_of_state']);
/** Outside this range a source is treated as truncated or broken, never as a mass change of ministry. */
const MIN_MINISTRY = 20;
const MAX_MINISTRY = 70;
const MIN_CABINET = 15;
const HONORIFIC_PREFIX = /^The (Right )?Honourable\s+/;
const PROVINCES = Object.freeze(Object.keys(MP.SEATS_BY_PROVINCE));

const decodeHtml = (s) => MP.decodeXml(String(s)).replace(/&nbsp;/g, ' ').replace(/&rsquo;/g, '’').replace(/&#039;/g, "'");
const textOf = (html) => decodeHtml(String(html).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const fold = MP.fold;
const nameKey = MP.nameKey;
/** Title comparison form: accents, quotes, punctuation and the article "the" ignored. Matching only; never stored. */
const titleKey = (s) => fold(String(s).replace(/[’‘]/g, "'")).replace(/\bthe\b/g, ' ').replace(/\s+/g, ' ').trim();

/** House "Current Ministry" XML -> raw rows. Throws (whole run refused) unless it is exactly the expected document. */
function parseMinistryXml(xml) {
  if (typeof xml !== 'string' || !/<ArrayOfMinister[\s>]/.test(xml)) throw new Error('not the House of Commons Current Ministry feed');
  const blocks = [...xml.matchAll(/<Minister>([\s\S]*?)<\/Minister>/g)].map((m) => m[1]);
  if (!blocks.length) throw new Error('the Current Ministry feed lists nobody');
  return blocks.map((b, i) => {
    const get = (tag) => {
      if (new RegExp(`<${tag}[^>]*xsi:nil="true"[^>]*/>`).test(b) || new RegExp(`<${tag}\\s*/>`).test(b)) return null;
      const all = [...b.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))];
      if (all.length > 1) throw new Error(`ministry entry ${i + 1}: element ${tag} appears ${all.length} times`);
      const v = all.length ? MP.decodeXml(all[0][1]).trim() : null;
      return v === '' ? null : v;
    };
    return {
      PersonId: get('PersonId'), OrderOfPrecedence: get('OrderOfPrecedence'), PersonShortHonorific: get('PersonShortHonorific'),
      PersonOfficialFirstName: get('PersonOfficialFirstName'), PersonOfficialLastName: get('PersonOfficialLastName'),
      Title: get('Title'), ProvinceTerritoryName: get('ProvinceTerritoryName'), FromDateTime: get('FromDateTime'), ToDateTime: get('ToDateTime'),
    };
  });
}

/**
 * pm.gc.ca list page (Cabinet or Secretaries of State) -> [{ position, listedName, name, honourable, title }].
 * Every listed card must carry exactly one name and one role and be marked published; otherwise the run is refused.
 */
function parsePmListPage(html, label) {
  if (typeof html !== 'string') throw new Error(`not the pm.gc.ca ${label} page`);
  const items = [...html.matchAll(/<li\s+class="([^"]*\bminister-row\b[^"]*)"\s*>([\s\S]*?)<\/li>/g)];
  if (!items.length) throw new Error(`the pm.gc.ca ${label} page lists nobody (layout changed?)`);
  return items.map(([, cls, body], i) => {
    if (!/\bpublished-yes\b/.test(cls)) throw new Error(`pm.gc.ca ${label}, card ${i + 1}: not marked published`);
    const names = [...body.matchAll(/<div\s+class="name"\s*>([\s\S]*?)<\/div>/g)].map((m) => textOf(m[1]));
    const roles = [...body.matchAll(/<div\s+class="role"\s*>([\s\S]*?)<\/div>/g)].map((m) => textOf(m[1]));
    if (names.length !== 1 || roles.length !== 1 || !names[0] || !roles[0]) throw new Error(`pm.gc.ca ${label}, card ${i + 1}: expected one name and one role`);
    const pre = HONORIFIC_PREFIX.exec(names[0]);
    return { position: i + 1, listedName: names[0], name: names[0].replace(HONORIFIC_PREFIX, ''), honourable: pre ? (pre[1] ? 'The Right Honourable' : 'The Honourable') : null, title: roles[0] };
  });
}

const officialDay = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 10) : null);

/**
 * Cross-checks the three sources and builds the proposed documents.
 * Roster-level problems (different people, duplicates, broken order, no single Prime Minister) throw: no partial plan.
 * @returns {{ docs: object[], rejected: object[], warnings: object[], sourceComparison: object[] }}
 */
function buildMinistry({ rows, cabinet, secretaries, retrievedAt, today }) {
  const errors = [];
  if (!Array.isArray(rows) || rows.length < MIN_MINISTRY || rows.length > MAX_MINISTRY) errors.push(`the House feed lists ${rows && rows.length} people (expected ${MIN_MINISTRY}..${MAX_MINISTRY}); refusing to treat it as complete`);
  if (!Array.isArray(cabinet) || cabinet.length < MIN_CABINET) errors.push(`the pm.gc.ca Cabinet page lists ${cabinet && cabinet.length} people (expected at least ${MIN_CABINET})`);
  if (!Array.isArray(secretaries)) errors.push('the pm.gc.ca Secretaries of State page was not parsed');
  if (errors.length) throw new Error(`The official ministry failed validation: ${errors.join('; ')}`);

  // House feed: unique ids and names, current entries only, order 1..N without gaps, exactly one Prime Minister, first.
  const ids = new Set(); const keys = new Map(); const orders = [];
  for (const r of rows) {
    if (!/^\d{1,9}$/.test(String(r.PersonId))) errors.push(`invalid PersonId "${r.PersonId}"`);
    if (ids.has(r.PersonId)) errors.push(`PersonId ${r.PersonId} is listed twice`);
    ids.add(r.PersonId);
    const k = nameKey(`${r.PersonOfficialFirstName} ${r.PersonOfficialLastName}`);
    if (keys.has(k)) errors.push(`two people share the name key ${k} (${keys.get(k)} and ${r.PersonId})`);
    keys.set(k, r.PersonId);
    if (r.ToDateTime) errors.push(`PersonId ${r.PersonId} has an end date in the current ministry`);
    orders.push(Number(r.OrderOfPrecedence));
  }
  const sorted = [...orders].sort((a, b) => a - b);
  if (sorted.some((o, i) => o !== i + 1)) errors.push(`House order of precedence is not 1..${rows.length} without gaps or repeats`);
  const pms = rows.filter((r) => r.Title === 'Prime Minister');
  if (pms.length !== 1) errors.push(`expected exactly one Prime Minister in the House feed, found ${pms.length}`);
  else if (Number(pms[0].OrderOfPrecedence) !== 1) errors.push('the Prime Minister is not first in the House order of precedence');

  // pm.gc.ca pages: unique names, the Prime Minister first on the Cabinet page, nobody on both pages.
  const pmIndex = new Map();
  for (const [list, kind] of [[cabinet, 'cabinet'], [secretaries, 'secretary_of_state']]) {
    for (const p of list) {
      const k = nameKey(p.name);
      if (pmIndex.has(k)) errors.push(`${p.name} is listed twice on pm.gc.ca (${pmIndex.get(k).kind} and ${kind})`);
      pmIndex.set(k, { ...p, kind });
    }
  }
  if (!cabinet.length || cabinet[0].title !== 'Prime Minister of Canada' || cabinet[0].honourable !== 'The Right Honourable') errors.push('the pm.gc.ca Cabinet page does not start with the Prime Minister of Canada');
  for (const s of secretaries) if (!/^Secretary of State \(.+\)$/.test(s.title)) errors.push(`the Secretaries of State page lists "${s.title}" for ${s.name}`);

  // Same people in both sources (matched on first given name + last surname word, accents ignored).
  const houseKeys = new Set(keys.keys());
  for (const k of pmIndex.keys()) if (!houseKeys.has(k)) errors.push(`${pmIndex.get(k).name} is on pm.gc.ca but not in the House Current Ministry`);
  for (const r of rows) {
    const k = nameKey(`${r.PersonOfficialFirstName} ${r.PersonOfficialLastName}`);
    if (!pmIndex.has(k)) errors.push(`${r.PersonOfficialFirstName} ${r.PersonOfficialLastName} (${r.PersonId}) is in the House Current Ministry but on neither pm.gc.ca page`);
  }
  if (errors.length) throw new Error(`The official ministry failed validation: ${errors.slice(0, 8).join('; ')}${errors.length > 8 ? '; ...' : ''}`);

  const docs = []; const rejected = []; const warnings = []; const sourceComparison = [];
  for (const r of [...rows].sort((a, b) => Number(a.OrderOfPrecedence) - Number(b.OrderOfPrecedence))) {
    const name = `${r.PersonOfficialFirstName} ${r.PersonOfficialLastName}`;
    const pm = pmIndex.get(nameKey(name));
    const inCabinet = pm.kind === 'cabinet';
    const role = inCabinet ? (r.Title === 'Prime Minister' ? 'prime_minister' : 'minister') : 'secretary_of_state';
    const reasons = [];
    if (!fold(pm.name).split(' ').includes(fold(r.PersonOfficialLastName).split(' ').pop())) reasons.push(`pm.gc.ca name "${pm.name}" does not contain the House surname`);
    if (role === 'prime_minister' && pm.position !== 1) reasons.push('the Prime Minister is not first on pm.gc.ca');
    if (role !== 'prime_minister' && pm.title === 'Prime Minister of Canada') reasons.push('pm.gc.ca lists this person as Prime Minister');
    if (!inCabinet && titleKey(pm.title) !== titleKey(r.Title)) reasons.push(`Secretary of State titles differ: House "${r.Title}", pm.gc.ca "${pm.title}"`);
    const titleCheck = titleKey(pm.title) === titleKey(r.Title) ? 'same' : titleKey(pm.title).includes(titleKey(r.Title)) ? 'house-title-within' : 'different';
    if (inCabinet && titleCheck === 'different') warnings.push({ personId: Number(r.PersonId), name, message: `the House title "${r.Title}" is not part of the pm.gc.ca title "${pm.title}"; both are stored, pm.gc.ca is displayed` });
    sourceComparison.push({ personId: Number(r.PersonId), name, pmListedName: pm.listedName, hocOrder: Number(r.OrderOfPrecedence), precedence: pm.position, role, inCabinet, titleHoc: r.Title, title: pm.title, titleCheck });
    if (reasons.length) { rejected.push({ personId: r.PersonId, name, reasons }); continue; }
    const doc = {
      id: `ca-min-${r.PersonId}`,
      jurisdiction: 'CA',
      officialSource: OFFICIAL_SOURCE,
      personId: Number(r.PersonId),
      memberId: `ca-mp-${r.PersonId}`,
      name,
      firstName: r.PersonOfficialFirstName,
      lastName: r.PersonOfficialLastName,
      pmListedName: pm.listedName,
      honorific: r.PersonShortHonorific || null,
      province: r.ProvinceTerritoryName,
      role,
      inCabinet,
      title: pm.title,
      titleHoc: r.Title,
      precedence: pm.position,
      hocOrder: Number(r.OrderOfPrecedence),
      titleStart: officialDay(r.FromDateTime),
      status: 'current',
      sourceUrl: MEMBER_PAGE(r.PersonId),
      pmSourceUrl: inCabinet ? PM_CABINET_URL : PM_SOS_URL,
      data_source: {
        name: 'Federal ministry: House of Commons Current Ministry and the Prime Minister’s Cabinet and Secretaries of State pages',
        publisher: 'House of Commons of Canada; Office of the Prime Minister',
        urls: [HOC_MINISTRY_XML_URL, PM_CABINET_URL, PM_SOS_URL],
        note: 'Not an official version. Titles: Office of the Prime Minister (pm.gc.ca). Reuse terms are being confirmed with the House of Commons.',
      },
      data_source_retrieved_at: retrievedAt,
      last_updated: retrievedAt,
    };
    const v = validateMinisterDoc(doc, { today });
    if (v.errors.length) rejected.push({ personId: r.PersonId, name, reasons: v.errors });
    else docs.push(doc);
  }
  docs.sort((a, b) => a.personId - b.personId);
  return { docs, rejected, warnings, sourceComparison };
}

const ALLOWED_FIELDS = new Set(['id', 'jurisdiction', 'officialSource', 'personId', 'memberId', 'name', 'firstName', 'lastName', 'pmListedName',
  'honorific', 'province', 'role', 'inCabinet', 'title', 'titleHoc', 'precedence', 'hocOrder', 'titleStart', 'status', 'sourceUrl',
  'pmSourceUrl', 'data_source', 'data_source_retrieved_at', 'last_updated']);

/** @returns {{ errors: string[], warnings: string[] }} */
function validateMinisterDoc(doc, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const errors = [];
  const err = (m) => errors.push(m);
  const m = DOC_ID_RE.exec(String(doc && doc.id));
  if (!m) err(`document id "${doc && doc.id}" is not ca-min-<PersonId>`);
  if (m && Number(m[1]) !== doc.personId) err('document id and personId disagree');
  if (doc.memberId !== `ca-mp-${doc.personId}`) err('memberId must be ca-mp-<PersonId>');
  if (doc.officialSource !== OFFICIAL_SOURCE) err(`officialSource must be "${OFFICIAL_SOURCE}"`);
  if (doc.jurisdiction !== 'CA') err('jurisdiction must be CA');
  for (const f of ['name', 'firstName', 'lastName', 'pmListedName', 'title', 'titleHoc']) if (!doc[f] || typeof doc[f] !== 'string') err(`${f} is missing`);
  for (const f of ['name', 'title', 'titleHoc', 'pmListedName']) if (/[<>]/.test(String(doc[f]))) err(`${f} contains markup`);
  if (!['Right Hon.', 'Hon.'].includes(doc.honorific)) err('honorific must be "Right Hon." or "Hon."');
  if (!PROVINCES.includes(doc.province)) err(`unknown province/territory "${doc.province}"`);
  if (!ROLES.includes(doc.role)) err(`role must be one of ${ROLES.join(', ')}`);
  if (doc.inCabinet !== (doc.role !== 'secretary_of_state')) err('inCabinet must be true exactly for the Prime Minister and ministers');
  if ((doc.role === 'prime_minister') !== (doc.titleHoc === 'Prime Minister')) err('only the Prime Minister may have the role prime_minister');
  if (doc.role === 'prime_minister' && (doc.honorific !== 'Right Hon.' || doc.precedence !== 1)) err('the Prime Minister must be "Right Hon." and first in precedence');
  if (doc.role === 'secretary_of_state' && !/^Secretary of State \(.+\)$/.test(String(doc.title))) err('a Secretary of State must have a "Secretary of State (...)" title');
  if (!Number.isInteger(doc.precedence) || doc.precedence < 1) err('precedence must be a positive integer');
  if (!Number.isInteger(doc.hocOrder) || doc.hocOrder < 1) err('hocOrder must be a positive integer');
  if (!ISO_DAY.test(String(doc.titleStart))) err('titleStart is missing');
  else if (doc.titleStart > today) err('titleStart is in the future');
  if (doc.status !== 'current') err('status must be "current"');
  if (doc.sourceUrl !== MEMBER_PAGE(doc.personId)) err('source link is not the official House member page for this PersonId');
  if (doc.pmSourceUrl !== (doc.inCabinet ? PM_CABINET_URL : PM_SOS_URL)) err('pm.gc.ca link does not match the role');
  for (const k of Object.keys(doc)) if (!ALLOWED_FIELDS.has(k)) err(`unexpected field "${k}"`);
  return { errors, warnings: [] };
}

/** Plan-level checks used by the writer (the ingestion applies the same rules while building). */
function validateMinistrySet(docs) {
  const errors = [];
  if (!Array.isArray(docs) || docs.length < MIN_MINISTRY || docs.length > MAX_MINISTRY) errors.push(`the plan has ${docs && docs.length} people; expected ${MIN_MINISTRY}..${MAX_MINISTRY}`);
  const list = docs || [];
  if (list.filter((d) => d.role === 'prime_minister').length !== 1) errors.push('the plan must contain exactly one Prime Minister');
  for (const [field, group] of [['precedence', true], ['precedence', false], ['hocOrder', null]]) {
    const vals = list.filter((d) => group === null || d.inCabinet === group).map((d) => d[field]).sort((a, b) => a - b);
    if (vals.some((v, i) => v !== i + 1)) errors.push(`${field}${group === null ? '' : group ? ' (cabinet)' : ' (Secretaries of State)'} is not 1..${vals.length} without gaps or repeats`);
  }
  return errors;
}

const ministrySummary = (docs) => ({
  total: docs.length,
  cabinet: docs.filter((d) => d.inCabinet).length,
  primeMinister: docs.filter((d) => d.role === 'prime_minister').length,
  ministers: docs.filter((d) => d.role === 'minister').length,
  secretariesOfState: docs.filter((d) => d.role === 'secretary_of_state').length,
});

/** A stored official minister no longer in the ministry: kept (never deleted); only its status becomes "former". */
const departureEntry = (stored) => ({ id: stored.id, change: 'departure', personId: stored.personId ?? null, name: stored.name || null, status: 'former' });

/** @returns {string[]} problems with a departure entry of a plan */
function validateDeparture(dep) {
  const errors = [];
  const m = DOC_ID_RE.exec(String(dep && dep.id));
  if (!m) errors.push(`departure id "${dep && dep.id}" is not ca-min-<PersonId>`);
  if (m && Number(m[1]) !== dep.personId) errors.push('departure id and personId disagree');
  if (dep.change !== 'departure' || dep.status !== 'former') errors.push('a departure may only set status "former"');
  for (const k of Object.keys(dep || {})) if (!['id', 'change', 'personId', 'name', 'status'].includes(k)) errors.push(`unexpected departure field "${k}"`);
  return errors;
}

/** The hash a reviewer approves: every proposed current record plus every proposed departure. */
const planHash = (docs, departures = []) => L.planHash([...docs, ...departures]);

module.exports = {
  HOC_MINISTRY_XML_URL, HOC_MINISTRY_PAGE, PM_CABINET_URL, PM_SOS_URL, MEMBER_PAGE, OFFICIAL_SOURCE, COLLECTION, DOC_ID_RE, ROLES,
  MIN_MINISTRY, MAX_MINISTRY, MIN_CABINET, ALLOWED_FIELDS,
  decodeHtml, textOf, fold, nameKey, titleKey, parseMinistryXml, parsePmListPage, buildMinistry, validateMinisterDoc,
  validateMinistrySet, ministrySummary, departureEntry, validateDeparture, planHash,
  fingerprint: L.fingerprint, changedFields: L.changedFields,
};
