/**
 * Runtime check: before the official roster is imported, Firestore returns no official MP records. The app must not
 * crash, must not show legacy records or a made-up count, and must explain the state with a link to ourcommons.ca.
 * Firestore is mocked to return empty results for every query (no network).
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from './App';

jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  const emptySnap = { docs: [], empty: true, size: 0, forEach: () => {} };
  return {
    ...actual,
    // plain functions: CRA resets jest.fn implementations before each test
    getDocs: async () => emptySnap,
    getDoc: async () => ({ exists: () => false, data: () => undefined }),
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async () => ({ id: 'x' }),
    setDoc: async () => undefined,
  };
});

const clickText = async (text) => {
  const el = await screen.findAllByText(text);
  fireEvent.click(el[0]);
};

test('with an empty official collection the House of Commons screen shows the unavailable state and no invented count', async () => {
  window.localStorage.clear();
  render(<App />);
  // Home card: no "338" and no legacy-derived count before the roster exists.
  expect(screen.queryByText(/338 elected members|50 elected members/)).toBeNull();
  await clickText('Explore Government');
  await clickText('Explore Federal');
  await clickText('Federal Parliament');
  // The screen opens on the Senate; switch to the House of Commons.
  fireEvent.click((await screen.findAllByRole('button', { name: /House of Commons/ }))[0]);
  await waitFor(() => expect(screen.getByTestId('ca-mp-roster-unavailable')).toBeInTheDocument());
  expect(screen.getByText('House of Commons roster temporarily unavailable')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View current MPs on ourcommons.ca' })).toHaveAttribute('href', 'https://www.ourcommons.ca/members/en');
  expect(screen.getAllByText(/343 seats/).length).toBeGreaterThan(0);
  expect(screen.queryByText(/338/)).toBeNull();
  // nothing was cached for an empty roster
  expect(window.localStorage.getItem('cv_cache_v1:members:CA:ourcommons')).toBeNull();
}, 60000); // full app render
