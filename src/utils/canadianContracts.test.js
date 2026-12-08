import {
  CA_CONTRACTS_MANAGED_BY, isManagedContractsSummary, isManagedContractsPart, prepareContractsSummary, prepareContracts, filterContracts,
  departmentOptions, methodGroups, contractLinks, officialSearchUrl, quarterLabel, fyLabel, formatCadExact, pct,
} from './canadianContracts';

const refresh = (sha = 'abc') => ({ managed_by: CA_CONTRACTS_MANAGED_BY, mode: 'manual', refreshed_at: '2026-12-08T12:00:00.000Z', content_sha256: sha });
const entry = (fy, extra = {}) => ({
  fy, quarters: [{ period: `${fy}-Q1`, rows: 10 }], complete: false, selection: { size: 1, smallestValue: 1, parts: [{ id: `ca-fed-contracts-${fy}-1`, size: 1, sha256: 'abc' }] },
  byMethod: [], ...extra,
});
const summary = (over = {}) => ({
  id: 'ca-fed-contracts-summary', jurisdiction: 'CA-FED-CONTRACTS', officialSource: 'tbs-proactive-contracts', kind: 'federal_contracts_summary',
  fiscalYears: [entry('2025-2026')], departments: { 'hc-sc': 'Health Canada' }, labels: { method: { TN: 'Non-Competitive' } }, competitiveMethods: ['OB', 'ST', 'TC'],
  selectionPerYear: 1000, source: { datasetUrl: 'https://open.canada.ca/data/en/dataset/d8f85d91-7dec-4fd1-8055-483b77225d8b' },
  licence: { name: 'Open Government Licence – Canada', url: 'https://open.canada.ca/en/open-government-licence-canada' },
  data_source_retrieved_at: '2026-12-08T12:00:00.000Z', data_refresh: refresh(), ...over,
});
const contract = (over = {}) => ({
  id: 'c0123456789ab', rank: 1, org: 'hc-sc', vendor: 'Acme Ltd', description: 'Laboratory services', procurementId: 'PO-1', reference: 'C-2025-2026-Q1-00001',
  period: '2025-2026-Q1', disclosures: 1, firstDisclosedAs: 'C', awardDate: '2025-05-01', startDate: null, endDate: '2027-03-31', originalValue: 900, totalValue: 1000,
  amendments: [{ period: '2025-2026-Q3', reference: 'C-2025-2026-Q3-00002', value: 100, totalValue: 1000 }], method: 'TN', limitedTendering: ['74'], bids: 1,
  standingOffer: null, commodity: 'S', vendorCountry: 'CA', alsoDisclosedBy: [], ...over,
});
const part = (contracts, over = {}) => ({
  id: 'ca-fed-contracts-2025-2026-1', jurisdiction: 'CA-FED-CONTRACTS', officialSource: 'tbs-proactive-contracts', kind: 'federal_contracts_selection',
  fiscalYear: '2025-2026', part: 1, parts: 1, contracts, data_refresh: refresh(), ...over,
});

describe('managed documents only', () => {
  test('summary: only the managed document of the updater is accepted', () => {
    expect(isManagedContractsSummary(summary())).toBe(true);
    expect(isManagedContractsSummary(summary({ jurisdiction: 'CA' }))).toBe(false);
    expect(isManagedContractsSummary(summary({ data_refresh: { managed_by: 'someone else' } }))).toBe(false);
    expect(isManagedContractsSummary(summary({ fiscalYears: [] }))).toBe(false);
    // The older 100-document selection is never accepted.
    expect(isManagedContractsSummary({ id: 'ca-fed-contract-001', jurisdiction: 'CA-FED-SELECTION', contractor_name: 'X' })).toBe(false);
  });
  test('parts: the exact version the summary lists', () => {
    expect(isManagedContractsPart(part([]), 'abc')).toBe(true);
    expect(isManagedContractsPart(part([]), 'def')).toBe(false);
    expect(isManagedContractsPart(part([], { kind: 'federal_contracts_summary' }))).toBe(false);
  });
  test('prepareContractsSummary keeps usable years and refuses unmanaged documents', () => {
    const s = prepareContractsSummary(summary({ fiscalYears: [entry('2025-2026'), { fy: 'bad' }] }));
    expect(s.years.map((e) => e.fy)).toEqual(['2025-2026']);
    expect(s.departments['hc-sc']).toBe('Health Canada');
    expect(s.retrievedAt).toBe('2026-12-08T12:00:00.000Z');
    expect(prepareContractsSummary(summary({ officialSource: 'other' }))).toBeNull();
    expect(prepareContractsSummary(null)).toBeNull();
  });
});

describe('contracts', () => {
  test('prepareContracts orders by rank across parts and drops unusable entries', () => {
    const p1 = part([contract({ id: 'c1', rank: 2 }), contract({ id: 'c2', rank: 1 }), contract({ id: 'c3', totalValue: 0 }), contract({ id: 'c4', org: 'Not An Org' })]);
    const p2 = part([contract({ id: 'c5', rank: 3 })], { id: 'ca-fed-contracts-2025-2026-2', part: 2 });
    const other = part([contract({ id: 'c9', rank: 1 })], { fiscalYear: '2024-2025' });
    const list = prepareContracts([p2, p1, other], '2025-2026');
    expect(list.map((c) => c.id)).toEqual(['c2', 'c1', 'c5']);
    expect(list[0]).toMatchObject({ fiscalYear: '2025-2026', originalValue: 900, totalValue: 1000, amendments: [{ value: 100 }] });
  });
  test('search covers supplier, department, description, procurement id and reference; filters combine', () => {
    const list = [
      contract({ id: 'a', vendor: 'Acme Ltd', org: 'hc-sc', totalValue: 2e9, method: 'TN' }),
      contract({ id: 'b', vendor: 'Béta Inc', org: 'dnd-mdn', description: 'Ship repair', procurementId: 'W8472-1', reference: 'R-77', totalValue: 5e7, method: 'OB' }),
      contract({ id: 'c', vendor: 'Gamma', org: 'dnd-mdn', totalValue: 5e6, method: null }),
    ];
    const departments = { 'hc-sc': 'Health Canada', 'dnd-mdn': 'National Defence' };
    const ids = (o) => filterContracts(list, { departments, ...o }).map((c) => c.id);
    expect(ids({ query: 'beta' })).toEqual(['b']); // accents ignored
    expect(ids({ query: 'health' })).toEqual(['a']);
    expect(ids({ query: 'ship' })).toEqual(['b']);
    expect(ids({ query: 'w8472' })).toEqual(['b']);
    expect(ids({ query: 'r-77' })).toEqual(['b']);
    expect(ids({ org: 'dnd-mdn' })).toEqual(['b', 'c']);
    expect(ids({ method: 'none' })).toEqual(['c']);
    expect(ids({ method: 'OB' })).toEqual(['b']);
    expect(ids({ value: '1b' })).toEqual(['a']);
    expect(ids({ value: '10m' })).toEqual(['b']);
    expect(ids({ value: 'under10m' })).toEqual(['c']);
    expect(departmentOptions(list, departments)).toEqual([{ org: 'hc-sc', name: 'Health Canada' }, { org: 'dnd-mdn', name: 'National Defence' }]);
  });
  test('competitive grouping uses the official codes only; ACAN and unrecorded kept apart', () => {
    const g = methodGroups({ byMethod: [{ code: 'TC', count: 2, value: 10 }, { code: 'OB', count: 1, value: 5 }, { code: 'TN', count: 3, value: 7 }, { code: 'AC', count: 1, value: 2 }, { code: 'none', count: 4, value: 1 }] });
    expect(g).toEqual({ competitive: { count: 3, value: 15 }, nonCompetitive: { count: 3, value: 7 }, acan: { count: 1, value: 2 }, none: { count: 4, value: 1 } });
  });
});

describe('links and labels', () => {
  test('official record, amendment history and search links', () => {
    expect(contractLinks(contract())).toEqual({
      record: 'https://search.open.canada.ca/contracts/record/hc-sc,C-2025-2026-Q1-00001',
      amendments: 'https://search.open.canada.ca/contracts/record/hc-sc,PO-1?amendments',
      search: 'https://search.open.canada.ca/contracts/?search_text=PO-1',
    });
    expect(officialSearchUrl()).toBe('https://search.open.canada.ca/contracts/');
    expect(officialSearchUrl({ query: 'acme ltd', org: 'hc-sc' })).toBe('https://search.open.canada.ca/contracts/?search_text=acme%20ltd&owner_org=hc-sc');
    expect(officialSearchUrl({ org: 'bad org!' })).toBe('https://search.open.canada.ca/contracts/');
  });
  test('labels and formatting', () => {
    expect(fyLabel('2025-2026')).toBe('2025–26');
    expect(quarterLabel('2025-2026-Q4')).toBe('Q4 (January to March 2026)');
    expect(quarterLabel('2025-2026-Q1')).toBe('Q1 (April to June 2025)');
    expect(formatCadExact(1234567.8)).toBe('$1,234,567.80');
    expect(formatCadExact(-500)).toBe('−$500.00');
    expect(pct(0.3459, 1)).toBe('34.6%');
    expect(pct(1, 0)).toBe('');
  });
});
