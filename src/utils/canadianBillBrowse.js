/**
 * Search, filters and pagination for the Canadian federal bills list. Pure functions; no Firestore, no React.
 *
 * The input list keeps its existing official order (newest recorded stage first, then bill number); nothing here sorts
 * or re-ranks it. Every filter uses a value LEGISinfo publishes on the record: `statusCategory` (the closed mapping of the
 * official status), `originatingChamber`, `billType`, and the stage and chamber named in the official status wording
 * ("At report stage in the Senate"). Nothing is inferred beyond that wording.
 */

export const CA_BILLS_PAGE_SIZE = 20;

export const CA_BILL_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'royal_assent', label: 'Royal assent' },
  { key: 'outside_order_of_precedence', label: 'Outside order of precedence' },
  { key: 'ended', label: 'Ended' },
];

const FILTER_KEYS = new Set(CA_BILL_FILTERS.map((f) => f.key));

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Where a bill currently is, read from the official status wording only:
 *   "At second reading in the House of Commons"                     -> { stage: 'Second reading', chamber: 'House of Commons' }
 *   "Senate bill awaiting first reading in the House of Commons"     -> { stage: 'Awaiting first reading', chamber: 'House of Commons' }
 *   "At consideration in the House of Commons of amendments made by the Senate"
 *                                                                    -> { stage: 'Consideration of amendments', chamber: 'House of Commons' }
 *   "Awaiting royal assent"                                          -> { stage: 'Awaiting royal assent', chamber: null }
 * Any other status (royal assent received, defeated, outside the order of precedence, ...) has no current stage: null.
 */
export function currentStageOf(bill) {
  const s = String((bill && bill.status) || '').trim();
  let m = /^At (second reading|third reading|report stage|consideration in committee) in the (House of Commons|Senate)$/i.exec(s);
  if (m) return { stage: cap(m[1].toLowerCase()), chamber: /senate/i.test(m[2]) ? 'Senate' : 'House of Commons' };
  m = /^(?:House of Commons|Senate) bill awaiting first reading in the (House of Commons|Senate)$/i.exec(s);
  if (m) return { stage: 'Awaiting first reading', chamber: /senate/i.test(m[1]) ? 'Senate' : 'House of Commons' };
  m = /^At consideration in the (House of Commons|Senate) of amendments made by the (?:House of Commons|Senate)$/i.exec(s);
  if (m) return { stage: 'Consideration of amendments', chamber: /senate/i.test(m[1]) ? 'Senate' : 'House of Commons' };
  if (/^Awaiting royal assent$/i.test(s)) return { stage: 'Awaiting royal assent', chamber: null };
  return null;
}

/** Order in which current stages are offered (the legislative sequence). */
export const CA_BILL_STAGE_ORDER = ['Awaiting first reading', 'Second reading', 'Consideration in committee', 'Report stage', 'Third reading', 'Consideration of amendments', 'Awaiting royal assent'];
export const CA_BILL_CHAMBERS = ['House of Commons', 'Senate'];

/**
 * Options for the select filters, built from the bills actually present (a value no bill has is never offered).
 * @returns {{ chambers: string[], billTypes: string[], stages: string[], currentChambers: string[] }}
 */
export function filterOptions(bills) {
  const list = Array.isArray(bills) ? bills : [];
  const present = (values) => [...new Set(values.filter(Boolean))];
  const stages = present(list.map((b) => (currentStageOf(b) || {}).stage));
  return {
    chambers: CA_BILL_CHAMBERS.filter((c) => list.some((b) => b.originatingChamber === c)),
    billTypes: present(list.map((b) => b.billType)).sort((a, b) => a.localeCompare(b)),
    stages: CA_BILL_STAGE_ORDER.filter((s) => stages.includes(s)),
    currentChambers: CA_BILL_CHAMBERS.filter((c) => list.some((b) => (currentStageOf(b) || {}).chamber === c)),
  };
}

/** True when the bill passes every select filter ('' or 'all' means no filter). */
function passesSelects(bill, { chamber, billType, stage, currentChamber }) {
  const on = (v) => v && v !== 'all';
  if (on(chamber) && bill.originatingChamber !== chamber) return false;
  if (on(billType) && bill.billType !== billType) return false;
  const cur = (on(stage) || on(currentChamber)) ? currentStageOf(bill) : null;
  if (on(stage) && (!cur || cur.stage !== stage)) return false;
  if (on(currentChamber) && (!cur || cur.chamber !== currentChamber)) return false;
  return true;
}

/** Lower-case, accent-folded text (so "Metis" finds "Métis"). */
export const fold = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const compact = (s) => fold(s).replace(/[^a-z0-9]/g, '');

/**
 * Does a bill match a search query?
 *  - "c-5", "C 5", "c5"  -> bill number C-5 exactly (not C-50 or C-500)
 *  - "5"                  -> bill number C-5 or S-5, or a title containing the whole number 5
 *  - anything else        -> every word appears in the short or long title
 */
export function billMatchesQuery(bill, query) {
  const q = fold(query).trim();
  if (!q) return true;
  const number = compact(bill.billNumber);
  const title = fold(`${bill.shortTitle || ''} ${bill.longTitle || ''}`);
  const qc = q.replace(/[^a-z0-9]/g, '');

  if (/^[cs][\s-]*\d+$/.test(q)) return number === qc;
  // Digits alone: the bill number in either chamber, or a whole number in a title ("2025", "No. 2"), never a fragment of one.
  if (/^\d+$/.test(q)) return number === `c${q}` || number === `s${q}` || title.split(/[^a-z0-9]+/).includes(q);
  return q.split(/\s+/).every((word) => title.includes(word) || (word.length > 1 && number === word.replace(/[^a-z0-9]/g, '')));
}

/** The bills that pass the select filters (chamber of origin, bill type, current stage and chamber). */
export const applySelectFilters = (bills, selects = {}) => (Array.isArray(bills) ? bills : []).filter((b) => passesSelects(b, selects));

/** Number of bills per filter key over the given list (used for the chip counts). */
export function countByFilter(bills) {
  const counts = { all: bills.length };
  CA_BILL_FILTERS.forEach((f) => { if (f.key !== 'all') counts[f.key] = 0; });
  bills.forEach((b) => { if (b.statusCategory in counts) counts[b.statusCategory] += 1; });
  return counts;
}

/**
 * @returns {{ items: object[], total: number, page: number, totalPages: number, from: number, to: number }}
 * `page` is clamped into range, so a stale page number after a filter change can never produce an empty page.
 */
export function viewCanadianBills(bills, { query = '', filter = 'all', page = 1, pageSize = CA_BILLS_PAGE_SIZE, chamber = 'all', billType = 'all', stage = 'all', currentChamber = 'all' } = {}) {
  const list = Array.isArray(bills) ? bills : [];
  const key = FILTER_KEYS.has(filter) ? filter : 'all';
  const selects = { chamber, billType, stage, currentChamber };
  const matched = list.filter((b) => (key === 'all' || b.statusCategory === key) && passesSelects(b, selects) && billMatchesQuery(b, query));
  const size = Math.max(1, Math.floor(pageSize) || CA_BILLS_PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(matched.length / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  const start = (current - 1) * size;
  const items = matched.slice(start, start + size);
  return { items, total: matched.length, page: current, totalPages, from: matched.length ? start + 1 : 0, to: start + items.length };
}
