/**
 * Canadian Government Statistics (Section 7): official Statistics Canada indicators for Canada as a whole, in one
 * Firestore document, federal_departments/ca-federal-statistics. The national unemployment rate is NOT here: it keeps
 * its own verified record and updater (social_stats/CA_unemploymentRate, engine/canada-federal-unemployment-update.cjs).
 *
 * Every indicator is one Statistics Canada series, identified by table (product id) and coordinate, checked on every
 * run against the table metadata (title, frequency, member names along the coordinate, unit and scale). Values are
 * stored as published, with their own reference periods, status (preliminary / revised, from Statistics Canada's
 * symbols or the table's own footnotes) and release dates. One indicator is derived: the CPI 12-month change, computed
 * from the published all-items index the way Statistics Canada reports it (rounded to one decimal).
 *
 * All indicators are built and validated together: if any one cannot be read or fails a check, nothing is written
 * (no partial update). Pure builders are exported separately from the network fetch; nothing here touches Firestore.
 */
'use strict';

const crypto = require('crypto');

const COLLECTION = 'federal_departments';
const DOC_ID = 'ca-federal-statistics';
const KIND = 'federal_statistics';
const JURISDICTION = 'CA-FED-STATS';
const OFFICIAL_SOURCE = 'statcan';
const WDS_BASE = 'https://www150.statcan.gc.ca/t1/wds/rest';
const LICENCE = { name: 'Statistics Canada Open Licence', url: 'https://www.statcan.gc.ca/en/terms-conditions/open-licence' };
const FETCH_POLICY = { timeoutMs: 120 * 1000, attempts: 3, retryDelayMs: 3000 };
const VOLATILE_FIELDS = ['data_source_retrieved_at', 'last_updated', 'data_refresh'];
const FREQUENCY = { 6: 'monthly', 9: 'quarterly', 12: 'annual', 18: 'occasional', 21: 'quarterly' };
const MIN_OBSERVATIONS = { monthly: 12, quarterly: 6, annual: 3, occasional: 2 };
const QUALITY = { 3: 'A', 4: 'B', 5: 'C', 6: 'D', 7: 'E' }; // Statistics Canada data quality letters (E: use with caution)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const tableUrl = (pid) => `https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=${pid}01`;
const tableId = (pid) => `${String(pid).slice(0, 2)}-${String(pid).slice(2, 4)}-${String(pid).slice(4, 8)}-01`;
const fullCoordinate = (c) => { const p = String(c).split('.'); while (p.length < 10) p.push('0'); return p.join('.'); };

/** Preliminary periods named in a table footnote. Each returns a Set of reference years, or null if the text changed. */
const PRELIMINARY_RULES = {
  // "… updated postcensal from October 1, 2023 to April 1, 2026 and preliminary postcensal from July 1, 2026."
  populationPostcensal: (text) => {
    const m = /preliminary postcensal from (January|April|July|October) 1, (\d{4})/.exec(text || '');
    if (!m) return null;
    return { fromRefPer: `${m[2]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-01` };
  },
  // "Life tables for the periods 2021/2023 and 2022/2024 are considered “preliminary”."
  lifeTables: (text) => {
    const m = /Life tables for the periods? ([\d/ ,and]+) (?:is|are) considered/.exec(text || '');
    if (!m) return null;
    const years = [...m[1].matchAll(/(\d{4})\/(\d{4})/g)].map((x) => Number(x[1]));
    return years.length ? { years: new Set(years) } : null;
  },
  // "The number of immigrants is final up to 2024/2025 and preliminary for 2025/2026."
  immigrants: (text) => {
    const m = /The number of immigrants is final up to (\d{4})\/\d{4}(?: and preliminary for (\d{4})\/\d{4})?/.exec(text || '');
    if (!m) return null;
    return { years: new Set(m[2] ? [Number(m[2])] : []) };
  },
};

/**
 * The indicators, in display order. `members`: expected member name per coordinate position (dimension order).
 * `period`: how a reference period is labelled. `range`: plausible values (outside -> the run fails, nothing written).
 */
const INDICATORS = [
  {
    key: 'cpiInflation', group: 'economy', label: 'Consumer prices (CPI), 12-month change',
    definition: 'Change in the all-items Consumer Price Index from the same month a year earlier (not seasonally adjusted). Calculated from the published index and rounded to one decimal, as in Statistics Canada\'s releases.',
    unit: 'percent', decimals: 1, pid: 18100004, coordinate: '2.2', titleRe: /^Consumer Price Index, monthly, not seasonally adjusted$/,
    members: ['Canada', 'All-items'], uom: 17, scalar: 0, period: 'month', latestN: 25, keep: 13, derive: 'twelveMonthChange', range: [-10, 25], indexRange: [50, 500],
    notes: [2],
  },
  {
    key: 'realGdpGrowth', group: 'economy', label: 'Real GDP, quarterly change',
    definition: 'Change in real gross domestic product (chained 2017 dollars, seasonally adjusted) from the previous quarter, as published. Not annualized.',
    unit: 'percent', decimals: 1, pid: 36100104, coordinate: '1.7.1.30', titleRe: /^Gross domestic product, expenditure-based, Canada, quarterly$/,
    members: ['Canada', 'Chained (2017) dollars percentage change', 'Seasonally adjusted at annual rates', 'Gross domestic product at market prices'],
    uom: 239, scalar: 0, period: 'quarter', latestN: 8, keep: 8, range: [-20, 20], notes: [],
  },
  {
    key: 'population', group: 'economy', label: 'Population',
    definition: 'Estimated number of people in Canada on the date shown (quarterly population estimates).',
    unit: 'persons', decimals: 0, pid: 17100009, coordinate: '1', titleRe: /^Population estimates, quarterly$/,
    members: ['Canada'], uom: 249, scalar: 0, period: 'date', latestN: 9, keep: 9, range: [30e6, 60e6], preliminary: { rule: 'populationPostcensal', footnote: 3 }, notes: [2, 3],
  },
  {
    key: 'povertyRate', group: 'income', label: 'Poverty rate (Market Basket Measure)',
    definition: 'Percentage of people living below Canada\'s Official Poverty Line, the Market Basket Measure (2023 base): family disposable income below the cost of a basket of goods and services for a modest, basic standard of living.',
    unit: 'percent', decimals: 1, pid: 11100135, coordinate: '1.1.7.2', titleRe: /^Low income statistics by age, gender and economic family type$/,
    members: ['Canada', 'All persons', 'Market basket measure, 2023 base', 'Percentage of persons in low income'],
    uom: 239, scalar: 0, period: 'year', latestN: 10, keep: 10, range: [0, 50], notes: [21, 15, 22, 13],
  },
  {
    key: 'childPovertyRate', group: 'income', label: 'Child poverty rate (Market Basket Measure)',
    definition: 'Percentage of people under 18 years living below the Market Basket Measure (2023 base), Canada\'s Official Poverty Line.',
    unit: 'percent', decimals: 1, pid: 11100135, coordinate: '1.2.7.2', titleRe: /^Low income statistics by age, gender and economic family type$/,
    members: ['Canada', 'Persons under 18 years', 'Market basket measure, 2023 base', 'Percentage of persons in low income'],
    uom: 239, scalar: 0, period: 'year', latestN: 10, keep: 10, range: [0, 60], notes: [21, 15, 22, 13],
  },
  {
    key: 'giniCoefficient', group: 'income', label: 'Income inequality (Gini coefficient)',
    definition: 'Gini coefficient of adjusted after-tax income: 0 means everyone has the same income, 1 means one person has all of it. Higher means more unequal.',
    unit: 'ratio', decimals: 3, pid: 11100134, coordinate: '1.3', titleRe: /^Gini coefficients of adjusted market, total and after-tax income$/,
    members: ['Canada', 'Adjusted after-tax income'], uom: 223, scalar: 0, period: 'year', latestN: 10, keep: 10, range: [0.15, 0.6], notes: [3, 5, 9],
  },
  {
    key: 'crimeSeverityIndex', group: 'safety', label: 'Crime Severity Index',
    definition: 'Police-reported crime weighted by seriousness (2006 = 100). It is not a measure of overall safety.',
    unit: 'index', decimals: 2, pid: 35100026, coordinate: '1.1', titleRe: /^Crime severity index and weighted clearance rates, Canada, provinces, territories and Census Metropolitan Areas$/,
    members: ['Canada', 'Crime severity index'], uom: 160, scalar: 0, period: 'year', latestN: 10, keep: 10, range: [30, 200], indexBase: '2006 = 100', notes: [20, 55],
  },
  {
    key: 'homicideRate', group: 'safety', label: 'Homicide rate',
    definition: 'Victims of homicide (murder, manslaughter and infanticide) per 100,000 population, counted in the year police learn of them.',
    unit: 'rate_per_100k', decimals: 2, pid: 35100068, coordinate: '1.2', titleRe: /^Number, rate and percentage changes in rates of homicide victims$/,
    members: ['Canada', 'Homicide rates per 100,000 population'], uom: 265, scalar: 0, period: 'year', latestN: 10, keep: 10, range: [0, 10], notes: [2, 5],
  },
  {
    key: 'lifeExpectancy', group: 'health', label: 'Life expectancy at birth',
    definition: 'Average number of years a newborn would live if mortality stayed as observed over the three-year period (both sexes).',
    unit: 'years', decimals: 2, pid: 13100114, coordinate: '1.1.1.8', titleRe: /^Life expectancy and other elements of the complete life table, three-year estimates/,
    members: ['Canada', '0 years', 'Both sexes', 'Life expectancy (in years) at age x (ex)'], uom: 223, scalar: 0, period: 'threeYear', latestN: 10, keep: 10, range: [70, 95],
    preliminary: { rule: 'lifeTables', footnote: 14 }, notes: [10, 14],
  },
  {
    key: 'obesityMeasured', group: 'health', label: 'Adult obesity (measured)',
    definition: 'Percentage of adults aged 18 to 79 with obesity (body mass index 30 or more), from height and weight measured by the Canadian Health Measures Survey, not self-reported.',
    unit: 'percent', decimals: 1, pid: 13100373, coordinate: '1.2.1.5.1', titleRe: /^Overweight and obesity based on measured body mass index, by age group and sex$/,
    members: ['Canada', 'Obese', 'Both sexes', 'Ages 18 to 79', 'Percent'], uom: 242, scalar: 0, period: 'cycle', latestN: 8, keep: 8, range: [5, 60], notes: [1, 2, 9, 3],
  },
  {
    key: 'newHousingPriceIndex', group: 'housing', label: 'New housing price index',
    definition: 'Contractors\' selling prices of new houses (house and land) where detailed specifications stay the same over time (December 2016 = 100). An index, not a price.',
    unit: 'index', decimals: 1, pid: 18100205, coordinate: '1.1', titleRe: /^New housing price index, monthly$/,
    members: ['Canada', 'Total (house and land)'], uom: 347, scalar: 0, period: 'month', latestN: 13, keep: 13, range: [50, 300], indexBase: 'December 2016 = 100', notes: [3],
  },
  {
    key: 'emergencyShelterBeds', group: 'housing', label: 'Emergency shelter beds',
    definition: 'Number of beds in emergency homeless shelters (all target populations), from the National Service Provider List of Housing, Infrastructure and Communities Canada. A count of shelter capacity, not of people experiencing homelessness.',
    unit: 'beds', decimals: 0, pid: 14100353, coordinate: '1.1.6.2', titleRe: /^Homeless Shelter Capacity in Canada from 2016 to \d{4}/,
    members: ['Canada', 'Emergency shelter', 'Total, target population', 'Number of beds'], uom: 223, scalar: 0, period: 'year', latestN: 10, keep: 10, range: [5000, 100000], notes: [24],
  },
  {
    key: 'tertiaryAttainment', group: 'society', label: 'Adults with a tertiary education',
    definition: 'Percentage of people aged 25 to 64 whose highest level of education is tertiary (college, bachelor\'s, master\'s or doctoral level). Labour Force Survey, January to December average.',
    unit: 'percent', decimals: 0, pid: 37100130, coordinate: '2.6.1.1', titleRe: /^Educational attainment of the population aged 25 to 64, by age group and gender, Canada, provinces and territories$/,
    members: ['Canada', 'Tertiary education', 'Total, 25 to 64 years', 'Total - Gender'], uom: 239, scalar: 0, period: 'year', latestN: 10, keep: 10, range: [30, 90], notes: [1, 4],
  },
  {
    key: 'immigrants', group: 'society', label: 'Immigrants (new permanent residents)',
    definition: 'Number of immigrants (people granted permanent resident status) who came to live in Canada during the year from July 1 to June 30. Does not include temporary residents.',
    unit: 'persons', decimals: 0, pid: 17100008, coordinate: '1.3', titleRe: /^Estimates of the components of demographic growth, annual$/,
    members: ['Canada', 'Immigrants'], uom: 249, scalar: 0, period: 'julyJune', latestN: 10, keep: 10, range: [50000, 1500000],
    preliminary: { rule: 'immigrants', footnote: 6 }, notes: [1, 6],
  },
];

/** Reference period label. `refPer` is Statistics Canada's YYYY-MM-DD; `raw` its refPerRaw. */
function periodLabel(kind, refPer, raw) {
  const y = Number(refPer.slice(0, 4));
  const m = Number(refPer.slice(5, 7));
  switch (kind) {
    case 'month': return `${MONTHS[m - 1]} ${y}`;
    case 'quarter': return `Q${Math.floor((m - 1) / 3) + 1} ${y}`;
    case 'date': return `${MONTHS[m - 1]} 1, ${y}`;
    case 'year': return String(y);
    case 'threeYear': return `${y} to ${y + 2}`;
    case 'cycle': return `Survey cycle ending in ${y}`;
    case 'julyJune': {
      if (!/^\d{4}-07-01$/.test(raw || '')) throw new Error(`immigrants: period ${refPer} does not start on July 1`);
      return `July 1, ${y} to June 30, ${y + 1}`;
    }
    default: throw new Error(`unknown period kind ${kind}`);
  }
}

/** Half-up rounding at `decimals`, on the decimal value (not its binary approximation). */
function roundHalfUp(x, decimals) {
  const f = 10 ** decimals;
  const s = Math.sign(x) || 1;
  return (s * Math.round(Math.abs(x) * f + 1e-9)) / f;
}

/** Problems with one indicator's metadata (empty = ok). */
function verifyIndicatorMetadata(ind, meta) {
  const out = [];
  if (!meta || Number(meta.productId) !== ind.pid) return [`${ind.key}: metadata for table ${tableId(ind.pid)} missing`];
  if (!ind.titleRe.test(meta.cubeTitleEn || '')) out.push(`${ind.key}: unexpected table title "${meta.cubeTitleEn}"`);
  if (!/^CURRENT/.test(meta.archiveStatusEn || '')) out.push(`${ind.key}: table is not current`);
  if (!FREQUENCY[Number(meta.frequencyCode)]) out.push(`${ind.key}: unexpected frequency ${meta.frequencyCode}`);
  const ids = ind.coordinate.split('.').map(Number);
  const dims = (meta.dimension || []).slice().sort((a, b) => a.dimensionPositionId - b.dimensionPositionId);
  if (dims.length !== ids.length) out.push(`${ind.key}: table has ${dims.length} dimensions, expected ${ids.length}`);
  let uom = null;
  ids.forEach((id, i) => {
    const m = dims[i] && (dims[i].member || []).find((x) => x.memberId === id);
    if (!m || m.memberNameEn !== ind.members[i]) out.push(`${ind.key}: member ${id} of "${dims[i] && dims[i].dimensionNameEn}" is not "${ind.members[i]}"`);
    if (m && m.memberUomCode != null) uom = Number(m.memberUomCode);
  });
  if (uom !== ind.uom) out.push(`${ind.key}: unit code ${uom}, expected ${ind.uom}`);
  return out;
}

const footnoteText = (meta, id) => {
  const f = (meta.footnote || []).find((x) => Number(x.footnoteId) === id);
  return f ? String(f.footnotesEn || '').replace(/<[^>]+>/g, '').replace(/&#43;/g, '+').replace(/\s+/g, ' ').trim() : null;
};

/** One indicator from its metadata and series. Throws on any problem. */
function buildIndicator(ind, meta, series) {
  const problems = verifyIndicatorMetadata(ind, meta);
  if (problems.length) throw new Error(`source check failed: ${problems.join('; ')}`);
  if (!series || !Array.isArray(series.vectorDataPoint)) throw new Error(`${ind.key}: series missing`);
  const frequency = FREQUENCY[Number(meta.frequencyCode)];
  let pts = series.vectorDataPoint.slice().sort((a, b) => (a.refPer < b.refPer ? -1 : 1));
  if (new Set(pts.map((p) => p.refPer)).size !== pts.length) throw new Error(`${ind.key}: duplicate reference periods`);
  // Leading "not available" points (e.g. before a new base year) are dropped; any other missing value stops the run.
  while (pts.length && Number(pts[0].statusCode) === 1 && pts[0].value == null) pts = pts.slice(1);
  for (const p of pts) {
    if (Number(p.scalarFactorCode) !== ind.scalar) throw new Error(`${ind.key} ${p.refPer}: unexpected scale`);
    const st = Number(p.statusCode);
    if (!(st === 0 || QUALITY[st])) throw new Error(`${ind.key} ${p.refPer}: value not usable (status ${st})`);
    if (typeof p.value !== 'number' || !Number.isFinite(p.value)) throw new Error(`${ind.key} ${p.refPer}: value not available`);
    if (![0, 1, 3].includes(Number(p.symbolCode))) throw new Error(`${ind.key} ${p.refPer}: unknown symbol ${p.symbolCode}`);
  }
  let prelim = null;
  if (ind.preliminary) {
    prelim = PRELIMINARY_RULES[ind.preliminary.rule](footnoteText(meta, ind.preliminary.footnote));
    if (!prelim) throw new Error(`${ind.key}: the footnote naming preliminary periods changed; review needed`);
  }
  const statusOf = (p) => {
    if (Number(p.symbolCode) === 1) return 'preliminary';
    if (prelim && ((prelim.fromRefPer && p.refPer >= prelim.fromRefPer) || (prelim.years && prelim.years.has(Number(p.refPer.slice(0, 4)))))) return 'preliminary';
    if (Number(p.symbolCode) === 3) return 'revised';
    return null;
  };
  const obs = (p, value, extra = {}) => ({
    period: p.refPer.slice(0, 10), label: periodLabel(ind.period, p.refPer, p.refPerRaw), value, status: statusOf(p),
    quality: QUALITY[Number(p.statusCode)] || null, released: String(p.releaseTime || '').slice(0, 10) || null, ...extra,
  });
  let observations;
  if (ind.derive === 'twelveMonthChange') {
    const byMonth = new Map(pts.map((p) => [p.refPer.slice(0, 7), p]));
    observations = [];
    for (const p of pts) {
      if (p.value < ind.indexRange[0] || p.value > ind.indexRange[1]) throw new Error(`${ind.key} ${p.refPer}: index ${p.value} out of range`);
      const prev = byMonth.get(`${Number(p.refPer.slice(0, 4)) - 1}${p.refPer.slice(4, 7)}`);
      if (prev) observations.push(obs(p, roundHalfUp((p.value / prev.value - 1) * 100, 1), { index: p.value, indexYearEarlier: prev.value }));
    }
  } else {
    observations = pts.map((p) => obs(p, p.value));
  }
  observations = observations.slice(-ind.keep);
  if (observations.length < MIN_OBSERVATIONS[frequency]) throw new Error(`${ind.key}: only ${observations.length} observations`);
  for (const o of observations) if (o.value < ind.range[0] || o.value > ind.range[1]) throw new Error(`${ind.key} ${o.period}: value ${o.value} outside ${ind.range.join(' to ')}`);
  const latest = observations[observations.length - 1];
  const notes = ind.notes.map((id) => ({ id, text: footnoteText(meta, id) })).filter((n) => n.text);
  return {
    key: ind.key, group: ind.group, label: ind.label, definition: ind.definition, unit: ind.unit, decimals: ind.decimals,
    indexBase: ind.indexBase || null, frequency, derived: ind.derive || null,
    source: {
      table: tableId(ind.pid), productId: ind.pid, title: meta.cubeTitleEn, url: tableUrl(ind.pid),
      coordinate: fullCoordinate(ind.coordinate), vectorId: series.vectorId != null ? Number(series.vectorId) : null, series: ind.members.join(' · '),
    },
    latest, observations, notes,
  };
}

/** The document, built from `metas` (cube metadata objects) and `series` (coordinate data objects). Throws on any problem. */
function buildDocument({ metas, series, retrievedAt }) {
  const meta = new Map((metas || []).map((m) => [Number(m.productId), m]));
  const data = new Map();
  for (const s of series || []) {
    const k = `${Number(s.productId)}|${fullCoordinate(s.coordinate)}`;
    if (data.has(k)) throw new Error(`series ${k} returned twice`);
    data.set(k, s);
  }
  const indicators = INDICATORS.map((ind) => buildIndicator(ind, meta.get(ind.pid), data.get(`${ind.pid}|${fullCoordinate(ind.coordinate)}`)));
  return {
    id: DOC_ID, kind: KIND, jurisdiction: JURISDICTION, officialSource: OFFICIAL_SOURCE, geography: 'Canada',
    groups: [
      { key: 'economy', label: 'Economy' }, { key: 'income', label: 'Income and poverty' }, { key: 'safety', label: 'Crime and safety' },
      { key: 'health', label: 'Health' }, { key: 'housing', label: 'Housing' }, { key: 'society', label: 'Education and population' },
    ],
    indicators,
    licence: LICENCE,
    data_source_retrieved_at: retrievedAt,
  };
}

/** Problems that must stop a write. Pure. */
function validateDocument(doc) {
  const errors = [];
  if (!doc || doc.id !== DOC_ID || doc.kind !== KIND || doc.jurisdiction !== JURISDICTION || doc.officialSource !== OFFICIAL_SOURCE) return { errors: ['not the federal statistics document'] };
  if (!Array.isArray(doc.indicators) || doc.indicators.length !== INDICATORS.length) return { errors: [`expected ${INDICATORS.length} indicators`] };
  doc.indicators.forEach((x, i) => {
    const ind = INDICATORS[i];
    if (x.key !== ind.key) { errors.push(`indicator ${i} is ${x.key}, expected ${ind.key}`); return; }
    if (!Array.isArray(x.observations) || x.observations.length < MIN_OBSERVATIONS[x.frequency]) errors.push(`${x.key}: too few observations`);
    (x.observations || []).forEach((o, j) => {
      if (j > 0 && !(o.period > x.observations[j - 1].period)) errors.push(`${x.key}: observations not in order`);
      if (!Number.isFinite(o.value) || o.value < ind.range[0] || o.value > ind.range[1]) errors.push(`${x.key} ${o.period}: bad value`);
      if (!o.label || !/^\d{4}-\d{2}-\d{2}$/.test(o.released || '')) errors.push(`${x.key} ${o.period}: label or release date missing`);
    });
    if (JSON.stringify(x.latest) !== JSON.stringify(x.observations[x.observations.length - 1])) errors.push(`${x.key}: latest is not the last observation`);
    if (!x.source || x.source.table !== tableId(ind.pid) || !x.source.url) errors.push(`${x.key}: source`);
  });
  return { errors };
}

/** Indicators whose latest reference period would go back compared with the stored document. Pure. */
function periodRegressions(stored, doc) {
  if (!stored || !Array.isArray(stored.indicators)) return [];
  const before = new Map(stored.indicators.map((x) => [x.key, x.latest && x.latest.period]));
  return doc.indicators.filter((x) => before.get(x.key) && x.latest.period < before.get(x.key)).map((x) => `${x.key}: latest period would go back from ${before.get(x.key)} to ${x.latest.period}`);
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
const contentHash = (doc) => sha(JSON.stringify(canonical(Object.fromEntries(Object.entries(doc || {}).filter(([k]) => !VOLATILE_FIELDS.includes(k))))));
const planHash = (doc) => sha(`${DOC_ID}:${contentHash(doc)}`);
const decide = (stored, fresh) => (!stored ? 'create' : contentHash(stored) === contentHash(fresh) ? 'unchanged' : 'update');
const isManaged = (doc, managedBy) => !!doc && doc.jurisdiction === JURISDICTION && doc.officialSource === OFFICIAL_SOURCE
  && !!doc.data_refresh && doc.data_refresh.managed_by === managedBy;

// ---- download ------------------------------------------------------------------------------------------------------

/** One WDS POST with a time limit and bounded retries on network errors, 429 and 5xx. Returns the `object`s. */
async function wdsPost(pathName, body, { fetchImpl = globalThis.fetch, timeoutMs = FETCH_POLICY.timeoutMs, attempts = FETCH_POLICY.attempts, retryDelayMs = FETCH_POLICY.retryDelayMs, log = () => {} } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`${WDS_BASE}/${pathName}`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'civic-voice-canada data refresh' }, body: JSON.stringify(body), signal: ac.signal });
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.retryable = res.status === 429 || res.status >= 500; throw e; }
      const json = JSON.parse(await res.text());
      if (!Array.isArray(json) || json.length !== body.length || json.some((x) => !x || x.status !== 'SUCCESS' || !x.object)) { const e = new Error('Statistics Canada answered without complete data'); e.retryable = false; throw e; }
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

/** Two requests: the metadata of every table, then every series. Any failure throws (nothing is written). */
async function fetchSources({ fetchImpl = globalThis.fetch, log = () => {}, policy = {} } = {}) {
  const pids = [...new Set(INDICATORS.map((i) => i.pid))];
  const metas = await wdsPost('getCubeMetadata', pids.map((productId) => ({ productId })), { fetchImpl, log, ...policy });
  const series = await wdsPost('getDataFromCubePidCoordAndLatestNPeriods', INDICATORS.map((i) => ({ productId: i.pid, coordinate: fullCoordinate(i.coordinate), latestN: i.latestN })), { fetchImpl, log, ...policy });
  log(`${metas.length} tables, ${series.length} series`);
  return { metas, series };
}

module.exports = {
  COLLECTION, DOC_ID, KIND, JURISDICTION, OFFICIAL_SOURCE, LICENCE, INDICATORS, FREQUENCY, MIN_OBSERVATIONS, FETCH_POLICY, VOLATILE_FIELDS,
  PRELIMINARY_RULES, tableId, tableUrl, fullCoordinate, periodLabel, roundHalfUp, verifyIndicatorMetadata, buildIndicator, buildDocument,
  validateDocument, periodRegressions, contentHash, planHash, decide, isManaged, wdsPost, fetchSources,
};
