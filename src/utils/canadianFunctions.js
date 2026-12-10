/**
 * Federal spending by purpose (Where the Money Goes, Canada): Statistics Canada table 10-10-0024-01, federal government
 * component, stored in one document (federal_departments/ca-federal-spending-by-function, written only by
 * engine/canada-federal-functions-update.cjs). Pure helpers; no Firestore import, no React.
 *
 * These figures are on Statistics Canada's government finance statistics basis. They are shown in their own panel and
 * are never added to, subtracted from, compared with or reconciled with the Public Accounts expenditures.
 */

export const CA_FUNCTIONS_COLLECTION = 'federal_departments';
export const CA_FUNCTIONS_DOC_ID = 'ca-federal-spending-by-function';
export const CA_FUNCTIONS_MANAGED_BY = 'civic-voice-app engine/canada-federal-functions-update.cjs';
export const CA_FUNCTIONS_CACHE_KEY = 'federal_functions:CA:v1';
const MILLION = 1e6;

export function isManagedFunctionsDoc(doc) {
  return !!doc && doc.id === CA_FUNCTIONS_DOC_ID && doc.kind === 'federal_spending_by_function' && doc.jurisdiction === 'CA-FED-FUNCTIONS'
    && doc.officialSource === 'statcan' && !!doc.data_refresh && doc.data_refresh.managed_by === CA_FUNCTIONS_MANAGED_BY
    && Array.isArray(doc.years) && doc.years.length > 0 && !!doc.table && typeof doc.table.url === 'string';
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The reference year matching a federal fiscal year ("2025-26"), in dollars, functions largest first. Null if absent. */
export function functionsForFy(doc, fy) {
  if (!isManagedFunctionsDoc(doc)) return null;
  const y = doc.years.find((x) => x.fy === fy);
  if (!y || !Array.isArray(y.functions)) return null;
  const functions = y.functions.filter((f) => num(f.value) !== null).map((f) => ({
    code: f.code, name: f.name, value: f.value * MILLION,
    subfunctions: (f.subfunctions || []).filter((s) => num(s.value) !== null).map((s) => ({ code: s.code, name: s.name, value: s.value * MILLION })).sort((a, b) => b.value - a.value),
  }));
  if (functions.length !== y.functions.length) return null;
  // Statistics Canada publishes no total for this table: shares are of the sum of the ten published functions.
  const sumMillions = y.functions.reduce((n, f) => n + f.value, 0);
  const sum = sumMillions * MILLION;
  return {
    referenceYear: y.referenceYear,
    fy: y.fy,
    status: y.status || null,
    released: y.released || null,
    sumOfFunctions: sum,
    functions: functions.map((f) => ({ ...f, share: sum > 0 ? f.value / sum : 0 })).sort((a, b) => b.value - a.value),
  };
}

/** Fiscal years covered by the document, newest first. */
export const functionsYears = (doc) => (isManagedFunctionsDoc(doc) ? doc.years.map((y) => y.fy) : []);
