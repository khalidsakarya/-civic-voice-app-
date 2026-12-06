/**
 * Rollback state (CA_CABINET_ACTIVATION = 'pending', simulated here; the shipped value is 'official'): the Prime Minister screen shows a "pending official data" cabinet notice
 * with pm.gc.ca links, makes no read of `ministers` and no Canadian read of the obsolete `department_heads`, shows no "Live"
 * badge for the cabinet, uses the verified name and riding in the header, and shows no senior-advisor list without the GEDS
 * directory source. Firestore is mocked (no network); every query and write is recorded.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from './App';

jest.mock('./utils/canadianCabinet', () => ({ ...jest.requireActual('./utils/canadianCabinet'), CA_CABINET_ACTIVATION: 'pending' }));

const mockState = { queries: [], writes: [] };
jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  const snap = (docs) => ({ docs, empty: !docs.length, size: docs.length, forEach: (fn) => docs.forEach(fn) });
  const d = (id, data) => ({ id, data: () => data });
  return {
    ...actual,
    collection: (_db, name) => ({ __col: name }),
    query: (base, ...constraints) => ({ __col: base.__col, constraints }),
    where: (field, op, value) => ({ field, op, value }),
    limit: () => ({}),
    orderBy: () => ({}),
    doc: (_db, col, id) => ({ __col: col, id }),
    getDocs: async (q) => {
      mockState.queries.push(q);
      if (q.__col === 'leader_profile_data') {
        return snap([
          d('ca-carney-term-information', { section: 'term_information', member_name: 'Mark Carney', riding: 'Nepean', province: 'Ontario', political_party: 'Liberal Party of Canada', term_start: '2025-03-14' }),
          d('ca-carney-senior-advisors', { section: 'senior_advisors', member_name: 'Mark Carney', data_status: 'ok', advisors: [{ name: 'Advisor One', title: 'Chief of Staff', bio: 'Generated biography text.' }] }),
        ]);
      }
      if (q.__col === 'department_heads') return snap([d('ca-chrystia-freeland', { jurisdiction: 'CA', name: 'The Honourable Chrystia Freeland', title: 'Minister of Transport and Internal Trade' })]);
      return snap([]);
    },
    getDoc: async (ref) => { mockState.queries.push(ref); return { exists: () => false, data: () => undefined }; },
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', ref.__col, data]); },
  };
});

const clickText = async (text) => fireEvent.click((await screen.findAllByText(text))[0]);

test('PM screen: pending cabinet notice, no ministers or Canadian department_heads read, verified header, no advisor bios', async () => {
  window.localStorage.clear();
  render(<App />);
  await clickText('Explore Government');
  await clickText('Explore Federal');
  await clickText('Prime Minister & Executive');

  const pending = await screen.findByTestId('ca-cabinet-pending');
  expect(within(pending).getByText('Cabinet roster pending official data')).toBeInTheDocument();
  expect(within(pending).getByRole('link', { name: 'View the Cabinet on pm.gc.ca ↗' })).toHaveAttribute('href', 'https://www.pm.gc.ca/en/cabinet');
  expect(within(pending).getByRole('link', { name: 'Secretaries of State on pm.gc.ca ↗' })).toHaveAttribute('href', 'https://www.pm.gc.ca/en/secretaries-state');
  const section = screen.getByText('🏛️ Cabinet Members').closest('.rounded-lg');
  expect(within(section).queryByText(/Live/)).toBeNull();
  expect(screen.queryByText('The Honourable Chrystia Freeland')).toBeNull();

  // Header: verified name and riding; no invented default location and no biography line.
  await waitFor(() => expect(screen.getByTestId('ca-pm-riding')).toHaveTextContent('Nepean, Ontario'));
  expect(screen.getByRole('heading', { level: 1, name: 'Mark Carney' })).toBeInTheDocument();
  for (const t of [/Mark J\. Carney/, /Bank of England/, /Ottawa, ON/]) expect(screen.queryByText(t)).toBeNull();

  // Senior advisors: a list without the GEDS directory source is not shown (names, titles or biographies); the
  // section points to the official directory instead.
  expect(screen.queryByText('Advisor One')).toBeNull();
  expect(screen.queryByText('Generated biography text.')).toBeNull();
  expect(within(screen.getByTestId('ca-pm-advisors')).getByRole('link', { name: 'GEDS open data ↗' })).toBeInTheDocument();

  await new Promise((r) => setTimeout(r, 50));
  expect(mockState.queries.some((q) => q.__col === 'ministers')).toBe(false);
  expect(mockState.queries.some((q) => q.__col === 'department_heads' && (q.constraints || []).some((c) => c && c.value === 'CA'))).toBe(false);
  expect(mockState.writes.filter(([, col]) => col !== 'user_events')).toEqual([]); // no vote or data writes (page-view analytics only)
}, 60000); // full app render
