import {
  isSeededCanadianBill,
  isPublishableCanadianBill,
  filterPublishableCanadianBills,
  canVoteOnCanadianBill,
  stripUnofficialBillFields,
  UNOFFICIAL_CA_BILL_FIELDS,
  sortCanadianBills,
  CA_OFFICIAL_BILLS_FILTERS,
  CA_OFFICIAL_BILLS_LIMIT,
  loadCachedCanadianBills,
  saveCachedCanadianBills,
  CA_BILLS_CACHE_KEY,
  CA_BILLS_CACHE_TTL_MS,
} from './canadianBills';

const SEEDED_IDS = ['c2', 'c3', 'c5', 'c7', 'c9', 'c11', 'c13', 'c15', 'c18', 'c21'].map((n) => `ca-bill-${n}-2025`);
const seeded = (id) => ({
  id, sourceId: id.split('-')[2].toUpperCase(), country: 'CA', jurisdiction: 'CA', title: 'Generated title',
  status: 'Signed into Law', predictedOutcome: 'Likely to pass', citizenImpactScore: 9,
  argumentsFor: ['a'], argumentsAgainst: ['b'], plainLanguageSummary: 'generated', url: 'https://www.parl.ca/legisinfo/en/bill/45-1/c-2',
});

describe('Canadian bill visibility', () => {
  test('all ten seeded records are hidden, even though their url points at parl.ca', () => {
    SEEDED_IDS.forEach((id) => {
      expect(isSeededCanadianBill(seeded(id))).toBe(true);
      expect(isPublishableCanadianBill(seeded(id))).toBe(false);
    });
    expect(filterPublishableCanadianBills(SEEDED_IDS.map(seeded))).toEqual([]);
  });

  test('a seeded id stays hidden even if it claims an official source', () => {
    expect(isPublishableCanadianBill({ ...seeded('ca-bill-c2-2025'), officialSource: 'legisinfo' })).toBe(false);
  });

  test('a bill without an official-source marker is hidden (hide until verified)', () => {
    expect(isPublishableCanadianBill({ id: '45-1-c-2', title: 'x' })).toBe(false);
    expect(isPublishableCanadianBill({ id: '45-1-c-2', officialSource: 'openparliament' })).toBe(false);
  });

  test('a LEGISinfo bill is shown, without any generated fields', () => {
    const real = { id: '45-1-c-2', officialSource: 'legisinfo', title: 'x', ...Object.fromEntries(UNOFFICIAL_CA_BILL_FIELDS.map((f) => [f, 'generated'])) };
    const out = filterPublishableCanadianBills([real, seeded('ca-bill-c3-2025')]);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe('45-1-c-2');
    UNOFFICIAL_CA_BILL_FIELDS.forEach((f) => expect(out[0]).not.toHaveProperty(f));
    expect(real.predictedOutcome).toBe('generated'); // input is not mutated
    expect(stripUnofficialBillFields(real)).not.toHaveProperty('predictedOutcome');
  });

  test('bad input is handled', () => {
    expect(filterPublishableCanadianBills(null)).toEqual([]);
    expect(filterPublishableCanadianBills([null, undefined, 5, 'x'])).toEqual([]);
    expect(isPublishableCanadianBill(null)).toBe(false);
  });

  test('votes are refused for seeded, unknown and unverified ids; accepted for a shown LEGISinfo bill', () => {
    const real = { id: '45-1-c-2', officialSource: 'legisinfo' };
    expect(canVoteOnCanadianBill('ca-bill-c2-2025', [real])).toBe(false);
    expect(canVoteOnCanadianBill('CA-BILL-C2-2025', [real])).toBe(false);
    expect(canVoteOnCanadianBill('unknown', [real])).toBe(false);
    expect(canVoteOnCanadianBill('', [real])).toBe(false);
    expect(canVoteOnCanadianBill('45-1-c-2', [])).toBe(false);
    expect(canVoteOnCanadianBill('45-1-c-2', [{ id: '45-1-c-2' }])).toBe(false);
    expect(canVoteOnCanadianBill('45-1-c-2', [real])).toBe(true);
  });
});

describe('official bills query', () => {
  test('selects only official LEGISinfo records server-side, so legacy documents cannot crowd them out', () => {
    expect(CA_OFFICIAL_BILLS_FILTERS).toEqual([['country', '==', 'CA'], ['officialSource', '==', 'legisinfo']]);
  });

  test('the limit exceeds a whole parliamentary session (45-1 has 205 bills) with room to grow', () => {
    expect(CA_OFFICIAL_BILLS_LIMIT).toBeGreaterThanOrEqual(400);
  });

  test('legacy documents are dropped even if a query somehow returned them, and the official ones all survive', () => {
    const official = Array.from({ length: 205 }, (_, i) => ({ id: `legisinfo-45-1-c-${i + 1}`, billNumber: `C-${i + 1}`, officialSource: 'legisinfo' }));
    const legacy = [...SEEDED_IDS.map(seeded), { id: '13543613', jurisdiction: 'CA' }];
    const out = filterPublishableCanadianBills([...legacy, ...official]);
    expect(out).toHaveLength(205);
  });

  test('sorting: newest stage first, then C-2 before C-10, Commons before Senate on ties', () => {
    const list = [
      { id: 'a', billNumber: 'C-10', latestStageDate: '2025-06-03' },
      { id: 'b', billNumber: 'C-2', latestStageDate: '2025-06-03' },
      { id: 'c', billNumber: 'S-1', latestStageDate: '2025-06-03' },
      { id: 'd', billNumber: 'C-5', latestStageDate: '2025-09-01' },
      { id: 'e', billNumber: 'C-99', latestStageDate: null },
    ];
    expect(sortCanadianBills(list).map((b) => b.id)).toEqual(['d', 'b', 'a', 'c', 'e']);
    expect(list.map((b) => b.id)).toEqual(['a', 'b', 'c', 'd', 'e']); // input untouched
  });
});

describe("browser cache for the official bills list", () => {
  const official = (n) => ({ id: `legisinfo-45-1-c-${n}`, billNumber: `C-${n}`, officialSource: "legisinfo" });
  const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = v; }, m }; };
  const NOW = 1_800_000_000_000;

  test("a fresh copy is reused; an old one is not (unless stale is allowed, e.g. when Firestore is unreachable)", () => {
    const st = mem();
    saveCachedCanadianBills(st, [official(1), official(2)], NOW);
    expect(loadCachedCanadianBills(st, NOW + 1000)).toHaveLength(2);
    expect(loadCachedCanadianBills(st, NOW + CA_BILLS_CACHE_TTL_MS + 1)).toBeNull();
    expect(loadCachedCanadianBills(st, NOW + CA_BILLS_CACHE_TTL_MS + 1, { allowStale: true })).toHaveLength(2);
  });

  test("a tampered cache can never show a seeded or unofficial bill (same publish filter as live data)", () => {
    const st = mem();
    st.setItem(CA_BILLS_CACHE_KEY, JSON.stringify({ t: NOW, d: [seeded("ca-bill-c2-2025"), { id: "x", title: "unofficial" }, official(5)] }));
    expect(loadCachedCanadianBills(st, NOW).map((b) => b.id)).toEqual(["legisinfo-45-1-c-5"]);
    st.setItem(CA_BILLS_CACHE_KEY, JSON.stringify({ t: NOW, d: [seeded("ca-bill-c2-2025")] }));
    expect(loadCachedCanadianBills(st, NOW)).toBeNull();
  });

  test("bad, missing, future-dated or unreadable cache is ignored; storage errors never throw", () => {
    const st = mem();
    expect(loadCachedCanadianBills(st, NOW)).toBeNull();
    st.setItem(CA_BILLS_CACHE_KEY, "not json");
    expect(loadCachedCanadianBills(st, NOW)).toBeNull();
    st.setItem(CA_BILLS_CACHE_KEY, JSON.stringify({ t: NOW + 10 * 60 * 1000, d: [official(1)] }));
    expect(loadCachedCanadianBills(st, NOW)).toBeNull();
    expect(loadCachedCanadianBills(null, NOW)).toBeNull();
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("full"); } };
    expect(loadCachedCanadianBills(broken, NOW)).toBeNull();
    expect(() => saveCachedCanadianBills(broken, [official(1)], NOW)).not.toThrow();
    saveCachedCanadianBills(st, [], NOW);
    expect(st.m[CA_BILLS_CACHE_KEY]).not.toContain("legisinfo-45-1-c-1\"]}");
  });
});
