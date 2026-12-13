/**
 * What's new (Canada): the bell lists the latest official LEGISinfo bill stages. No unread badge on the first visit; a
 * later stage is unread until opened; opening an item goes to the bill. No news_alerts read, no US items for Canadian
 * visitors, no notification permission prompts, no writes. Firestore is mocked (no network).
 */
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import App from './App';

const mockState = { bills: [], queries: [], writes: [] };
const bill = (n, title, stage, date, over = {}) => ({
  id: `legisinfo-45-1-${n.toLowerCase()}`,
  data: () => ({
    country: 'CA', jurisdiction: 'CA', officialSource: 'legisinfo', parliament: 45, session: 1, parliamentSession: '45-1',
    billNumber: n, title, shortTitle: title, status: stage, statusCategory: 'in_progress', billType: 'House Government Bill',
    originatingChamber: 'House of Commons', sponsor: { name: 'Dominic LeBlanc', constituency: 'Beauséjour' },
    introducedDate: '2025-06-06', latestStage: stage, latestStageDate: date, stages: [{ chamber: 'House of Commons', stage, state: 'Completed', date }],
    url: `https://www.parl.ca/legisinfo/en/bill/45-1/${n.toLowerCase()}`, sourceUrl: `https://www.parl.ca/legisinfo/en/bill/45-1/${n.toLowerCase()}`,
    data_source_retrieved_at: '2026-12-06T10:00:00.000Z', ...over,
  }),
});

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
    getDocs: async (q) => { mockState.queries.push(q.__col); return snap(q.__col === 'bills' ? mockState.bills : []); },
    getDoc: async () => ({ exists: () => false, data: () => undefined }),
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', `${ref.__col}/${ref.id}`, data]); },
    updateDoc: async (ref, data) => { mockState.writes.push(['update', `${ref.__col}/${ref.id}`, data]); },
    increment: (n) => ({ __inc: n }),
    serverTimestamp: () => 'ts',
  };
});

const requestPermission = jest.fn(async () => 'default');
beforeAll(() => { window.Notification = { permission: 'default', requestPermission }; });

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('cvLocationGrantedAt', String(Date.now()));
  window.localStorage.setItem('cv_onboarding_done', '1');
  mockState.queries = []; mockState.writes = [];
  mockState.bills = [
    bill('C-5', 'One Canadian Economy Act', 'Royal assent', '2025-06-26'),
    bill('C-39', 'Building Canada Strong Act', 'Second reading', '2026-12-02'),
  ];
  requestPermission.mockClear();
});

const bell = () => screen.findByRole('button', { name: 'Notifications' });

test('first visit: official bill stages, no unread badge, no US items, no news_alerts read', async () => {
  render(<App />);
  const b = await bell();
  await waitFor(() => expect(window.localStorage.getItem('cvCaWhatsNew')).not.toBeNull());
  expect(within(b).queryByText(/\d/)).toBeNull();
  fireEvent.click(b);
  const panel = within(await screen.findByTestId('ca-whats-new'));
  const items = panel.getAllByTestId('ca-whats-new-item');
  expect(items.map((i) => i.textContent)).toEqual([
    expect.stringContaining('C-39 · Building Canada Strong Act'),
    expect.stringContaining('C-5 · One Canadian Economy Act'),
  ]);
  expect(items[0]).toHaveTextContent('Second reading (House of Commons) · December 2, 2026');
  expect(within(items[0]).getByRole('link', { name: 'LEGISinfo ↗' })).toHaveAttribute('href', 'https://www.parl.ca/legisinfo/en/bill/45-1/c-39');
  expect(panel.queryByText('Mark all as read')).toBeNull();
  expect(panel.queryByText(/New:/)).toBeNull();
  expect(panel.getByText(/records retrieved December 6, 2026/)).toBeInTheDocument();
  expect(screen.queryByText(/USAID|Fiscal Responsibility Enhancement Act/)).toBeNull();
  expect(mockState.queries).not.toContain('news_alerts');
  expect(requestPermission).not.toHaveBeenCalled();
  expect(mockState.writes).toHaveLength(0);
}, 60000);

test('a later stage is unread until opened; opening it goes to the bill; a followed sponsor is labelled', async () => {
  const first = render(<App />);
  await waitFor(() => expect(window.localStorage.getItem('cvCaWhatsNew')).not.toBeNull());
  first.unmount();

  // New official data: C-39 moved to third reading after the last check. The cached bill list is dropped so it reloads.
  window.localStorage.removeItem('cv_ca_official_bills_v1');
  window.localStorage.setItem('cvCaMpFollows', JSON.stringify({ 'Dominic LeBlanc': true }));
  mockState.bills = [
    bill('C-5', 'One Canadian Economy Act', 'Royal assent', '2025-06-26'),
    bill('C-39', 'Building Canada Strong Act', 'Third reading', '2026-12-05', { data_source_retrieved_at: '2026-12-07T10:00:00.000Z' }),
  ];
  render(<App />);
  const b = await bell();
  await waitFor(() => expect(b).toHaveTextContent('1'));
  fireEvent.click(b);
  const panel = within(await screen.findByTestId('ca-whats-new'));
  expect(panel.getByText('1 new')).toBeInTheDocument();
  const [c39] = panel.getAllByTestId('ca-whats-new-item');
  expect(c39).toHaveTextContent('New: C-39 · Building Canada Strong Act');
  expect(c39).toHaveTextContent('Third reading (House of Commons) · December 5, 2026');
  expect(c39).toHaveTextContent('Sponsored by Dominic LeBlanc, an MP you follow');

  fireEvent.click(within(c39).getByRole('button', { name: 'Open bill →' }));
  expect(await screen.findByTestId('ca-bill-detail')).toBeInTheDocument();
  expect(JSON.parse(window.localStorage.getItem('cvCaWhatsNew')).seen).toContain('C-39|Third reading|2026-12-05');
  expect(mockState.writes).toHaveLength(0);
}, 60000);

test('the Canadian news page asks for no notification permission', async () => {
  render(<App />);
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  fireEvent.click((await screen.findAllByText('See Latest News'))[0]);
  await screen.findByText(/Latest Canada government announcements/);
  expect(screen.queryByText(/Get notified of major Canada government announcements/)).toBeNull();
  expect(screen.queryByTitle(/Enable notifications for Canada News/)).toBeNull();
  expect(requestPermission).not.toHaveBeenCalled();
}, 60000);
