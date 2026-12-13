/**
 * Canadian News & Announcements in the app: opening the page reads ONE document (news_alerts/ca-official-news) through
 * a 30-minute browser cache, never the legacy news_alerts records or vote counts, and never polls. Without an approved
 * document the page shows a truthful empty state. Firestore is mocked (no network).
 */
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import App from './App';
import { CA_NEWS_MANAGED_BY } from './utils/caOfficialNews';

const mockState = { bills: [], queries: [], docReads: [], writes: [], newsDoc: null };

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
    getDoc: async (ref) => {
      mockState.docReads.push(`${ref.__col}/${ref.id}`);
      const d = ref.__col === 'news_alerts' && ref.id === 'ca-official-news' ? mockState.newsDoc : null;
      return { id: ref.id, exists: () => !!d, data: () => d };
    },
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', `${ref.__col}/${ref.id}`, data]); },
    updateDoc: async (ref, data) => { mockState.writes.push(['update', `${ref.__col}/${ref.id}`, data]); },
    increment: (n) => ({ __inc: n }),
    serverTimestamp: () => 'ts',
  };
});

const NEWS_DOC = {
  kind: 'ca_official_news', jurisdiction: 'CA', officialSource: 'gc-official-news', window_days: { news: 30, gazette: 90 },
  data_source_retrieved_at: new Date().toISOString(), data_refresh: { managed_by: CA_NEWS_MANAGED_BY },
  items: [{
    id: 'canada_ca-1', kind: 'news_release', source: 'canada_ca', publisher: 'Canadian Heritage', title: 'Building Canada Strong through sport',
    excerpt: 'More than $69 million will help 23 national multisport service organizations.', published_at: '2026-12-12T13:00:00-05:00', published_date: '2026-12-12',
    url: 'https://www.canada.ca/en/canadian-heritage/news/2026/12/building-canada-strong-through-sport.html', url_fr: null,
  }],
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('cvLocationGrantedAt', String(Date.now()));
  window.localStorage.setItem('cv_onboarding_done', '1');
  Object.assign(mockState, { bills: [], queries: [], docReads: [], writes: [], newsDoc: null });
});

async function openNews() {
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  const heading = (await screen.findAllByText('News & Announcements')).find((el) => el.tagName === 'H2');
  const card = heading.closest('div');
  expect(card).toHaveTextContent('Official news releases, statements, Canada Gazette issues and Royal Assent');
  expect(card).not.toHaveTextContent(/cost|impact|your vote/i);
  fireEvent.click(card);
  return screen.findByTestId('ca-news');
}

const newsReads = () => mockState.docReads.filter((r) => r.startsWith('news_alerts/'));

test('no approved document: one read, truthful empty state, no legacy query, no votes, no writes', async () => {
  render(<App />);
  const page = await openNews();
  expect(await within(page).findByTestId('ca-news-empty')).toHaveTextContent('Official news is not available in Civic Voice yet.');
  expect(newsReads()).toEqual(['news_alerts/ca-official-news']);
  expect(mockState.queries).not.toContain('news_alerts');
  expect(mockState.queries).not.toContain('news_vote_counts');
  expect(within(page).queryByText(/LIVE|Impact Score|Support|Oppose/)).toBeNull();
  expect(mockState.writes).toHaveLength(0);
}, 60000);

test('approved document: official items shown; reopening within 30 minutes uses the browser cache', async () => {
  mockState.newsDoc = NEWS_DOC;
  const first = render(<App />);
  let page = await openNews();
  const card = await within(page).findByTestId('ca-news-card');
  expect(card).toHaveTextContent('Building Canada Strong through sport');
  expect(within(card).getByTestId('ca-news-source')).toHaveAttribute('href', NEWS_DOC.items[0].url);
  first.unmount();

  render(<App />);
  page = await openNews();
  await within(page).findByTestId('ca-news-card');
  await waitFor(() => expect(newsReads()).toEqual(['news_alerts/ca-official-news']));
  expect(mockState.queries).not.toContain('news_alerts');
  expect(mockState.writes).toHaveLength(0);
}, 60000);
