/**
 * Rollback state (CA_SENATE_ACTIVATION = 'pending', simulated here; see docs/senate-roster-activation.md, step 8): the Senate
 * screen shows a "pending official data" notice with a link to sencanada.ca, lists no senator (the former hard-coded roster
 * is gone), shows no invented count and makes no Firestore read for the Senate roster. Firestore is mocked (no network);
 * every query is recorded.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from './App';

jest.mock('./utils/canadianSenators', () => ({ ...jest.requireActual('./utils/canadianSenators'), CA_SENATE_ACTIVATION: 'pending' }));

const mockQueries = [];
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
    getDocs: async (q) => { mockQueries.push(q); return snap([]); },
    getDoc: async (ref) => { mockQueries.push(ref); return { exists: () => false, data: () => undefined }; },
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async () => ({ id: 'x' }),
    setDoc: async () => undefined,
  };
});

const clickText = async (text) => fireEvent.click((await screen.findAllByText(text))[0]);

test('Federal Parliament > Senate: pending notice, official link, no hard-coded senators, no Senate roster read', async () => {
  window.localStorage.clear();
  render(<App />);
  await clickText('Explore Government');
  await clickText('Explore Federal');
  expect(screen.queryByText(/105 Senators/)).toBeNull();
  await clickText('Federal Parliament');
  // The screen opens on the Senate tab.
  await waitFor(() => expect(screen.getByTestId('ca-senate-roster-pending')).toBeInTheDocument());
  expect(screen.getByText('Senate roster pending official data')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View current senators on sencanada.ca' })).toHaveAttribute('href', 'https://sencanada.ca/en/senators/');
  expect(screen.getAllByText(/105 seats/).length).toBeGreaterThan(0);
  for (const name of ['Frances Lankin', 'Rose Tatty', 'Margaret Nakano', 'Kim Pate', 'Pierre-Luc Moreau']) expect(screen.queryByText(name)).toBeNull();
  expect(screen.queryByText(/Showing \d+ of \d+ senators/)).toBeNull();
  const senateReads = mockQueries.filter((q) => (q.constraints || []).some((c) => c && c.value === 'sencanada'));
  expect(senateReads).toHaveLength(0);
  expect(mockQueries.some((q) => ['member_votes', 'member_attendance'].includes(q.__col))).toBe(false);
  // The House of Commons tab is unaffected.
  fireEvent.click((await screen.findAllByRole('button', { name: /House of Commons/ }))[0]);
  await waitFor(() => expect(screen.getByTestId('ca-mp-roster-unavailable')).toBeInTheDocument());
  expect(screen.queryByTestId('ca-senate-roster-pending')).toBeNull();
}, 60000); // full app render
