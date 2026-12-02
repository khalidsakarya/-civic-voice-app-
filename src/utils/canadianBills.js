/**
 * Public-visibility rules for Canadian federal bills.
 *
 * Background: the `bills` collection holds ten seeded Canadian records (ids `ca-bill-c2-2025` ... `ca-bill-c21-2025`)
 * whose titles, summaries, statuses and "predicted outcomes" were generated, not taken from Parliament. They must not be
 * shown to the public, and nobody should be able to cast a civic vote on them. The documents themselves (and any
 * citizen votes already recorded against them) are deliberately left untouched in Firestore: this module only decides
 * what the app displays and accepts votes for.
 *
 * A Canadian bill is publishable only if it positively identifies an official source (`officialSource: 'legisinfo'`,
 * written by the deterministic LEGISinfo ingestion that follows this change) AND is not one of the seeded records.
 * Until that ingestion has run, no Canadian bill is shown; the screens link to the official LEGISinfo site instead.
 */

export const OFFICIAL_CA_BILL_SOURCES = ['legisinfo'];

/** Ids of the seeded records, e.g. `ca-bill-c13-2025`. */
const SEEDED_CA_BILL_ID = /^ca-bill-/i;

/** Fields that carry generated (not official) content. They are never displayed for Canadian bills. */
export const UNOFFICIAL_CA_BILL_FIELDS = [
  'predictedOutcome',
  'citizenImpactScore',
  'argumentsFor',
  'argumentsAgainst',
  'plainLanguageSummary',
];

export const CA_BILLS_OFFICIAL_URL = 'https://www.parl.ca/legisinfo/en/bills';

export const CA_BILLS_UNAVAILABLE_MESSAGE =
  'Canadian federal bills are being re-verified against the official LEGISinfo record and are temporarily unavailable.';

function billIdentity(bill) {
  if (!bill || typeof bill !== 'object') return '';
  return String(bill.id || bill.docId || '');
}

/** True for the seeded records that must never be public. */
export function isSeededCanadianBill(bill) {
  return SEEDED_CA_BILL_ID.test(billIdentity(bill));
}

/** True only for a bill that carries an official-source marker and is not a seeded record. */
export function isPublishableCanadianBill(bill) {
  if (!bill || typeof bill !== 'object') return false;
  if (isSeededCanadianBill(bill)) return false;
  return OFFICIAL_CA_BILL_SOURCES.includes(String(bill.officialSource || '').toLowerCase());
}

/** Removes generated fields from a bill that is otherwise publishable (defence in depth). */
export function stripUnofficialBillFields(bill) {
  const out = { ...bill };
  UNOFFICIAL_CA_BILL_FIELDS.forEach((f) => { delete out[f]; });
  return out;
}

/** The only list the Canadian screens may render. Pure; never mutates its input. */
export function filterPublishableCanadianBills(bills) {
  if (!Array.isArray(bills)) return [];
  return bills.filter(isPublishableCanadianBill).map(stripUnofficialBillFields);
}

/** Votes are accepted only for ids of publishable bills. `known` is the already-filtered list shown to the user. */
export function canVoteOnCanadianBill(billId, known) {
  if (!billId || SEEDED_CA_BILL_ID.test(String(billId))) return false;
  return Array.isArray(known) && known.some((b) => b && b.id === billId && isPublishableCanadianBill(b));
}
