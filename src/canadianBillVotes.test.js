/**
 * Canadian bill voting on the Legislative Hub: a first vote sends +1, a switch -1/+1, a retraction -1; the choice survives a
 * reload; a quick double click never sends two +1; vote ids stay `ca-bill:<id>`. Firestore is mocked (no network); the
 * mocked writes record what would be sent.
 */
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import App from './App';

const mockState = { writes: [] };
const mockBill = {
  id: 'legisinfo-45-1-c-22', data: () => ({
    country: 'CA', jurisdiction: 'CA', officialSource: 'legisinfo', billNumber: 'C-22', title: 'Lawful Access Act, 2026',
    status: 'At consideration in the House of Commons', introducedDate: '2026-03-12', sponsor: 'Gary Anandasangaree',
    sourceUrl: 'https://www.parl.ca/legisinfo/en/bill/45-1/c-22', parliament: 45, session: 1,
  }),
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
    getDoc: async () => ({ exists: () => false, data: () => undefined }),
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', `${ref.__col}/${ref.id}`, data]); },
    increment: (n) => ({ __inc: n }),
    serverTimestamp: () => 'ts',
  };
});

const VC = 'vote_counts/ca-bill:legisinfo451c22';
const counterWrites = () => mockState.writes.filter(([op, path]) => op === 'set' && path === VC).map(([, , d]) => d);
const voteRecords = () => mockState.writes.filter(([op, col]) => op === 'add' && col === 'citizen_votes').map(([, , d]) => d.voteType);

const openBills = async () => {
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  fireEvent.click((await screen.findAllByText('Explore Federal'))[0]);
  fireEvent.click((await screen.findAllByText('Legislative Hub'))[0]);
  fireEvent.click((await screen.findAllByText('🏛️ Ongoing Parliamentary and Signed Bills'))[0]);
  const title = await screen.findByText('Lawful Access Act, 2026');
  const card = title.closest('.rounded-lg.shadow-md');
  const btn = (label) => within(card).getAllByRole('button').find((b) => b.textContent.trim().startsWith(label));
  return { support: () => btn('Support'), concerned: () => btn('Concerned'), oppose: () => btn('Oppose') };
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('cvHomeRegion', 'Ontario');
  window.localStorage.setItem('cvLocationGrantedAt', String(Date.now()));
  mockState.writes = [];
});

test('vote, switch and retract send exactly one step each; the choice survives a reload', async () => {
  const view = render(<App />);
  let b = await openBills();

  fireEvent.click(b.support());
  fireEvent.click(b.oppose());
  await waitFor(() => expect(counterWrites()).toHaveLength(2));
  expect(counterWrites()).toEqual([{ support: { __inc: 1 } }, { support: { __inc: -1 }, oppose: { __inc: 1 } }]);
  expect(JSON.parse(window.localStorage.getItem('cvCaBillVotes'))).toEqual({ 'legisinfo-45-1-c-22': 'oppose' });

  // Reload: the stored choice is shown, and clicking it again retracts it (-1), never a new +1.
  view.unmount();
  render(<App />);
  b = await openBills();
  expect(b.oppose().className).toMatch(/bg-red-600/);
  fireEvent.click(b.oppose());
  await waitFor(() => expect(counterWrites()).toHaveLength(3));
  expect(counterWrites()[2]).toEqual({ oppose: { __inc: -1 } });
  expect(JSON.parse(window.localStorage.getItem('cvCaBillVotes'))).toEqual({});
  expect(voteRecords()).toEqual(['support', 'oppose']); // one record per new vote; none for a retraction
  expect(mockState.writes.some(([, , d]) => d && ('remove' in d || d.voteType === 'remove'))).toBe(false);
}, 60000);

test('a quick double click on the same choice never adds a second +1', async () => {
  render(<App />);
  const b = await openBills();
  act(() => { b.concerned().click(); b.concerned().click(); });
  await waitFor(() => expect(counterWrites()).toHaveLength(2));
  expect(counterWrites()).toEqual([{ concerned: { __inc: 1 } }, { concerned: { __inc: -1 } }]); // vote, then retract
}, 60000);
