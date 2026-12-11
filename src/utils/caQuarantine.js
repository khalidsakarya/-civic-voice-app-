/**
 * Canadian v1 accuracy quarantine (CV-LAUNCH-DEC-001 rev. 2026-12-04).
 *
 * Canada-only display gates for content that is not backed by an accurate official source, or that the launch decision
 * explicitly defers as high-risk named-person disclosure. Nothing is deleted: the Firestore documents stay as they are and
 * these sections can be restored by flipping a flag once a source is verified and the decision record is updated.
 * US, UK and Australian screens are not affected (every gate is applied only on Canadian paths).
 */

export const CA_QUARANTINE = Object.freeze({
  /** PM profile: media-sourced "controversies" (not an official source). */
  controversies: true,
  /** PM profile + promise page: fragments extracted from a party platform, scored "Kept/Broken" without an official source. */
  promiseTracker: true,
  /** Lobbying registry records on PM, MP and Senator pages (CV-DATA-009, deferred, high-risk). */
  lobbying: true,
  /** "Corporate connections" inferred from lobbying registrations, incl. "lobbying connection" flags (deferred, high-risk). */
  corporateAffiliations: true,
  /** Ethics-commissioner disclosures, declared assets, stock holdings, gifts (CV-DATA-012/016 category, deferred). */
  financialDisclosures: true,
  /** Government Stats: engine "national fiscal snapshot" (World Bank % GDP converted to USD + generated summary). */
  fiscalSnapshot: true,
  /** "Where the Money Goes": hard-coded efficiency score, spending split and program results; USD totals shown as CA$. */
  spendingDashboard: true,
  /**
   * Government Stats: the legacy typed-in cards (unsourced claims, fabricated mini-charts, mislabelled or outdated
   * social_stats values). Canada shows CaGovernmentStats instead (official Statistics Canada indicators); the legacy
   * social_stats, analytics_data and budget_data reads are skipped for Canada. The social_stats records are not deleted.
   */
  governmentStatsLegacy: true,
  /**
   * Senator panel records of unverified origin: legacy `member_votes` / `member_attendance` (CA-SEN-<name>), `member_bios`,
   * `member_committees`, `member_expenses` (incl. "waste" flags) and a guessed e-mail address. Neither shown nor read.
   */
  senateLegacyRecords: true,
  /**
   * PM profile "Senior Advisors": the stored names and titles stay visible, but the advisor biographies are not shown
   * (unsourced summaries; the cited source is a March 2025 PMO staff backgrounder). The Firestore record is unchanged.
   */
  seniorAdvisorBios: true,
  /**
   * Supreme Court: the legacy court records for Canada (supreme_court_justices / supreme_court_cases, jurisdiction 'CA':
   * scraped navigation text as biographies, feed boilerplate as summaries, an outdated roster). Canada shows CaSupremeCourt
   * instead (official facts and links, supreme_court_cases/ca-scc-overview); the legacy records are neither read nor deleted.
   */
  supremeCourtLegacy: true,
});

/** Premier transparency sections that remain visible for Canadian provinces/territories (public-office facts). */
export const CA_PREMIER_SECTIONS_RETAINED = Object.freeze(['salary', 'recent_official_activity']);

export const isRetainedPremierSection = (key) => CA_PREMIER_SECTIONS_RETAINED.includes(key);

/** True for a Canadian House of Commons member (official roster record) or any member viewed in the Canadian section. */
export function isCanadianMember(member, countryType) {
  if (countryType === 'canada') return true;
  if (!member) return false;
  return member.jurisdiction === 'CA' || /^ca-mp-\d+$/.test(String(member.id || ''));
}

/**
 * Whether a lobbying / corporate-affiliation / disclosure read for the current screen is quarantined (Canadian PM profile,
 * Canadian MP detail, or the Canadian Senator panel). Used to skip the Firestore reads, not only the display.
 */
export function isCaDisclosureRead({ view, member, countryType, senatorPanel = false }) {
  if (view === 'canada-pm-detail') return true;
  if (view === 'member-detail' && isCanadianMember(member, countryType)) return true;
  return !!senatorPanel;
}

/** Official places to read federal spending while the Canadian dashboard is quarantined. */
export const CA_OFFICIAL_SPENDING_LINKS = Object.freeze([
  { label: 'Government Expenditure Plan and Main Estimates (Treasury Board of Canada Secretariat)', url: 'https://www.canada.ca/en/treasury-board-secretariat/services/planned-government-spending/government-expenditure-plan-main-estimates.html' },
  { label: 'Public Accounts of Canada', url: 'https://www.canada.ca/en/public-services-procurement/services/payments-accounting/public-accounts.html' },
  { label: 'Office of the Auditor General of Canada', url: 'https://www.canada.ca/en/auditor-general.html' },
]);
