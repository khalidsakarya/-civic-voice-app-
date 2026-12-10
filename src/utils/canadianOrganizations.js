/**
 * Canadian federal organizations (Government Ministries section). Pure helpers; no Firestore, no React.
 *
 * Data: ONE managed document, `federal_departments/ca-federal-organizations`, written by
 * engine/canada-federal-organizations-update.cjs from the Treasury Board of Canada Secretariat's GC InfoBase open data
 * (Open Government Licence – Canada). Anything else in `federal_departments` (the obsolete hand-entered Canadian records)
 * is never read for Canada.
 *
 * Ministers are not copied into that document. Each organization lists the official titles of its appropriate
 * minister(s) as published by GC InfoBase; the screen shows a person only when exactly one member of the current official
 * ministry (`ministers`, House of Commons and pm.gc.ca) holds that exact title. Otherwise the title is shown alone.
 */

export const CA_ORGS_COLLECTION = 'federal_departments';
export const CA_ORGS_DOC_ID = 'ca-federal-organizations';
export const CA_ORGS_MANAGED_BY = 'civic-voice-app engine/canada-federal-organizations-update.cjs';
export const CA_ORGS_CACHE_KEY = 'federal_organizations:CA:v1';

/** Display groups, each a set of GC InfoBase institutional forms (labels on cards are the official form names). */
export const CA_ORG_GROUPS = [
  { id: 'departments', label: 'Departments', forms: ['min_dept'] },
  { id: 'agencies', label: 'Agencies and departmental corporations', forms: ['dept_agency', 'serv_agency', 'spec_op_agency', 'dept_corp'] },
  { id: 'crown', label: 'Crown corporations', forms: ['crown_corp'] },
  { id: 'parliament', label: 'Agents of Parliament', forms: ['agents_parl'] },
];
const FORMS = CA_ORG_GROUPS.flatMap((g) => g.forms);
export const groupOf = (org) => (CA_ORG_GROUPS.find((g) => g.forms.includes(org && org.form)) || {}).id || null;

/**
 * The 15 ministries the section listed before official data: their citizen-opinion counters are keyed by these names
 * (`department_votes/CA_<name>`), so the same keys are kept for the same organizations (GC InfoBase organization id).
 */
export const CA_LEGACY_VOTE_NAMES = {
  127: 'Health Canada', 133: 'National Defence', 124: 'Finance Canada', 123: 'Immigration, Refugees and Citizenship',
  137: 'Environment and Climate Change', 135: 'Public Safety Canada', 128: 'Employment and Social Development', 138: 'Transport Canada',
  130: 'Innovation, Science and Economic Development', 134: 'Natural Resources Canada', 132: 'Justice Canada', 348: 'Indigenous Services Canada',
  1: 'Agriculture and Agri-Food Canada', 126: 'Global Affairs Canada', 122: 'Canadian Heritage',
};
/** Name used for the citizen-opinion counter of an organization (stable across title changes for the 15 legacy keys). */
export const voteNameOf = (org) => CA_LEGACY_VOTE_NAMES[org.orgId] || org.name;

const WEB_URL_RE = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.ca(\/[^\s"<>]*)?$/i;
const FY_RE = /^\d{4}-\d{2}$/;
const safeUrl = (u) => (typeof u === 'string' && WEB_URL_RE.test(u) ? u : null);
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const amount = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** True only for the managed GC InfoBase document. */
export function isManagedOrganizationsDoc(doc) {
  return !!doc && doc.id === CA_ORGS_DOC_ID && doc.jurisdiction === 'CA' && doc.officialSource === 'gc-infobase'
    && doc.kind === 'federal_organizations' && !!doc.data_refresh && doc.data_refresh.managed_by === CA_ORGS_MANAGED_BY
    && Array.isArray(doc.organizations);
}

function cleanOrg(o) {
  if (!o || !Number.isInteger(o.orgId) || !str(o.name) || !FORMS.includes(o.form)) return null;
  const fyRow = (r) => (r && FY_RE.test(String(r.fy)) ? r : null);
  return {
    orgId: o.orgId,
    name: str(o.name),
    legalTitle: str(o.legalTitle),
    abbr: str(o.abbr),
    form: o.form,
    formLabel: str(o.formLabel),
    group: groupOf(o),
    ministry: str(o.ministry),
    ministerTitles: Array.isArray(o.ministerTitles) ? o.ministerTitles.filter((t) => typeof t === 'string' && t) : [],
    description: str(o.description),
    enablingInstrument: str(o.enablingInstrument),
    incorporatedYear: Number.isInteger(o.incorporatedYear) ? o.incorporatedYear : null,
    auditor: str(o.auditor),
    website: safeUrl(o.website),
    evaluationUrl: safeUrl(o.evaluationUrl),
    openGovOrg: /^[a-z0-9-]{2,40}$/.test(String(o.openGovOrg)) ? o.openGovOrg : null,
    publicAccounts: (Array.isArray(o.publicAccounts) ? o.publicAccounts : [])
      .filter((r) => fyRow(r) && amount(r.authorities) != null && amount(r.expenditures) != null)
      .map((r) => ({ fy: r.fy, authorities: r.authorities, expenditures: r.expenditures })),
    transferPayments: fyRow(o.transferPayments) && ['grants', 'contributions', 'other'].every((k) => amount(o.transferPayments[k]) != null)
      ? { ...o.transferPayments } : null,
    ftes: {
      actual: o.ftes && fyRow(o.ftes.actual) && Number.isInteger(o.ftes.actual.value) ? { ...o.ftes.actual } : null,
      planned: o.ftes && fyRow(o.ftes.planned) && Number.isInteger(o.ftes.planned.value) ? { ...o.ftes.planned } : null,
    },
    plannedSpending: fyRow(o.plannedSpending) && amount(o.plannedSpending.value) != null ? { ...o.plannedSpending } : null,
  };
}

/** Managed document -> { orgs, years, retrievedAt, sources, licence } (or null when the document is not usable). */
export function prepareOrganizations(doc) {
  if (!isManagedOrganizationsDoc(doc)) return null;
  const orgs = doc.organizations.map(cleanOrg).filter(Boolean);
  if (!orgs.length) return null;
  return {
    orgs,
    years: {
      organizations: doc.organizationsYear,
      publicAccounts: FY_RE.test(String(doc.latestPublicAccountsYear)) ? doc.latestPublicAccountsYear : null,
      results: FY_RE.test(String(doc.latestResultsYear)) ? doc.latestResultsYear : null,
      plan: FY_RE.test(String(doc.latestPlanYear)) ? doc.latestPlanYear : null,
    },
    retrievedAt: typeof doc.data_source_retrieved_at === 'string' ? doc.data_source_retrieved_at : null,
    sources: Array.isArray(doc.sources) ? doc.sources.filter((s) => s && str(s.name) && /^https:\/\//.test(String(s.url))) : [],
    licence: doc.licence && /^https:\/\//.test(String(doc.licence.url)) ? doc.licence : null,
  };
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").toLowerCase()
  .replace(/\bthe\b/g, ' ').replace(/[^a-z0-9'()&,.-]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * An official title split into its offices: "Minister of Justice and Attorney General of Canada and Minister responsible
 * for ..." -> ["Minister of Justice", "Attorney General of Canada", "Minister responsible for ..."]. A split happens only
 * at " and " followed by the start of an office, so "Minister of Women and Gender Equality" stays whole.
 */
export function officialTitleSegments(title) {
  return String(title || '')
    .split(/\s+and\s+(?=(?:Associate\s+)?Minister\b|Secretary of State\b|President of\b|Leader of\b|Attorney General\b|Québec Lieutenant\b|Quebec Lieutenant\b)/)
    .map((s) => s.trim()).filter(Boolean);
}

/**
 * For each GC InfoBase minister title, the current office holder from the official ministry, when exactly one person's
 * official title has that exact office. `ministry` is prepareMinistry()'s result ({ cabinet, secretaries }).
 * @returns {{ title: string, person: null | { name, honorific, role, sourceUrl } }[]}
 */
export function matchMinisters(ministerTitles, ministry) {
  const people = ministry ? [...(ministry.cabinet || []), ...(ministry.secretaries || [])] : [];
  return (ministerTitles || []).map((title) => {
    const t = norm(title);
    // GC InfoBase names the office "Prime Minister"; the official ministry records it as "Prime Minister of Canada".
    const holders = t === 'prime minister'
      ? people.filter((p) => p.role === 'prime_minister')
      : people.filter((p) => officialTitleSegments(p.title).some((seg) => norm(seg) === t));
    const p = holders.length === 1 ? holders[0] : null;
    return { title, person: p ? { name: p.name, honorific: p.honorific || null, role: p.role, sourceUrl: p.sourceUrl || null } : null };
  });
}

/** "2025-26" -> "2025–26". */
export const fyLabel = (fy) => (FY_RE.test(String(fy)) ? String(fy).replace('-', '–') : '');

/** Canadian dollars, rounded for reading: $12.39 billion, $812.3 million, $45,210. */
export function formatCad(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  const a = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  // Round half up in whole units of the last shown digit before formatting: toFixed alone works on the binary value,
  // so $526,425 million (526.42499… billion) would show as $526.42 billion instead of $526.43 billion.
  if (a >= 1e9) return `${sign}$${(Math.round(a / 1e7) / 100).toFixed(2)} billion`;
  if (a >= 1e6) return `${sign}$${(Math.round(a / 1e5) / 10).toFixed(1)} million`;
  return `${sign}$${Math.round(a).toLocaleString('en-CA')}`;
}

const INFOBASE = 'https://www.tbs-sct.canada.ca/ems-sgd/edb-bdd/index-eng.html#infographic/dept';
const SEARCH = 'https://search.open.canada.ca';
/** Official links for one organization; a link is present only where the source supports it. */
export function organizationLinks(org) {
  const og = org.openGovOrg;
  return {
    profile: `${INFOBASE}/${org.orgId}/intro`,
    finances: `${INFOBASE}/${org.orgId}/financial`,
    people: `${INFOBASE}/${org.orgId}/people`,
    results: `${INFOBASE}/${org.orgId}/results`,
    website: org.website || null,
    evaluations: org.evaluationUrl || null,
    grants: og ? `${SEARCH}/grants/?owner_org=${og}` : null,
    contracts: og ? `${SEARCH}/contracts/?owner_org=${og}` : null,
    travel: og ? `${SEARCH}/travelq/?owner_org=${og}` : null,
    hospitality: og ? `${SEARCH}/hospitalityq/?owner_org=${og}` : null,
  };
}

/** Portfolio (ministry) names present, sorted. */
export function portfolioOptions(orgs) {
  return [...new Set((orgs || []).map((o) => o.ministry).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en'));
}

/** Count per display group. */
export function groupCounts(orgs) {
  const out = Object.fromEntries(CA_ORG_GROUPS.map((g) => [g.id, 0]));
  (orgs || []).forEach((o) => { if (o.group) out[o.group] += 1; });
  return out;
}

/** Search (name, legal title, acronym, portfolio, minister title) and filters (group, portfolio). Order is kept. */
export function filterOrganizations(orgs, { query = '', group = 'all', portfolio = 'all' } = {}) {
  const q = norm(query);
  return (orgs || []).filter((o) => {
    if (group !== 'all' && o.group !== group) return false;
    if (portfolio !== 'all' && o.ministry !== portfolio) return false;
    if (!q) return true;
    return [o.name, o.legalTitle, o.abbr, o.ministry, ...o.ministerTitles].some((s) => s && norm(s).includes(q));
  });
}

/** Latest Public Accounts row of an organization (or null). */
export const latestPublicAccounts = (org) => (org && org.publicAccounts && org.publicAccounts[0]) || null;
