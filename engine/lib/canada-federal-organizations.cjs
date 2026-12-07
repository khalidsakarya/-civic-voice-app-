/**
 * Canadian federal organizations (departments, agencies, departmental corporations, Crown corporations, agents of
 * Parliament) from the Treasury Board of Canada Secretariat's GC InfoBase open data. Deterministic: no AI, no estimates.
 *
 * Sources (all published by the Government of Canada; Open Government Licence – Canada):
 *   - GC InfoBase Open Datasets (open.canada.ca dataset a35cf382-690c-4221-a971-cf0fd189a46f):
 *       Federal Organizations (organizations.csv): legal and applied titles, institutional form, ministry (portfolio),
 *         appropriate minister(s), description / raison d'être, enabling instrument;
 *       Reference Values: names of ministers' offices, ministries and institutional forms;
 *       Public Accounts of Canada – Authorities and Expenditures by Vote (eav_eac_en.csv);
 *       Public Accounts of Canada – Transfer Payments (tp_pt_en.csv): grants and contributions paid;
 *       Departmental Plans and Departmental Results Reports – Expenditures and FTEs by program (rbpo_rppo_en.csv).
 *   - GC InfoBase organization lookups (the published GC InfoBase site data): official website and evaluation-report link.
 *   - Open Government Portal organization list (open.canada.ca CKAN API): the organization code used by the proactive
 *     disclosure searches (grants and contributions, contracts, travel, hospitality).
 *
 * The output is ONE document, `federal_departments/ca-federal-organizations`, so the app reads it with a single read.
 * Ministers are not stored here: the app joins the official ministry (`ministers`) by exact office title at display time.
 */
'use strict';

const crypto = require('crypto');

const DOC_ID = 'ca-federal-organizations';
const COLLECTION = 'federal_departments';
const OFFICIAL_SOURCE = 'gc-infobase';

const DATASET_PAGE = 'https://open.canada.ca/data/en/dataset/a35cf382-690c-4221-a971-cf0fd189a46f';
const RES = (id, file) => `https://open.canada.ca/data/dataset/a35cf382-690c-4221-a971-cf0fd189a46f/resource/${id}/download/${file}`;
const SOURCE_URLS = {
  organizations: RES('d9f87f7f-62f9-4baf-a803-2d8743f38e76', 'organizations.csv'),
  referenceValues: RES('dda025d7-1805-411a-bd4c-ef14b2d8a704', 'reference_values.csv'),
  publicAccounts: RES('3bafde71-8cb8-460e-93e2-691295221063', 'eav_eac_en.csv'),
  transferPayments: RES('f942e312-df08-4f05-8fba-8b37b2a688db', 'tp_pt_en.csv'),
  plansResults: RES('64774bc1-c90a-4ae2-a3ac-d9b50673a895', 'rbpo_rppo_en.csv'),
  lookups: 'https://cdn-rdc.ea-ad.ca/InfoBase/lookups_en.json.js',
  openGovOrgs: 'https://open.canada.ca/data/api/action/organization_list?all_fields=true&limit=1000',
};
const SOURCES = [
  { key: 'organizations', name: 'GC InfoBase, Federal Organizations (Treasury Board of Canada Secretariat)', url: DATASET_PAGE },
  { key: 'publicAccounts', name: 'Public Accounts of Canada, Authorities and Expenditures by Vote (via GC InfoBase)', url: DATASET_PAGE },
  { key: 'transferPayments', name: 'Public Accounts of Canada, Transfer Payments (via GC InfoBase)', url: DATASET_PAGE },
  { key: 'plansResults', name: 'Departmental Plans and Departmental Results Reports, Expenditures and Full-Time Equivalents (via GC InfoBase)', url: DATASET_PAGE },
  { key: 'lookups', name: 'GC InfoBase, organization profiles (website and evaluation reports)', url: 'https://www.tbs-sct.canada.ca/ems-sgd/edb-bdd/index-eng.html' },
  { key: 'openGovOrgs', name: 'Open Government Portal, organization list (proactive disclosure codes)', url: 'https://open.canada.ca/en' },
];
const LICENCE = { name: 'Open Government Licence – Canada', url: 'https://open.canada.ca/en/open-government-licence-canada' };

/** Institutional forms shown in the app, in display order. Labels come from the official reference values. */
const INCLUDED_FORMS = ['min_dept', 'dept_agency', 'serv_agency', 'spec_op_agency', 'dept_corp', 'agents_parl', 'crown_corp'];

const VOLATILE_FIELDS = ['data_source_retrieved_at', 'last_updated', 'data_refresh'];
const TOP_LEVEL_FIELDS = ['id', 'jurisdiction', 'officialSource', 'kind', 'organizationsYear', 'latestPublicAccountsYear', 'latestResultsYear',
  'latestPlanYear', 'counts', 'organizations', 'sources', 'licence', 'data_source_retrieved_at', 'last_updated', 'data_refresh'];
const ORG_FIELDS = ['orgId', 'deptCode', 'abbr', 'name', 'legalTitle', 'appliedTitle', 'form', 'formLabel', 'ministry', 'ministerTitles',
  'description', 'enablingInstrument', 'incorporatedYear', 'faaSchedule', 'website', 'evaluationUrl', 'auditor', 'openGovOrg',
  'publicAccounts', 'transferPayments', 'ftes', 'plannedSpending'];
const PUBLIC_ACCOUNTS_YEARS = 5;
const LIMITS = { minOrganizations: 100, maxOrganizations: 400, minDepartments: 15, maxBytes: 900 * 1024 };
const WEB_URL_RE = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.ca(\/[^\s"<>]*)?$/i;
const FY_RE = /^\d{4}-\d{2}$/;

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes); first row is the header. Returns objects. */
function parseCsvObjects(text) {
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i += 1; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i += 1; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const data = rows.filter((r) => r.some((x) => x.trim() !== ''));
  if (!data.length) return [];
  const head = data[0].map((h) => h.trim());
  return data.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] === undefined ? '' : r[i]])));
}

function requireColumns(rows, cols, label) {
  if (!rows.length) throw new Error(`${label}: no rows`);
  const missing = cols.filter((c) => !(c in rows[0]));
  if (missing.length) throw new Error(`${label}: expected columns missing (${missing.join(', ')}); the published format changed`);
}

const str = (v) => { const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; return t || null; };
const num = (v) => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const round2 = (n) => Math.round(n * 100) / 100;
/** "FY 2025-26" | "2025-2026" | "2025-26" -> "2025-26" (null if not a fiscal year). */
function fiscalYear(v) {
  const m = /(\d{4})-(\d{2,4})/.exec(String(v || ''));
  if (!m) return null;
  const end = m[2].length === 4 ? m[2].slice(2) : m[2];
  return (Number(m[1]) + 1) % 100 === Number(end) ? `${m[1]}-${end}` : null;
}
function webUrl(v) {
  const t = str(v);
  if (!t) return null;
  const u = /^https?:\/\//i.test(t) ? t.replace(/^http:/i, 'https:') : `https://${t}`;
  return WEB_URL_RE.test(u) ? u : null;
}
const idList = (v) => String(v || '').replace(/[{}\s]/g, '').split(',').filter(Boolean);

/** Reference values -> { minister: Map, ministry: Map, institutional_form: Map } (id -> English name). */
function referenceMaps(rows) {
  requireColumns(rows, ['type', 'id', 'name_en'], 'reference values');
  const maps = { minister: new Map(), ministry: new Map(), institutional_form: new Map() };
  for (const r of rows) if (maps[r.type]) maps[r.type].set(String(r.id), str(r.name_en));
  for (const [k, m] of Object.entries(maps)) if (!m.size) throw new Error(`reference values: no ${k} entries`);
  return maps;
}

/** GC InfoBase lookups (JSON with an `igoc` CSV string) -> Map orgId -> { website, evaluationUrl }. */
function lookupLinks(lookupsText) {
  let j;
  try { j = JSON.parse(String(lookupsText)); } catch (_) { throw new Error('GC InfoBase lookups: not JSON'); }
  if (!j || typeof j.igoc !== 'string') throw new Error('GC InfoBase lookups: no igoc table');
  const rows = parseCsvObjects(j.igoc);
  requireColumns(rows, ['org_id', 'dept_website_en', 'eval_url_en'], 'GC InfoBase lookups (igoc)');
  return new Map(rows.map((r) => [String(r.org_id), { website: webUrl(r.dept_website_en), evaluationUrl: webUrl(r.eval_url_en) }]));
}

const normTitle = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").toLowerCase()
  .replace(/\bthe\b/g, ' ').replace(/[^a-z0-9'()&,.-]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Open Government Portal organizations -> Map normalised English title -> organization code (e.g. "hc-sc"). */
function openGovOrgCodes(json, { minEntries = 100 } = {}) {
  const list = json && json.result;
  if (!Array.isArray(list) || list.length < minEntries) throw new Error('Open Government Portal organization list: unexpected response');
  const map = new Map();
  const dup = new Set();
  for (const o of list) {
    if (!o || o.state !== 'active' || !/^[a-z0-9-]{2,40}$/.test(String(o.name))) continue;
    const en = (o.title_translated && o.title_translated.en) || String(o.title || '').split('|')[0];
    const k = normTitle(en);
    if (!k) continue;
    if (map.has(k) && map.get(k) !== o.name) dup.add(k);
    map.set(k, o.name);
  }
  dup.forEach((k) => map.delete(k)); // ambiguous titles get no link
  return map;
}

/**
 * Build the organizations document from the parsed sources. Pure.
 * @param {{ organizations: object[], referenceValues: object[], publicAccounts: object[], transferPayments: object[],
 *           plansResults: object[], lookupsText: string, openGovOrgs: object, retrievedAt: string }} src
 */
function buildDocument(src, { minOpenGovOrgs = 100 } = {}) {
  const refs = referenceMaps(src.referenceValues);
  const links = lookupLinks(src.lookupsText);
  const ogCodes = openGovOrgCodes(src.openGovOrgs, { minEntries: minOpenGovOrgs });

  requireColumns(src.organizations, ['year', 'id', 'dept_code', 'ministry_id', 'legal_title_en', 'applied_title_en', 'description_en',
    'enabling_instrument_en', 'auditor_en', 'abbreviation_en', 'faa_schedule_institutional', 'incorporated_year', 'status', 'insitutional_form_id', 'minister_ids'], 'organizations');
  const years = src.organizations.map((r) => Number(r.year)).filter(Number.isInteger);
  const organizationsYear = Math.max(...years);
  const current = src.organizations.filter((r) => Number(r.year) === organizationsYear && r.status === 'a' && INCLUDED_FORMS.includes(r.insitutional_form_id));

  // Public Accounts: authorities and expenditures per organization and fiscal year (sum of votes and statutory items).
  requireColumns(src.publicAccounts, ['fy_ef', 'org_id', 'authorities', 'expenditures'], 'Public Accounts (authorities and expenditures)');
  const pa = new Map();
  for (const r of src.publicAccounts) {
    const fy = fiscalYear(r.fy_ef);
    const a = num(r.authorities);
    const e = num(r.expenditures);
    if (!fy || (a == null && e == null)) continue;
    const key = `${r.org_id}|${fy}`;
    const t = pa.get(key) || { fy, authorities: 0, expenditures: 0 };
    t.authorities += a || 0;
    t.expenditures += e || 0;
    pa.set(key, t);
  }
  const paYears = [...new Set([...pa.values()].map((t) => t.fy))].sort();
  const latestPublicAccountsYear = paYears[paYears.length - 1] || null;
  const recentPaYears = paYears.slice(-PUBLIC_ACCOUNTS_YEARS).reverse();

  // Transfer payments (grants, contributions, other transfer payments) paid in the latest Public Accounts year.
  requireColumns(src.transferPayments, ['fy_ef', 'org_id', 'type', 'expenditures'], 'Public Accounts (transfer payments)');
  const tp = new Map();
  for (const r of src.transferPayments) {
    const fy = fiscalYear(r.fy_ef);
    if (fy !== latestPublicAccountsYear) continue;
    const e = num(r.expenditures);
    if (e == null) continue;
    const t = tp.get(String(r.org_id)) || { fy, grants: 0, contributions: 0, other: 0 };
    const type = String(r.type || '').toLowerCase();
    if (type === 'grant') t.grants += e; else if (type === 'contribution') t.contributions += e; else t.other += e;
    tp.set(String(r.org_id), t);
  }

  // Departmental Plans / Departmental Results Reports: FTEs (actual: latest year with results; planned: latest plan year).
  requireColumns(src.plansResults, ['fy_ef', 'organization_id', 'planned_spending_1', 'actual_spending', 'planned_ftes_1', 'actual_ftes'], 'Departmental Plans and Results');
  const rb = new Map();
  for (const r of src.plansResults) {
    const fy = fiscalYear(r.fy_ef);
    if (!fy) continue;
    const key = `${r.organization_id}|${fy}`;
    const t = rb.get(key) || { fy, plannedSpending: 0, actualSpending: 0, plannedFtes: 0, actualFtes: 0, hasActual: false, hasPlan: false };
    const ps = num(r.planned_spending_1); const as = num(r.actual_spending); const pf = num(r.planned_ftes_1); const af = num(r.actual_ftes);
    if (ps != null) { t.plannedSpending += ps; t.hasPlan = true; }
    if (pf != null) { t.plannedFtes += pf; t.hasPlan = true; }
    if (as) { t.actualSpending += as; t.hasActual = true; }
    if (af) { t.actualFtes += af; t.hasActual = true; }
    rb.set(key, t);
  }
  const rbYears = [...new Set([...rb.values()].map((t) => t.fy))].sort();
  const latestResultsYear = [...rbYears].reverse().find((fy) => [...rb.values()].some((t) => t.fy === fy && t.hasActual)) || null;
  const latestPlanYear = rbYears[rbYears.length - 1] || null;

  const organizations = current.map((r) => {
    const id = String(r.id);
    const legalTitle = str(r.legal_title_en);
    const appliedTitle = str(r.applied_title_en);
    const link = links.get(id) || {};
    const ministerTitles = [...new Set(idList(r.minister_ids).map((m) => refs.minister.get(m)).filter((t) => t && t !== 'Unspecified'))];
    const paRows = recentPaYears.map((fy) => pa.get(`${id}|${fy}`)).filter(Boolean).map((t) => ({ fy: t.fy, authorities: round2(t.authorities), expenditures: round2(t.expenditures) }));
    const tpRow = tp.get(id);
    const actual = latestResultsYear ? rb.get(`${id}|${latestResultsYear}`) : null;
    const plan = latestPlanYear ? rb.get(`${id}|${latestPlanYear}`) : null;
    const og = ogCodes.get(normTitle(appliedTitle)) || ogCodes.get(normTitle(legalTitle)) || null;
    return {
      orgId: Number(id),
      deptCode: str(r.dept_code),
      abbr: str(r.abbreviation_en),
      name: appliedTitle || legalTitle,
      legalTitle,
      appliedTitle,
      form: r.insitutional_form_id,
      formLabel: refs.institutional_form.get(r.insitutional_form_id) || null,
      ministry: refs.ministry.get(String(r.ministry_id)) || null,
      ministerTitles,
      description: str(r.description_en),
      enablingInstrument: str(r.enabling_instrument_en),
      incorporatedYear: Number.isInteger(Number(r.incorporated_year)) && r.incorporated_year ? Number(r.incorporated_year) : null,
      faaSchedule: str(r.faa_schedule_institutional),
      website: link.website || null,
      evaluationUrl: link.evaluationUrl || null,
      auditor: str(r.auditor_en),
      openGovOrg: og,
      publicAccounts: paRows,
      transferPayments: tpRow && (tpRow.grants || tpRow.contributions || tpRow.other)
        ? { fy: tpRow.fy, grants: round2(tpRow.grants), contributions: round2(tpRow.contributions), other: round2(tpRow.other) } : null,
      ftes: {
        actual: actual && actual.hasActual && actual.actualFtes ? { fy: actual.fy, value: Math.round(actual.actualFtes) } : null,
        planned: plan && plan.hasPlan && plan.plannedFtes ? { fy: plan.fy, value: Math.round(plan.plannedFtes) } : null,
      },
      plannedSpending: plan && plan.hasPlan && plan.plannedSpending ? { fy: plan.fy, value: round2(plan.plannedSpending) } : null,
    };
  });
  const order = (o) => INCLUDED_FORMS.indexOf(o.form);
  organizations.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, 'en'));

  const byForm = {};
  organizations.forEach((o) => { byForm[o.form] = (byForm[o.form] || 0) + 1; });
  return {
    id: DOC_ID,
    jurisdiction: 'CA',
    officialSource: OFFICIAL_SOURCE,
    kind: 'federal_organizations',
    organizationsYear,
    latestPublicAccountsYear,
    latestResultsYear,
    latestPlanYear,
    counts: { total: organizations.length, byForm },
    organizations,
    sources: SOURCES.map((s) => ({ ...s })),
    licence: { ...LICENCE },
    data_source_retrieved_at: src.retrievedAt,
    last_updated: src.retrievedAt,
  };
}

const isStrOrNull = (v, max) => v === null || (typeof v === 'string' && v.length > 0 && v.length <= max);
const isAmount = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e13;

/** Validate the document. Returns { errors: string[] }. */
function validateDocument(doc, limits = LIMITS) {
  const errors = [];
  if (!doc || typeof doc !== 'object') return { errors: ['not an object'] };
  const extra = Object.keys(doc).filter((k) => !TOP_LEVEL_FIELDS.includes(k));
  if (extra.length) errors.push(`unexpected fields: ${extra.join(', ')}`);
  if (doc.id !== DOC_ID || doc.jurisdiction !== 'CA' || doc.officialSource !== OFFICIAL_SOURCE || doc.kind !== 'federal_organizations') errors.push('wrong identity fields');
  if (!Number.isInteger(doc.organizationsYear) || doc.organizationsYear < 2020 || doc.organizationsYear > new Date().getUTCFullYear() + 1) errors.push('organizationsYear out of range');
  for (const k of ['latestPublicAccountsYear', 'latestResultsYear', 'latestPlanYear']) if (!FY_RE.test(String(doc[k]))) errors.push(`${k} is not a fiscal year`);
  if (!Array.isArray(doc.organizations)) return { errors: [...errors, 'organizations is not an array'] };
  const n = doc.organizations.length;
  if (n < limits.minOrganizations || n > limits.maxOrganizations) errors.push(`${n} organizations is outside ${limits.minOrganizations}-${limits.maxOrganizations}`);
  if (doc.organizations.filter((o) => o && o.form === 'min_dept').length < limits.minDepartments) errors.push(`fewer than ${limits.minDepartments} ministerial departments`);
  const ids = new Set();
  doc.organizations.forEach((o, i) => {
    const at = `organizations[${i}]${o && o.name ? ` (${o.name})` : ''}`;
    if (!o || typeof o !== 'object') { errors.push(`${at}: not an object`); return; }
    const k = Object.keys(o).sort().join(',');
    if (k !== [...ORG_FIELDS].sort().join(',')) errors.push(`${at}: unexpected field set`);
    if (!Number.isInteger(o.orgId) || o.orgId <= 0) errors.push(`${at}: bad orgId`);
    if (ids.has(o.orgId)) errors.push(`${at}: duplicate orgId ${o.orgId}`);
    ids.add(o.orgId);
    if (!isStrOrNull(o.name, 250) || !o.name) errors.push(`${at}: bad name`);
    if (!isStrOrNull(o.legalTitle, 250) || !o.legalTitle) errors.push(`${at}: bad legal title`);
    for (const f of ['deptCode', 'abbr', 'appliedTitle', 'formLabel', 'ministry', 'faaSchedule', 'auditor']) if (!isStrOrNull(o[f], 250)) errors.push(`${at}: bad ${f}`);
    for (const f of ['description', 'enablingInstrument']) if (!isStrOrNull(o[f], 3000)) errors.push(`${at}: bad ${f}`);
    if (!INCLUDED_FORMS.includes(o.form)) errors.push(`${at}: form ${o.form} not included`);
    if (!Array.isArray(o.ministerTitles) || o.ministerTitles.some((t) => typeof t !== 'string' || !t || t.length > 250)) errors.push(`${at}: bad ministerTitles`);
    if (o.incorporatedYear !== null && (!Number.isInteger(o.incorporatedYear) || o.incorporatedYear < 1600 || o.incorporatedYear > doc.organizationsYear)) errors.push(`${at}: bad incorporatedYear`);
    for (const f of ['website', 'evaluationUrl']) if (o[f] !== null && !WEB_URL_RE.test(String(o[f]))) errors.push(`${at}: ${f} is not an https .ca address`);
    if (o.openGovOrg !== null && !/^[a-z0-9-]{2,40}$/.test(String(o.openGovOrg))) errors.push(`${at}: bad openGovOrg`);
    if (!Array.isArray(o.publicAccounts) || o.publicAccounts.length > PUBLIC_ACCOUNTS_YEARS) errors.push(`${at}: bad publicAccounts`);
    else o.publicAccounts.forEach((p, j) => {
      if (!p || !FY_RE.test(String(p.fy)) || !isAmount(p.authorities) || !isAmount(p.expenditures) || Object.keys(p).length !== 3) errors.push(`${at}: bad publicAccounts[${j}]`);
      if (p && j > 0 && !(String(p.fy) < String(o.publicAccounts[j - 1].fy))) errors.push(`${at}: publicAccounts not in descending year order`);
    });
    if (o.transferPayments !== null) {
      const t = o.transferPayments;
      if (!t || t.fy !== doc.latestPublicAccountsYear || !['grants', 'contributions', 'other'].every((f) => isAmount(t[f])) || Object.keys(t).length !== 4) errors.push(`${at}: bad transferPayments`);
    }
    const fte = o.ftes;
    if (!fte || typeof fte !== 'object' || Object.keys(fte).sort().join(',') !== 'actual,planned') errors.push(`${at}: bad ftes`);
    else for (const f of ['actual', 'planned']) {
      const v = fte[f];
      if (v !== null && (!v || !FY_RE.test(String(v.fy)) || !Number.isInteger(v.value) || v.value <= 0 || v.value > 500000 || Object.keys(v).length !== 2)) errors.push(`${at}: bad ftes.${f}`);
    }
    const ps = o.plannedSpending;
    if (ps !== null && (!ps || !FY_RE.test(String(ps.fy)) || !isAmount(ps.value) || Object.keys(ps).length !== 2)) errors.push(`${at}: bad plannedSpending`);
  });
  if (!Array.isArray(doc.sources) || !doc.sources.length) errors.push('sources missing');
  if (!doc.licence || doc.licence.url !== LICENCE.url) errors.push('licence missing');
  for (const k of ['data_source_retrieved_at', 'last_updated']) if (k in doc && Number.isNaN(Date.parse(doc[k]))) errors.push(`${k} is not a timestamp`);
  const bytes = Buffer.byteLength(JSON.stringify(doc), 'utf8');
  if (bytes > limits.maxBytes) errors.push(`document is ${bytes} bytes, above ${limits.maxBytes}`);
  return { errors };
}

/** Stable JSON (sorted keys) of the document without volatile fields: the content that matters. */
function stableContent(doc) {
  const sort = (v) => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
  const copy = { ...(doc || {}) };
  VOLATILE_FIELDS.forEach((k) => delete copy[k]);
  return JSON.stringify(sort(copy));
}
const contentHash = (doc) => crypto.createHash('sha256').update(stableContent(doc)).digest('hex');

/** What changed between the stored and the fresh document, per organization. Pure. */
function diffDocuments(stored, fresh) {
  const out = { added: [], removed: [], changed: [], topLevel: [] };
  const before = new Map(((stored && stored.organizations) || []).map((o) => [o.orgId, o]));
  const after = new Map(((fresh && fresh.organizations) || []).map((o) => [o.orgId, o]));
  for (const [id, o] of after) {
    const p = before.get(id);
    if (!p) { out.added.push({ orgId: id, name: o.name }); continue; }
    const fields = ORG_FIELDS.filter((f) => JSON.stringify(p[f]) !== JSON.stringify(o[f]));
    if (fields.length) out.changed.push({ orgId: id, name: o.name, fields });
  }
  for (const [id, p] of before) if (!after.has(id)) out.removed.push({ orgId: id, name: p.name });
  for (const k of ['organizationsYear', 'latestPublicAccountsYear', 'latestResultsYear', 'latestPlanYear']) {
    if (stored && stored[k] !== (fresh && fresh[k])) out.topLevel.push({ field: k, from: stored[k] ?? null, to: (fresh && fresh[k]) ?? null });
  }
  return out;
}

/** Download every source (follows redirects). Any failure throws: the caller keeps the last verified data. */
async function fetchSources({ fetchImpl = globalThis.fetch, log = () => {} } = {}) {
  const get = async (key, as) => {
    const res = await fetchImpl(SOURCE_URLS[key], { redirect: 'follow', headers: { 'user-agent': 'civic-voice-canada data refresh' } });
    if (!res.ok) throw new Error(`${key}: HTTP ${res.status}`);
    const body = as === 'json' ? await res.json() : await res.text();
    log(`${key}: ${as === 'json' ? 'json' : `${body.length} chars`}`);
    if (as !== 'json' && /^\s*<(!doctype|html)/i.test(body)) throw new Error(`${key}: received an HTML page instead of data`);
    return body;
  };
  const [organizations, referenceValues, publicAccounts, transferPayments, plansResults, lookupsText, openGovOrgs] = await Promise.all([
    get('organizations'), get('referenceValues'), get('publicAccounts'), get('transferPayments'), get('plansResults'), get('lookups'), get('openGovOrgs', 'json'),
  ]);
  return {
    organizations: parseCsvObjects(organizations),
    referenceValues: parseCsvObjects(referenceValues),
    publicAccounts: parseCsvObjects(publicAccounts),
    transferPayments: parseCsvObjects(transferPayments),
    plansResults: parseCsvObjects(plansResults),
    lookupsText,
    openGovOrgs,
  };
}

module.exports = {
  DOC_ID, COLLECTION, OFFICIAL_SOURCE, SOURCE_URLS, SOURCES, LICENCE, INCLUDED_FORMS, VOLATILE_FIELDS, ORG_FIELDS, LIMITS, WEB_URL_RE,
  parseCsvObjects, fiscalYear, webUrl, normTitle, referenceMaps, lookupLinks, openGovOrgCodes,
  buildDocument, validateDocument, stableContent, contentHash, diffDocuments, fetchSources,
};
