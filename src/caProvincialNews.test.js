/**
 * Provincial News tab: mapping of the managed news documents (news_alerts/ca-provincial-news-{on,sk}) and their display.
 * Items mirror the imported Production records of 2026-12-15.
 */
import { render, screen, within, fireEvent } from '@testing-library/react';
import CaProvinceLegislativePanel from './components/CaProvinceLegislativePanel';
import { provincialNewsDocId, provincialNewsItems, provincialNewsSource, isValidProvincialNewsItem } from './utils/caProvincialNews';

const NOW = new Date('2026-12-16T12:00:00Z');
const refresh = (at = '2026-12-15T23:49:54.328Z') => ({ managed_by: 'civic-voice-app engine/ca-provincial-news-update.cjs', mode: 'manual', refreshed_at: at, checked_at: at, content_sha256: 'x' });

const ON_ITEMS = [
  {
    id: 'ca-on-4692fe774cf93f2c', type: 'news_release', title: 'Province Welcomes Tourism Industry Association of Ontario to Ontario Corps',
    excerpt: 'Ontario building network of partners and volunteers to help protect communities during emergencies and disasters',
    publisher: 'Government of Ontario', department: 'Ministry of Emergency Preparedness and Response',
    published_at: '2026-12-15T13:00:00-05:00', published_date: '2026-12-15',
    url: 'https://news.ontario.ca/en/release/1008411/province-welcomes-tourism-industry-association-of-ontario-to-ontario-corps',
    url_fr: 'https://news.ontario.ca/fr/release/1008411/la-province-accueille-lassociation-de-lindustrie-touristique-de-lontario-au-sein-du-corps-de-lontario',
  },
  {
    id: 'ca-on-8f0833d3771feb2d', type: 'news_release', title: 'Ontario Welcomes Sonele’s Nearly $97 Million Manufacturing Investment in Markham',
    excerpt: 'Sonele’s expansion will create 95 new, good-paying jobs and reinforce the province’s leadership in medical technology innovation',
    publisher: 'Government of Ontario', department: 'Ministry of Economic Development, Job Creation and Trade',
    published_at: '2026-12-15T14:15:00-05:00', published_date: '2026-12-15',
    url: 'https://news.ontario.ca/en/release/1008414/ontario-welcomes-soneles-nearly-97-million-manufacturing-investment-in-markham',
    url_fr: 'https://news.ontario.ca/fr/release/1008414/lontario-accueille-un-investissement-de-pres-de-97-millions-de-dollars-de-sonele-dans-le-secteur-de-la-fabrication-a-markham',
  },
];
const SK_ITEM = {
  id: 'ca-sk-416625493191cb09', type: 'news_release', title: 'Saskatchewan on Top in Wholesale Trade and Housing Starts', excerpt: null,
  publisher: 'Government of Saskatchewan', department: null, published_at: '2026-12-15T14:21:00-06:00', published_date: '2026-12-15',
  url: 'https://www.saskatchewan.ca/government/news-and-media/2026/december/15/saskatchewan-on-top-in-wholesale-trade-and-housing-starts', url_fr: null,
};
const docFor = (jId, items, extra = {}) => ({
  id: provincialNewsDocId(jId), kind: 'ca_provincial_news', jurisdiction: jId, officialSource: 'ca-provincial-gov-news', items,
  source: jId === 'CA-ON'
    ? { name: 'Ontario Newsroom', home_url: 'https://news.ontario.ca/en', terms_url: 'https://www.ontario.ca/page/copyright-information', attribution: '© King’s Printer for Ontario, 2026' }
    : { name: 'Government of Saskatchewan — News Releases', home_url: 'https://www.saskatchewan.ca/government/news-and-media', terms_url: 'https://www.saskatchewan.ca/copyright', attribution: '© 2026, Government of Saskatchewan' },
  data_source_retrieved_at: '2026-12-15T23:45:04.244Z', data_refresh: refresh(), ...extra,
});

const openNews = (jId, name, loadNews) => {
  render(<CaProvinceLegislativePanel jurisdictionId={jId} jurisdictionName={name} loadRecords={jest.fn(async () => [])} loadNews={loadNews} now={NOW} />);
  fireEvent.click(screen.getByRole('button', { name: /News & Announcements/ }));
};

test('mapping: only Ontario and Saskatchewan have documents; items newest first; anything off-source is dropped', () => {
  expect(provincialNewsDocId('CA-ON')).toBe('ca-provincial-news-on');
  expect(provincialNewsDocId('CA-SK')).toBe('ca-provincial-news-sk');
  expect(provincialNewsDocId('CA-BC')).toBeNull();
  const bad = { ...ON_ITEMS[0], id: 'x', url: 'https://example.com/release/1/x' };
  const items = provincialNewsItems('CA-ON', docFor('CA-ON', [...ON_ITEMS, bad]));
  expect(items.map((i) => i.id)).toEqual(['ca-on-8f0833d3771feb2d', 'ca-on-4692fe774cf93f2c']);
  expect(isValidProvincialNewsItem('CA-SK', { ...SK_ITEM, excerpt: 'Copied text' })).toBe(false);
  expect(provincialNewsItems('CA-SK', { ...docFor('CA-SK', [SK_ITEM]), data_refresh: { managed_by: 'someone else' } })).toEqual([]);
  expect(provincialNewsSource('CA-ON', docFor('CA-ON', ON_ITEMS), NOW)).toMatchObject({ attribution: '© King’s Printer for Ontario, 2026', stale: false });
  expect(provincialNewsSource('CA-ON', docFor('CA-ON', ON_ITEMS, { data_refresh: refresh('2026-12-01T00:00:00Z') }), NOW).stale).toBe(true);
});

test('Ontario: newest first, department, official excerpt, original and French links, attribution', async () => {
  const loadNews = jest.fn(async () => docFor('CA-ON', ON_ITEMS));
  openNews('CA-ON', 'Ontario', loadNews);
  const cards = await screen.findAllByTestId('ca-province-news-item');
  expect(loadNews).toHaveBeenCalledTimes(1);
  expect(cards).toHaveLength(2);
  expect(cards[0]).toHaveTextContent('Sonele');
  expect(within(cards[0]).getByTestId('ca-province-news-date')).toHaveTextContent('December 15, 2026');
  expect(within(cards[0]).getByTestId('ca-province-news-department')).toHaveTextContent('Ministry of Economic Development, Job Creation and Trade');
  expect(within(cards[0]).getByTestId('ca-province-news-excerpt')).toHaveTextContent(ON_ITEMS[1].excerpt);
  expect(within(cards[0]).getByRole('link', { name: /Read the release on news\.ontario\.ca/ })).toHaveAttribute('href', ON_ITEMS[1].url);
  expect(within(cards[0]).getByRole('link', { name: /Version française/ })).toHaveAttribute('href', ON_ITEMS[1].url_fr);
  expect(screen.getByTestId('ca-province-news-attribution')).toHaveTextContent('© King’s Printer for Ontario, 2026');
  expect(screen.getByTestId('ca-province-news-freshness')).toHaveTextContent('Ontario Newsroom');
});

test('Saskatchewan: title, date and link only, with Crown copyright attribution', async () => {
  openNews('CA-SK', 'Saskatchewan', jest.fn(async () => docFor('CA-SK', [SK_ITEM])));
  const card = await screen.findByTestId('ca-province-news-item');
  expect(card).toHaveTextContent(SK_ITEM.title);
  expect(within(card).queryByTestId('ca-province-news-excerpt')).toBeNull();
  expect(within(card).queryByTestId('ca-province-news-department')).toBeNull();
  expect(within(card).getByRole('link', { name: /saskatchewan\.ca/ })).toHaveAttribute('href', SK_ITEM.url);
  expect(within(card).queryByRole('link', { name: /Version française/ })).toBeNull();
  expect(screen.getByTestId('ca-province-news-attribution')).toHaveTextContent('© 2026, Government of Saskatchewan');
});

test('provinces without imported news: no read, explanation and official link (BC included)', () => {
  const loadNews = jest.fn();
  openNews('CA-BC', 'British Columbia', loadNews);
  expect(loadNews).not.toHaveBeenCalled();
  expect(screen.getByTestId('ca-province-legislative-unavailable')).toHaveTextContent('isn’t available in Civic Voice yet');
  expect(screen.getByRole('link', { name: /BC Gov News/ })).toHaveAttribute('href', 'https://news.gov.bc.ca/');
});

test('missing document or a failed read shows the explanation, not an empty list or an error', async () => {
  openNews('CA-ON', 'Ontario', jest.fn(async () => { throw new Error('permission-denied'); }));
  expect(await screen.findByTestId('ca-province-legislative-unavailable')).toHaveTextContent('Ontario Newsroom');
  expect(screen.queryByTestId('ca-province-news-item')).toBeNull();
});

test('stale list is labelled as possibly behind the source', async () => {
  openNews('CA-SK', 'Saskatchewan', jest.fn(async () => docFor('CA-SK', [SK_ITEM], { data_refresh: refresh('2026-12-05T00:00:00Z') })));
  expect(await screen.findByTestId('ca-province-news-freshness')).toHaveTextContent('may be missing recent releases');
});
