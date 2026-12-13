/**
 * Government Contracts (Canada): the managed proactive-disclosure documents (summary + selection parts), the contract list
 * with search and filters, the analysis, the contract detail with original and amended values, official links, and the
 * links between a contract and its federal organization. Firestore is mocked (no network); every read and write is recorded.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from './App';

const mockState = { gets: [], queries: [], writes: [], summaryOverride: null };
const MANAGED = 'civic-voice-app engine/canada-federal-contracts-update.cjs';
const refresh = (sha) => ({ managed_by: MANAGED, mode: 'manual', refreshed_at: '2026-12-08T12:00:00.000Z', content_sha256: sha });
const base = { jurisdiction: 'CA-FED-CONTRACTS', country: 'CA', officialSource: 'tbs-proactive-contracts' };
const LABELS = {
  instrument: { C: 'Contract', A: 'Amendment', SOSA: 'Standing Offer or Supply Arrangement Agreement' },
  method: { AC: 'Advance Contract Award Notice', OB: 'Competitive – Open Bidding', ST: 'Competitive – Selective Tendering', TC: 'Competitive – Traditional', TN: 'Non-Competitive' },
  commodity: { C: 'Construction', G: 'Good', S: 'Service' },
  limitedTendering: { '05': 'No response to bid solicitation', 71: 'Exceptional circumstances' },
};
const q = (period, contracts, contractValue, amendments, amendmentValue) => ({ period, contracts, contractValue, amendments, amendmentValue, standingOffers: 0 });
const year = (fy, sha, extra) => ({
  fy, label: fy, complete: true,
  quarters: [1, 2, 3, 4].map((n) => ({ period: `${fy}-Q${n}`, rows: 10 })),
  rows: { total: 40, contracts: 30, amendments: 8, standingOffers: 2, other: 0, rejected: { missing_identifier: 0, duplicate_reference: 0, invalid_period: 0 }, outOfPeriod: 0 },
  contracts: { count: 29, value: 3000000000, reReported: 1 },
  amendments: { count: 8, netValue: 500000000, increases: 520000000, decreases: -20000000, withoutValue: 0 },
  standingOffers: { count: 2 }, disclosedValue: 3500000000, distinctContracts: 35, crossDepartmentContracts: 2,
  byQuarter: [q(`${fy}-Q1`, 10, 1e9, 2, 1e8), q(`${fy}-Q2`, 5, 5e8, 2, 1e8), q(`${fy}-Q3`, 7, 7e8, 2, 1e8), q(`${fy}-Q4`, 7, 8e8, 2, 2e8)],
  byDepartment: [
    { org: 'dnd-mdn', contracts: 20, contractValue: 2500000000, amendments: 6, amendmentValue: 400000000, standingOffers: 1 },
    { org: 'hc-sc', contracts: 9, contractValue: 500000000, amendments: 2, amendmentValue: 100000000, standingOffers: 1 },
  ],
  byMethod: [{ code: 'TC', count: 12, value: 1500000000 }, { code: 'TN', count: 10, value: 900000000 }, { code: 'OB', count: 5, value: 500000000 }, { code: 'AC', count: 2, value: 100000000 }],
  byCommodity: [{ code: 'G', count: 15, value: 2000000000 }, { code: 'S', count: 14, value: 1000000000 }],
  suppliers: { distinct: 21, top: [{ name: 'Vancouver Shipyards Co Ltd', contracts: 2, value: 1400000000, share: 0.4 }, { name: 'Acme Health Ltd', contracts: 1, value: 350000000, share: 0.1 }], top10Share: 0.75 },
  selection: { size: 3, smallestValue: 12000000, parts: [{ id: `ca-fed-contracts-${fy}-1`, size: 3, sha256: sha }] },
  ...extra,
});
const mockSummary = {
  id: 'ca-fed-contracts-summary', ...base, kind: 'federal_contracts_summary',
  fiscalYears: [year('2025-2026', 'sha-25'), year('2024-2025', 'sha-24', { suppliers: { distinct: 5, top: [], top10Share: 1 }, selection: { size: 1, smallestValue: 5e7, parts: [{ id: 'ca-fed-contracts-2024-2025-1', size: 1, sha256: 'sha-24' }] } })],
  keptFromEarlierRuns: [], departments: { 'dnd-mdn': 'National Defence', 'hc-sc': 'Health Canada', 'dfo-mpo': 'Fisheries and Oceans Canada' },
  labels: LABELS, competitiveMethods: ['OB', 'ST', 'TC'], selectionPerYear: 1000,
  source: { name: 'Proactive Publication - Contracts over $10,000', datasetUrl: 'https://open.canada.ca/data/en/dataset/d8f85d91-7dec-4fd1-8055-483b77225d8b' },
  licence: { name: 'Open Government Licence – Canada', url: 'https://open.canada.ca/en/open-government-licence-canada' },
  data_source_retrieved_at: '2026-12-08T12:00:00.000Z', last_updated: '2026-12-08T12:00:00.000Z', data_refresh: refresh('sum'),
};
const contract = (over) => ({
  disclosures: 1, firstDisclosedAs: 'C', startDate: null, endDate: '2030-03-31', amendments: [], limitedTendering: [], bids: 3, standingOffer: null,
  commodity: 'G', vendorCountry: 'CA', alsoDisclosedBy: [], ...over,
});
const mockParts = {
  'ca-fed-contracts-2025-2026-1': {
    id: 'ca-fed-contracts-2025-2026-1', ...base, kind: 'federal_contracts_selection', fiscalYear: '2025-2026', part: 1, parts: 1, firstRank: 1, lastRank: 3,
    data_refresh: refresh('sha-25'),
    contracts: [
      contract({
        id: 'c1a2b3c4d5e6f', rank: 1, org: 'dnd-mdn', vendor: 'Vancouver Shipyards Co Ltd', description: 'Ships and boats', procurementId: '4500043789',
        reference: 'C-2025-2026-Q2-00123', period: '2025-2026-Q3', disclosures: 2, awardDate: '2019-06-01', originalValue: 13700000, totalValue: 628900000.5,
        amendments: [{ period: '2025-2026-Q3', reference: 'C-2025-2026-Q3-00456', value: 615200000.5, totalValue: 628900000.5 }],
        method: 'TN', limitedTendering: ['71'], bids: 1, alsoDisclosedBy: ['dfo-mpo'], firstDisclosedAs: 'A',
      }),
      contract({
        id: 'c2b3c4d5e6f70', rank: 2, org: 'hc-sc', vendor: 'Acme Health Ltd', description: 'Laboratory testing services', procurementId: 'HC-77-2025',
        reference: 'C-2025-2026-Q1-00001', period: '2025-2026-Q1', awardDate: '2025-05-02', originalValue: 350000000, totalValue: 350000000, method: 'OB', commodity: 'S', bids: 4,
      }),
      contract({
        id: 'c3c4d5e6f7081', rank: 3, org: 'dnd-mdn', vendor: 'Northern Fleet Services', description: 'Vessel maintenance', procurementId: 'W8472-99',
        reference: 'C-2025-2026-Q4-00999', period: '2025-2026-Q4', awardDate: '2026-01-15', originalValue: 12000000, totalValue: 12000000, method: 'TC', standingOffer: 'E60ZN-1',
      }),
    ],
  },
  'ca-fed-contracts-2024-2025-1': {
    id: 'ca-fed-contracts-2024-2025-1', ...base, kind: 'federal_contracts_selection', fiscalYear: '2024-2025', part: 1, parts: 1, firstRank: 1, lastRank: 1,
    data_refresh: refresh('sha-24'),
    contracts: [contract({ id: 'c9', rank: 1, org: 'hc-sc', vendor: 'Older Year Supplier', description: 'Vaccines', procurementId: 'P-1', reference: 'C-2024-2025-Q2-1', period: '2024-2025-Q2', awardDate: '2024-08-01', originalValue: 5e7, totalValue: 5e7, method: 'TN' })],
  },
};
const mockOrgDoc = {
  id: 'ca-federal-organizations', jurisdiction: 'CA', officialSource: 'gc-infobase', kind: 'federal_organizations', organizationsYear: 2026,
  latestPublicAccountsYear: '2025-26', latestResultsYear: '2024-25', latestPlanYear: '2025-26', counts: { total: 1, byForm: { min_dept: 1 } },
  organizations: [{
    orgId: 133, deptCode: 'ND', abbr: 'DND', name: 'National Defence', legalTitle: 'Department of National Defence', appliedTitle: null, form: 'min_dept',
    formLabel: 'Ministerial Departments', ministry: 'National Defence', ministerTitles: ['Minister of National Defence'], description: 'Defends Canada.',
    enablingInstrument: null, incorporatedYear: null, faaSchedule: 'I', website: null, evaluationUrl: null, auditor: null, openGovOrg: 'dnd-mdn',
    publicAccounts: [{ fy: '2025-26', authorities: 4e10, expenditures: 3.9e10 }], transferPayments: null, ftes: { actual: null, planned: null }, plannedSpending: null,
  }],
  sources: [], licence: { name: 'Open Government Licence – Canada', url: 'https://open.canada.ca/en/open-government-licence-canada' },
  data_source_retrieved_at: '2026-12-07T11:10:00.000Z', data_refresh: { managed_by: 'civic-voice-app engine/canada-federal-organizations-update.cjs' },
};

jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  const snap = (docs) => ({ docs, empty: !docs.length, size: docs.length, forEach: (fn) => docs.forEach(fn) });
  return {
    ...actual,
    collection: (_db, name) => ({ __col: name }),
    query: (b, ...parts) => ({ __col: b.__col, parts }),
    where: (f, op, v) => ({ f, op, v }),
    limit: () => ({}),
    orderBy: () => ({}),
    doc: (_db, col, id) => ({ __col: col, id }),
    getDocs: async (qq) => {
      mockState.queries.push({ col: qq.__col, where: (qq.parts || []).filter((p) => p && p.f).map((p) => `${p.f}${p.op}${p.v}`) });
      return snap([]);
    },
    getDoc: async (ref) => {
      mockState.gets.push(`${ref.__col}/${ref.id}`);
      let d;
      if (ref.__col === 'government_contracts' && ref.id === 'ca-fed-contracts-summary') d = mockState.summaryOverride || mockSummary;
      else if (ref.__col === 'government_contracts') d = mockParts[ref.id];
      else if (ref.__col === 'federal_departments' && ref.id === 'ca-federal-organizations') d = mockOrgDoc;
      return { id: ref.id, exists: () => !!d, data: () => d };
    },
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', `${ref.__col}/${ref.id}`, data]); },
    updateDoc: async (ref, data) => { mockState.writes.push(['update', `${ref.__col}/${ref.id}`, data]); },
    increment: (n) => ({ __inc: n }),
    serverTimestamp: () => 'ts',
  };
});

const openContracts = async () => {
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  fireEvent.click((await screen.findAllByText('Explore Federal'))[0]);
  fireEvent.click((await screen.findAllByText('Government Contracts'))[0]);
  return screen.findByTestId('ca-contracts-browser');
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('cvHomeRegion', 'Ontario');
  window.localStorage.setItem('cvLocationGrantedAt', String(Date.now()));
  mockState.gets = []; mockState.queries = []; mockState.writes = []; mockState.summaryOverride = null;
});

test('the section shows the official totals, limitations, and a searchable, filterable list; only managed documents are read', async () => {
  render(<App />);
  const browser = within(await openContracts());
  expect(browser.getByTestId('ca-contracts-card-contracts')).toHaveTextContent('29');
  expect(browser.getByTestId('ca-contracts-card-contracts')).toHaveTextContent('Original value $3.00 billion');
  expect(browser.getByTestId('ca-contracts-card-amendments')).toHaveTextContent('Net change $500.0 million');
  expect(browser.getByTestId('ca-contracts-card-total')).toHaveTextContent('$3.50 billion');
  expect(browser.getByTestId('ca-contracts-limitations')).toHaveTextContent('They are not all federal procurement');
  expect(browser.getByTestId('ca-contracts-limitations')).toHaveTextContent('not money actually paid');
  expect(browser.getByTestId('ca-contracts-limitations')).toHaveTextContent('(2 contract records in 2025–26)');
  expect(browser.getByTestId('ca-contracts-competition')).toHaveTextContent('Competitive (open bidding, selective or traditional tendering)17 contracts · $2.00 billion (66.7% of value)');
  expect(browser.getByTestId('ca-contracts-competition')).toHaveTextContent('Non-competitive10 contracts · $900.0 million (30.0% of value)');
  expect(browser.getByText('Official data last retrieved December 8, 2026.')).toBeInTheDocument();

  let cards = await browser.findAllByTestId('ca-contract-card');
  expect(cards).toHaveLength(3);
  expect(cards[0]).toHaveTextContent('#1 · National Defence');
  expect(cards[0]).toHaveTextContent('$628.9 million total after amendments (original $13.7 million)');
  expect(cards[0]).toHaveTextContent('amended in 2025–26');
  expect(cards[0]).toHaveTextContent('Non-competitive');
  expect(cards[1]).toHaveTextContent('$350.0 million contract value');
  expect(cards[1]).toHaveTextContent('Competitive');

  const search = browser.getByLabelText(/Search the largest contracts of 2025–26/);
  fireEvent.change(search, { target: { value: 'health canada' } });
  expect(browser.getAllByTestId('ca-contract-card').map((c) => c.textContent)).toEqual([expect.stringContaining('Acme Health Ltd')]);
  fireEvent.change(search, { target: { value: 'W8472-99' } });
  expect(browser.getAllByTestId('ca-contract-card')).toHaveLength(1);
  expect(browser.getByTestId('ca-contracts-official-search')).toHaveAttribute('href', 'https://search.open.canada.ca/contracts/?search_text=W8472-99');
  fireEvent.change(search, { target: { value: '' } });
  fireEvent.change(browser.getByTestId('ca-contracts-filter-org'), { target: { value: 'dnd-mdn' } });
  expect(browser.getAllByTestId('ca-contract-card')).toHaveLength(2);
  fireEvent.change(browser.getByTestId('ca-contracts-filter-method'), { target: { value: 'TN' } });
  expect(browser.getAllByTestId('ca-contract-card')).toHaveLength(1);
  fireEvent.change(browser.getByTestId('ca-contracts-filter-method'), { target: { value: 'all' } });
  fireEvent.change(browser.getByTestId('ca-contracts-filter-value'), { target: { value: 'under10m' } });
  expect(browser.queryAllByTestId('ca-contract-card')).toHaveLength(0);
  expect(browser.getByText(/No contract in this list matches/)).toBeInTheDocument();

  // Reads: the summary and one selection part. Never the older selection, the 'CA' documents or a collection query.
  expect(mockState.gets).toEqual(expect.arrayContaining(['government_contracts/ca-fed-contracts-summary', 'government_contracts/ca-fed-contracts-2025-2026-1']));
  expect(mockState.gets.filter((g) => g.startsWith('government_contracts/'))).toHaveLength(2);
  expect(mockState.queries.filter((x) => x.col === 'government_contracts' || x.col === 'contracts')).toHaveLength(0);
  expect(mockState.writes.filter((w) => /contract/.test(w[1]))).toHaveLength(0);
}, 60000);

test('analysis by department, quarter and supplier; a department opens its contracts; another fiscal year can be chosen', async () => {
  render(<App />);
  const browser = within(await openContracts());
  await browser.findAllByTestId('ca-contract-card');
  fireEvent.click(browser.getByRole('tab', { name: 'Departments, quarters and suppliers' }));
  expect(browser.getByTestId('ca-contracts-by-quarter')).toHaveTextContent('Q4 (January to March 2026)7$800.0 million2$200.0 million');
  expect(browser.getByTestId('ca-contracts-suppliers')).toHaveTextContent('The 10 largest supplier names account for 75.0% of the total disclosed value of 2025–26');
  expect(browser.getByTestId('ca-contracts-suppliers')).toHaveTextContent('Vancouver Shipyards Co Ltd$1.40 billion (40.0%)');
  const dept = within(browser.getByTestId('ca-contracts-by-department'));
  expect(dept.getAllByRole('row')[1]).toHaveTextContent('National Defence20$2.50 billion$400.0 million$2.90 billion');
  fireEvent.click(dept.getByRole('button', { name: 'Health Canada' }));
  expect(browser.getAllByTestId('ca-contract-card').map((c) => c.textContent)).toEqual([expect.stringContaining('Acme Health Ltd')]);

  fireEvent.change(browser.getByTestId('ca-contracts-fy'), { target: { value: '2024-2025' } });
  await waitFor(() => expect(browser.getAllByTestId('ca-contract-card').map((c) => c.textContent)).toEqual([expect.stringContaining('Older Year Supplier')]));
  expect(mockState.gets).toContain('government_contracts/ca-fed-contracts-2024-2025-1');
}, 60000);

test('the contract page separates original and amended values, lists amendments, links the official record and the organization', async () => {
  render(<App />);
  const browser = within(await openContracts());
  fireEvent.click((await browser.findAllByTestId('ca-contract-card'))[0]);
  const detail = within(await screen.findByTestId('ca-contract-detail'));
  expect(detail.getByRole('heading', { level: 1, name: 'Vancouver Shipyards Co Ltd' })).toBeInTheDocument();
  expect(detail.getByTestId('ca-contract-original')).toHaveTextContent('Original contract value$13,700,000.00');
  expect(detail.getByTestId('ca-contract-total')).toHaveTextContent('Total value including amendments$628,900,000.50');
  expect(detail.getByTestId('ca-contract-amendments')).toHaveTextContent('Q3 (October to December 2025)$615,200,000.50$628,900,000.50');
  expect(detail.getByTestId('ca-contract-amendment-history')).toHaveAttribute('href', 'https://search.open.canada.ca/contracts/record/dnd-mdn,4500043789?amendments');
  expect(detail.getByTestId('ca-contract-official-record')).toHaveAttribute('href', 'https://search.open.canada.ca/contracts/record/dnd-mdn,C-2025-2026-Q2-00123');
  expect(detail.getByTestId('ca-contract-cross-dept')).toHaveTextContent('also disclosed by Fisheries and Oceans Canada');
  expect(detail.getByTestId('ca-contract-facts')).toHaveTextContent('Non-Competitive (non-competitive)');
  expect(detail.getByTestId('ca-contract-facts')).toHaveTextContent('Exceptional circumstances');
  expect(detail.getByTestId('ca-contract-facts')).toHaveTextContent('An amendment to a contract entered into earlier');
  expect(detail.getByTestId('ca-contract-attribution')).toHaveTextContent('Open Government Licence – Canada');

  // Personal opinion: local only, nothing is written to Firestore.
  fireEvent.click(detail.getByRole('button', { name: 'Concerned' }));
  expect(detail.getByRole('button', { name: '✓ Concerned' })).toHaveAttribute('aria-pressed', 'true');
  expect(JSON.parse(window.localStorage.getItem('cvContractVotes'))).toEqual({ c1a2b3c4d5e6f: 'concerned' });
  expect(mockState.writes.filter((w) => /contract/i.test(w[1]))).toHaveLength(0);

  // Contract -> organization (exact Open Government publisher code), then organization -> its contracts.
  fireEvent.click(await detail.findByTestId('ca-contract-org-link'));
  const org = within(await screen.findByTestId('ca-org-detail'));
  expect(org.getByRole('heading', { level: 1, name: 'National Defence' })).toBeInTheDocument();
  fireEvent.click(org.getByTestId('ca-org-show-contracts'));
  const again = within(await screen.findByTestId('ca-contracts-browser'));
  await waitFor(() => expect(again.getAllByTestId('ca-contract-card')).toHaveLength(2));
  expect(again.getByTestId('ca-contracts-filter-org')).toHaveValue('dnd-mdn');
}, 60000);

test('an unmanaged or missing summary shows an honest unavailable message with the official search', async () => {
  mockState.summaryOverride = { id: 'ca-fed-contracts-summary', jurisdiction: 'CA', fiscalYears: [{ fy: '2025-2026' }] };
  render(<App />);
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  fireEvent.click((await screen.findAllByText('Explore Federal'))[0]);
  fireEvent.click((await screen.findAllByText('Government Contracts'))[0]);
  const box = await screen.findByTestId('ca-contracts-unavailable');
  expect(box).toHaveTextContent('Official contract data is not available right now.');
  expect(within(box).getByRole('link')).toHaveAttribute('href', 'https://search.open.canada.ca/contracts/');
  expect(mockState.gets.filter((g) => g.startsWith('government_contracts/'))).toEqual(['government_contracts/ca-fed-contracts-summary']);
}, 60000);

test('global search: Ctrl+K, departments read once when search opens, and a contract search opens Government Contracts with the query', async () => {
  render(<App />);
  await screen.findAllByText('Explore Government');
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const input = await screen.findByLabelText('Search Civic Voice Canada');
  // Canadian examples only.
  expect(screen.queryByText('Trump')).toBeNull();
  expect(screen.getByRole('button', { name: 'C-5' })).toBeInTheDocument();

  // The organizations list is read once when search opens, never per keystroke.
  fireEvent.change(input, { target: { value: 'defence' } });
  expect(await screen.findByText('National Defence')).toBeInTheDocument();
  fireEvent.change(input, { target: { value: 'national def' } });
  fireEvent.change(input, { target: { value: 'DND' } });
  expect(screen.getByText('National Defence')).toBeInTheDocument();
  expect(mockState.gets.filter((g) => g === 'federal_departments/ca-federal-organizations')).toHaveLength(1);

  // No match: says so, and names the datasets this search could not include.
  fireEvent.change(input, { target: { value: 'zzqx' } });
  expect(screen.getByTestId('ca-search-no-match')).toHaveTextContent('No matching records for “zzqx”');
  expect(screen.getByTestId('ca-search-missing')).toHaveTextContent('Petitions');
  // A bill number that is not in the records: no contract row, a bill-specific message.
  fireEvent.change(input, { target: { value: 'c 999' } });
  expect(screen.getByTestId('ca-search-no-match')).toHaveTextContent('No bill C-999');
  expect(screen.queryByText(/Search federal contracts/)).toBeNull();

  // Contracts: the row opens the Canadian contracts page with the search filled in (arrow keys + Enter).
  fireEvent.change(input, { target: { value: 'Shipyards' } });
  expect(screen.getByText('Search federal contracts for “Shipyards”')).toBeInTheDocument();
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  const browser = within(await screen.findByTestId('ca-contracts-browser'));
  expect(screen.queryByLabelText('Search Civic Voice Canada')).toBeNull();
  const cards = await browser.findAllByTestId('ca-contract-card');
  expect(cards.map((c) => c.textContent)).toEqual([expect.stringContaining('Vancouver Shipyards Co Ltd')]);
  expect(browser.getByLabelText(/Search the largest contracts of 2025–26/)).toHaveValue('Shipyards');

  // Escape closes the overlay.
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  fireEvent.keyDown(await screen.findByLabelText('Search Civic Voice Canada'), { key: 'Escape' });
  expect(screen.queryByLabelText('Search Civic Voice Canada')).toBeNull();
  expect(mockState.writes).toHaveLength(0);
}, 60000);
