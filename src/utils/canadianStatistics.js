/**
 * Canadian Government Statistics: official Statistics Canada indicators for Canada as a whole.
 *
 * - 14 indicators in one document, federal_departments/ca-federal-statistics, written only by
 *   engine/canada-federal-statistics-update.cjs (each with its own reference period, status and release date).
 * - The national unemployment rate from its own verified record, social_stats/CA_unemploymentRate, written only by
 *   engine/canada-federal-unemployment-update.cjs (unchanged).
 *
 * Pure helpers; no Firestore import, no React. Nothing here invents a value, a trend or an explanation: every number
 * shown comes from a stored Statistics Canada observation.
 */

export const CA_STATS_COLLECTION = 'federal_departments';
export const CA_STATS_DOC_ID = 'ca-federal-statistics';
export const CA_STATS_MANAGED_BY = 'civic-voice-app engine/canada-federal-statistics-update.cjs';
export const CA_STATS_CACHE_KEY = 'federal_statistics:CA:v1';
export const CA_UNEMPLOYMENT_COLLECTION = 'social_stats';
export const CA_UNEMPLOYMENT_DOC_ID = 'CA_unemploymentRate';
export const CA_UNEMPLOYMENT_MANAGED_BY = 'civic-voice-app engine/canada-federal-unemployment-update.cjs';
export const CA_UNEMPLOYMENT_CACHE_KEY = 'social_stats:CA_unemploymentRate:v1';
export const STATCAN_LICENCE_URL = 'https://www.statcan.gc.ca/en/terms-conditions/open-licence';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** One indicator is displayable only with a source, a frequency and ordered observations that all have a value, label and release date. */
export function isValidIndicator(x) {
  if (!x || typeof x.key !== 'string' || typeof x.label !== 'string' || typeof x.unit !== 'string' || !x.source || typeof x.source.url !== 'string') return false;
  if (!Array.isArray(x.observations) || x.observations.length === 0 || !x.latest) return false;
  for (let i = 0; i < x.observations.length; i += 1) {
    const o = x.observations[i];
    if (!o || !num(o.value) || typeof o.label !== 'string' || !ISO_DATE.test(o.period || '') || !ISO_DATE.test(o.released || '')) return false;
    if (i > 0 && !(o.period > x.observations[i - 1].period)) return false;
  }
  return x.latest.period === x.observations[x.observations.length - 1].period;
}

export function isManagedStatisticsDoc(doc) {
  return !!doc && doc.id === CA_STATS_DOC_ID && doc.kind === 'federal_statistics' && doc.jurisdiction === 'CA-FED-STATS'
    && doc.officialSource === 'statcan' && !!doc.data_refresh && doc.data_refresh.managed_by === CA_STATS_MANAGED_BY
    && Array.isArray(doc.indicators) && doc.indicators.length > 0 && doc.indicators.every(isValidIndicator) && Array.isArray(doc.groups);
}

export function isManagedUnemploymentDoc(doc) {
  return !!doc && doc.country === 'CA' && doc.statName === 'unemploymentRate' && !!doc.data_refresh && doc.data_refresh.managed_by === CA_UNEMPLOYMENT_MANAGED_BY
    && Array.isArray(doc.trend) && Array.isArray(doc.trend_periods) && doc.trend.length > 0 && doc.trend.length === doc.trend_periods.length
    && doc.trend.every(num) && doc.trend_periods.every((p) => /^\d{4}-\d{2}$/.test(p)) && doc.latest_period === doc.trend_periods[doc.trend_periods.length - 1]
    && typeof doc.sourceUrl === 'string';
}

/** The unemployment record, reduced to plain JSON fields (for the browser cache). */
export function pickUnemploymentFields(d) {
  if (!d) return null;
  const keep = ['country', 'statName', 'sub', 'source', 'sourceUrl', 'table', 'verified_series', 'statcan_release_time', 'latest_period', 'trend', 'trend_periods', 'value'];
  const out = Object.fromEntries(keep.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
  if (d.data_refresh) out.data_refresh = { managed_by: d.data_refresh.managed_by, refreshed_at: d.data_refresh.refreshed_at || null };
  return out;
}

/** The unemployment record in the indicator shape, from its own stored monthly observations. */
export function unemploymentIndicator(doc) {
  if (!isManagedUnemploymentDoc(doc)) return null;
  const released = String(doc.statcan_release_time || '').slice(0, 10);
  if (!ISO_DATE.test(released)) return null;
  const observations = doc.trend_periods.map((p, i) => {
    const isLast = i === doc.trend_periods.length - 1;
    return { period: `${p}-01`, label: `${MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`, value: doc.trend[i], status: null, quality: null, released: isLast ? released : null };
  });
  return {
    key: 'unemploymentRate', group: 'economy', label: 'Unemployment rate',
    definition: `Unemployed people as a percentage of the labour force (people who are working or looking for work). ${doc.sub || ''}`.trim(),
    unit: 'percent', decimals: 1, indexBase: null, frequency: 'monthly', derived: null,
    source: { table: doc.table || '14-10-0287-01', title: doc.source || 'Statistics Canada, Labour Force Survey', url: doc.sourceUrl, series: doc.verified_series || null },
    latest: observations[observations.length - 1], observations, notes: [],
  };
}

const GROUPS = [
  { key: 'economy', label: 'Economy' }, { key: 'income', label: 'Income and poverty' }, { key: 'safety', label: 'Crime and safety' },
  { key: 'health', label: 'Health' }, { key: 'housing', label: 'Housing' }, { key: 'society', label: 'Education and population' },
];

/** Groups with their indicators, unemployment first in Economy. Either source may be missing. */
export function statisticsSections(statsDoc, unemploymentDoc) {
  const list = [];
  const u = unemploymentIndicator(unemploymentDoc);
  if (u) list.push(u);
  if (isManagedStatisticsDoc(statsDoc)) list.push(...statsDoc.indicators);
  const groups = isManagedStatisticsDoc(statsDoc) ? statsDoc.groups : GROUPS;
  return groups.map((g) => ({ key: g.key, label: g.label, indicators: list.filter((x) => x.group === g.key) })).filter((g) => g.indicators.length > 0);
}

const fixed = (v, d) => {
  const s = Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
  return v < 0 ? `−${s}` : s;
};

/** A value as published, with its unit. */
export function formatIndicatorValue(x, value) {
  if (!num(value)) return '—';
  const d = Number.isInteger(x.decimals) ? x.decimals : 1;
  switch (x.unit) {
    case 'percent': return `${fixed(value, d)}%`;
    case 'rate_per_100k': return `${fixed(value, d)} per 100,000`;
    case 'years': return `${fixed(value, d)} years`;
    case 'beds': return `${fixed(value, 0)} beds`;
    case 'persons': return fixed(value, 0);
    default: return fixed(value, d); // index, ratio
  }
}

/** Short unit note shown under the value (no interpretation). */
export function unitNote(x) {
  if (x.unit === 'index') return x.indexBase ? `Index, ${x.indexBase}` : 'Index';
  if (x.unit === 'ratio') return 'Gini coefficient, 0 to 1';
  if (x.unit === 'persons') return 'People';
  return '';
}

export const FREQUENCY_LABEL = { monthly: 'Published monthly', quarterly: 'Published quarterly', annual: 'Published yearly', occasional: 'Published occasionally' };

// Days after a release when the next one is normally out; beyond this the card says newer data may exist.
const EXPECTED_GAP_DAYS = { monthly: 45, quarterly: 105, annual: 400 };

/** True when the latest release is older than the usual gap for its frequency (never for occasional surveys). */
export function mayBeOutdated(x, now = new Date()) {
  const gap = EXPECTED_GAP_DAYS[x.frequency];
  const released = x.latest && x.latest.released;
  if (!gap || !ISO_DATE.test(released || '')) return false;
  return (now.getTime() - Date.parse(`${released}T00:00:00Z`)) / 86400000 > gap;
}

/** The observation before the latest one, if any. */
export const previousObservation = (x) => (x.observations.length > 1 ? x.observations[x.observations.length - 2] : null);

/** Points for a small chart of the stored observations; null when there are fewer than three. */
export function trendPoints(x) {
  const obs = x.observations;
  if (!Array.isArray(obs) || obs.length < 3) return null;
  const vals = obs.map((o) => o.value);
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  const range = max - min || 1;
  return {
    points: obs.map((o, i) => `${((i / (obs.length - 1)) * 100).toFixed(2)},${(26 - ((o.value - min) / range) * 22).toFixed(2)}`).join(' '),
    first: obs[0], last: obs[obs.length - 1], count: obs.length,
  };
}

/** A date such as "2026-11-16" as "November 16, 2026". */
export function formatDate(iso) {
  if (!ISO_DATE.test(String(iso || '').slice(0, 10))) return '';
  const s = String(iso).slice(0, 10);
  return `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}, ${s.slice(0, 4)}`;
}
