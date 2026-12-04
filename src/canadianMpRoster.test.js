/**
 * Runtime check with a populated official roster: the House of Commons screen lists the official MPs (from Firestore and
 * then from the browser cache), with official links and seat counts. Firestore is mocked (no network).
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from './App';

const mockMp = (pid, name, riding, province, party) => ({
  id: `ca-mp-${pid}`, data: () => ({
    jurisdiction: 'CA', officialSource: 'ourcommons', chamber: 'House of Commons', personId: pid, name,
    firstName: name.split(' ')[0], lastName: name.split(' ').slice(-1)[0], riding, province, party, startDate: '2025-04-28',
    status: 'sitting', voteId: `ca-mp:${name.toLowerCase().replace(/\s+/g, '_')}`, sourceUrl: `https://www.ourcommons.ca/members/en/${pid}`,
  }),
});
const mockDocs = [mockMp(89156, 'Ziad Aboultaif', 'Edmonton Manning', 'Alberta', 'Conservative'), mockMp(123092, 'Sima Acan', 'Oakville West', 'Ontario', 'Liberal'), mockMp(123033, 'Fares Al Soud', 'Mississauga Centre', 'Ontario', 'Liberal')];

jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  return {
    ...actual,
    // plain functions: CRA resets jest.fn implementations before each test
    getDocs: async () => ({ docs: mockDocs, empty: false, size: mockDocs.length, forEach: (fn) => mockDocs.forEach(fn) }),
    getDoc: async () => ({ exists: () => false, data: () => undefined }),
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async () => ({ id: 'x' }),
    setDoc: async () => undefined,
  };
});

const openHouseOfCommons = async () => {
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  fireEvent.click((await screen.findAllByText('Explore Federal'))[0]);
  fireEvent.click((await screen.findAllByText('Federal Parliament'))[0]);
  fireEvent.click((await screen.findAllByRole('button', { name: /House of Commons/ }))[0]);
};

test('the official roster is listed with official links and seat counts, and survives the browser cache', async () => {
  window.localStorage.clear();
  window.localStorage.setItem('cv_cache_v1:members:CA:ourcommons', JSON.stringify({ t: Date.now(), v: [{ id: 'ca-mp-1', name: 'Stale Entry' }] }));
  const { unmount } = render(<App />);
  await openHouseOfCommons();
  await waitFor(() => expect(screen.getByText('Ziad Aboultaif')).toBeInTheDocument());
  expect(screen.getByText('Sima Acan')).toBeInTheDocument();
  expect(screen.queryByText('Stale Entry')).toBeNull(); // the old cache key is ignored
  expect(screen.queryByTestId('ca-mp-roster-unavailable')).toBeNull();
  expect(screen.getAllByText(/3 sitting MPs, 340 vacant seats/).length).toBeGreaterThan(0);
  const links = screen.getAllByRole('link', { name: /Official House of Commons page/ });
  expect(links.map((a) => a.getAttribute('href'))).toEqual(expect.arrayContaining(['https://www.ourcommons.ca/members/en/89156']));
  expect(window.localStorage.getItem('cv_cache_v1:members:CA:ourcommons:v2')).toContain('ca-mp-89156');
  unmount();

  // Second visit: served from the cache (prepared again on load) and still listed.
  render(<App />);
  await openHouseOfCommons();
  await waitFor(() => expect(screen.getByText('Ziad Aboultaif')).toBeInTheDocument());
  expect(screen.queryByTestId('ca-mp-roster-unavailable')).toBeNull();
}, 60000); // two full renders of the app
