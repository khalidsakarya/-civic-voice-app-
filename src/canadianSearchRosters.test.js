/**
 * Global search and the official rosters (regression: "Charles"). Opening search from the landing page loads the
 * House of Commons and Senate rosters once (same queries and 24 h caches as their pages), so MPs and senators are
 * searchable without visiting Parliament first. Firestore is mocked (no network); every query is recorded.
 */
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import App from './App';

const mockState = { queries: [], writes: [], failSenate: false };
const mp = (n, name, riding, province, party) => ({
  id: `ca-mp-${n}`, data: () => ({ jurisdiction: 'CA', officialSource: 'ourcommons', personId: n, name, firstName: name.split(' ')[0], lastName: name.split(' ').slice(1).join(' '), riding, province, party, status: 'sitting', voteId: `ca-mp:${name.toLowerCase().replace(/\W+/g, '_')}` }),
});
const senator = (n, name, sortName, province, group) => ({
  id: `ca-sen-${n}`, data: () => ({ jurisdiction: 'CA', officialSource: 'sencanada', chamber: 'Senate', senatorId: n, voteId: `ca-senator:${n}`, status: 'sitting', name, sortName, province, affiliation: 'CSG', affiliationName: group }),
});
const mockMps = [
  mp(1, 'Charles Sousa', 'Mississauga—Lakeshore', 'Ontario', 'Liberal'),
  mp(2, 'Pierre Poilievre', 'Battle River—Crowfoot', 'Alberta', 'Conservative'),
];
const mockSenators = [
  senator(101, 'Charles S. Adler', 'Adler, Charles S.', 'Manitoba', 'Canadian Senators Group'),
  senator(102, 'Dawn Anderson', 'Anderson, Dawn', 'Northwest Territories', 'Conservative Party of Canada'),
];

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
    getDocs: async (q) => {
      const source = (q.parts || []).find((p) => p && p.f === 'officialSource');
      const key = `${q.__col}${source ? `:${source.v}` : ''}`;
      mockState.queries.push(key);
      if (key === 'members:ourcommons') return snap(mockMps);
      if (key === 'members:sencanada') { if (mockState.failSenate) throw new Error('unavailable'); return snap(mockSenators); }
      return snap([]);
    },
    getDoc: async () => ({ exists: () => false, data: () => undefined }),
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', `${ref.__col}/${ref.id}`, data]); },
    updateDoc: async (ref, data) => { mockState.writes.push(['update', `${ref.__col}/${ref.id}`, data]); },
    increment: (n) => ({ __inc: n }),
    serverTimestamp: () => 'ts',
  };
});

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('cv_onboarding_done', '1');
  mockState.queries = []; mockState.writes = []; mockState.failSenate = false;
});

const openSearch = async () => {
  await screen.findByRole('button', { name: 'Search' });
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  return screen.findByLabelText('Search Civic Voice Canada');
};
const type = (input, value) => fireEvent.change(input, { target: { value } });
const rosterQueries = () => mockState.queries.filter((q) => q.startsWith('members'));

test('"Charles" from the landing page finds the MP and the senator; each roster is read once, not per keystroke', async () => {
  render(<App />);
  expect(rosterQueries()).toEqual([]); // nothing read before search opens
  const input = await openSearch();
  for (const v of ['C', 'Ch', 'Cha', 'Charl', 'Charles']) type(input, v);
  const sousa = await screen.findByText('Charles Sousa');
  const adler = await screen.findByText('Charles S. Adler');
  const sousaRow = sousa.closest('button');
  const adlerRow = adler.closest('button');
  expect(sousaRow).toHaveTextContent('Member of Parliament');
  expect(sousaRow).toHaveTextContent('Mississauga—Lakeshore · Liberal');
  expect(adlerRow).toHaveTextContent('Senator');
  expect(adlerRow).toHaveTextContent('Manitoba · Canadian Senators Group');

  // Surname, full name and case variants.
  for (const [q, name] of [['adler', 'Charles S. Adler'], ['Sousa', 'Charles Sousa'], ['charles adler', 'Charles S. Adler'], ['DAWN ANDERSON', 'Dawn Anderson'], ['poilievre', 'Pierre Poilievre']]) {
    type(input, q);
    expect(screen.getByText(name)).toBeInTheDocument();
  }
  expect(rosterQueries().sort()).toEqual(['members:ourcommons', 'members:sencanada']);
  // Both rosters are now in this browser's 24 h caches.
  expect(window.localStorage.getItem('cv_cache_v1:members:CA:ourcommons:v2')).not.toBeNull();
  expect(window.localStorage.getItem('cv_cache_v1:members:CA:sencanada:v1')).not.toBeNull();

  // The senator opens the senator profile.
  type(input, 'Charles');
  fireEvent.click(screen.getByText('Charles S. Adler').closest('button'));
  expect(await screen.findByText('← Back to Canadian Senate')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Charles S. Adler' })).toBeInTheDocument();
  expect(mockState.writes).toHaveLength(0);
}, 60000);

test('the MP result opens the MP profile', async () => {
  render(<App />);
  const input = await openSearch();
  type(input, 'Charles');
  fireEvent.click((await screen.findByText('Charles Sousa')).closest('button'));
  await waitFor(() => expect(document.title).toBe('Charles Sousa — MP | Civic Voice'));
  expect(screen.queryByLabelText('Search Civic Voice Canada')).toBeNull();
}, 60000);

test('a roster that cannot be read is reported as unavailable, the other stays searchable', async () => {
  mockState.failSenate = true;
  render(<App />);
  const input = await openSearch();
  type(input, 'Charles');
  expect(await screen.findByText('Charles Sousa')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByTestId('ca-search-missing')).toHaveTextContent('Senators (not available right now)'));
  expect(screen.queryByText('Charles S. Adler')).toBeNull();
  // A name only a senator has: no match, and the message says why.
  type(input, 'Anderson');
  expect(within(screen.getByTestId('ca-search-no-match')).getByText('No matching records for “Anderson”')).toBeInTheDocument();
  expect(rosterQueries().filter((q) => q === 'members:sencanada')).toHaveLength(1); // no retry per keystroke
}, 60000);
