/**
 * Budget Distribution of Canadian federal organizations (Government Ministries, organization profile tab). Pure helpers
 * plus one loader that takes an injected document reader; no Firestore import, no React.
 *
 * Data: managed documents in `federal_departments` (jurisdiction 'CA-FED-BUDGET'), written by
 * engine/canada-federal-budget-update.cjs from the Treasury Board of Canada Secretariat's GC InfoBase open data (Open
 * Government Licence – Canada): `ca-federal-budget-summary` (years, coverage, reconciliation) and one
 * `ca-federal-budget-<fy>` per fiscal year. Opening the tab costs at most two reads (summary + chosen year), each cached
 * for 24 hours; a year document is accepted only in the exact version the summary lists.
 *
 * Three figures are kept apart and never mixed: total authorities available (Public Accounts: what Parliament made
 * available), planned spending (Departmental Plan, set before the year) and actual expenditures (Public Accounts).
 */
import { cachedFetch, removeCache } from './browserCache';

export const CA_BUDGET_COLLECTION = 'federal_departments';
export const CA_BUDGET_SUMMARY_ID = 'ca-federal-budget-summary';
export const CA_BUDGET_MANAGED_BY = 'civic-voice-app engine/canada-federal-budget-update.cjs';
export const CA_BUDGET_SUMMARY_CACHE_KEY = 'federal_budget:CA:v1:summary';
export const caBudgetYearCacheKey = (id) => `federal_budget:CA:v1:${id}`;
const JURISDICTION = 'CA-FED-BUDGET';
const FY_RE = /^\d{4}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const amount = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const cents = (n) => Math.round(n * 100);

const managed = (doc) => !!doc && doc.jurisdiction === JURISDICTION && doc.officialSource === 'gc-infobase'
  && !!doc.data_refresh && doc.data_refresh.managed_by === CA_BUDGET_MANAGED_BY;

/** True only for the managed summary document. */
export function isManagedBudgetSummary(doc) {
  return managed(doc) && doc.id === CA_BUDGET_SUMMARY_ID && doc.kind === 'federal_budget_summary' && Array.isArray(doc.years)
    && doc.years.length > 0 && Array.isArray(doc.standardObjects);
}

/** True only for the managed year document in the exact version the summary lists. */
export function isManagedBudgetYear(doc, expectedSha256) {
  return managed(doc) && doc.kind === 'federal_budget_year' && FY_RE.test(String(doc.fy)) && doc.id === `ca-federal-budget-${doc.fy}`
    && Array.isArray(doc.organizations) && !!expectedSha256 && doc.data_refresh.content_sha256 === expectedSha256;
}

/** Managed summary -> what the tab needs (or null). */
export function prepareBudgetSummary(doc) {
  if (!isManagedBudgetSummary(doc)) return null;
  const years = doc.years
    .filter((y) => y && FY_RE.test(String(y.fy)) && typeof y.id === 'string' && /^[0-9a-f]{64}$/.test(String(y.sha256)))
    .map((y) => ({ fy: y.fy, id: y.id, sha256: y.sha256, planOnly: y.fy === doc.planYear, coverage: { publicAccounts: y.withPublicAccounts, standardObjects: y.withStandardObjects, programsActual: y.withProgramsActual, programsPlanned: y.withProgramsPlanned } }));
  if (!years.length) return null;
  return {
    years,
    defaultYear: years.some((y) => y.fy === doc.defaultYear) ? doc.defaultYear : years[0].fy,
    latestActualYear: doc.latestActualYear || null,
    planYear: doc.planYear || null,
    standardObjects: doc.standardObjects.filter((s) => s && typeof s.key === 'string' && typeof s.label === 'string'),
    tolerance: amount(doc.reconcileToleranceDollars) ?? 5,
    sources: Array.isArray(doc.sources) ? doc.sources.filter((s) => s && typeof s.name === 'string' && /^https:\/\//.test(String(s.url))) : [],
    licence: doc.licence && /^https:\/\//.test(String(doc.licence.url)) ? doc.licence : null,
    retrievedAt: typeof doc.data_source_retrieved_at === 'string' ? doc.data_source_retrieved_at : null,
  };
}

/**
 * Load the summary and one fiscal year (default: the summary's default year). `readDoc(id)` returns the stored document
 * ({ id, ...data }) or null. When the cached summary is older than the year document, the summary is refreshed once.
 * @returns {Promise<{ status: 'ready'|'unavailable'|'error', summary: object|null, fy: string|null, year: object|null }>}
 */
export async function loadBudget({ fy = null, readDoc, storage, ttlMs = DAY_MS }) {
  const read = async (id) => { const d = await readDoc(id); return d || null; };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { value } = await cachedFetch({ storage, key: CA_BUDGET_SUMMARY_CACHE_KEY, ttlMs, fetcher: () => read(CA_BUDGET_SUMMARY_ID), validate: isManagedBudgetSummary });
    const summary = prepareBudgetSummary(value);
    if (!summary) return { status: 'unavailable', summary: null, fy: null, year: null };
    const entry = summary.years.find((y) => y.fy === fy) || summary.years.find((y) => y.fy === summary.defaultYear);
    const got = await cachedFetch({ storage, key: caBudgetYearCacheKey(entry.id), ttlMs, fetcher: () => read(entry.id), validate: (d) => isManagedBudgetYear(d, entry.sha256) });
    if (isManagedBudgetYear(got.value, entry.sha256)) return { status: 'ready', summary, fy: entry.fy, year: got.value };
    if (attempt === 0) removeCache(storage, CA_BUDGET_SUMMARY_CACHE_KEY);
    else return { status: 'error', summary, fy: entry.fy, year: null };
  }
  return { status: 'error', summary: null, fy: null, year: null };
}

const share = (value, base) => (value > 0 && base > 0 ? value / base : null);

/**
 * One organization's figures for the loaded year, ready to display. Pure.
 * Percentages: an expenditure type's share of gross expenditures (before revenues credited to the vote); a program's share
 * of the organization's total program spending of the same kind (actual in actual years, planned in the plan year).
 * Planned and actual spending are compared only program by program, where both are published for the same year.
 * @returns {null | object} null when the organization has no entry in that year.
 */
export function organizationBudget(yearDoc, orgId, summary) {
  const o = yearDoc && Array.isArray(yearDoc.organizations) ? yearDoc.organizations.find((x) => x && x.orgId === orgId) : null;
  if (!o) return null;
  const tol = (summary && summary.tolerance) || 5;
  const planOnly = !(yearDoc.basis && yearDoc.basis.publicAccounts);
  const expenditures = amount(o.expenditures);

  // Actual expenditures by standard object.
  let objects = null;
  if (o.standardObjects && typeof o.standardObjects === 'object') {
    const defs = (summary && summary.standardObjects) || [];
    const rows = defs.filter((d) => amount(o.standardObjects[d.key]) != null).map((d) => ({ key: d.key, label: d.label, kind: d.kind, value: o.standardObjects[d.key] }));
    const spend = rows.filter((r) => r.kind !== 'revenue');
    const revenues = rows.filter((r) => r.kind === 'revenue');
    const gross = spend.reduce((n, r) => n + cents(r.value), 0) / 100;
    const net = rows.reduce((n, r) => n + cents(r.value), 0) / 100;
    objects = {
      rows: spend.map((r) => ({ ...r, share: share(r.value, gross) })).sort((a, b) => b.value - a.value),
      revenues,
      gross,
      net,
      difference: expenditures == null ? null : Math.round((net - expenditures) * 100) / 100,
      reconciles: expenditures == null ? null : Math.abs(net - expenditures) <= tol,
    };
  }

  // Programs, grouped by core responsibility (in the order of their largest program).
  const programs = (Array.isArray(o.programs) ? o.programs : []).filter((p) => p && typeof p.code === 'string' && typeof p.name === 'string');
  const kind = planOnly ? 'planned' : 'actual';
  const base = programs.reduce((n, p) => n + Math.max(0, amount(p[kind]) || 0), 0);
  const sum = (f) => (programs.some((p) => amount(p[f]) != null) ? programs.reduce((n, p) => n + cents(amount(p[f]) || 0), 0) / 100 : null);
  const groups = [];
  programs.forEach((p) => {
    const cr = Number.isInteger(p.cr) && Array.isArray(o.coreResponsibilities) ? o.coreResponsibilities[p.cr] || null : null;
    let g = groups.find((x) => x.name === cr);
    if (!g) { g = { name: cr, rows: [] }; groups.push(g); }
    g.rows.push({ code: p.code, name: p.name, planned: amount(p.planned), actual: amount(p.actual), share: share(amount(p[kind]) || 0, base) });
  });
  groups.forEach((g) => { g.total = g.rows.reduce((n, r) => n + cents(r[kind] || 0), 0) / 100; });
  const actualTotal = sum('actual');

  // Planned versus actual, program by program (both from the Departmental Plan / Results Report of the same year).
  let comparison = null;
  if (!planOnly) {
    const both = programs.filter((p) => amount(p.planned) != null && amount(p.actual) != null);
    if (both.length) {
      const planned = both.reduce((n, p) => n + cents(p.planned), 0) / 100;
      const actual = both.reduce((n, p) => n + cents(p.actual), 0) / 100;
      comparison = {
        rows: both.map((p) => ({ code: p.code, name: p.name, planned: p.planned, actual: p.actual, difference: Math.round((p.actual - p.planned) * 100) / 100, pct: p.planned > 0 ? (p.actual - p.planned) / p.planned : null })),
        planned,
        actual,
        difference: Math.round((actual - planned) * 100) / 100,
        pct: planned > 0 ? (actual - planned) / planned : null,
        notComparable: programs.filter((p) => !both.includes(p)).map((p) => ({ code: p.code, name: p.name, planned: amount(p.planned), actual: amount(p.actual) })),
      };
    }
  }

  return {
    fy: yearDoc.fy,
    planOnly,
    authorities: amount(o.authorities),
    expenditures,
    plannedTotal: sum('planned'),
    objects,
    programs: programs.length ? {
      kind,
      groups,
      plannedTotal: sum('planned'),
      actualTotal,
      difference: !planOnly && actualTotal != null && expenditures != null ? Math.round((actualTotal - expenditures) * 100) / 100 : null,
      reconciles: !planOnly && actualTotal != null && expenditures != null ? Math.abs(actualTotal - expenditures) <= tol : null,
    } : null,
    comparison,
  };
}

/** "0.4567" -> "45.7%"; small shares keep one decimal, null -> "". */
export const formatPct = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '');
/** Signed percentage change: +12.3% / −4.0%. */
export const formatChange = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}%` : '');
/** Exact dollars with cents: $1,234,567.89 (negative with a minus sign). */
export function formatCadExact(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  const s = Math.abs(n).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? '−' : ''}$${s}`;
}
