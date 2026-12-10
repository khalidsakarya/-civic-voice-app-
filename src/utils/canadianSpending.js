/**
 * "Where the Money Goes" (Canada, federal): government-wide figures built in the browser from documents that are already
 * verified and stored. Pure helpers; no Firestore import, no React.
 *
 * - Actual expenditures and authorities: the Budget Distribution year document (`ca-federal-budget-<fy>`, Public Accounts
 *   of Canada via GC InfoBase). Each organization's expenditures by standard object already reconcile to its Public
 *   Accounts expenditures; the government-wide figures here are their sums, checked again.
 * - Who receives money: the Government Contracts and Grants & Contributions summaries. Their values are commitments
 *   (contract values and award values disclosed in a fiscal year), not payments. They are listed beside the spending
 *   figures and are never added to them, to each other, or expressed as a share of them.
 *
 * Authorities (what Parliament made available) are shown next to expenditures and never added to them.
 */

const cents = (n) => Math.round(n * 100);
const fromCents = (c) => c / 100;
const amount = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const BUDGET_FY_RE = /^(\d{4})-(\d{2})$/;

/** Budget years are written "2025-26"; contracts and grants use "2025-2026". */
export function longFiscalYear(fy) {
  const m = String(fy || '').match(BUDGET_FY_RE);
  return m ? `${m[1]}-${Number(m[1]) + 1}` : null;
}
/** "2025-26" -> "2025–26". */
export const shortFyLabel = (fy) => { const m = String(fy || '').match(BUDGET_FY_RE); return m ? `${m[1]}–${m[2]}` : ''; };

/** Fiscal years of the budget summary that have Public Accounts figures (actual spending), newest first. */
export function actualYears(budgetSummary) {
  if (!budgetSummary || !Array.isArray(budgetSummary.years)) return [];
  return budgetSummary.years.filter((y) => !y.planOnly && y.coverage && y.coverage.publicAccounts > 0).map((y) => y.fy);
}

/**
 * Government-wide actual spending for one Public Accounts year.
 * @param yearDoc  the managed `ca-federal-budget-<fy>` document
 * @param summary  the prepared budget summary (standard object labels, tolerance)
 * @returns null for a plan year or a document without Public Accounts figures; otherwise
 *   { fy, organizations, expenditures, authorities, categories, gross, revenues, notBrokenDown, reconciliation, byOrganization }
 */
export function governmentSpending(yearDoc, summary) {
  if (!yearDoc || !Array.isArray(yearDoc.organizations) || !(yearDoc.basis && yearDoc.basis.publicAccounts)) return null;
  const defs = (summary && Array.isArray(summary.standardObjects)) ? summary.standardObjects : [];
  const tol = (summary && amount(summary.tolerance)) ?? 5;
  const orgs = yearDoc.organizations.filter((o) => o && Number.isInteger(o.orgId) && amount(o.expenditures) != null);
  if (!orgs.length) return null;

  let expC = 0; let authC = 0; let authOrgs = 0; let notBrokenC = 0;
  const notBrokenOrgs = [];
  const mismatched = [];
  const byKey = new Map(defs.map((d) => [d.key, 0]));
  orgs.forEach((o) => {
    expC += cents(o.expenditures);
    if (amount(o.authorities) != null) { authC += cents(o.authorities); authOrgs += 1; }
    const so = o.standardObjects && typeof o.standardObjects === 'object' ? o.standardObjects : null;
    if (!so) { notBrokenC += cents(o.expenditures); notBrokenOrgs.push(o.orgId); return; }
    let orgNet = 0;
    defs.forEach((d) => { const v = amount(so[d.key]); if (v != null) { byKey.set(d.key, byKey.get(d.key) + cents(v)); orgNet += cents(v); } });
    if (Math.abs(orgNet - cents(o.expenditures)) > cents(tol)) mismatched.push({ orgId: o.orgId, difference: fromCents(orgNet - cents(o.expenditures)) });
  });

  const spend = defs.filter((d) => d.kind !== 'revenue');
  const grossC = spend.reduce((n, d) => n + byKey.get(d.key), 0);
  const categories = spend.map((d) => ({ key: d.key, label: d.label, value: fromCents(byKey.get(d.key)), share: grossC > 0 ? byKey.get(d.key) / grossC : null }))
    .filter((c) => c.value !== 0).sort((a, b) => b.value - a.value);
  const revenues = defs.filter((d) => d.kind === 'revenue').map((d) => ({ key: d.key, label: d.label, value: fromCents(byKey.get(d.key)) })).filter((r) => r.value !== 0);
  const revenueC = revenues.reduce((n, r) => n + cents(r.value), 0);
  const shownC = grossC + revenueC + notBrokenC; // categories, less revenues, plus organizations without a breakdown
  const differenceC = shownC - expC;

  const totalC = expC;
  const byOrganization = orgs.map((o) => ({
    orgId: o.orgId,
    expenditures: o.expenditures,
    authorities: amount(o.authorities),
    share: totalC > 0 ? cents(o.expenditures) / totalC : null,
  })).sort((a, b) => b.expenditures - a.expenditures);

  return {
    fy: yearDoc.fy,
    organizations: orgs.length,
    expenditures: fromCents(expC),
    authorities: authOrgs ? fromCents(authC) : null,
    authoritiesOrganizations: authOrgs,
    categories,
    gross: fromCents(grossC),
    revenues,
    notBrokenDown: { value: fromCents(notBrokenC), organizations: notBrokenOrgs },
    reconciliation: {
      shown: fromCents(shownC),
      expenditures: fromCents(expC),
      difference: fromCents(differenceC),
      // Each organization reconciles within the source tolerance, so the sum may differ by at most that much per organization.
      reconciles: mismatched.length === 0 && Math.abs(differenceC) <= cents(tol) * orgs.length,
      mismatched,
    },
    byOrganization,
  };
}

/** Groups organizations by ministerial portfolio (profile field `ministry`); organizations without one are "Other". */
export function byPortfolio(byOrganization, orgs) {
  const profiles = new Map((orgs || []).map((o) => [o.orgId, o]));
  const groups = new Map();
  let totalC = 0;
  (byOrganization || []).forEach((r) => {
    const p = profiles.get(r.orgId);
    const name = (p && typeof p.ministry === 'string' && p.ministry.trim()) || 'Other';
    const g = groups.get(name) || { name, valueC: 0, organizations: 0 };
    g.valueC += cents(r.expenditures); g.organizations += 1; totalC += cents(r.expenditures);
    groups.set(name, g);
  });
  return [...groups.values()].map((g) => ({ name: g.name, value: fromCents(g.valueC), organizations: g.organizations, share: totalC > 0 ? g.valueC / totalC : null }))
    .sort((a, b) => b.value - a.value);
}

/**
 * Suppliers with the largest contract values disclosed in a fiscal year (Government Contracts summary).
 * Values are contract commitments disclosed in the year (new contracts plus net amendments), not payments.
 */
export function topContractors(contractsSummary, fyLong, n = 10) {
  const y = contractsSummary && Array.isArray(contractsSummary.years) ? contractsSummary.years.find((e) => e.fy === fyLong) : null;
  if (!y || !y.suppliers || !Array.isArray(y.suppliers.top)) return null;
  return {
    fy: y.fy,
    complete: !!y.complete,
    disclosedValue: amount(y.disclosedValue),
    distinct: amount(y.suppliers.distinct),
    top: y.suppliers.top.filter((s) => s && typeof s.name === 'string' && amount(s.value) != null).slice(0, n)
      .map((s) => ({ name: s.name, value: s.value })),
  };
}

/**
 * Recipients with the largest grant and contribution awards disclosed in a fiscal year (Grants & Contributions summary).
 * Values are award commitments, often over several years, not payments. Individuals are never named in the source data.
 */
export function topGrantRecipients(grantsSummary, fyLong, n = 10) {
  const y = grantsSummary && Array.isArray(grantsSummary.years) ? grantsSummary.years.find((e) => e.fy === fyLong) : null;
  if (!y || !y.recipients || !Array.isArray(y.recipients.top)) return null;
  return {
    fy: y.fy,
    complete: !!y.complete,
    awardValue: amount(y.value),
    awards: amount(y.agreements),
    distinct: amount(y.recipients.distinct),
    top: y.recipients.top.filter((r) => r && typeof r.name === 'string' && amount(r.value) != null).slice(0, n)
      .map((r) => ({ name: r.name, value: r.value, location: typeof r.location === 'string' ? r.location : null })),
  };
}
