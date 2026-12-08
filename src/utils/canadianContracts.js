/**
 * Canadian federal contracts (Government Contracts section). Pure helpers; no Firestore, no React.
 *
 * Data: managed documents in `government_contracts`, written by engine/canada-federal-contracts-update.cjs from the
 * Treasury Board of Canada Secretariat's "Proactive Publication - Contracts over $10,000" (Open Government Licence –
 * Canada):
 *   - `ca-fed-contracts-summary`: per fiscal year, disclosure counts and values by quarter, department, procurement
 *     method, commodity type and supplier (computed over every disclosure row of that year);
 *   - `ca-fed-contracts-<FY>-<part>`: the largest contracts disclosed in that fiscal year.
 * Only documents carrying the managed marker are used. The older `ca-fed-contract-NNN` selection and the jurisdiction
 * 'CA' documents are never read for Canada.
 */
import { formatCad } from './canadianOrganizations';

export { formatCad };
/** Exact Canadian dollars with cents, as disclosed: $1,234,567.89 (negative amounts with a minus sign). */
export function formatCadExact(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  const s = Math.abs(n).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? '−' : ''}$${s}`;
}
export const CA_CONTRACTS_COLLECTION = 'government_contracts';
export const CA_CONTRACTS_SUMMARY_ID = 'ca-fed-contracts-summary';
export const CA_CONTRACTS_MANAGED_BY = 'civic-voice-app engine/canada-federal-contracts-update.cjs';
export const CA_CONTRACTS_JURISDICTION = 'CA-FED-CONTRACTS';
export const CA_CONTRACTS_SUMMARY_CACHE_KEY = 'federal_contracts:CA:summary:v1';
export const caContractsPartCacheKey = (id) => `federal_contracts:CA:${id}:v1`;

const FY_RE = /^(\d{4})-(\d{4})$/;
const PERIOD_RE = /^(\d{4})-(\d{4})-Q([1-4])$/;
const ORG_RE = /^[a-z0-9-]{2,40}$/;
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const managed = (doc) => !!doc && doc.jurisdiction === CA_CONTRACTS_JURISDICTION && doc.officialSource === 'tbs-proactive-contracts'
  && !!doc.data_refresh && doc.data_refresh.managed_by === CA_CONTRACTS_MANAGED_BY;

export const isManagedContractsSummary = (doc) => managed(doc) && doc.id === CA_CONTRACTS_SUMMARY_ID && doc.kind === 'federal_contracts_summary'
  && Array.isArray(doc.fiscalYears) && doc.fiscalYears.length > 0;

/** A selection part, and (when given) the exact version the summary lists. */
export const isManagedContractsPart = (doc, expectedSha256 = null) => managed(doc) && doc.kind === 'federal_contracts_selection'
  && Array.isArray(doc.contracts) && (!expectedSha256 || doc.data_refresh.content_sha256 === expectedSha256);

/** "2025-2026" -> "2025–26". */
export const fyLabel = (fy) => { const m = String(fy || '').match(FY_RE); return m ? `${m[1]}–${m[2].slice(2)}` : ''; };
/** "2025-2026-Q1" -> "Q1 (April to June 2025)". */
export function quarterLabel(period) {
  const m = String(period || '').match(PERIOD_RE);
  if (!m) return '';
  const span = { 1: `April to June ${m[1]}`, 2: `July to September ${m[1]}`, 3: `October to December ${m[1]}`, 4: `January to March ${m[2]}` }[m[3]];
  return `Q${m[3]} (${span})`;
}

/** Summary document -> cleaned { years, departments, labels, competitive, source, licence, retrievedAt } or null. */
export function prepareContractsSummary(doc) {
  if (!isManagedContractsSummary(doc)) return null;
  const years = doc.fiscalYears.filter((e) => e && FY_RE.test(e.fy) && Array.isArray(e.quarters) && e.selection && Array.isArray(e.selection.parts));
  if (!years.length) return null;
  return {
    years,
    departments: doc.departments && typeof doc.departments === 'object' ? doc.departments : {},
    labels: doc.labels || { instrument: {}, method: {}, commodity: {}, limitedTendering: {} },
    competitive: Array.isArray(doc.competitiveMethods) ? doc.competitiveMethods : ['OB', 'ST', 'TC'],
    selectionPerYear: num(doc.selectionPerYear),
    source: doc.source || {},
    licence: doc.licence && /^https:\/\//.test(String(doc.licence.url)) ? doc.licence : null,
    retrievedAt: typeof doc.data_source_retrieved_at === 'string' ? doc.data_source_retrieved_at : null,
  };
}

function cleanContract(c, fy) {
  if (!c || !str(c.id) || !ORG_RE.test(String(c.org)) || !str(c.vendor) || !str(c.procurementId) || !str(c.reference)) return null;
  if (!(num(c.totalValue) > 0) || !PERIOD_RE.test(String(c.period))) return null;
  return {
    id: c.id, fiscalYear: fy, rank: num(c.rank), org: c.org, vendor: str(c.vendor), description: str(c.description),
    procurementId: str(c.procurementId), reference: str(c.reference), period: c.period, disclosures: num(c.disclosures) || 1,
    firstDisclosedAs: str(c.firstDisclosedAs), awardDate: str(c.awardDate), startDate: str(c.startDate), endDate: str(c.endDate),
    originalValue: num(c.originalValue), totalValue: c.totalValue,
    amendments: (Array.isArray(c.amendments) ? c.amendments : []).filter((a) => a && PERIOD_RE.test(String(a.period)))
      .map((a) => ({ period: a.period, reference: str(a.reference), value: num(a.value), totalValue: num(a.totalValue) })),
    method: str(c.method), limitedTendering: Array.isArray(c.limitedTendering) ? c.limitedTendering.filter((x) => typeof x === 'string') : [],
    bids: Number.isInteger(c.bids) ? c.bids : null, standingOffer: str(c.standingOffer), commodity: str(c.commodity),
    vendorCountry: /^[A-Z]{2}$/.test(String(c.vendorCountry || '')) ? c.vendorCountry : null,
    alsoDisclosedBy: Array.isArray(c.alsoDisclosedBy) ? c.alsoDisclosedBy.filter((o) => ORG_RE.test(String(o))) : [],
  };
}

/** Selection parts of one fiscal year -> contracts in rank order (unusable entries dropped). */
export function prepareContracts(parts, fy) {
  const out = [];
  (parts || []).filter((p) => isManagedContractsPart(p) && p.fiscalYear === fy).sort((a, b) => a.part - b.part)
    .forEach((p) => p.contracts.forEach((c) => { const x = cleanContract(c, fy); if (x) out.push(x); }));
  return out.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
}

/** Value bands for the value filter (total contract value as last disclosed). */
export const CA_CONTRACT_VALUE_BANDS = [
  { id: 'all', label: 'Any value' },
  { id: '1b', label: '$1 billion or more', min: 1e9 },
  { id: '100m', label: '$100 million to $1 billion', min: 1e8, max: 1e9 },
  { id: '10m', label: '$10 million to $100 million', min: 1e7, max: 1e8 },
  { id: 'under10m', label: 'Under $10 million', max: 1e7 },
];

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Search (supplier, department, description, procurement id, reference number) and filters. Order is kept. */
export function filterContracts(contracts, { query = '', org = 'all', method = 'all', value = 'all', departments = {} } = {}) {
  const q = norm(query).trim();
  const band = CA_CONTRACT_VALUE_BANDS.find((b) => b.id === value) || CA_CONTRACT_VALUE_BANDS[0];
  return (contracts || []).filter((c) => {
    if (org !== 'all' && c.org !== org) return false;
    if (method !== 'all' && (method === 'none' ? c.method !== null : c.method !== method)) return false;
    if (band.min != null && c.totalValue < band.min) return false;
    if (band.max != null && c.totalValue >= band.max) return false;
    if (!q) return true;
    return [c.vendor, c.description, c.procurementId, c.reference, departments[c.org]].some((s) => s && norm(s).includes(q));
  });
}

/** Departments present in a list of contracts, sorted by name: [{ org, name }]. */
export function departmentOptions(contracts, departments = {}) {
  return [...new Set((contracts || []).map((c) => c.org))].map((org) => ({ org, name: departments[org] || org }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** Competitive / non-competitive / ACAN / not recorded, from a fiscal year's byMethod (official codes only). */
export function methodGroups(entry, competitive = ['OB', 'ST', 'TC']) {
  const g = { competitive: { count: 0, value: 0 }, nonCompetitive: { count: 0, value: 0 }, acan: { count: 0, value: 0 }, none: { count: 0, value: 0 } };
  ((entry && entry.byMethod) || []).forEach((m) => {
    const k = competitive.includes(m.code) ? 'competitive' : m.code === 'TN' ? 'nonCompetitive' : m.code === 'AC' ? 'acan' : 'none';
    g[k].count += m.count; g[k].value += m.value;
  });
  return g;
}

/** Share as a percentage string with one decimal ("34.6%"), or '' when not computable. */
export const pct = (part, whole) => (whole > 0 && Number.isFinite(part) ? `${((part / whole) * 100).toFixed(1)}%` : '');

const SEARCH = 'https://search.open.canada.ca/contracts';
const enc = encodeURIComponent;
/** Official links for one contract. */
export function contractLinks(c) {
  return {
    record: `${SEARCH}/record/${enc(c.org)},${enc(c.reference)}`,
    amendments: `${SEARCH}/record/${enc(c.org)},${enc(c.procurementId)}?amendments`,
    search: `${SEARCH}/?search_text=${enc(c.procurementId)}`,
  };
}
/** Official proactive-disclosure search, optionally for a text query and/or a department code. */
export function officialSearchUrl({ query = '', org = null } = {}) {
  const p = [];
  if (query && query.trim()) p.push(`search_text=${enc(query.trim())}`);
  if (org && ORG_RE.test(org)) p.push(`owner_org=${enc(org)}`);
  return `${SEARCH}/${p.length ? `?${p.join('&')}` : ''}`;
}
