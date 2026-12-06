/**
 * Activated display (CA_CABINET_ACTIVATION = 'official', the shipped value; also mocked so the test is explicit): the Prime
 * Minister screen lists only official current ministry records, Cabinet and Secretaries of State apart and in order of
 * precedence, with the official titles, House of Commons profile links and the source line; no departments, no "Live"
 * badge, no voting on ministers, and no Canadian read of `department_heads`. Firestore is mocked (no network).
 */
import { render, screen, fireEvent, within } from '@testing-library/react';
import App from './App';

jest.mock('./utils/canadianCabinet', () => ({ ...jest.requireActual('./utils/canadianCabinet'), CA_CABINET_ACTIVATION: 'official' }));

const mockState = { queries: [], writes: [] };
const mockRec = (personId, name, role, precedence, title, extra = {}) => ({
  id: `ca-min-${personId}`, data: () => ({
    jurisdiction: 'CA', officialSource: 'ourcommons-ministry', personId, name, honorific: role === 'prime_minister' ? 'Right Hon.' : 'Hon.',
    role, inCabinet: role !== 'secretary_of_state', title, province: 'Ontario', precedence, status: 'current',
    sourceUrl: `https://www.ourcommons.ca/members/en/${personId}`, data_source_retrieved_at: '2026-12-05T12:00:00.000Z', ...extra,
  }),
});
const mockMinistry = [
  mockRec(1813, 'Dominic LeBlanc', 'minister', 2, 'President of the King’s Privy Council for Canada'),
  mockRec(28286, 'Mark Carney', 'prime_minister', 1, 'Prime Minister of Canada'),
  mockRec(110538, 'Rechie Valdez', 'minister', 3, 'Minister of Women and Gender Equality and Secretary of State (Small Business and Tourism)'),
  mockRec(88698, 'Ruby Sahota', 'secretary_of_state', 1, 'Secretary of State (Combatting Crime)'),
  mockRec(1, 'Former Minister', 'minister', 4, 'Minister of Something', { status: 'former' }),
  { id: 'stray', data: () => ({ jurisdiction: 'CA', name: 'Not Official', title: 'Minister of Nothing' }) },
];

jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  const snap = (docs) => ({ docs, empty: !docs.length, size: docs.length, forEach: (fn) => docs.forEach(fn) });
  return {
    ...actual,
    collection: (_db, name) => ({ __col: name }),
    query: (base, ...constraints) => ({ __col: base.__col, constraints }),
    where: (field, op, value) => ({ field, op, value }),
    limit: (n) => ({ limit: n }),
    orderBy: () => ({}),
    doc: (_db, col, id) => ({ __col: col, id }),
    getDocs: async (q) => { mockState.queries.push(q); return snap(q.__col === 'ministers' ? mockMinistry : []); },
    getDoc: async (ref) => { mockState.queries.push(ref); return { exists: () => false, data: () => undefined }; },
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', ref.__col, data]); },
  };
});

const clickText = async (text) => fireEvent.click((await screen.findAllByText(text))[0]);

test('official ministry: grouped, ordered, linked, sourced; no departments, Live badge, votes or Canadian department_heads read', async () => {
  window.localStorage.clear();
  render(<App />);
  await clickText('Explore Government');
  await clickText('Explore Federal');
  await clickText('Prime Minister & Executive');

  const list = await screen.findByTestId('ca-cabinet-official');
  expect(within(list).getByText('Cabinet (3)')).toBeInTheDocument();
  expect(within(list).getByText('Secretaries of State (1)')).toBeInTheDocument();
  const names = within(list).getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
  expect(names).toEqual(['Cabinet (3)', 'Right Hon. Mark Carney', 'Hon. Dominic LeBlanc', 'Hon. Rechie Valdez', 'Secretaries of State (1)', 'Hon. Ruby Sahota']);
  expect(within(list).queryByText(/Former Minister|Not Official/)).toBeNull();
  expect(within(list).getByText('Minister of Women and Gender Equality and Secretary of State (Small Business and Tourism)')).toBeInTheDocument();
  const profiles = within(list).getAllByRole('link', { name: 'House of Commons profile ↗' }).map((a) => a.getAttribute('href'));
  expect(profiles).toEqual(['https://www.ourcommons.ca/members/en/28286', 'https://www.ourcommons.ca/members/en/1813', 'https://www.ourcommons.ca/members/en/110538', 'https://www.ourcommons.ca/members/en/88698']);
  expect(within(list).getByText(/retrieved 2026-12-05\. Not an official version\./)).toBeInTheDocument();

  const section = screen.getByText('🏛️ Cabinet Members').closest('.rounded-lg');
  expect(within(section).queryByText(/Live/)).toBeNull();
  expect(within(section).queryAllByRole('button').filter((b) => /Support|Oppose|Concerned/.test(b.textContent))).toEqual([]);

  const ministryQueries = mockState.queries.filter((q) => q.__col === 'ministers');
  expect(ministryQueries).toHaveLength(1);
  expect(ministryQueries[0].constraints.filter((c) => c && c.field)).toEqual([
    { field: 'jurisdiction', op: '==', value: 'CA' },
    { field: 'officialSource', op: '==', value: 'ourcommons-ministry' },
  ]);
  expect(mockState.queries.some((q) => q.__col === 'department_heads' && (q.constraints || []).some((c) => c && c.value === 'CA'))).toBe(false);
  expect(mockState.writes.filter(([, col]) => col !== 'user_events')).toEqual([]); // no vote or data writes (page-view analytics only)
}, 60000); // full app render
