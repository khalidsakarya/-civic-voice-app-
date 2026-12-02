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

/**
 * The Canadian bills query. It is constrained SERVER-SIDE to official LEGISinfo records, so legacy or seeded documents
 * can never use up the result limit (the previous query was `country == 'CA'` with limit(30), which returned the ten
 * seeded records first). Two equality filters need no composite index. The limit must stay above the number of bills in
 * one parliamentary session (45-1 has 205) and is asserted by a test.
 */
export const CA_OFFICIAL_BILLS_FILTERS = [
  ['country', '==', 'CA'],
  ['officialSource', '==', OFFICIAL_CA_BILL_SOURCES[0]],
];
export const CA_OFFICIAL_BILLS_LIMIT = 500;

/** Newest recorded activity first, then by bill number (C-2 before C-10). Pure. */
export function sortCanadianBills(bills) {
  const num = (b) => {
    const m = /^([CS])-(\d+)$/.exec(String(b.billNumber || ''));
    return m ? [m[1], Number(m[2])] : ['~', 0];
  };
  return [...bills].sort((a, b) => {
    const da = String(a.latestStageDate || '');
    const db = String(b.latestStageDate || '');
    if (da !== db) return da < db ? 1 : -1;
    const [pa, na] = num(a);
    const [pb, nb] = num(b);
    return pa === pb ? na - nb : pa < pb ? -1 : 1;
  });
}

/**
 * Browser cache for the official Canadian bills list. Every app start used to read all 205 bills from Firestore (the free
 * plan allows about 50,000 reads a day), so a fresh copy is kept for a few hours and reused; when Firestore cannot be read
 * (for example quota exhausted) a stale copy is shown instead of nothing. Cached data is passed through the same publish
 * filter as live data, so a tampered cache can never show a seeded or unofficial bill. Storage failures are ignored.
 */
export const CA_BILLS_CACHE_KEY = 'cv_ca_official_bills_v1';
export const CA_BILLS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export function loadCachedCanadianBills(storage, now = Date.now(), { allowStale = false } = {}) {
  try {
    const raw = storage && storage.getItem(CA_BILLS_CACHE_KEY);
    if (!raw) return null;
    const { t, d } = JSON.parse(raw);
    if (!Number.isFinite(t) || !Array.isArray(d)) return null;
    if (!allowStale && now - t > CA_BILLS_CACHE_TTL_MS) return null;
    if (t > now + 60 * 1000) return null; // a timestamp from the future is not trusted
    const bills = filterPublishableCanadianBills(d);
    return bills.length ? bills : null;
  } catch (_) {
    return null;
  }
}

export function saveCachedCanadianBills(storage, bills, now = Date.now()) {
  try {
    if (storage && Array.isArray(bills) && bills.length) storage.setItem(CA_BILLS_CACHE_KEY, JSON.stringify({ t: now, d: bills }));
  } catch (_) { /* storage full or unavailable: the app works without the cache */ }
}
