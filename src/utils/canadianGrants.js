/**
 * Grants & Contributions of Canadian federal organizations (Government Ministries). Pure helpers plus one loader that
 * takes an injected document reader; no Firestore import, no React.
 *
 * Data: managed documents in `federal_departments` (jurisdiction 'CA-FED-GRANTS'), written by
 * engine/canada-federal-grants-update.cjs from the Treasury Board of Canada Secretariat's "Proactive Disclosure - Grants
 * and Contributions" (Open Government Licence – Canada):
 *   - ca-fed-grants-summary          totals per fiscal year and the SHA-256 of every other document;
 *   - ca-fed-grants-<FY>-top-<n>     the largest agreements of a year across all organizations;
 *   - ca-fed-grants-org-<code>       one organization: per year its totals, programs, recipients and largest agreements.
 * An organization tab costs at most two reads (summary + its document); the all-organizations view at most three
 * (summary + two parts). Each is cached for 24 hours and accepted only in the exact version the summary lists.
 *
 * Amounts are AGREEMENT VALUES (what the agreement commits, as last amended), not payments. Payments made in a year are
 * in the Public Accounts (the organization profile shows its transfer payments). Totals cover AWARDS (original
 * disclosures, at their value as last amended under the same reference number). Amendments that an organization disclosed
 * under their own reference number are listed apart and never added: organizations report their value either as the new
 * total or as the change only.
 */
import { cachedFetch, removeCache } from './browserCache';

export const CA_GRANTS_COLLECTION = 'federal_departments';
export const CA_GRANTS_SUMMARY_ID = 'ca-fed-grants-summary';
export const CA_GRANTS_MANAGED_BY = 'civic-voice-app engine/canada-federal-grants-update.cjs';
export const CA_GRANTS_SUMMARY_CACHE_KEY = 'federal_grants:CA:v1:summary';
export const caGrantsDocCacheKey = (id) => `federal_grants:CA:v1:${id}`;
const JURISDICTION = 'CA-FED-GRANTS';
const FY_RE = /^(\d{4})-(\d{4})$/;
const OG_RE = /^[a-z0-9-]{2,40}$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export const GRANT_TYPES = { G: 'Grant', C: 'Contribution', O: 'Other transfer payment' };

const managed = (doc) => !!doc && doc.jurisdiction === JURISDICTION && doc.officialSource === 'tbs-proactive-grants'
  && !!doc.data_refresh && doc.data_refresh.managed_by === CA_GRANTS_MANAGED_BY;

export function isManagedGrantsSummary(doc) {
  return managed(doc) && doc.id === CA_GRANTS_SUMMARY_ID && doc.kind === 'federal_grants_summary' && Array.isArray(doc.fiscalYears)
    && doc.fiscalYears.length > 0 && !!doc.organizations && typeof doc.organizations === 'object';
}
/** A part or organization document in the exact version the summary lists. */
export function isManagedGrantsDoc(doc, expectedSha256, kind) {
  return managed(doc) && doc.kind === kind && !!expectedSha256 && doc.data_refresh.content_sha256 === expectedSha256
    && (kind === 'federal_grants_largest' ? Array.isArray(doc.agreements) : Array.isArray(doc.years));
}

export const fyLabel = (fy) => { const m = String(fy || '').match(FY_RE); return m ? `${m[1]}–${m[2].slice(2)}` : ''; };
export function quarterLabel(period) {
  const m = String(period || '').match(/^(\d{4})-(\d{4})-Q([1-4])$/);
  return m ? `Q${m[3]} ${m[1]}–${m[2].slice(2)}` : '';
}

/** Managed summary -> what the views need (or null). Years newest first; the default is the latest complete year. */
export function prepareGrantsSummary(doc) {
  if (!isManagedGrantsSummary(doc)) return null;
  const years = doc.fiscalYears.filter((y) => y && FY_RE.test(String(y.fy)) && typeof y.agreements === 'number');
  if (!years.length) return null;
  const organizations = {};
  for (const [og, e] of Object.entries(doc.organizations)) {
    if (!OG_RE.test(og) || !e || !SHA_RE.test(String(e.sha256))) continue;
    organizations[og] = { id: e.id, title: e.title || og, sha256: e.sha256, profileOrgId: Number.isInteger(e.profileOrgId) ? e.profileOrgId : null };
  }
  const complete = years.find((y) => y.complete);
  return {
    years,
    defaultYear: (complete || years[0]).fy,
    organizations,
    rejected: doc.rejected || {},
    source: doc.source || {},
    licence: doc.licence && /^https:\/\//.test(String(doc.licence.url)) ? doc.licence : null,
    retrievedAt: typeof doc.data_source_retrieved_at === 'string' ? doc.data_source_retrieved_at : null,
  };
}

/** The Open Government code of a profile: its own, or the one the summary links to its GC InfoBase id. */
export function grantsCodeOf(summary, { org = null, orgId = null } = {}) {
  if (org) return org;
  if (!summary || orgId == null) return null;
  const hit = Object.entries(summary.organizations).find(([, e]) => e.profileOrgId === orgId);
  return hit ? hit[0] : null;
}

/**
 * Load the summary and, for one organization (`org` = Open Government code, or `orgId` = GC InfoBase id of a profile
 * without a code), its document; or, for all organizations (neither given), the largest awards of fiscal year `fy`
 * (default: the summary's default year). `readDoc(id)` returns the stored document ({ id, ...data }) or null. When the
 * cached summary is older than a document, the summary is refreshed once.
 * @returns {Promise<{ status: 'ready'|'unavailable'|'error', summary, fy, org, orgDoc, agreements }>}
 */
export async function loadGrants({ org = null, orgId = null, fy = null, readDoc, storage, ttlMs = DAY_MS }) {
  const read = async (id) => (await readDoc(id)) || null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { value } = await cachedFetch({ storage, key: CA_GRANTS_SUMMARY_CACHE_KEY, ttlMs, fetcher: () => read(CA_GRANTS_SUMMARY_ID), validate: isManagedGrantsSummary });
    const summary = prepareGrantsSummary(value);
    if (!summary) return { status: 'unavailable', summary: null, fy: null, org: null, orgDoc: null, agreements: null };
    const year = summary.years.find((y) => y.fy === fy) || summary.years.find((y) => y.fy === summary.defaultYear);
    const code = grantsCodeOf(summary, { org, orgId });
    if (org || orgId != null) {
      const entry = code ? summary.organizations[code] : null;
      if (!entry) return { status: 'ready', summary, fy: year.fy, org: code, orgDoc: null, agreements: null };
      const got = await cachedFetch({ storage, key: caGrantsDocCacheKey(entry.id), ttlMs, fetcher: () => read(entry.id), validate: (d) => isManagedGrantsDoc(d, entry.sha256, 'federal_grants_organization') });
      if (isManagedGrantsDoc(got.value, entry.sha256, 'federal_grants_organization')) return { status: 'ready', summary, fy: year.fy, org: code, orgDoc: got.value, agreements: null };
    } else {
      const parts = (year.largest && year.largest.parts) || [];
      const docs = [];
      for (const p of parts) {
        const got = await cachedFetch({ storage, key: caGrantsDocCacheKey(p.id), ttlMs, fetcher: () => read(p.id), validate: (d) => isManagedGrantsDoc(d, p.sha256, 'federal_grants_largest') });
        if (!isManagedGrantsDoc(got.value, p.sha256, 'federal_grants_largest')) { docs.length = 0; break; }
        docs.push(got.value);
      }
      if (docs.length === parts.length) {
        const agreements = docs.sort((a, b) => a.part - b.part).flatMap((d) => d.agreements);
        return { status: 'ready', summary, fy: year.fy, org: null, orgDoc: null, agreements };
      }
    }
    if (attempt === 0) removeCache(storage, CA_GRANTS_SUMMARY_CACHE_KEY);
    else return { status: 'error', summary, fy: year.fy, org: code, orgDoc: null, agreements: null };
  }
  return { status: 'error', summary: null, fy: null, org: null, orgDoc: null, agreements: null };
}

/**
 * The loader the views receive: forwards every request field (`org`, `orgId`, `fy`) to loadGrants with the app's reader
 * and storage. Profiles without an Open Government code (Indigenous Services, PacifiCan) are found only through `orgId`.
 */
export function makeGrantsLoader({ readDoc, storage }) {
  return ({ org = null, orgId = null, fy = null } = {}) => loadGrants({ org, orgId, fy, readDoc, storage });
}

/** Value bands for the amount filter (agreement value as last amended). */
export const CA_GRANT_VALUE_BANDS = [
  { id: 'all', label: 'Any amount' },
  { id: '10m', label: '$10 million or more', min: 1e7 },
  { id: '1m', label: '$1 million to $10 million', min: 1e6, max: 1e7 },
  { id: '100k', label: '$100,000 to $1 million', min: 1e5, max: 1e6 },
  { id: '25k', label: '$25,000 to $100,000', min: 25000, max: 1e5 },
  { id: 'under25k', label: 'Under $25,000', max: 25000 },
];

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Search (recipient, operating name, research organization, program, title, description, city, reference number and,
 * across organizations, the department's name) and filters (funding type, amount band, department). Order is kept.
 */
export function filterGrants(list, { query = '', type = 'all', value = 'all', org = 'all', departments = {} } = {}) {
  const q = norm(query).trim();
  const band = CA_GRANT_VALUE_BANDS.find((b) => b.id === value) || CA_GRANT_VALUE_BANDS[0];
  return (list || []).filter((g) => {
    if (org !== 'all' && g.org !== org) return false;
    if (type !== 'all' && g.type !== type) return false;
    if (band.min != null && !(g.value >= band.min)) return false;
    if (band.max != null && !(g.value < band.max)) return false;
    if (!q) return true;
    return [g.recipient, g.operating, g.research, g.program, g.title, g.description, g.city, g.ref, g.org && departments[g.org]].some((s) => s && norm(s).includes(q));
  });
}

/** How a recipient is shown: the published name, or a neutral label where Civic Voice does not show one. */
export function recipientLabel(g) {
  if (g.recipient) return g.recipient;
  if (g.batch) return 'Batch report (awards under $25,000 reported together)';
  if (g.rtype === 'P') return 'Individual or sole proprietorship (name not shown)';
  return 'Recipient not named in the disclosure';
}

export function locationLabel(g) {
  const parts = [g.city, g.province].filter(Boolean);
  if (g.country && g.country !== 'CA') parts.push(g.country);
  return parts.join(', ');
}

/** Departments present in a list, sorted by name: [{ org, name }]. */
export function grantDepartmentOptions(list, departments = {}) {
  return [...new Set((list || []).map((g) => g.org).filter(Boolean))].map((org) => ({ org, name: departments[org] || org }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** Department names from the summary: { code: English title }. */
export function departmentNames(summary) {
  return Object.fromEntries(Object.entries((summary && summary.organizations) || {}).map(([og, e]) => [og, e.title]));
}

export const pct = (part, whole) => (whole > 0 && Number.isFinite(part) ? `${((part / whole) * 100).toFixed(1)}%` : '');

const SEARCH = 'https://search.open.canada.ca/grants';
const enc = encodeURIComponent;
/** Official links for one agreement (the official search shows an agreement by department + reference number). */
export function grantLinks(og, ref) {
  const id = enc(`${og},${ref},current`);
  return { record: `${SEARCH}/record/${id}`, amendments: `${SEARCH}/record/${id}?amendments` };
}
/** Official search, optionally for a text query and/or a department code. */
export function officialGrantsSearchUrl({ query = '', org = null } = {}) {
  const p = [];
  if (query && query.trim()) p.push(`search_text=${enc(query.trim())}`);
  if (org && OG_RE.test(org)) p.push(`owner_org=${enc(org)}`);
  return `${SEARCH}/${p.length ? `?${p.join('&')}` : ''}`;
}
