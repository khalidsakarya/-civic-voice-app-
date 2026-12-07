/**
 * Activated display (CA_SENATE_ACTIVATION = 'official', the shipped value): the Senate tab lists only official records, derives
 * sitting/vacant counts and groups from them, votes under ca-senator:<senatorId> with country CA (one shared selection for
 * card and panel), and the senator panel shows the official profile link without reading legacy senator collections.
 * Firestore is mocked per collection (no network); reads and writes are recorded.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from './App';

const mockState = { reads: [], writes: [], docs: {} };
// Senate records written by engine/canada-senate-records-update.cjs for Charles S. Adler (235185); synthetic values.
const MANAGED = { managed_by: 'civic-voice-app engine/canada-senate-records-update.cjs' };
const rec = { jurisdiction: 'CA', chamber: 'Senate', officialSource: 'sencanada', data_refresh: MANAGED, retrieved_at: '2026-12-06T23:00:00Z', session: '45-1' };
const mockRecords = {
  'member_votes/ca-senate-divisions': { ...rec, kind: 'divisions', count: 3, latest_date: '2026-12-02', source_url: 'https://sencanada.ca/en/in-the-chamber/votes/45-1', divisions: [
    { voteId: 665744, number: 1, date: '2025-06-04', title: 'Government Motion no. 5', bill: null, yeas: 68, nays: 5, abstentions: 3, total: 76, result: 'Adopted', journals_url: 'https://sencanada.ca/en/content/sen/chamber/451/journals/006jr_2025-06-04-e' },
    { voteId: 667781, number: 2, date: '2025-06-25', title: 'Appropriation Act No. 1, 2025-26 – C-6 – Second Reading', bill: 'C-6', yeas: 66, nays: 13, abstentions: 0, total: 79, result: 'Adopted', journals_url: null },
    { voteId: 713682, number: 39, date: '2026-12-02', title: 'An Act respecting lawful access – C-22 – Third Reading – Amendment', bill: 'C-22', yeas: 32, nays: 38, abstentions: 4, total: 74, result: 'Defeated', journals_url: null },
  ] },
  'member_votes/ca-sen-235185': { ...rec, kind: 'member-ballots', senatorId: 235185, ballots: { 665744: 'Y', 713682: 'A' }, counts: { yea: 1, nay: 0, abstention: 1, recorded: 2 }, in_office: { votes_held: 3, ballots_recorded: 2, not_recorded: 1 }, source_url: 'https://sencanada.ca/en/in-the-chamber/votes/senator/235185/45-1' },
  'member_attendance/ca-sen-235185': { ...rec, kind: 'senate-attendance', senatorId: 235185, as_of: 'October 2026', sitting_days: 98, present: 96, other_public_business: 1, absent_illness: 0, leave: 1, source_url: 'https://sencanada.ca/en/attendance/senator/235185/45-1', register_url: 'https://sencanada.ca/en/attendance/', definitions_url: 'https://sencanada.ca/en/attendance/definitions' },
  'member_expenses/ca-sen-235185': { ...rec, kind: 'member-expenditures', senatorId: 235185, currency: 'CAD', source_url: 'https://sencanada.ca/en/proactive/summary/', quarters: [
    { start: '2026-07-01', end: '2026-09-30', office: 157.82, living: 2844.56, hospitality: 0, travel: 10565.2, contracts_awarded: false, contracts_url: null, house_officer_budget: false, total: 13567.58, source_url: 'https://sencanada.ca/en/proactive/summary/#?Year=2026&Quarter=3&Member=Senators' },
    { start: '2026-04-01', end: '2026-06-30', office: null, living: 100, hospitality: null, travel: 5, contracts_awarded: null, contracts_url: null, house_officer_budget: true, total: null, source_url: 'https://sencanada.ca/en/proactive/summary/#?Year=2026&Quarter=2&Member=Senators' },
  ] },
};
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
    getDoc: async (ref) => { const key = `${ref.__col}/${ref.id}`; mockState.reads.push(key); const d = mockState.docs[key]; return { exists: () => !!d, data: () => d }; },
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
  mockState.docs = { ...mockRecords };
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
  // Senate records sections: figures as published, attribution, caveats, filters, source links.
  const votes = await screen.findByTestId('ca-senator-votes');
  await waitFor(() => expect(within(votes).getByText(/Vote recorded in 2 of the 3 standing votes held while a senator this session/)).toBeInTheDocument());
  expect(within(votes).getByText('3 votes')).toBeInTheDocument();
  expect(within(votes).getByRole('link', { name: 'Bill C-22 on LEGISinfo ↗' })).toHaveAttribute('href', 'https://www.parl.ca/legisinfo/en/bill/45-1/c-22');
  expect(within(votes).getAllByRole('link', { name: 'Vote details ↗' })[0]).toHaveAttribute('href', 'https://sencanada.ca/en/in-the-chamber/votes/details/713682/45-1');
  fireEvent.click(within(votes).getByRole('button', { name: 'No recorded vote' }));
  expect(within(votes).getByText('1 vote')).toBeInTheDocument();
  expect(within(votes).getByText(/Appropriation Act No. 1/)).toBeInTheDocument();
  fireEvent.click(within(votes).getByRole('button', { name: 'All' }));
  fireEvent.change(within(votes).getByRole('searchbox', { name: "Search this senator's votes" }), { target: { value: 'c-22' } });
  expect(within(votes).getByText('1 vote')).toBeInTheDocument();
  expect(within(votes).queryByText(/%/)).toBeNull();
  const att = screen.getByTestId('ca-senator-attendance');
  expect(within(att).getByText(/information as of October 2026/)).toBeInTheDocument();
  expect(within(att).getByText('96')).toBeInTheDocument();
  expect(within(att).getByRole('link', { name: 'definitions ↗' })).toHaveAttribute('href', 'https://sencanada.ca/en/attendance/definitions');
  expect(within(att).queryByText(/%/)).toBeNull();
  const exp = screen.getByTestId('ca-senator-expenses');
  expect(within(exp).getByText('CA$13,567.58')).toBeInTheDocument();
  expect(within(exp).getByText(/No total: part of this quarter is reported under Senate House Officers/)).toBeInTheDocument();
  expect(within(exp).getByText(/processed and paid/)).toBeInTheDocument();
  expect(within(exp).getByText(/parliamentary association business are not included/)).toBeInTheDocument();
  expect(within(exp).getAllByRole('link', { name: 'Official report for this quarter ↗' })[0]).toHaveAttribute('href', 'https://sencanada.ca/en/proactive/summary/#?Year=2026&Quarter=3&Member=Senators');
  const attributions = screen.getAllByTestId('senate-attribution');
  expect(attributions).toHaveLength(3);
  for (const a of attributions) expect(a.textContent).toMatch(/Source: Senate of Canada, .*Copy of the version available at .*; not an official version\. Civic Voice Canada is not affiliated with or endorsed by the Senate of Canada or the senators\./);
  ['Votes', "Senators' Attendance and Activities on Sitting Days", "Senators' Public Disclosure Expenditures Report"].forEach((t, i) => expect(within(attributions[i]).getByText(t, { selector: 'em' })).toBeInTheDocument());

  // Only the managed ca-sen-<id> records are read; no legacy senator collection query or legacy document.
  await new Promise((r) => setTimeout(r, 50));
  expect(mockState.reads.filter((c) => ['member_votes', 'member_attendance', 'member_bios', 'member_committees', 'member_expenses'].includes(c))).toEqual([]);
  expect(mockState.reads.filter((c) => /^member_/.test(c)).sort()).toEqual(['member_attendance/ca-sen-235185', 'member_expenses/ca-sen-235185', 'member_votes/ca-sen-235185', 'member_votes/ca-senate-divisions']);
}, 60000); // full app render
