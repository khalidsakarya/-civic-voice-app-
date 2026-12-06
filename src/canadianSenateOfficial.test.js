/**
 * Activated display (CA_SENATE_ACTIVATION = 'official', the shipped value): the Senate tab lists only official records, derives
 * sitting/vacant counts and groups from them, votes under ca-senator:<senatorId> with country CA (one shared selection for
 * card and panel), and the senator panel shows the official profile link without reading legacy senator collections.
 * Firestore is mocked per collection (no network); reads and writes are recorded.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from './App';

const mockState = { reads: [], writes: [] };
const mockSenator = (id, name, sortName, province, affiliation, affiliationName) => ({
  id: `ca-sen-${id}`, data: () => ({
    jurisdiction: 'CA', officialSource: 'sencanada', chamber: 'Senate', senatorId: id, name, sortName, province,
    affiliation, affiliationName, nominationDate: '2024-08-16', retirementDate: '2029-08-25', advisedBy: 'Trudeau, Justin (Lib.)',
    status: 'sitting', voteId: `ca-senator:${id}`, sourceUrl: `https://sencanada.ca/en/senators/${sortName.split(',')[0].toLowerCase()}-x/`,
  }),
});
const mockSenateDocs = [
  mockSenator(235185, 'Charles S. Adler', 'Adler, Charles S.', 'Manitoba', 'CSG', 'Canadian Senators Group'),
  mockSenator(2798, 'Fabian Manning', 'Manning, Fabian', 'Newfoundland and Labrador', 'C', 'Conservative Party of Canada'),
  mockSenator(235254, 'Pierre Moreau', 'Moreau, Pierre', 'Quebec', 'GRO', 'Government Representative’s Office'),
  { id: 'ca-sen-1', data: () => ({ jurisdiction: 'CA', officialSource: 'sencanada', chamber: 'Senate', senatorId: 1, name: 'Retired Senator', sortName: 'Senator, Retired', province: 'Ontario', affiliation: 'ISG', status: 'former', voteId: 'ca-senator:1' }) },
];

jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  const snap = (docs) => ({ docs, empty: !docs.length, size: docs.length, forEach: (fn) => docs.forEach(fn) });
  // plain functions: CRA resets jest.fn implementations before each test
  return {
    ...actual,
    collection: (_db, name) => ({ __col: name }),
    query: (base, ...constraints) => ({ __col: base.__col, constraints }),
    where: (field, op, value) => ({ field, op, value }),
    limit: () => ({}),
    orderBy: () => ({}),
    doc: (_db, col, id) => ({ __col: col, id }),
    getDocs: async (q) => {
      mockState.reads.push(q.__col);
      const src = (q.constraints || []).find((c) => c && c.field === 'officialSource');
      if (q.__col === 'members' && src && src.value === 'sencanada') return snap(mockSenateDocs);
      if (q.__col === 'vote_counts') return snap([{ id: 'ca-senator:235185', data: () => ({ support: 4, concerned: 0, oppose: 1 }) }]);
      return snap([]);
    },
    getDoc: async (ref) => { mockState.reads.push(ref.__col); return { exists: () => false, data: () => undefined }; },
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', `${ref.__col}/${ref.id}`, data]); },
    increment: (n) => ({ __inc: n }),
    serverTimestamp: () => 'ts',
  };
});

const card = async (name) => (await screen.findByText(name, { selector: 'h3' })).closest('.rounded-xl');
const voteButtons = (c) => within(c).getAllByRole('button').filter((b) => /^(\d[\d,]*|–)$/.test(b.textContent.trim()));

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('cvHomeRegion', 'Manitoba');
  window.localStorage.setItem('cvLocationGrantedAt', String(Date.now()));
  mockState.reads = [];
  mockState.writes = [];
});

test('official senators only, derived counts and groups, Canada-only votes by senatorId, official panel without legacy reads', async () => {
  render(<App />);
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  fireEvent.click((await screen.findAllByText('Explore Federal'))[0]);
  fireEvent.click((await screen.findAllByText('Federal Parliament'))[0]);

  const adler = await card('Charles S. Adler');
  expect(screen.queryByText('Retired Senator')).toBeNull(); // status former: kept in Firestore, not listed
  expect(screen.getAllByText(/3 sitting senators, 102 vacant seats/).length).toBeGreaterThan(0);
  expect(screen.getByText(/Showing 3 of 3 senators/)).toBeInTheDocument();
  for (const g of ['CSG', 'C', 'GRO']) expect(screen.getAllByRole('button', { name: g }).length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: 'ISG' })).toBeNull(); // only groups present in the records
  expect(within(adler).getByRole('link', { name: 'Official Senate page ↗' })).toHaveAttribute('href', 'https://sencanada.ca/en/senators/adler-x/');
  await waitFor(() => expect(voteButtons(adler).map((b) => b.textContent.trim())).toEqual(['4', '0', '1']));

  fireEvent.click(voteButtons(adler)[0]); // support
  await waitFor(() => expect(voteButtons(adler)[0].textContent.trim()).toBe('5'));
  expect(mockState.writes).toEqual(expect.arrayContaining([
    ['set', 'vote_counts/ca-senator:235185', { support: { __inc: 1 } }],
    ['add', 'citizen_votes', expect.objectContaining({ politicianId: 'ca-senator:235185', voteType: 'support', country: 'CA' })],
  ]));
  expect(mockState.writes.some(([, p, d]) => /us-senator|ca-mp:charles/.test(`${p} ${JSON.stringify(d)}`))).toBe(false);

  // Panel: official fields and link, the same vote selection, no legacy senator sections or reads.
  fireEvent.click(within(adler).getByText('Charles S. Adler'));
  const profile = await screen.findByTestId('ca-senator-official-profile');
  expect(within(profile).getByRole('link', { name: /Charles S\. Adler on sencanada\.ca/ })).toHaveAttribute('href', 'https://sencanada.ca/en/senators/adler-x/');
  expect(within(profile).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
    'https://sencanada.ca/en/senators/adler-x/', 'https://sencanada.ca/en/in-the-chamber/votes/45-1', 'https://sencanada.ca/en/attendance/',
    'https://sencanada.ca/en/committees/', 'https://sencanada.ca/en/proactive/', 'https://seo-cse.sencanada.ca/en/public-registry/',
  ]);
  expect(screen.queryByText(/Corporate Connections/)).toBeNull(); // placeholder card removed
  expect(screen.queryByText(/live feed coming/)).toBeNull();
  expect(screen.getByText('On the advice of Trudeau, Justin (Lib.)')).toBeInTheDocument();
  expect(screen.getByText('Supporting')).toBeInTheDocument();
  for (const heading of [/Voting History/, /Attendance Record/, /Office Expense Reports/, /Biography/, /Financial Disclosures/, /Contact Your Senator/]) expect(screen.queryByText(heading)).toBeNull();
  expect(screen.queryByText(/@sen\.parl\.gc\.ca/)).toBeNull();
  await new Promise((r) => setTimeout(r, 50));
  expect(mockState.reads.filter((c) => ['member_votes', 'member_attendance', 'member_bios', 'member_committees', 'member_expenses'].includes(c))).toEqual([]);
}, 60000); // full app render
