/**
 * Canadian News & Announcements (official sources only): the managed document is validated item by item, Royal Assent
 * comes from the official bills, and the page shows official titles, publishers, dates, links and source excerpts only
 * (no LIVE badge, costs, impact scores, generated summaries or votes). Without an approved document the page says so.
 */
import { render, screen, fireEvent, within } from '@testing-library/react';
import CaOfficialNews from './components/CaOfficialNews';
import {
  isManagedCaNewsDoc, isValidNewsItem, officialNewsItems, royalAssentItems, formatDay, CA_NEWS_MANAGED_BY,
} from './utils/caOfficialNews';

const item = (over = {}) => ({
  id: 'canada_ca-0000000000000001', kind: 'news_release', source: 'canada_ca', publisher: 'Canadian Heritage',
  title: 'Building Canada Strong through sport', excerpt: 'More than $69 million will help 23 national multisport service organizations.',
  published_at: '2026-12-12T13:00:00-05:00', published_date: '2026-12-12',
  url: 'https://www.canada.ca/en/canadian-heritage/news/2026/12/building-canada-strong-through-sport.html', url_fr: null, ...over,
});
const ITEMS = [
  item(),
  item({ id: 'pmo-1', kind: 'statement', source: 'pmo', publisher: 'Office of the Prime Minister', title: 'Statement by Prime Minister Carney', excerpt: null, published_at: '2026-12-12T22:00:00-05:00', url: 'https://www.pm.gc.ca/en/news/statements/2026/12/12/statement-prime-minister-carney', url_fr: 'https://www.pm.gc.ca/fr/nouvelles/declarations/2026/12/12/declaration-du-premier-ministre-carney' }),
  item({ id: 'canada_gazette-1', kind: 'gazette_part1', source: 'canada_gazette', publisher: 'Canada Gazette', title: 'Canada Gazette - Part I, December 12, 2026, volume 160, number 50', excerpt: null, published_at: '2026-12-12T14:00:00-05:00', url: 'https://gazette.gc.ca/rp-pr/p1/2026/2026-12-12/html/index-eng.html', url_fr: 'https://gazette.gc.ca/rp-pr/p1/2026/2026-12-12/html/index-fra.html' }),
  item({ id: 'canada_gazette-2', kind: 'gazette_part2', source: 'canada_gazette', publisher: 'Canada Gazette', title: 'Canada Gazette - Part II, December 2, 2026, volume 160, number 24', excerpt: null, published_at: '2026-12-02T09:00:00-05:00', published_date: '2026-12-02', url: 'https://gazette.gc.ca/rp-pr/p2/2026/2026-12-02/html/index-eng.html' }),
  // Must never be shown: link off the official site, and a legacy-style generated field.
  item({ id: 'bad-1', title: 'Off-site item', url: 'https://example.com/news.html' }),
  { ...item({ id: 'bad-2', title: 'Scored item' }), impact_score: 8 },
];
const managedDoc = (over = {}) => ({
  id: 'ca-official-news', kind: 'ca_official_news', jurisdiction: 'CA', officialSource: 'gc-official-news',
  window_days: { news: 30, gazette: 90 }, items: ITEMS, data_source_retrieved_at: '2026-12-13T19:36:57.728Z',
  data_refresh: { managed_by: CA_NEWS_MANAGED_BY }, ...over,
});
const BILLS = [
  { id: 'legisinfo-45-1-c-5', billNumber: 'C-5', title: 'One Canadian Economy Act', royalAssentDate: '2025-06-26', url: 'https://www.parl.ca/legisinfo/en/bill/45-1/c-5', publications: [{ type: 'Royal assent', url: 'https://www.parl.ca/DocumentViewer/en/45-1/bill/C-5/royal-assent' }] },
  { id: 'legisinfo-45-1-c-39', billNumber: 'C-39', title: 'Building Canada Strong Act', royalAssentDate: null, url: 'https://www.parl.ca/legisinfo/en/bill/45-1/c-39' },
];
const NOW = Date.parse('2026-12-13T20:00:00Z');

describe('managed document and items', () => {
  test('only the managed document is accepted; legacy news_alerts records never are', () => {
    expect(isManagedCaNewsDoc(managedDoc())).toBe(true);
    expect(isManagedCaNewsDoc(managedDoc({ data_refresh: { managed_by: 'someone else' } }))).toBe(false);
    expect(isManagedCaNewsDoc({ id: 'news-alert-ca-123', country: 'CA', title: 'x', impact_score: 7, cost_local: 1e9, summary: 'AI text', date: '2026-05-22' })).toBe(false);
  });

  test('items with off-site links, extra fields, markup or mismatched dates are dropped', () => {
    expect(officialNewsItems(managedDoc()).map((i) => i.id)).toEqual(['pmo-1', 'canada_gazette-1', 'canada_ca-0000000000000001', 'canada_gazette-2']);
    expect(isValidNewsItem(item({ title: '<b>x</b>' }))).toBe(false);
    expect(isValidNewsItem(item({ published_date: '2026-12-11' }))).toBe(false);
    expect(isValidNewsItem(item({ kind: 'gazette_part2', source: 'canada_gazette', url: 'https://gazette.gc.ca/rp-pr/p1/2026/2026-12-12/html/index-eng.html' }))).toBe(false);
    expect(isValidNewsItem(item({ url_fr: 'https://www.canada.ca/fr/x.html' }))).toBe(false);
    const gz = (url) => isValidNewsItem(item({ kind: 'gazette_part2', source: 'canada_gazette', url }));
    expect(gz('https://gazette.gc.ca/rp-pr/p2/2026/2026-12-07-x2/html/sor-dors242-eng.html')).toBe(true);
    expect(gz('https://gazette.gc.ca/rp-pr/p2/2026/2026-12-07-x2/pdf/g2-160x2.pdf')).toBe(true);
    expect(gz('https://gazette.gc.ca/rp-pr/p2/2026/index-eng.html')).toBe(true);
    expect(gz('https://gazette.gc.ca/rp-pr/p2/2026/2026-12-07-x2/other/page.html')).toBe(false);
  });

  test('Royal Assent comes from official bills only, newest first, with LEGISinfo links', () => {
    const ra = royalAssentItems(BILLS);
    expect(ra).toHaveLength(1);
    expect(ra[0]).toMatchObject({ billNumber: 'C-5', date: '2025-06-26', url: 'https://www.parl.ca/legisinfo/en/bill/45-1/c-5', actUrl: 'https://www.parl.ca/DocumentViewer/en/45-1/bill/C-5/royal-assent' });
    expect(royalAssentItems([{ ...BILLS[0], url: 'https://example.com/c-5' }])[0].url).toBeNull();
  });

  test('publication dates are the publisher\'s calendar date, not shifted by the reader\'s time zone', () => {
    expect(formatDay('2026-12-12')).toBe('December 12, 2026');
  });
});

describe('page', () => {
  test('official items: type, publisher, date, title link, source excerpt and French link; nothing generated', () => {
    render(<CaOfficialNews status="ready" doc={managedDoc()} bills={BILLS} now={NOW} />);
    const cards = screen.getAllByTestId('ca-news-card');
    expect(cards).toHaveLength(5); // 4 valid items + 1 Royal Assent
    const first = within(cards[0]);
    expect(first.getByTestId('ca-news-kind')).toHaveTextContent('Statement');
    expect(first.getByTestId('ca-news-publisher')).toHaveTextContent('Office of the Prime Minister');
    expect(first.getByTestId('ca-news-date')).toHaveTextContent('December 12, 2026');
    expect(first.getByTestId('ca-news-title')).toHaveAttribute('href', 'https://www.pm.gc.ca/en/news/statements/2026/12/12/statement-prime-minister-carney');
    expect(first.getByTestId('ca-news-source')).toHaveTextContent('Read on pm.gc.ca');
    expect(first.getByTestId('ca-news-fr')).toHaveAttribute('href', 'https://www.pm.gc.ca/fr/nouvelles/declarations/2026/12/12/declaration-du-premier-ministre-carney');
    expect(screen.getByText('More than $69 million will help 23 national multisport service organizations.')).toBeInTheDocument();
    expect(screen.queryByText('Off-site item')).toBeNull();
    expect(screen.queryByText('Scored item')).toBeNull();
    const text = `${screen.getByRole('heading', { level: 1 }).parentElement.textContent} ${cards.map((c) => c.textContent).join(' ')}`;
    for (const banned of [/\bLIVE\b/, /Impact/i, /Affected/i, /Timeline/i, /Support/, /Oppose/, /Concerned/, /\bCost\b/i]) expect(text).not.toMatch(banned);
    expect(screen.getByTestId('ca-news-checked')).toHaveTextContent('Official sources last checked December 13, 2026');
    expect(screen.getByTestId('ca-news-attribution')).toHaveTextContent('not an official version');
    expect(screen.getByTestId('ca-news-non-affiliation')).toHaveTextContent('Civic Voice Canada is an independent platform and is not affiliated with or endorsed by the Government of Canada or the Office of the Prime Minister.');
  });

  test('filters separate news releases, statements, Gazette (proposed vs official regulations) and Royal Assent', () => {
    const onOpenBill = jest.fn();
    render(<CaOfficialNews status="ready" doc={managedDoc()} bills={BILLS} now={NOW} onOpenBill={onOpenBill} />);
    expect(screen.getByTestId('ca-news-filter-news_release')).toHaveTextContent('News releases (1)');
    fireEvent.click(screen.getByTestId('ca-news-filter-gazette'));
    const gz = screen.getAllByTestId('ca-news-card');
    expect(gz.map((c) => c.getAttribute('data-kind'))).toEqual(['gazette_part1', 'gazette_part2']);
    expect(gz[0]).toHaveTextContent('A proposed regulation is not yet law');
    expect(gz[1]).toHaveTextContent('Each regulation states when it comes into force');
    fireEvent.click(screen.getByTestId('ca-news-filter-royal_assent'));
    const [ra] = screen.getAllByTestId('ca-news-card');
    expect(ra).toHaveTextContent('Bill C-5: One Canadian Economy Act');
    expect(ra).toHaveTextContent('June 26, 2025');
    expect(ra).toHaveTextContent('may come into force later');
    expect(ra).toHaveTextContent('Civic Voice does not track coming into force yet');
    expect(ra).not.toHaveTextContent(/in force since|now in force/i);
    fireEvent.click(within(ra).getByTestId('ca-news-bill'));
    expect(onOpenBill).toHaveBeenCalledWith(BILLS[0]);
  });

  test('an old check is flagged as possibly behind the source', () => {
    render(<CaOfficialNews status="ready" doc={managedDoc()} bills={[]} now={Date.parse('2026-12-20T12:00:00Z')} />);
    expect(screen.getByTestId('ca-news-checked')).toHaveTextContent('Newer announcements may be available at the source');
  });

  test('no approved document: truthful empty state with official links; Royal Assent still available', () => {
    render(<CaOfficialNews status="unavailable" doc={null} bills={BILLS} now={NOW} />);
    const empty = screen.getByTestId('ca-news-empty');
    expect(empty).toHaveTextContent('Official news is not available in Civic Voice yet.');
    expect(within(empty).getByRole('link', { name: 'Canada.ca News Centre ↗' })).toHaveAttribute('href', 'https://www.canada.ca/en/news.html');
    expect(within(empty).getByRole('link', { name: 'Prime Minister of Canada — News ↗' })).toHaveAttribute('href', 'https://www.pm.gc.ca/en/news');
    expect(screen.queryByTestId('ca-news-checked')).toBeNull();
    expect(screen.getAllByTestId('ca-news-card').map((c) => c.getAttribute('data-kind'))).toEqual(['royal_assent']);
    expect(document.body.textContent).not.toMatch(/automatically|\bLIVE\b/);
  });
});
