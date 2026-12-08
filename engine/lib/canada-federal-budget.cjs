/**
 * Budget Distribution for Canadian federal organizations (Government Ministries section, phase 1). Deterministic: no AI,
 * no estimates. Every figure is an official figure or a sum of official figures.
 *
 * Sources: Treasury Board of Canada Secretariat, GC InfoBase open datasets (open.canada.ca dataset
 * a35cf382-690c-4221-a971-cf0fd189a46f), Open Government Licence – Canada:
 *   - Federal Organizations (organizations.csv): which organizations are shown (the same rule as the organization
 *     profiles, engine/lib/canada-federal-organizations.cjs), keyed by the same GC InfoBase organization id;
 *   - Public Accounts of Canada, Authorities and Expenditures by Vote (eav_eac_en.csv): total authorities available and
 *     expenditures per organization and fiscal year;
 *   - Public Accounts of Canada, Expenditures by Standard Object (eso_eac_en.csv): actual expenditures by official
 *     expenditure category, with revenues credited to the vote shown as negative amounts;
 *   - Federal Programs – Actual and Planned Spending (programs_spending.csv) and Federal Programs (programs.csv): planned
 *     spending (Departmental Plan) and actual spending (Departmental Results Report) by program, with program names and
 *     core responsibilities. `year` 2025 is fiscal year 2025-26.
 *
 * Output (collection federal_departments, jurisdiction 'CA-FED-BUDGET'): one summary document and one document per fiscal
 * year (`ca-federal-budget-<fy>`), so an organization's Budget Distribution tab costs two reads (summary + year).
 * The organization profiles document (`ca-federal-organizations`) is not read or changed by this module.
 */
'use strict';

const crypto = require('crypto');
const O = require('./canada-federal-organizations.cjs');

const COLLECTION = 'federal_departments';
const JURISDICTION = 'CA-FED-BUDGET';
const OFFICIAL_SOURCE = 'gc-infobase';
const SUMMARY_ID = 'ca-federal-budget-summary';
const KIND_SUMMARY = 'federal_budget_summary';
const KIND_YEAR = 'federal_budget_year';
const yearId = (fy) => `ca-federal-budget-${fy}`;

const DATASET_PAGE = 'https://open.canada.ca/data/en/dataset/a35cf382-690c-4221-a971-cf0fd189a46f';
const RES = (id, file) => `https://open.canada.ca/data/dataset/a35cf382-690c-4221-a971-cf0fd189a46f/resource/${id}/download/${file}`;
const SOURCE_URLS = {
  organizations: O.SOURCE_URLS.organizations,
  publicAccounts: O.SOURCE_URLS.publicAccounts,
  standardObjects: RES('27e54a33-3c39-42a9-8d58-46dd37c527e5', 'eso_eac_en.csv'),
  programSpending: RES('55934650-3380-44d5-82c1-bb68f8cc5abb', 'programs_spending.csv'),
  programs: RES('8d3cd22d-15b0-468a-bb75-c1e736107c45', 'programs.csv'),
};
const SOURCES = [
  { key: 'publicAccounts', name: 'Public Accounts of Canada, Authorities and Expenditures by Vote (via GC InfoBase)', url: DATASET_PAGE },
  { key: 'standardObjects', name: 'Public Accounts of Canada, Expenditures by Standard Object (via GC InfoBase)', url: DATASET_PAGE },
  { key: 'programSpending', name: 'Departmental Plans and Departmental Results Reports, Federal Programs: Actual and Planned Spending (via GC InfoBase)', url: DATASET_PAGE },
  { key: 'organizations', name: 'GC InfoBase, Federal Organizations and Federal Programs', url: DATASET_PAGE },
];
const LICENCE = { ...O.LICENCE };

/**
 * Official standard objects (Public Accounts of Canada), in their official order. `kind: 'revenue'` objects are revenues
 * credited to the vote; they are published as negative amounts and reduce net expenditures.
 */
const STANDARD_OBJECTS = [
  { key: 'personnel', label: 'Personnel', kind: 'expenditure' },
  { key: 'transportation_communications', label: 'Transportation and communications', kind: 'expenditure' },
  { key: 'information', label: 'Information', kind: 'expenditure' },
  { key: 'professional_special_services', label: 'Professional and special services', kind: 'expenditure' },
  { key: 'rentals', label: 'Rentals', kind: 'expenditure' },
  { key: 'repair_maintenance', label: 'Repair and maintenance', kind: 'expenditure' },
  { key: 'utilities_materials_supplies', label: 'Utilities, materials and supplies', kind: 'expenditure' },
  { key: 'land_buildings_works', label: 'Acquisition of land, buildings and works', kind: 'expenditure' },
  { key: 'machinery_equipment', label: 'Acquisition of machinery and equipment', kind: 'expenditure' },
  { key: 'transfer_payments', label: 'Transfer payments', kind: 'expenditure' },
  { key: 'public_debt_charges', label: 'Public debt charges', kind: 'expenditure' },
  { key: 'other_subsidies_payments', label: 'Other subsidies and payments', kind: 'expenditure' },
  { key: 'external_revenues', label: 'External revenues', kind: 'revenue' },
  { key: 'internal_revenues', label: 'Internal revenues', kind: 'revenue' },
];
const OBJECT_BY_LABEL = new Map(STANDARD_OBJECTS.map((s) => [s.label.toLowerCase(), s]));
const OBJECT_KEYS = STANDARD_OBJECTS.map((s) => s.key);

/** Public Accounts years kept (the same five as the organization profiles); program plans add the next year. */
const ACTUAL_YEARS = 5;
/** A difference up to this many dollars between two official totals is source rounding (amounts are published in cents
 * per line and rounded totals per organization). */
const RECONCILE_TOLERANCE = 5;
const VOLATILE_FIELDS = ['data_source_retrieved_at', 'last_updated', 'data_refresh'];
const LIMITS = { maxDocBytes: 900 * 1024, maxIndexEntries: 30000, minOrgsActualYear: 80, minOrgsPlanYear: 50, maxOrganizations: 400 };
const FETCH_POLICY = { timeoutMs: 180 * 1000, attempts: 3, retryDelayMs: 3000 };
const FY_RE = /^\d{4}-\d{2}$/;

const num = (v) => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const round2 = (n) => Math.round(n * 100) / 100;
const str = (v) => { const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; return t || null; };
/** Programs dataset `year` (start year) -> fiscal year "2025-26". */
const programYearToFy = (y) => { const n = Number(y); return Number.isInteger(n) && n > 1990 ? `${n}-${String((n + 1) % 100).padStart(2, '0')}` : null; };
const nextFy = (fy) => programYearToFy(Number(fy.slice(0, 4)) + 1);

function requireColumns(rows, cols, label) {
  if (!rows.length) throw new Error(`${label}: no rows`);
  const missing = cols.filter((c) => !(c in rows[0]));
  if (missing.length) throw new Error(`${label}: expected columns missing (${missing.join(', ')}); the published format changed`);
}

/** Organizations shown in the profiles: latest year, active, one of the included institutional forms. Pure. */
function shownOrganizationIds(organizations) {
  requireColumns(organizations, ['year', 'id', 'status', 'insitutional_form_id'], 'organizations');
  const latest = Math.max(...organizations.map((r) => Number(r.year)).filter(Number.isInteger));
  return new Set(organizations.filter((r) => Number(r.year) === latest && r.status === 'a' && O.INCLUDED_FORMS.includes(r.insitutional_form_id)).map((r) => Number(r.id)));
}

/**
 * Build the summary and the per-year documents. Pure.
 * @param {{ organizations: object[], publicAccounts: object[], standardObjects: object[], programSpending: object[],
 *           programs: object[], retrievedAt: string }} src
 * @returns {{ summary: object, years: { id: string, data: object }[], report: object }}
 */
function buildDocuments(src) {
  const shown = shownOrganizationIds(src.organizations);

  // Public Accounts: authorities and expenditures per organization-year (sum of votes and statutory items).
  requireColumns(src.publicAccounts, ['fy_ef', 'org_id', 'authorities', 'expenditures'], 'Public Accounts (authorities and expenditures)');
  const pa = new Map();
  for (const r of src.publicAccounts) {
    const fy = O.fiscalYear(r.fy_ef); const a = num(r.authorities); const e = num(r.expenditures);
    if (!fy || (a == null && e == null)) continue;
    const k = `${Number(r.org_id)}|${fy}`;
    const t = pa.get(k) || { authorities: 0, expenditures: 0 };
    t.authorities += a || 0; t.expenditures += e || 0;
    pa.set(k, t);
  }

  // Standard objects: one amount per organization-year-object (duplicates or unknown objects are a format change).
  requireColumns(src.standardObjects, ['fy_ef', 'org_id', 'sobj_en', 'expenditures'], 'Public Accounts (standard objects)');
  const so = new Map();
  for (const r of src.standardObjects) {
    const fy = O.fiscalYear(r.fy_ef); const v = num(r.expenditures);
    if (!fy || v == null) continue;
    const obj = OBJECT_BY_LABEL.get(String(r.sobj_en || '').trim().toLowerCase());
    if (!obj) throw new Error(`standard objects: unknown standard object "${r.sobj_en}"; the published format changed`);
    const k = `${Number(r.org_id)}|${fy}`;
    const t = so.get(k) || {};
    if (obj.key in t) throw new Error(`standard objects: duplicate ${obj.label} for organization ${r.org_id} in ${fy}`);
    t[obj.key] = v;
    so.set(k, t);
  }

  // Programs: names and core responsibilities (same year), planned (Departmental Plan) and actual (Results Report).
  requireColumns(src.programs, ['year', 'organization_id', 'type', 'id', 'program_code', 'parent_type', 'parent_id', 'name_en'], 'programs');
  requireColumns(src.programSpending, ['year', 'program_type', 'program_id', 'organization_id', 'program_code', 'expenditure_planned_1', 'expenditure'], 'program spending');
  const progMeta = new Map(src.programs.map((r) => [`${r.year}|${r.type}|${r.id}`, r]));
  const prog = new Map();
  const unnamed = [];
  for (const r of src.programSpending) {
    const fy = programYearToFy(r.year);
    if (!fy || r.program_type !== 'program') continue;
    const planned = num(r.expenditure_planned_1); const actual = num(r.expenditure);
    if (planned == null && actual == null) continue;
    const meta = progMeta.get(`${r.year}|program|${r.program_id}`);
    if (!meta || String(meta.organization_id) !== String(r.organization_id) || meta.program_code !== r.program_code) { unnamed.push(`${fy} ${r.organization_id} ${r.program_code}`); continue; }
    const cr = meta.parent_type === 'core_responsibility' ? progMeta.get(`${r.year}|core_responsibility|${meta.parent_id}`) : null;
    const k = `${Number(r.organization_id)}|${fy}`;
    const list = prog.get(k) || [];
    if (list.some((p) => p.code === r.program_code)) throw new Error(`program spending: duplicate program ${r.program_code} for organization ${r.organization_id} in ${fy}`);
    list.push({ code: str(r.program_code), name: str(meta.name_en), crName: cr ? str(cr.name_en) : null, planned: planned == null ? null : round2(planned), actual: actual == null ? null : round2(actual) });
    prog.set(k, list);
  }

  // Fiscal years: the last five Public Accounts years with standard objects, plus the next year when a plan exists.
  const keyYears = (m) => [...new Set([...m.keys()].map((k) => k.split('|')[1]))];
  const paYears = keyYears(pa).filter((fy) => keyYears(so).includes(fy)).sort();
  const actualYears = paYears.slice(-ACTUAL_YEARS);
  const latestActualYear = actualYears[actualYears.length - 1] || null;
  if (!latestActualYear) throw new Error('no Public Accounts year with standard objects');
  const planYear = nextFy(latestActualYear);
  const hasPlan = [...prog.entries()].some(([k, list]) => k.endsWith(`|${planYear}`) && list.some((p) => p.planned != null));
  const years = hasPlan ? [...actualYears, planYear] : actualYears;

  const yearDocs = [];
  const yearSummaries = [];
  for (const fy of years) {
    const ids = new Set();
    for (const m of [pa, so, prog]) for (const k of m.keys()) { const [id, y] = k.split('|'); if (y === fy && shown.has(Number(id))) ids.add(Number(id)); }
    const organizations = [...ids].sort((a, b) => a - b).map((orgId) => {
      const k = `${orgId}|${fy}`;
      const p = pa.get(k); const s = so.get(k); const list = prog.get(k) || [];
      const crs = [...new Set(list.map((x) => x.crName).filter(Boolean))];
      return {
        orgId,
        authorities: p ? round2(p.authorities) : null,
        expenditures: p ? round2(p.expenditures) : null,
        standardObjects: s ? Object.fromEntries(OBJECT_KEYS.filter((key) => key in s).map((key) => [key, round2(s[key])])) : null,
        coreResponsibilities: crs,
        programs: list
          .sort((a, b) => (Math.abs(b.actual ?? b.planned ?? 0) - Math.abs(a.actual ?? a.planned ?? 0)) || a.code.localeCompare(b.code))
          .map((x) => ({ code: x.code, name: x.name, cr: x.crName ? crs.indexOf(x.crName) : null, planned: x.planned, actual: x.actual })),
      };
    });
    const isActualYear = actualYears.includes(fy);
    const data = {
      id: yearId(fy), jurisdiction: JURISDICTION, officialSource: OFFICIAL_SOURCE, kind: KIND_YEAR, fy,
      basis: { publicAccounts: isActualYear, programsActual: organizations.some((o) => o.programs.some((x) => x.actual != null)), programsPlanned: organizations.some((o) => o.programs.some((x) => x.planned != null)) },
      organizations,
      data_source_retrieved_at: src.retrievedAt, last_updated: src.retrievedAt,
    };
    yearDocs.push({ id: data.id, data });
    yearSummaries.push({ fy, id: data.id, sha256: contentHash(data), ...yearReconciliation(data) });
  }

  const summary = {
    id: SUMMARY_ID, jurisdiction: JURISDICTION, officialSource: OFFICIAL_SOURCE, kind: KIND_SUMMARY,
    latestActualYear, planYear: hasPlan ? planYear : null, defaultYear: latestActualYear,
    years: yearSummaries.slice().reverse(),
    standardObjects: STANDARD_OBJECTS.map((s) => ({ ...s })),
    reconcileToleranceDollars: RECONCILE_TOLERANCE,
    sources: SOURCES.map((s) => ({ ...s })), licence: { ...LICENCE },
    data_source_retrieved_at: src.retrievedAt, last_updated: src.retrievedAt,
  };
  return { summary, years: yearDocs, report: { shownOrganizations: shown.size, unnamedProgramRows: unnamed.length, unnamedProgramSample: unnamed.slice(0, 10) } };
}

const cents = (n) => Math.round(n * 100);
const sumObjects = (o) => (o.standardObjects ? Object.values(o.standardObjects).reduce((n, v) => n + cents(v), 0) / 100 : null);
const sumPrograms = (o, f) => (o.programs.some((p) => p[f] != null) ? o.programs.reduce((n, p) => n + cents(p[f] || 0), 0) / 100 : null);

/**
 * Coverage and reconciliation of one year document against its official totals. Pure.
 * Standard objects (net of revenues) and program actual spending are each compared with the Public Accounts expenditures.
 */
function yearReconciliation(data) {
  const orgs = data.organizations;
  const diff = (a, b) => round2(a - b);
  const out = {
    organizations: orgs.length,
    withPublicAccounts: orgs.filter((o) => o.expenditures != null).length,
    withStandardObjects: orgs.filter((o) => o.standardObjects).length,
    withProgramsActual: orgs.filter((o) => sumPrograms(o, 'actual') != null).length,
    withProgramsPlanned: orgs.filter((o) => sumPrograms(o, 'planned') != null).length,
    totals: {
      authorities: round2(orgs.reduce((n, o) => n + (o.authorities || 0), 0)),
      expenditures: round2(orgs.reduce((n, o) => n + (o.expenditures || 0), 0)),
      standardObjectsNet: round2(orgs.reduce((n, o) => n + (sumObjects(o) || 0), 0)),
      programsActual: round2(orgs.reduce((n, o) => n + (sumPrograms(o, 'actual') || 0), 0)),
      programsPlanned: round2(orgs.reduce((n, o) => n + (sumPrograms(o, 'planned') || 0), 0)),
    },
    reconciliation: { standardObjects: { reconciled: 0, differing: [], withoutBreakdown: [] }, programsActual: { reconciled: 0, differing: [], withoutBreakdown: [] } },
  };
  if (!data.basis.publicAccounts) return out;
  for (const o of orgs) {
    if (o.expenditures == null) continue;
    for (const [key, total] of [['standardObjects', sumObjects(o)], ['programsActual', sumPrograms(o, 'actual')]]) {
      const r = out.reconciliation[key];
      if (total == null) r.withoutBreakdown.push(o.orgId);
      else if (Math.abs(total - o.expenditures) <= RECONCILE_TOLERANCE) r.reconciled += 1;
      else r.differing.push({ orgId: o.orgId, breakdown: total, publicAccounts: o.expenditures, difference: diff(total, o.expenditures) });
    }
  }
  return out;
}

// ---- hashing, validation, decisions -------------------------------------------------------------------------------

const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashFields = (doc) => Object.fromEntries(Object.entries(doc || {}).filter(([k]) => !VOLATILE_FIELDS.includes(k)));
const contentHash = (doc) => sha(JSON.stringify(canonical(hashFields(doc))));
/** Hash of a whole plan: every document id and its content hash. Approve this value for the first import. */
const planHash = (docs) => sha(docs.map((d) => `${d.id}:${contentHash(d.data)}`).sort().join('\n'));

/** Upper bound on Firestore's automatic index entries (two per leaf, one per array element). */
function indexEntries(v) {
  if (Array.isArray(v)) return v.length + v.reduce((n, x) => n + indexEntries(x), 0);
  if (v && typeof v === 'object') return Object.values(v).reduce((n, x) => n + indexEntries(x), 0);
  return 2;
}

const isAmount = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e13;
const isAmountOrNull = (v) => v === null || isAmount(v);

function validateDocuments({ summary, years }, limits = LIMITS) {
  const errors = [];
  const bytes = (d) => Buffer.byteLength(JSON.stringify(d), 'utf8');
  if (!summary || summary.id !== SUMMARY_ID || summary.jurisdiction !== JURISDICTION || summary.officialSource !== OFFICIAL_SOURCE || summary.kind !== KIND_SUMMARY) errors.push('summary identity');
  if (!summary || !FY_RE.test(String(summary.latestActualYear))) errors.push('summary latestActualYear');
  if (!summary || !Array.isArray(summary.years) || summary.years.length !== years.length) errors.push('summary years do not list every year document');
  for (const d of [{ id: SUMMARY_ID, data: summary }, ...years]) {
    if (bytes(d.data) > limits.maxDocBytes) errors.push(`${d.id} is ${bytes(d.data)} bytes, above ${limits.maxDocBytes}`);
    if (indexEntries(d.data) > limits.maxIndexEntries) errors.push(`${d.id} has up to ${indexEntries(d.data)} index entries, above ${limits.maxIndexEntries}`);
  }
  for (const { id, data } of years) {
    if (id !== yearId(data.fy) || data.id !== id || data.jurisdiction !== JURISDICTION || data.officialSource !== OFFICIAL_SOURCE || data.kind !== KIND_YEAR || !FY_RE.test(String(data.fy))) { errors.push(`${id}: identity`); continue; }
    const listed = summary && Array.isArray(summary.years) ? summary.years.find((y) => y.id === id) : null;
    if (!listed || listed.sha256 !== contentHash(data)) errors.push(`${id}: not listed in the summary with its content hash`);
    const orgs = data.organizations;
    if (!Array.isArray(orgs) || orgs.length > limits.maxOrganizations) { errors.push(`${id}: organizations`); continue; }
    const withPa = orgs.filter((o) => o && o.expenditures != null).length;
    const withPlan = orgs.filter((o) => o && Array.isArray(o.programs) && o.programs.some((p) => p.planned != null)).length;
    if (data.basis.publicAccounts && withPa < limits.minOrgsActualYear) errors.push(`${id}: only ${withPa} organizations with Public Accounts figures`);
    if (!data.basis.publicAccounts && withPlan < limits.minOrgsPlanYear) errors.push(`${id}: only ${withPlan} organizations with planned spending`);
    const seen = new Set();
    orgs.forEach((o, i) => {
      const at = `${id} organizations[${i}]`;
      if (!o || !Number.isInteger(o.orgId) || o.orgId <= 0 || seen.has(o.orgId)) { errors.push(`${at}: bad or duplicate orgId`); return; }
      seen.add(o.orgId);
      if (Object.keys(o).sort().join(',') !== 'authorities,coreResponsibilities,expenditures,orgId,programs,standardObjects') errors.push(`${at}: unexpected field set`);
      if (!isAmountOrNull(o.authorities) || !isAmountOrNull(o.expenditures)) errors.push(`${at}: bad Public Accounts amounts`);
      if (!data.basis.publicAccounts && (o.expenditures !== null || o.standardObjects !== null)) errors.push(`${at}: actual figures in a plan-only year`);
      if (o.standardObjects !== null && (typeof o.standardObjects !== 'object' || !Object.keys(o.standardObjects).length
        || Object.entries(o.standardObjects).some(([k, v]) => !OBJECT_KEYS.includes(k) || !isAmount(v)))) errors.push(`${at}: bad standard objects`);
      if (o.standardObjects && STANDARD_OBJECTS.some((s) => s.kind === 'revenue' && o.standardObjects[s.key] > 0)) errors.push(`${at}: a revenue object is positive`);
      if (!Array.isArray(o.coreResponsibilities) || o.coreResponsibilities.some((c) => typeof c !== 'string' || !c || c.length > 400)) errors.push(`${at}: bad core responsibilities`);
      if (!Array.isArray(o.programs)) { errors.push(`${at}: programs`); return; }
      const codes = new Set();
      o.programs.forEach((p, j) => {
        if (!p || typeof p.code !== 'string' || !p.code || codes.has(p.code)) errors.push(`${at} programs[${j}]: bad or duplicate code`);
        codes.add(p && p.code);
        if (!p || typeof p.name !== 'string' || !p.name || p.name.length > 400) errors.push(`${at} programs[${j}]: bad name`);
        if (!p || !(p.cr === null || (Number.isInteger(p.cr) && p.cr >= 0 && p.cr < o.coreResponsibilities.length))) errors.push(`${at} programs[${j}]: bad core responsibility index`);
        if (!p || !isAmountOrNull(p.planned) || !isAmountOrNull(p.actual) || (p.planned === null && p.actual === null)) errors.push(`${at} programs[${j}]: bad amounts`);
        if (p && !data.basis.publicAccounts && p.actual !== null) errors.push(`${at} programs[${j}]: actual spending in a plan-only year`);
      });
    });
  }
  if (summary && Array.isArray(summary.years)) {
    const fys = summary.years.map((y) => y.fy);
    if (fys.some((fy, i) => i > 0 && !(fy < fys[i - 1]))) errors.push('summary years not in descending order');
    if (!fys.includes(summary.defaultYear)) errors.push('summary defaultYear is not listed');
  }
  return { errors };
}

function decide(stored, fresh) {
  if (!stored) return 'create';
  return contentHash(stored) === contentHash(fresh) ? 'unchanged' : 'update';
}
const isManaged = (doc, managedBy) => !!doc && doc.jurisdiction === JURISDICTION && doc.officialSource === OFFICIAL_SOURCE
  && !!doc.data_refresh && doc.data_refresh.managed_by === managedBy;

// ---- download ------------------------------------------------------------------------------------------------------

/** One file, with a time limit per attempt (request and body) and bounded retries on network errors, 429 and 5xx. */
async function getText(url, fetchImpl, { timeoutMs = FETCH_POLICY.timeoutMs, attempts = FETCH_POLICY.attempts, retryDelayMs = FETCH_POLICY.retryDelayMs, label = url, log = () => {} } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    const ac = new AbortController();
    let timer;
    try {
      const work = (async () => {
        const res = await fetchImpl(url, { redirect: 'follow', signal: ac.signal, headers: { 'user-agent': 'civic-voice-canada data refresh' } });
        if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.retryable = res.status === 429 || res.status >= 500; throw e; }
        return res.text();
      })();
      work.catch(() => {});
      const body = await Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => { const e = new Error(`no complete answer within ${timeoutMs / 1000} s`); e.retryable = true; ac.abort(e); reject(e); }, timeoutMs); })]);
      if (/^\s*<(!doctype|html)/i.test(body)) { const e = new Error('received an HTML page instead of data'); e.retryable = false; throw e; }
      return body;
    } catch (err) {
      const retryable = err.retryable !== false && (err.retryable === true || err.name === 'TypeError' || err.name === 'AbortError');
      if (!retryable || attempt >= attempts) throw new Error(`${label}: ${err.message} (attempt ${attempt} of ${attempts}${retryable ? '' : ', not retried'})`);
      log(`${label}: ${err.message}; retrying`);
      await new Promise((r) => setTimeout(r, retryDelayMs * 2 ** (attempt - 1)));
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Download and parse every source. Any failure throws: the caller writes nothing and keeps the last verified data. */
async function fetchSources({ fetchImpl = globalThis.fetch, log = () => {}, policy = {} } = {}) {
  const keys = Object.keys(SOURCE_URLS);
  const texts = await Promise.all(keys.map((k) => getText(SOURCE_URLS[k], fetchImpl, { ...policy, label: k, log })));
  const out = {};
  keys.forEach((k, i) => { out[k] = O.parseCsvObjects(texts[i]); log(`${k}: ${out[k].length} rows`); });
  return out;
}

module.exports = {
  COLLECTION, JURISDICTION, OFFICIAL_SOURCE, SUMMARY_ID, KIND_SUMMARY, KIND_YEAR, SOURCE_URLS, SOURCES, LICENCE, STANDARD_OBJECTS,
  ACTUAL_YEARS, RECONCILE_TOLERANCE, VOLATILE_FIELDS, LIMITS, FETCH_POLICY,
  yearId, programYearToFy, shownOrganizationIds, buildDocuments, yearReconciliation, contentHash, planHash, indexEntries,
  validateDocuments, decide, isManaged, getText, fetchSources,
};
