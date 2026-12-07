/**
 * Canadian bill detail on the Legislative Hub: official LEGISinfo facts, legislative history, the recorded House and
 * Senate votes that name the bill (with attribution), and citizen opinions clearly separated from parliamentary votes.
 * Firestore is mocked (no network); reads and writes are recorded.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from './App';

const mockState = { writes: [], gets: [], failCounter: false };
const mockBill = {
  id: 'legisinfo-45-1-c-5', data: () => ({
    country: 'CA', jurisdiction: 'CA', officialSource: 'legisinfo', parliament: 45, session: 1, parliamentSession: '45-1',
    billNumber: 'C-5', title: 'One Canadian Economy Act', shortTitle: 'One Canadian Economy Act',
    longTitle: 'An Act to enact the Free Trade and Labour Mobility in Canada Act and the Building Canada Act',
    status: 'Royal assent received', statusCategory: 'royal_assent', billType: 'House Government Bill', originatingChamber: 'House of Commons',
    sponsor: { name: 'Dominic LeBlanc', title: 'President of the King’s Privy Council for Canada', constituency: 'Beauséjour' },
    introducedDate: '2025-06-06', latestStageDate: '2025-06-26', royalAssentDate: '2025-06-26', hasLegislativeSummary: true,
    stages: [
      { chamber: 'House of Commons', stage: 'First reading', state: 'Completed', date: '2025-06-06' },
      { chamber: 'House of Commons', stage: 'Third reading', state: 'Completed', date: '2025-06-20' },
      { chamber: 'Senate', stage: 'Third reading', state: 'Completed', date: '2025-06-26' },
    ],
    publications: [
      { type: 'First Reading', url: 'https://www.parl.ca/DocumentViewer/en/45-1/bill/C-5/first-reading' },
      { type: 'As amended by committee', url: null },
    ],
    url: 'https://www.parl.ca/legisinfo/en/bill/45-1/c-5', sourceUrl: 'https://www.parl.ca/legisinfo/en/bill/45-1/c-5',
    data_source_retrieved_at: '2026-12-06T10:00:00.000Z',
    // A stray generated field must never be shown.
    argumentsFor: ['GENERATED ARGUMENT'],
  }),
};
const mockDivisions = {
  'ca-house-divisions': {
    officialSource: 'ourcommons', kind: 'divisions', parliament: 45, session: 1, source_name: 'House of Commons of Canada, recorded divisions (open data)',
    retrieved_at: '2026-12-06T10:00:00.000Z', data_refresh: { managed_by: 'civic-voice-app engine/canada-house-records-update.cjs' },
    divisions: [
      { number: 13, date: '2025-06-16', subject: '2nd reading of Bill C-5, An Act to enact the Free Trade and Labour Mobility in Canada Act', result: 'Agreed To', yeas: 304, nays: 29, paired: 4, bill: 'C-5' },
      { number: 14, date: '2025-06-16', subject: 'Opposition motion', result: 'Negatived', yeas: 1, nays: 2, paired: 0, bill: null },
    ],
  },
  'ca-senate-divisions': {
    officialSource: 'sencanada', kind: 'divisions', session: '45-1', source_url: 'https://sencanada.ca/en/in-the-chamber/votes/45-1',
    retrieved_at: '2026-12-06T10:00:00.000Z', data_refresh: { managed_by: 'civic-voice-app engine/canada-senate-records-update.cjs' },
    divisions: [{ voteId: 665900, number: 4, date: '2025-06-26', title: 'Motion in amendment of Bill C-5', bill: 'C-5', yeas: 20, nays: 60, abstentions: 3, result: 'Defeated', journals_url: null }],
  },
};

jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  const snap = (docs) => ({ docs, empty: !docs.length, size: docs.length, forEach: (fn) => docs.forEach(fn) });
  return {
    ...actual,
    collection: (_db, name) => ({ __col: name }),
    query: (base) => ({ __col: base.__col }),
    where: () => ({}),
    limit: () => ({}),
    orderBy: () => ({}),
    doc: (_db, col, id) => ({ __col: col, id }),
    getDocs: async (q) => snap(q.__col === 'bills' ? [mockBill] : []),
    getDoc: async (ref) => {
      mockState.gets.push(`${ref.__col}/${ref.id}`);
      const d = ref.__col === 'member_votes' ? mockDivisions[ref.id] : undefined;
      return { exists: () => !!d, data: () => d };
    },
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => {
      if (mockState.failCounter && ref.__col === 'vote_counts') throw new Error('PERMISSION_DENIED');
      mockState.writes.push(['set', `${ref.__col}/${ref.id}`, data]);
    },
    increment: (n) => ({ __inc: n }),
    serverTimestamp: () => 'ts',
  };
});

const openDetail = async () => {
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  fireEvent.click((await screen.findAllByText('Explore Federal'))[0]);
  fireEvent.click((await screen.findAllByText('Legislative Hub'))[0]);
  fireEvent.click((await screen.findAllByText('🏛️ Ongoing Parliamentary and Signed Bills'))[0]);
  fireEvent.click(await screen.findByText('Bill details, progress and recorded votes'));
  return screen.findByTestId('ca-bill-detail');
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('cvHomeRegion', 'Ontario');
  window.localStorage.setItem('cvLocationGrantedAt', String(Date.now()));
  mockState.writes = []; mockState.gets = []; mockState.failCounter = false;
});

test('the detail shows official facts, history, text links and the recorded votes naming the bill, with attribution', async () => {
  render(<App />);
  const detail = await openDetail();
  const d = within(detail);
  expect(d.getByRole('heading', { level: 1, name: 'One Canadian Economy Act' })).toBeInTheDocument();
  expect(d.getByText(/Dominic LeBlanc · President of the King’s Privy Council for Canada · Beauséjour/)).toBeInTheDocument();
  expect(d.getByText('House Government Bill')).toBeInTheDocument();
  expect(d.getAllByText('June 26, 2025').length).toBeGreaterThan(0);
  expect(d.getByText('45th Parliament, 1st session')).toBeInTheDocument();

  const proposes = within(d.getByTestId('ca-bill-proposes'));
  expect(proposes.getByText(/Free Trade and Labour Mobility in Canada Act and the Building Canada Act/, { selector: 'em' })).toBeInTheDocument();
  expect(proposes.getByRole('link', { name: /Text of the bill: First Reading/ })).toHaveAttribute('href', 'https://www.parl.ca/DocumentViewer/en/45-1/bill/C-5/first-reading');
  expect(proposes.getByRole('link', { name: /Legislative summary by the Library of Parliament/ })).toHaveAttribute('href', 'https://www.parl.ca/legisinfo/en/bill/45-1/c-5');
  expect(proposes.queryByText(/As amended by committee/)).toBeNull(); // no unverified link is built

  const progress = within(d.getByTestId('ca-bill-progress'));
  expect(progress.getByText('Senate')).toBeInTheDocument();
  expect(progress.getByText(/Received · June 26, 2025/)).toBeInTheDocument();

  const votes = within(await d.findByTestId('ca-bill-house-votes'));
  expect(votes.getByRole('link', { name: 'Vote no. 13' })).toHaveAttribute('href', 'https://www.ourcommons.ca/members/en/votes/45/1/13');
  expect(votes.getByText(/Agreed To · Yeas 304 · Nays 29 · Paired 4/)).toBeInTheDocument();
  expect(votes.queryByText('Opposition motion')).toBeNull();
  const senate = within(d.getByTestId('ca-bill-senate-votes'));
  expect(senate.getByRole('link', { name: 'Senate vote no. 4' })).toHaveAttribute('href', 'https://sencanada.ca/en/in-the-chamber/votes/details/665900/45-1');
  expect(senate.getByText(/Defeated · Yeas 20 · Nays 60 · Abstentions 3/)).toBeInTheDocument();
  expect(d.getByTestId('ca-bill-senate-attribution').textContent).toMatch(/Source: Senate of Canada, Votes\. Copy of the version available at https:\/\/sencanada\.ca\/en\/in-the-chamber\/votes\/45-1 \(retrieved December 6, 2026\); not an official version\./);
  expect(d.getByTestId('ca-bill-attribution').textContent).toMatch(/Source: LEGISinfo \(Library of Parliament, Parliament of Canada\).*retrieved December 6, 2026\. Reproduced for information; not an official version\./);

  // Citizen opinions are separate and labelled; no generated content is shown.
  const opinion = within(d.getByTestId('ca-bill-citizen-opinion'));
  expect(opinion.getByText(/not a vote in Parliament/)).toBeInTheDocument();
  expect(screen.queryByText('GENERATED ARGUMENT')).toBeNull();
  expect(screen.queryByText(/Arguments in Favor|Arguments Against/)).toBeNull();

  // Reads for the detail: exactly the two shared vote lists, once.
  expect(mockState.gets.filter((g) => g.startsWith('member_votes/')).sort()).toEqual(['member_votes/ca-house-divisions', 'member_votes/ca-senate-divisions']);
}, 60000);

test('voting from the detail sends one step each, totals follow, and a failed counter write restores the choice', async () => {
  render(<App />);
  const detail = await openDetail();
  const opinion = within(within(detail).getByTestId('ca-bill-citizen-opinion'));
  fireEvent.click(opinion.getByRole('button', { name: 'Support' }));
  await waitFor(() => expect(mockState.writes.filter(([op]) => op === 'set')).toHaveLength(1));
  expect(mockState.writes[0]).toEqual(['set', 'vote_counts/ca-bill:legisinfo451c5', { support: { __inc: 1 } }]);
  expect(opinion.getByRole('button', { name: 'Supporting' })).toHaveAttribute('aria-pressed', 'true');
  expect(opinion.getByText(/support$/).textContent).toBe('1 support');

  // The counter write fails: the change is undone on screen and in storage, so a later retraction cannot subtract it.
  mockState.failCounter = true;
  fireEvent.click(opinion.getByRole('button', { name: 'Oppose' }));
  await waitFor(() => expect(JSON.parse(window.localStorage.getItem('cvCaBillVotes'))).toEqual({ 'legisinfo-45-1-c-5': 'support' }));
  expect(opinion.getByRole('button', { name: 'Supporting' })).toHaveAttribute('aria-pressed', 'true');
  expect(opinion.getByText(/support$/).textContent).toBe('1 support');
  expect(mockState.writes.filter(([op, col]) => op === 'add' && col === 'citizen_votes')).toHaveLength(1);
}, 60000);
