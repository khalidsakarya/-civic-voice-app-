/**
 * Search, status filter and pagination for the Canadian federal bills list. Pure functions; no Firestore, no React.
 *
 * The input list keeps its existing official order (newest recorded stage first, then bill number); nothing here sorts
 * or re-ranks it. Filters use the official `statusCategory` stored on every LEGISinfo record.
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
export function viewCanadianBills(bills, { query = '', filter = 'all', page = 1, pageSize = CA_BILLS_PAGE_SIZE } = {}) {
  const list = Array.isArray(bills) ? bills : [];
  const key = FILTER_KEYS.has(filter) ? filter : 'all';
  const matched = list.filter((b) => (key === 'all' || b.statusCategory === key) && billMatchesQuery(b, query));
  const size = Math.max(1, Math.floor(pageSize) || CA_BILLS_PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(matched.length / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  const start = (current - 1) * size;
  const items = matched.slice(start, start + size);
  return { items, total: matched.length, page: current, totalPages, from: matched.length ? start + 1 : 0, to: start + items.length };
}
