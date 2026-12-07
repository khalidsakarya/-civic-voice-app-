/**
 * Government Ministries (Canada): the official GC InfoBase organizations document, the responsible ministers joined from
 * the official ministry, Public Accounts spending with fiscal years and sources, and citizen opinion kept separate.
 * Firestore is mocked (no network); every read and write is recorded.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from './App';

const mockState = { gets: [], queries: [], writes: [] };
const mockOrgDoc = {
  id: 'ca-federal-organizations', jurisdiction: 'CA', officialSource: 'gc-infobase', kind: 'federal_organizations', organizationsYear: 2026,
  latestPublicAccountsYear: '2025-26', latestResultsYear: '2024-25', latestPlanYear: '2025-26',
  counts: { total: 3, byForm: { min_dept: 1, dept_agency: 1, crown_corp: 1 } },
  organizations: [
    {
      orgId: 127, deptCode: 'H', abbr: 'HC', name: 'Health Canada', legalTitle: 'Department of Health', appliedTitle: 'Health Canada',
      form: 'min_dept', formLabel: 'Ministerial Departments', ministry: 'Health', ministerTitles: ['Minister of Health'],
      description: 'Health Canada upholds the public health care system, expands access to health services, helps to reduce health risks, and supports Canadians in making informed health decisions.',
      enablingInstrument: 'Department of Health Act, S.C. 1996, c. 8', incorporatedYear: 1913, faaSchedule: 'I',
      website: 'https://www.canada.ca/en/health-canada.html', evaluationUrl: null, auditor: null, openGovOrg: 'hc-sc',
      publicAccounts: [
        { fy: '2025-26', authorities: 12393260221.66, expenditures: 11451959733.06 },
        { fy: '2024-25', authorities: 9559576172.84, expenditures: 8749465180.06 },
      ],
      transferPayments: { fy: '2025-26', grants: 56355294, contributions: 1235157151.08, other: 8689296909.04 },
      ftes: { actual: { fy: '2024-25', value: 9743 }, planned: { fy: '2025-26', value: 9129 } },
      plannedSpending: { fy: '2025-26', value: 10625357753.33 },
    },
    {
      orgId: 280, deptCode: 'PHAC', abbr: 'PHAC', name: 'Public Health Agency of Canada', legalTitle: 'Public Health Agency of Canada', appliedTitle: null,
      form: 'dept_agency', formLabel: 'Departmental Agencies', ministry: 'Health', ministerTitles: ['Minister of Health'],
      description: null, enablingInstrument: null, incorporatedYear: 2006, faaSchedule: 'II', website: null, evaluationUrl: null, auditor: null,
      openGovOrg: 'phac-aspc', publicAccounts: [], transferPayments: null, ftes: { actual: null, planned: null }, plannedSpending: null,
    },
    {
      orgId: 21, deptCode: 'BOC', abbr: null, name: 'Bank of Canada', legalTitle: 'Bank of Canada', appliedTitle: null,
      form: 'crown_corp', formLabel: 'Crown Corporations', ministry: 'Finance', ministerTitles: ['Minister of Finance and National Revenue'],
      description: 'The Bank of Canada is the nation’s central bank.', enablingInstrument: null, incorporatedYear: 1934, faaSchedule: null,
      website: null, evaluationUrl: null, auditor: 'Ernst & Young LLP and PricewaterhouseCoopers LLP', openGovOrg: null,
      publicAccounts: [], transferPayments: null, ftes: { actual: null, planned: null }, plannedSpending: null,
    },
  ],
  sources: [{ key: 'organizations', name: 'GC InfoBase, Federal Organizations', url: 'https://open.canada.ca/data/en/dataset/a35cf382-690c-4221-a971-cf0fd189a46f' }],
  licence: { name: 'Open Government Licence – Canada', url: 'https://open.canada.ca/en/open-government-licence-canada' },
  data_source_retrieved_at: '2026-12-07T11:10:00.000Z', last_updated: '2026-12-07T11:10:00.000Z',
  data_refresh: { managed_by: 'civic-voice-app engine/canada-federal-organizations-update.cjs', mode: 'manual', refreshed_at: '2026-12-07T11:10:00.000Z' },
};
const mockMinister = (personId, name, title, precedence, role = 'minister') => ({
  id: `ca-min-${personId}`, data: () => ({
    jurisdiction: 'CA', officialSource: 'ourcommons-ministry', status: 'current', personId, role, inCabinet: role !== 'secretary_of_state',
    name, title, precedence, honorific: 'Hon.', sourceUrl: `https://www.ourcommons.ca/members/en/${personId}`, data_source_retrieved_at: '2026-12-05T20:00:00.000Z',
  }),
});
const mockMinisters = [
  mockMinister(28286, 'Mark Carney', 'Prime Minister of Canada', 1, 'prime_minister'),
  mockMinister(111, 'Marjorie Michel', 'Minister of Health', 20),
  mockMinister(222, 'François-Philippe Champagne', 'Minister of Finance and National Revenue', 5),
];

jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  const snap = (docs) => ({ docs, empty: !docs.length, size: docs.length, forEach: (fn) => docs.forEach(fn) });
  return {
    ...actual,
    collection: (_db, name) => ({ __col: name }),
    query: (base, ...parts) => ({ __col: base.__col, parts }),
    where: (f, op, v) => ({ f, op, v }),
    limit: () => ({}),
    orderBy: () => ({}),
    doc: (_db, col, id) => ({ __col: col, id }),
    getDocs: async (q) => {
      mockState.queries.push({ col: q.__col, where: (q.parts || []).filter((p) => p && p.f).map((p) => `${p.f}${p.op}${p.v}`) });
      return snap(q.__col === 'ministers' ? mockMinisters : []);
    },
    getDoc: async (ref) => {
      mockState.gets.push(`${ref.__col}/${ref.id}`);
      const d = ref.__col === 'federal_departments' && ref.id === 'ca-federal-organizations' ? mockOrgDoc : undefined;
      return { id: ref.id, exists: () => !!d, data: () => d };
    },
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', `${ref.__col}/${ref.id}`, data]); },
    increment: (n) => ({ __inc: n }),
    serverTimestamp: () => 'ts',
  };
});

const openMinistries = async () => {
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  fireEvent.click((await screen.findAllByText('Explore Federal'))[0]);
  fireEvent.click((await screen.findAllByText('Government Ministries'))[0]);
  return screen.findByTestId('ca-orgs-browser');
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('cvHomeRegion', 'Ontario');
  window.localStorage.setItem('cvLocationGrantedAt', String(Date.now()));
  mockState.gets = []; mockState.queries = []; mockState.writes = [];
});

test('the list shows official organizations with ministers, Public Accounts figures and filters; no legacy record is read', async () => {
  render(<App />);
  const browser = within(await openMinistries());
  expect(browser.getByText(/GC InfoBase, 2026\)\. Spending figures are from the Public Accounts of Canada for 2025–26\./)).toBeInTheDocument();
  expect(browser.getByText('Official data last retrieved December 7, 2026.')).toBeInTheDocument();

  // Departments are shown first; the minister is the current official office holder.
  let cards = browser.getAllByTestId('ca-org-card');
  expect(cards).toHaveLength(1);
  expect(cards[0]).toHaveTextContent('Health Canada');
  await waitFor(() => expect(cards[0]).toHaveTextContent('Marjorie Michel (Minister of Health)'));
  expect(cards[0]).toHaveTextContent('Spent $11.45 billion in 2025–26 (Public Accounts)');

  fireEvent.click(browser.getByRole('button', { name: /^All/ }));
  cards = browser.getAllByTestId('ca-org-card');
  expect(cards).toHaveLength(3);
  expect(cards[2]).toHaveTextContent('No appropriations recorded in the Public Accounts for the last five years');
  fireEvent.click(browser.getByRole('button', { name: /^Crown corporations/ }));
  expect(browser.getAllByTestId('ca-org-card').map((c) => c.textContent)).toEqual([expect.stringContaining('Bank of Canada')]);
  fireEvent.click(browser.getByRole('button', { name: /^All/ }));
  fireEvent.change(browser.getByLabelText('Find a department or agency'), { target: { value: 'phac' } });
  expect(browser.getAllByTestId('ca-org-card')).toHaveLength(1);

  // Reads: the one managed document and the official ministry. Never the obsolete Canadian records.
  expect(mockState.gets).toContain('federal_departments/ca-federal-organizations');
  expect(mockState.queries.find((q) => q.col === 'federal_departments')).toBeUndefined();
  expect(mockState.queries.find((q) => q.col === 'department_expenses')).toBeUndefined();
  expect(mockState.queries.find((q) => q.col === 'department_heads' && q.where.includes('jurisdiction==CA'))).toBeUndefined();
  expect(mockState.queries.filter((q) => q.col === 'ministers')).toHaveLength(1);
  expect(screen.queryByText(/Combined Budget|Total Employees|2024-25 Main Estimates/)).toBeNull();
}, 60000);

test('the detail page shows sourced facts, spending by fiscal year, transparency links and a separate citizen opinion', async () => {
  render(<App />);
  const browser = within(await openMinistries());
  fireEvent.click(await browser.findByText('Health Canada'));
  const detail = within(await screen.findByTestId('ca-org-detail'));
  expect(detail.getByRole('heading', { level: 1, name: 'Health Canada' })).toBeInTheDocument();
  expect(detail.getByText('Legal title: Department of Health')).toBeInTheDocument();
  expect(detail.getByText(/^Health Canada upholds the public health care system/)).toBeInTheDocument();
  expect(detail.getByText('Department of Health Act, S.C. 1996, c. 8')).toBeInTheDocument();

  const ministers = within(detail.getByTestId('ca-org-ministers'));
  expect(ministers.getByRole('link', { name: /Marjorie Michel/ })).toHaveAttribute('href', 'https://www.ourcommons.ca/members/en/111');

  const spending = within(detail.getByTestId('ca-org-spending'));
  expect(spending.getByRole('row', { name: '2025–26 $12.39 billion $11.45 billion' })).toBeInTheDocument();
  expect(spending.getByRole('row', { name: '2024–25 $9.56 billion $8.75 billion' })).toBeInTheDocument();
  expect(detail.getByTestId('ca-org-transfers')).toHaveTextContent('Contributions paid, 2025–26$1.24 billion');
  expect(detail.getByTestId('ca-org-people')).toHaveTextContent('Actual full-time equivalents, 2024–259,743 (Departmental Results Report)');
  expect(detail.getByTestId('ca-org-people')).toHaveTextContent('Planned full-time equivalents, 2025–269,129 (Departmental Plan)');

  expect(detail.getByTestId('ca-org-grants')).toHaveAttribute('href', 'https://search.open.canada.ca/grants/?owner_org=hc-sc');
  expect(detail.getByTestId('ca-org-contracts')).toHaveAttribute('href', 'https://search.open.canada.ca/contracts/?owner_org=hc-sc');
  expect(detail.getByTestId('ca-org-results')).toHaveAttribute('href', 'https://www.tbs-sct.canada.ca/ems-sgd/edb-bdd/index-eng.html#infographic/dept/127/results');
  expect(detail.getByTestId('ca-org-website')).toHaveAttribute('href', 'https://www.canada.ca/en/health-canada.html');
  expect(detail.getByTestId('ca-org-attribution')).toHaveTextContent(/Treasury Board of Canada Secretariat, GC InfoBase .* retrieved December 7, 2026\. Contains information licensed under the Open Government Licence – Canada/);

  // Citizen opinion: labelled, not a rating; the legacy counter id is kept for Health Canada.
  const opinion = within(detail.getByTestId('ca-org-opinion'));
  expect(opinion.getByText(/informal, unverified poll .* not an official rating, audit or measure of performance/)).toBeInTheDocument();
  await waitFor(() => expect(mockState.gets).toContain('department_votes/CA_Health_Canada'));
  fireEvent.click(opinion.getByRole('button', { name: /^Approve/ }));
  await waitFor(() => expect(mockState.writes.find(([op, key]) => op === 'set' && key === 'department_votes/CA_Health_Canada')).toBeTruthy());
  expect(opinion.getByRole('button', { name: /You approve/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText(/Key Responsibilities|Travel Expenses|Hospitality Expenses|Internal Spending/)).toBeNull();
}, 60000);

test('an unavailable document shows the official sources instead of invented figures', async () => {
  mockOrgDoc.data_refresh = { managed_by: 'someone else' };
  try {
    render(<App />);
    fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
    fireEvent.click((await screen.findAllByText('Explore Federal'))[0]);
    fireEvent.click((await screen.findAllByText('Government Ministries'))[0]);
    const box = await screen.findByTestId('ca-orgs-unavailable');
    expect(within(box).getByRole('link', { name: /GC InfoBase/ })).toHaveAttribute('href', 'https://www.tbs-sct.canada.ca/ems-sgd/edb-bdd/index-eng.html');
  } finally {
    mockOrgDoc.data_refresh = { managed_by: 'civic-voice-app engine/canada-federal-organizations-update.cjs', mode: 'manual', refreshed_at: '2026-12-07T11:10:00.000Z' };
  }
}, 60000);
