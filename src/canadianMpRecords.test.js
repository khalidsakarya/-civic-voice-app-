/**
 * Official Canadian MP profile: committees and roles, voting record linked to divisions and bills (filters and search),
 * quarterly expenditures, official work and ethics links, all from the House records written by
 * engine/canada-house-records-update.cjs. No legacy name-based reads for the MP, no attendance percentage, and a pending
 * note (never invented data) when a record is missing. Firestore is mocked per document (no network).
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from './App';
import { prepareMpVotingRecord, filterVotingRows, caMpWorkLinks, caEthicsRegistryUrl } from './utils/canadianMpRecords';

const MANAGED = { managed_by: 'civic-voice-app engine/canada-house-records-update.cjs' };
const base = { jurisdiction: 'CA', chamber: 'House', officialSource: 'ourcommons', data_refresh: MANAGED, retrieved_at: '2026-12-06T10:00:00Z' };
const mockState = { docs: {}, queries: [] };
const mockMember = (pid, name) => ({
  id: `ca-mp-${pid}`, data: () => ({
    jurisdiction: 'CA', officialSource: 'ourcommons', chamber: 'House of Commons', personId: pid, name,
    firstName: name.split(' ')[0], lastName: name.split(' ').slice(-1)[0], riding: `Riding ${pid}`, province: 'Alberta',
    party: 'Conservative', startDate: '2025-04-28', status: 'sitting', voteId: `ca-mp:${name.toLowerCase().replace(/ /g, '_')}`,
    sourceUrl: `https://www.ourcommons.ca/members/en/${pid}`,
  }),
});
const mockMembers = [mockMember(89156, 'Ziad Aboultaif'), mockMember(123418, 'Amanpreet Gill')];

const divisions = {
  ...base, kind: 'divisions', parliament: 45, session: 1, count: 3, latest_date: '2026-12-03',
  source_url: 'https://www.ourcommons.ca/members/en/votes',
  divisions: [
    { number: 239, date: '2026-12-03', subject: '3rd reading and adoption of Bill C-39, An Act respecting fisheries', result: 'Agreed To', yeas: 170, nays: 140, paired: 0, type: 'Government Business', bill: 'C-39' },
    { number: 238, date: '2026-12-02', subject: 'Opposition Motion (Housing)', result: 'Negatived', yeas: 120, nays: 190, paired: 2, type: 'Opposition Motion', bill: null },
    { number: 237, date: '2026-12-01', subject: 'Ways and Means motion No. 4', result: 'Agreed To', yeas: 200, nays: 110, paired: 0, type: 'Ways and Means', bill: null },
  ],
};
const records = {
  'member_votes/ca-house-divisions': divisions,
  'member_votes/ca-mp-89156': {
    ...base, kind: 'member-ballots', personId: 89156, name: 'Ziad Aboultaif', parliament: 45, session: 1,
    ballots: { 239: 'N', 238: 'Y' }, counts: { yea: 1, nay: 1, paired: 0, recorded: 2 },
    term: { start: '2025-05-26', divisions_held: 3, ballots_recorded: 2, not_recorded: 1 }, is_speaker: false,
    source_url: 'https://www.ourcommons.ca/members/en/89156/votes',
  },
  'member_committees/ca-mp-89156': {
    ...base, kind: 'member-roles', personId: 89156, source_url: 'https://www.ourcommons.ca/members/en/89156',
    committees: [{ name: 'Standing Committee on Industry and Technology', role: 'Vice-Chair', from: '2025-06-10', parliament: 45, session: 1 }],
    positions: [{ title: 'Critic, Industry', from: '2025-05-30' }],
    associations: [{ organization: 'Canada-Africa Parliamentary Association', role: 'Association Member' }],
  },
  'member_expenses/ca-mp-89156': {
    ...base, kind: 'member-expenditures', personId: 89156, currency: 'CAD', source_url: 'https://www.ourcommons.ca/proactivedisclosure/en/members',
    quarters: [
      { start: '2026-04-01', end: '2026-06-30', label: 'Q1 2026-2027', constituency: 'Edmonton Manning', salaries: 100000.5, travel: 20000, hospitality: 500, contracts: 1500, total: 122000.5, source_url: 'https://www.ourcommons.ca/proactivedisclosure/en/members/2027/1' },
      { start: '2026-01-01', end: '2026-03-31', label: 'Q4 2025-2026', constituency: 'Edmonton Manning', salaries: 90000, travel: 10000, hospitality: 0, contracts: 0, total: 100000, source_url: 'https://www.ourcommons.ca/proactivedisclosure/en/members/2026/4' },
    ],
  },
};

jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  const snap = (docs) => ({ docs, empty: !docs.length, size: docs.length, forEach: (fn) => docs.forEach(fn) });
  return {
    ...actual,
    collection: (_db, name) => ({ __col: name }),
    query: (b) => ({ __col: b.__col }),
    where: () => ({}),
    limit: () => ({}),
    orderBy: () => ({}),
    doc: (_db, col, id) => ({ __col: col, id }),
    getDocs: async (q) => { mockState.queries.push(q.__col); return snap(q.__col === 'members' ? mockMembers : []); },
    getDoc: async (ref) => { const d = mockState.docs[`${ref.__col}/${ref.id}`]; return { exists: () => !!d, data: () => d }; },
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async () => ({ id: 'x' }),
    setDoc: async () => {},
    increment: (n) => ({ __inc: n }),
    serverTimestamp: () => 'ts',
  };
});

const openMp = async (name) => {
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  fireEvent.click((await screen.findAllByText('Explore Federal'))[0]);
  fireEvent.click((await screen.findAllByText('Federal Parliament'))[0]);
  fireEvent.click((await screen.findAllByRole('button', { name: /House of Commons/ }))[0]);
  fireEvent.click(await screen.findByText(name, { selector: 'h3' }));
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('cvHomeRegion', 'Alberta');
  window.localStorage.setItem('cvLocationGrantedAt', String(Date.now()));
  mockState.docs = { ...records };
  mockState.queries = [];
});

test('pure helpers: joined voting record, filters, links', () => {
  const v = prepareMpVotingRecord(divisions, records['member_votes/ca-mp-89156']);
  expect(v.rows.map((r) => [r.number, r.ballotLabel])).toEqual([[239, 'Nay'], [238, 'Yea'], [237, 'No recorded vote']]);
  expect(v.rows[0].divisionUrl).toBe('https://www.ourcommons.ca/members/en/votes/45/1/239');
  expect(v.rows[0].billUrl).toBe('https://www.parl.ca/legisinfo/en/bill/45-1/c-39');
  expect(filterVotingRows(v.rows, { filter: 'bills' }).map((r) => r.number)).toEqual([239]);
  expect(filterVotingRows(v.rows, { filter: 'none' }).map((r) => r.number)).toEqual([237]);
  expect(filterVotingRows(v.rows, { search: 'housing' }).map((r) => r.number)).toEqual([238]);
  expect(prepareMpVotingRecord(divisions, { ...records['member_votes/ca-mp-89156'], data_refresh: { managed_by: 'other' } })).toBeNull();
  expect(prepareMpVotingRecord(divisions, { ...records['member_votes/ca-mp-89156'], session: 2 })).toBeNull();
  expect(caMpWorkLinks(89156).map((l) => l.url)).toEqual([
    'https://www.ourcommons.ca/publicationsearch/en/?per=89156&pubType=37', 'https://www.ourcommons.ca/publicationsearch/en/?per=89156&pubType=40017',
    'https://www.parl.ca/legisinfo/en/bills?sponsor=89156', 'https://www.ourcommons.ca/written-questions/questions?askedby=89156',
  ]);
  expect(caEthicsRegistryUrl('Ziad Aboultaif')).toBe('https://www.ethicscanada.ca/en/public-registry?q=Ziad%20Aboultaif');
});

test('official MP profile shows the House records with working filters, search and source links, without legacy reads', async () => {
  render(<App />);
  await openMp('Ziad Aboultaif');

  const roles = await screen.findByTestId('ca-mp-roles');
  await waitFor(() => expect(within(roles).getByText('Standing Committee on Industry and Technology')).toBeInTheDocument());
  expect(within(roles).getByText('Critic, Industry')).toBeInTheDocument();
  expect(within(roles).getByRole('link', { name: /member profile/ })).toHaveAttribute('href', 'https://www.ourcommons.ca/members/en/89156');

  const votes = screen.getByTestId('ca-mp-votes');
  expect(within(votes).getByText('2 recorded votes of 3 divisions this session')).toBeInTheDocument();
  expect(within(votes).getByText(/Vote recorded in 2 of 3 recorded divisions held since 2025-05-26/)).toBeInTheDocument();
  expect(within(votes).queryByText(/%/)).toBeNull(); // no attendance percentage
  expect(within(votes).getByRole('link', { name: 'Division no. 239 ↗' })).toHaveAttribute('href', 'https://www.ourcommons.ca/members/en/votes/45/1/239');
  expect(within(votes).getByRole('link', { name: 'Bill C-39 on LEGISinfo ↗' })).toHaveAttribute('href', 'https://www.parl.ca/legisinfo/en/bill/45-1/c-39');
  expect(within(votes).getByText('3 divisions')).toBeInTheDocument();
  fireEvent.click(within(votes).getByRole('button', { name: 'No recorded vote' }));
  expect(within(votes).getByText('1 division')).toBeInTheDocument();
  expect(within(votes).getByText('Ways and Means motion No. 4')).toBeInTheDocument();
  fireEvent.click(within(votes).getByRole('button', { name: 'All' }));
  fireEvent.change(within(votes).getByRole('searchbox', { name: "Search this member's votes" }), { target: { value: 'c-39' } });
  expect(within(votes).getByText('1 division')).toBeInTheDocument();
  expect(within(votes).getByText(/Bill C-39, An Act respecting fisheries/)).toBeInTheDocument();

  const spend = screen.getByTestId('ca-mp-expenses');
  expect(within(spend).getByText('2026-04-01 to 2026-06-30')).toBeInTheDocument();
  expect(within(spend).getByText('CA$122,000.50')).toBeInTheDocument();
  expect(within(spend).getByRole('link', { name: /Members' Expenditures Report/ })).toHaveAttribute('href', 'https://www.ourcommons.ca/proactivedisclosure/en/members/2027/1');

  expect(within(screen.getByTestId('ca-mp-work')).getAllByRole('link')).toHaveLength(4);
  expect(within(screen.getByTestId('ca-mp-ethics')).getByRole('link')).toHaveAttribute('href', 'https://www.ethicscanada.ca/en/public-registry?q=Ziad%20Aboultaif');

  // The legacy name-based sections and their reads are not used for official MPs.
  for (const heading of [/Committee Assignments/, /Attendance Record/, /Office Expense Reports/]) expect(screen.queryByText(heading)).toBeNull();
  await new Promise((r) => setTimeout(r, 50));
  expect(mockState.queries.filter((c) => ['member_votes', 'member_attendance', 'member_committees', 'member_expenses'].includes(c))).toEqual([]);
}, 60000);

test('a missing record shows a pending note with the official page, not invented data', async () => {
  mockState.docs = { 'member_votes/ca-house-divisions': divisions };
  render(<App />);
  await openMp('Amanpreet Gill');
  const votes = await screen.findByTestId('ca-mp-votes');
  await waitFor(() => expect(within(votes).getByText(/The voting record is not available here right now/)).toBeInTheDocument());
  expect(within(votes).getByRole('link', { name: /official House of Commons page/ })).toHaveAttribute('href', 'https://www.ourcommons.ca/members/en/123418');
  expect(within(screen.getByTestId('ca-mp-expenses')).getByText(/Office expenditures are not available here right now/)).toBeInTheDocument();
}, 60000);
