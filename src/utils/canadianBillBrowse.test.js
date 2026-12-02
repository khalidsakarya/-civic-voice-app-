import { billMatchesQuery, countByFilter, viewCanadianBills, CA_BILL_FILTERS, CA_BILLS_PAGE_SIZE } from './canadianBillBrowse';

const mk = (n, over = {}) => ({ id: `legisinfo-45-1-${n.toLowerCase()}`, billNumber: n, shortTitle: `Title of ${n}`, longTitle: `An Act long title ${n}`, statusCategory: 'in_progress', ...over });
const CATS = ['in_progress', 'royal_assent', 'outside_order_of_precedence', 'ended'];
const many = Array.from({ length: 205 }, (_, i) => mk(`C-${i + 1}`, { statusCategory: CATS[i % 4] }));

describe('search', () => {
  const bills = [
    mk('C-5', { shortTitle: 'One Canadian Economy Act' }),
    mk('C-50'),
    mk('S-5', { shortTitle: 'Combatting Financial Crimes' }),
    mk('C-21', { shortTitle: 'Red River Métis Self-Government Recognition and Implementation Act' }),
    mk('C-15', { shortTitle: 'Budget 2025 Implementation Act, No. 1' }),
  ];
  const nums = (q) => bills.filter((b) => billMatchesQuery(b, q)).map((b) => b.billNumber);

  test('a bill number matches exactly, in any common spelling, and not C-50', () => {
    expect(nums('C-5')).toEqual(['C-5']);
    expect(nums('c5')).toEqual(['C-5']);
    expect(nums('c 5')).toEqual(['C-5']);
    expect(nums('S-5')).toEqual(['S-5']);
  });
  test('digits alone match C-5 and S-5 (and titles containing them)', () => {
    expect(nums('5')).toEqual(['C-5', 'S-5']);
    expect(nums('2025')).toEqual(['C-15']);
  });
  test('titles: case- and accent-insensitive, every word must match', () => {
    expect(nums('canadian economy')).toEqual(['C-5']);
    expect(nums('METIS')).toEqual(['C-21']);
    expect(nums('metis self-government')).toEqual(['C-21']);
    expect(nums('economy zebra')).toEqual([]);
  });
  test('the long title is searched too, and an empty query matches everything', () => {
    expect(nums('long title c-15')).toEqual(['C-15']);
    expect(nums('')).toHaveLength(5);
    expect(nums('   ')).toHaveLength(5);
  });
});

describe('filters and counts', () => {
  test('the four required filters exist, plus All', () => {
    expect(CA_BILL_FILTERS.map((f) => f.label)).toEqual(['All', 'In progress', 'Royal assent', 'Outside order of precedence', 'Ended']);
  });
  test('each filter keeps only its category; All keeps everything', () => {
    expect(viewCanadianBills(many, { filter: 'royal_assent', pageSize: 1000 }).items.every((b) => b.statusCategory === 'royal_assent')).toBe(true);
    expect(viewCanadianBills(many, { filter: 'all', pageSize: 1000 }).total).toBe(205);
    expect(viewCanadianBills(many, { filter: 'nonsense', pageSize: 1000 }).total).toBe(205);
  });
  test('counts per filter add up', () => {
    const c = countByFilter(many);
    expect(c.all).toBe(205);
    expect(c.in_progress + c.royal_assent + c.outside_order_of_precedence + c.ended).toBe(205);
  });
  test('search and filter combine', () => {
    const r = viewCanadianBills(many, { filter: 'royal_assent', query: 'c-2', pageSize: 1000 });
    expect(r.items.map((b) => b.billNumber)).toEqual(['C-2']);
    expect(viewCanadianBills(many, { filter: 'in_progress', query: 'c-2' }).total).toBe(0);
  });
});

describe('pagination', () => {
  test('20 per page: 205 bills make 11 pages, the last with 5', () => {
    expect(CA_BILLS_PAGE_SIZE).toBe(20);
    const p1 = viewCanadianBills(many);
    expect([p1.items.length, p1.totalPages, p1.from, p1.to, p1.total]).toEqual([20, 11, 1, 20, 205]);
    const last = viewCanadianBills(many, { page: 11 });
    expect([last.items.length, last.from, last.to]).toEqual([5, 201, 205]);
  });
  test('the existing order is preserved across pages (no re-sorting)', () => {
    const ids = [];
    for (let p = 1; p <= 11; p += 1) viewCanadianBills(many, { page: p }).items.forEach((b) => ids.push(b.id));
    expect(ids).toEqual(many.map((b) => b.id));
  });
  test('out-of-range and bad page numbers are clamped; an empty result has one empty page', () => {
    expect(viewCanadianBills(many, { page: 99 }).page).toBe(11);
    expect(viewCanadianBills(many, { page: 0 }).page).toBe(1);
    expect(viewCanadianBills(many, { page: 'x' }).page).toBe(1);
    const none = viewCanadianBills(many, { query: 'zzz' });
    expect([none.total, none.totalPages, none.page, none.from, none.to, none.items.length]).toEqual([0, 1, 1, 0, 0, 0]);
  });
  test('the input is never mutated', () => {
    const copy = JSON.stringify(many);
    viewCanadianBills(many, { query: 'c', filter: 'ended', page: 2 });
    expect(JSON.stringify(many)).toBe(copy);
    expect(viewCanadianBills(null).total).toBe(0);
  });
});
