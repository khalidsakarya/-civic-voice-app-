// Prime Minister & Executive (Canada): pure helpers for the PM profile screen.
// Data comes from official records only (see engine/lib/canada-pm-profile.cjs for the refreshed documents).

export const CA_PM_NAME = 'Mark Carney';
export const CA_PM_TERM_START = '2025-03-14';

// Official links (checked 2026-12-06).
export const CA_PM_HOC_PROFILE_URL = 'https://www.ourcommons.ca/members/en/mark-carney(28286)';
export const CA_PM_HOC_EXPENDITURES_URL = 'https://www.ourcommons.ca/ProactiveDisclosure/en/members/detail/28286';
export const CA_PM_NEWS_URL = 'https://www.pm.gc.ca/en/news';
export const CA_ETHICS_REGISTRY_URL = 'https://www.ethicscanada.ca/en/public-registry?q=Mark%20Carney';
export const CA_GEDS_DATASET_URL = 'https://open.canada.ca/data/en/dataset/8ec4a9df-b76b-4a67-8f93-cdbc2e040098';
export const CA_LOBBY_DATASET_URL = 'https://open.canada.ca/data/en/dataset/a34eb330-7136-4f5e-9f5f-3ba41df58b06';

// Lobbying: monthly communication reports that list the Prime Minister's Office as the institution of the
// designated public office holder. Kept under its own state key so it never mixes with MP/Senator name matches.
export const CA_PM_LOBBY_KEY = 'ca-pm:Mark Carney';
export const CA_PMO_INSTITUTION = "Prime Minister's Office (PMO)";

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…' };

/** Decodes HTML entities left in stored text (e.g. "Prabowo&nbsp;Subianto"). */
export function decodeHtmlEntities(s) {
  return String(s ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m)
    .replace(/ /g, ' ');
}

/** 'YYYY-MM-DD' from an ISO string or a Firestore Timestamp; null otherwise. */
export function dateOnly(v) {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate().toISOString().slice(0, 10);
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v));
  return m ? m[1] : null;
}

/** Senior PMO staff are shown only when they come from the GEDS open data refresh (the older list had no valid source). */
export function isVerifiedPmoStaff(sec) {
  return !!sec && sec.source_dataset === 'geds' && Array.isArray(sec.advisors) && sec.advisors.length > 0;
}

/** Items of the refreshed pm.gc.ca news document, or null when it is not there yet. */
export function pmNewsFromProfile(sec) {
  return sec && Array.isArray(sec.items) && sec.items.length > 0 ? sec.items : null;
}

const LOBBYIST_TYPES = { 'consultant-lobbyist': 'Consultant lobbyist', 'in-house-lobbyist': 'In-house lobbyist' };

/**
 * Communication reports naming the Prime Minister (PMO) since the term began: one entry per report number (the same
 * report can be stored twice by two past imports), newest first, plus counts by client organization.
 */
export function preparePmLobbying(records, { termStart = CA_PM_TERM_START } = {}) {
  const byReport = new Map();
  for (const r of records || []) {
    if (!r || r.dpoh_institution !== CA_PMO_INSTITUTION) continue;
    const date = dateOnly(r.meeting_date);
    const id = String(r.comlog_id ?? '').trim();
    if (!date || date < termStart || !/^\d+$/.test(id)) continue;
    const prev = byReport.get(id);
    if (!prev || (!prev.lobbyist_type && r.lobbyist_type)) byReport.set(id, { ...r, meeting_date: date });
  }
  const reports = [...byReport.values()]
    .map((r) => ({
      reportId: String(r.comlog_id),
      date: r.meeting_date,
      organization: String(r.client_organization || '').trim() || 'Organization not recorded',
      lobbyistType: LOBBYIST_TYPES[r.lobbyist_type] || null,
      officeHolderTitle: r.dpoh_title || null,
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.reportId.localeCompare(a.reportId));
  const orgs = new Map();
  for (const r of reports) {
    const o = orgs.get(r.organization) || { name: r.organization, reports: 0, lastDate: '' };
    o.reports += 1;
    if (r.date > o.lastDate) o.lastDate = r.date;
    orgs.set(r.organization, o);
  }
  const organizations = [...orgs.values()].sort((a, b) => b.reports - a.reports || b.lastDate.localeCompare(a.lastDate) || a.name.localeCompare(b.name));
  return {
    reports,
    total: reports.length,
    organizations,
    firstDate: reports.length ? reports[reports.length - 1].date : null,
    lastDate: reports.length ? reports[0].date : null,
  };
}

/** Ethics Commissioner declarations from the refreshed document: newest first, with counts by declaration type. */
export function prepareEthicsDisclosures(sec) {
  const list = sec && Array.isArray(sec.declarations) ? sec.declarations.filter((d) => d && d.id && d.type && d.url) : [];
  if (!list.length) return null;
  const declarations = [...list].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const counts = new Map();
  for (const d of declarations) counts.set(d.type, (counts.get(d.type) || 0) + 1);
  return {
    declarations,
    byType: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    retrievedAt: dateOnly(sec.retrieved_at),
  };
}
