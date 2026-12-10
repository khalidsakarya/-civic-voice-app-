/**
 * Federal government spending by purpose: Statistics Canada table 10-10-0024-01, "Canadian classification of functions
 * of government, by general government component" (Canadian Government Finance Statistics, survey 5218), the
 * "Federal government" component for Canada only. One Firestore document: federal_departments/ca-federal-spending-by-function.
 *
 * Accounting notes (from the table's own footnotes, stored verbatim in the document):
 *   - reference year = the end of the fiscal year closest to December 31st, so reference year 2025 is the federal fiscal
 *     year 2025-26 (April 2025 to March 2026); the original reference year is kept beside the fiscal-year label;
 *   - expense on a government finance statistics basis, excluding acquisitions of non-financial assets and consumption of
 *     fixed capital; not consolidated between public sector components;
 *   - all interest on the public debt is in General public services.
 * The table publishes no total for the component. The document stores the published values only (millions of dollars,
 * as published); it never stores or combines Public Accounts figures.
 *
 * Pure builders are exported separately from the network fetch; nothing here touches Firestore.
 */
'use strict';

const crypto = require('crypto');

const COLLECTION = 'federal_departments';
const DOC_ID = 'ca-federal-spending-by-function';
const KIND = 'federal_spending_by_function';
const JURISDICTION = 'CA-FED-FUNCTIONS';
const OFFICIAL_SOURCE = 'statcan';
const PRODUCT_ID = 10100024;
const WDS_BASE = 'https://www150.statcan.gc.ca/t1/wds/rest';
const TABLE = {
  productId: PRODUCT_ID,
  id: '10-10-0024-01',
  title: 'Canadian classification of functions of government, by general government component',
  url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1010002401',
  doi: 'https://doi.org/10.25318/1010002401-eng',
};
const LICENCE = { name: 'Statistics Canada Open Licence', url: 'https://www.statcan.gc.ca/en/terms-conditions/open-licence' };
const YEARS = 5; // latest N reference years kept
const UNIT = { uomCode: 81, uom: 'Dollars', scalarCode: 6, scalar: 'millions' };
// Footnotes kept verbatim (by Statistics Canada id): reference period, exclusions, consolidation, scope, interest,
// not-elsewhere-classified, 2023 reclassifications of Indigenous programs.
const NOTE_IDS = [1, 2, 3, 5, 6, 8, 9, 10];

// The expected classification: the ten functions (member id, CCOFOG code, name) and the member ids of their
// sub-functions. A change in the published classification blocks the refresh until the code is reviewed.
const FUNCTIONS = [
  [1, '701', 'General public services'], [2, '702', 'Defence'], [3, '703', 'Public order and safety'],
  [4, '704', 'Economic affairs'], [5, '705', 'Environmental protection'], [6, '706', 'Housing and community amenities'],
  [7, '707', 'Health'], [8, '708', 'Recreation, culture and religion'], [9, '709', 'Education'], [10, '710', 'Social protection'],
];
const SUBFUNCTIONS = {
  1: [29, 30, 31, 32, 33, 34], 2: [35, 36, 37, 38], 3: [11, 12, 13, 14, 15], 4: [39, 40, 41, 42, 43, 44], 5: [16, 17, 18, 19, 20],
  6: [45, 46, 47, 48], 7: [49, 50, 51, 52, 53], 8: [21, 22, 23, 24], 9: [25, 26, 27, 28], 10: [54, 55, 56, 57, 58, 59, 60],
};
const MEMBER_IDS = [...FUNCTIONS.map(([id]) => id), ...Object.values(SUBFUNCTIONS).flat()];
const coordinate = (memberId) => `1.1.${memberId}.0.0.0.0.0.0.0`; // Canada . Federal government . function
const SYMBOLS = { 0: null, 1: 'preliminary', 3: 'revised' };
const FETCH_POLICY = { timeoutMs: 120 * 1000, attempts: 3, retryDelayMs: 3000 };
const VOLATILE_FIELDS = ['data_source_retrieved_at', 'last_updated', 'data_refresh'];

/** Statistics Canada reference year (fiscal year ending closest to December 31st) -> federal fiscal year label. */
function referenceYearToFy(year) {
  if (!Number.isInteger(year) || year < 1900 || year > 2999) return null;
  return `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
}

/** Checks that the cube is the expected table, unit and classification. Returns a list of problems (empty = ok). */
function verifyMetadata(meta) {
  const out = [];
  if (!meta || meta.productId !== String(PRODUCT_ID) && meta.productId !== PRODUCT_ID) return ['not table 10-10-0024-01'];
  if (meta.cubeTitleEn !== TABLE.title) out.push(`unexpected table title "${meta.cubeTitleEn}"`);
  if (!/^CURRENT/.test(meta.archiveStatusEn || '')) out.push(`table is not current (${meta.archiveStatusEn})`);
  if (String(meta.frequencyCode) !== '12') out.push('table is not annual');
  const dims = Array.isArray(meta.dimension) ? meta.dimension : [];
  const dim = (pos) => dims.find((d) => d.dimensionPositionId === pos);
  const geo = dim(1);
  const comp = dim(2);
  const fn = dim(3);
  if (!geo || geo.dimensionNameEn !== 'Geography' || !(geo.member || []).some((m) => m.memberId === 1 && m.memberNameEn === 'Canada')) out.push('geography member 1 is not Canada');
  if (!comp || comp.dimensionNameEn !== 'Public sector components' || !(comp.member || []).some((m) => m.memberId === 1 && m.memberNameEn === 'Federal government')) out.push('component member 1 is not Federal government');
  if (!fn || !/functions of government/i.test(fn.dimensionNameEn || '')) { out.push('no functions-of-government dimension'); return out; }
  const members = new Map((fn.member || []).map((m) => [m.memberId, m]));
  if (members.size !== MEMBER_IDS.length) out.push(`expected ${MEMBER_IDS.length} functions and sub-functions, found ${members.size}`);
  for (const [id, code, name] of FUNCTIONS) {
    const m = members.get(id);
    if (!m || m.parentMemberId != null || m.classificationCode !== code || m.memberNameEn !== name) out.push(`function ${code} ${name} is not member ${id}`);
    for (const sub of SUBFUNCTIONS[id]) {
      const s = members.get(sub);
      if (!s || s.parentMemberId !== id || !s.memberNameEn || !s.classificationCode) out.push(`sub-function member ${sub} is not under ${name}`);
    }
  }
  for (const m of members.values()) if (Number(m.memberUomCode) !== UNIT.uomCode) out.push(`member ${m.memberId} is not in dollars`);
  return out;
}

/**
 * Builds the document from the cube metadata and the data points of the 60 federal series.
 * `series`: [{ coordinate, vectorId, vectorDataPoint: [{ refPer, value, scalarFactorCode, decimals, symbolCode, statusCode, releaseTime }] }]
 */
function buildDocument({ meta, series, retrievedAt }) {
  const errors = verifyMetadata(meta);
  if (errors.length) throw new Error(`source check failed: ${errors.join('; ')}`);
  const fnDim = meta.dimension.find((d) => d.dimensionPositionId === 3);
  const members = new Map(fnDim.member.map((m) => [m.memberId, m]));
  const values = new Map(); // memberId -> Map(refYear -> point)
  for (const s of series || []) {
    const parts = String(s.coordinate || '').split('.');
    const id = Number(parts[2]);
    if (parts[0] !== '1' || parts[1] !== '1' || !members.has(id) || parts.slice(3).some((p) => p !== '0')) throw new Error(`unexpected series ${s.coordinate}`);
    if (values.has(id)) throw new Error(`series ${s.coordinate} returned twice`);
    const byYear = new Map();
    for (const p of s.vectorDataPoint || []) {
      const year = Number(String(p.refPer || '').slice(0, 4));
      if (!/^\d{4}-01-01$/.test(p.refPer || '') || byYear.has(year)) throw new Error(`${s.coordinate}: unexpected reference period ${p.refPer}`);
      if (Number(p.scalarFactorCode) !== UNIT.scalarCode) throw new Error(`${s.coordinate} ${year}: not in millions`);
      if (Number(p.statusCode) !== 0 || typeof p.value !== 'number' || !Number.isFinite(p.value)) throw new Error(`${s.coordinate} ${year}: value not available`);
      if (!(String(p.symbolCode) in SYMBOLS)) throw new Error(`${s.coordinate} ${year}: unknown symbol ${p.symbolCode}`);
      byYear.set(year, p);
    }
    values.set(id, byYear);
  }
  for (const id of MEMBER_IDS) if (!values.has(id)) throw new Error(`series for member ${id} is missing`);
  const yearSets = MEMBER_IDS.map((id) => [...values.get(id).keys()].sort().join(','));
  if (new Set(yearSets).size !== 1 || !yearSets[0]) throw new Error('the series do not cover the same reference years');
  const refYears = [...values.get(1).keys()].sort((a, b) => b - a).slice(0, YEARS);

  const point = (id, y) => values.get(id).get(y);
  const years = refYears.map((y) => {
    const symbols = new Set(MEMBER_IDS.map((id) => SYMBOLS[String(point(id, y).symbolCode)]));
    const functions = FUNCTIONS.map(([id, code, name]) => ({
      code, name, value: point(id, y).value,
      subfunctions: SUBFUNCTIONS[id].map((sid) => ({ code: members.get(sid).classificationCode, name: members.get(sid).memberNameEn, value: point(sid, y).value })),
    }));
    return {
      referenceYear: y,
      fy: referenceYearToFy(y),
      status: symbols.size === 1 ? [...symbols][0] : 'mixed',
      released: [...new Set(MEMBER_IDS.map((id) => String(point(id, y).releaseTime || '').slice(0, 10)))].sort().pop() || null,
      functions,
    };
  });
  const seen = new Set();
  const notes = (meta.footnote || []).filter((f) => NOTE_IDS.includes(Number(f.footnoteId)) && !seen.has(Number(f.footnoteId)) && seen.add(Number(f.footnoteId)))
    .map((f) => ({ id: Number(f.footnoteId), text: String(f.footnotesEn || '').trim() }))
    .sort((a, b) => a.id - b.id);
  return {
    id: DOC_ID,
    kind: KIND,
    jurisdiction: JURISDICTION,
    officialSource: OFFICIAL_SOURCE,
    table: { ...TABLE, released: String(meta.releaseTime || '').slice(0, 10) || null },
    geography: 'Canada',
    component: 'Federal government',
    unit: 'millions of dollars',
    referencePeriod: 'Reference year = the fiscal year ending closest to December 31st; for the federal government, reference year 2025 is fiscal year 2025-26 (April 2025 to March 2026).',
    latestReferenceYear: refYears[0],
    years,
    notes,
    licence: LICENCE,
    data_source_retrieved_at: retrievedAt,
  };
}

/** Problems that must stop a write. Pure. */
function validateDocument(doc) {
  const errors = [];
  if (!doc || doc.id !== DOC_ID || doc.kind !== KIND || doc.jurisdiction !== JURISDICTION || doc.officialSource !== OFFICIAL_SOURCE) return ['not the spending-by-function document'];
  if (!Array.isArray(doc.years) || doc.years.length < 3 || doc.years.length > YEARS) errors.push(`expected 3 to ${YEARS} reference years`);
  (doc.years || []).forEach((y, i) => {
    const at = `reference year ${y.referenceYear}`;
    if (i > 0 && !(y.referenceYear === doc.years[i - 1].referenceYear - 1)) errors.push(`${at}: years are not consecutive and descending`);
    if (y.fy !== referenceYearToFy(y.referenceYear)) errors.push(`${at}: fiscal year label`);
    if (!Array.isArray(y.functions) || y.functions.length !== FUNCTIONS.length) { errors.push(`${at}: expected ten functions`); return; }
    y.functions.forEach((f, j) => {
      if (f.code !== FUNCTIONS[j][1] || f.name !== FUNCTIONS[j][2]) errors.push(`${at}: function ${j} is not ${FUNCTIONS[j][2]}`);
      if (!Number.isFinite(f.value) || f.value < 0) errors.push(`${at} ${f.name}: bad value`);
      const subs = (f.subfunctions || []).reduce((n, s) => n + s.value, 0);
      // Published values are rounded to the million: sub-functions may differ from their function by a few millions.
      if (Math.abs(subs - f.value) > SUBFUNCTIONS[FUNCTIONS[j][0]].length) errors.push(`${at} ${f.name}: sub-functions add to ${subs}, not ${f.value}`);
    });
  });
  if (!(doc.notes || []).some((n) => n.id === 1) || !(doc.notes || []).some((n) => n.id === 3)) errors.push('the reference-period and consolidation notes are missing');
  return { errors };
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
const contentHash = (doc) => sha(JSON.stringify(canonical(Object.fromEntries(Object.entries(doc || {}).filter(([k]) => !VOLATILE_FIELDS.includes(k))))));
/** The hash to approve: the same form as the other Canadian imports (one line per document id). */
const planHash = (doc) => sha(`${DOC_ID}:${contentHash(doc)}`);
const decide = (stored, fresh) => (!stored ? 'create' : contentHash(stored) === contentHash(fresh) ? 'unchanged' : 'update');
const isManaged = (doc, managedBy) => !!doc && doc.jurisdiction === JURISDICTION && doc.officialSource === OFFICIAL_SOURCE
  && !!doc.data_refresh && doc.data_refresh.managed_by === managedBy;

// ---- download ------------------------------------------------------------------------------------------------------

/** One WDS POST with a time limit and bounded retries on network errors, 429 and 5xx. */
async function wdsPost(pathName, body, { fetchImpl = globalThis.fetch, timeoutMs = FETCH_POLICY.timeoutMs, attempts = FETCH_POLICY.attempts, retryDelayMs = FETCH_POLICY.retryDelayMs, log = () => {} } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`${WDS_BASE}/${pathName}`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'civic-voice-canada data refresh' }, body: JSON.stringify(body), signal: ac.signal });
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.retryable = res.status === 429 || res.status >= 500; throw e; }
      const json = JSON.parse(await res.text());
      if (!Array.isArray(json) || json.some((x) => !x || x.status !== 'SUCCESS' || !x.object)) { const e = new Error('Statistics Canada answered without data'); e.retryable = false; throw e; }
      return json.map((x) => x.object);
    } catch (err) {
      const retryable = err.retryable === true || (err.retryable !== false && (err.name === 'TypeError' || err.name === 'AbortError'));
      if (!retryable || attempt >= attempts) throw new Error(`${pathName}: ${err.message} (attempt ${attempt} of ${attempts}${retryable ? '' : ', not retried'})`);
      log(`${pathName}: ${err.message}; retrying`);
      await new Promise((r) => setTimeout(r, retryDelayMs * 2 ** (attempt - 1)));
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Two requests: the cube metadata, then the latest reference years of the 60 federal series. Any failure throws. */
async function fetchSources({ fetchImpl = globalThis.fetch, log = () => {}, policy = {} } = {}) {
  const [meta] = await wdsPost('getCubeMetadata', [{ productId: PRODUCT_ID }], { fetchImpl, log, ...policy });
  const series = await wdsPost('getDataFromCubePidCoordAndLatestNPeriods', MEMBER_IDS.map((id) => ({ productId: PRODUCT_ID, coordinate: coordinate(id), latestN: YEARS })), { fetchImpl, log, ...policy });
  log(`metadata released ${meta && meta.releaseTime}; ${series.length} series`);
  return { meta, series };
}

module.exports = {
  COLLECTION, DOC_ID, KIND, JURISDICTION, OFFICIAL_SOURCE, PRODUCT_ID, TABLE, LICENCE, YEARS, FUNCTIONS, SUBFUNCTIONS, MEMBER_IDS,
  NOTE_IDS, FETCH_POLICY, VOLATILE_FIELDS,
  coordinate, referenceYearToFy, verifyMetadata, buildDocument, validateDocument, contentHash, planHash, decide, isManaged,
  wdsPost, fetchSources,
};
