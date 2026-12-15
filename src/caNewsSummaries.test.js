/**
 * AI summaries on Canadian News & Announcements: a collapsed, clearly labelled section from the separate summaries
 * document; official titles, excerpts, dates and links unchanged; no summary -> the official card alone.
 */
import { render, screen, within } from '@testing-library/react';
import CaOfficialNews from './components/CaOfficialNews';
import { CA_NEWS_MANAGED_BY } from './utils/caOfficialNews';
import { summaryFor, contentsListFor, caNewsSummariesEnabled, isManagedSummariesDoc, CA_NEWS_SUMMARIES_MANAGED_BY } from './utils/caNewsSummaries';

const URL_A = 'https://www.canada.ca/en/competition-bureau/news/2026/12/bureau-seeks-to-block-example.html';
const URL_B = 'https://www.canada.ca/en/canadian-heritage/news/2026/12/building-canada-strong-through-sport.html';
const URL_G = 'https://gazette.gc.ca/rp-pr/p1/2026/2026-12-12/html/index-eng.html';
const item = (over) => ({
  kind: 'news_release', source: 'canada_ca', publisher: 'Competition Bureau Canada', url_fr: null,
  published_at: '2026-12-12T13:00:00-05:00', published_date: '2026-12-12', ...over,
});
const ITEMS = [
  item({ id: 'canada_ca-a', title: 'Competition Bureau seeks to block Example acquisition', excerpt: 'The Bureau filed an application with the Tribunal.', url: URL_A }),
  item({ id: 'canada_ca-b', title: 'Building Canada Strong through sport', excerpt: 'More than $69 million will help 23 organizations.', url: URL_B, published_at: '2026-12-11T13:00:00-05:00', published_date: '2026-12-11' }),
  item({ id: 'canada_gazette-g', kind: 'gazette_part1', source: 'canada_gazette', publisher: 'Canada Gazette', title: 'Canada Gazette - Part I, December 12, 2026, volume 160, number 50', excerpt: null, url: URL_G, published_at: '2026-12-12T14:00:00-05:00' }),
];
const official = { id: 'ca-official-news', kind: 'ca_official_news', jurisdiction: 'CA', officialSource: 'gc-official-news', window_days: { news: 30, gazette: 90 }, items: ITEMS, data_source_retrieved_at: '2026-12-13T19:36:57.728Z', data_refresh: { managed_by: CA_NEWS_MANAGED_BY } };
const SUMMARY_A = 'The Competition Bureau has asked the Competition Tribunal to block the proposed acquisition. The final decision rests with the Competition Tribunal.';
const summariesDoc = (over = {}) => ({
  id: 'ca-official-news-summaries', kind: 'ca_official_news_summaries', schema_version: 2, jurisdiction: 'CA',
  data_refresh: { managed_by: CA_NEWS_SUMMARIES_MANAGED_BY },
  summaries: {
    'canada_ca-a': { summary: SUMMARY_A, status: 'legal_proceeding', status_label: 'Legal proceeding — not decided', source_url: URL_A, generated_by: 'ai', editorial_review: 'founder_approved' },
  },
  contents_lists: {
    'canada_gazette-g': { generated_by: 'none', method: 'extracted_from_official_table_of_contents', source_url: URL_G, sections: [{ name: 'Commissions', count: 10 }], proposed_regulations: ['By-law Amending the Example By-law'], regulations: [], other_instruments: [] },
  },
  ...over,
});
const NOW = Date.parse('2026-12-13T20:00:00Z');
const page = (summaries) => render(<CaOfficialNews status="ready" doc={official} summaries={summaries} now={NOW} />);
const card = (title) => screen.getAllByTestId('ca-news-card').find((c) => within(c).queryByText(title));

test('the feature is off unless REACT_APP_CA_NEWS_SUMMARIES is exactly "true"', () => {
  expect(caNewsSummariesEnabled({})).toBe(false);
  expect(caNewsSummariesEnabled({ REACT_APP_CA_NEWS_SUMMARIES: '1' })).toBe(false);
  expect(caNewsSummariesEnabled({ REACT_APP_CA_NEWS_SUMMARIES: 'true' })).toBe(true);
  expect(isManagedSummariesDoc(summariesDoc({ data_refresh: { managed_by: 'someone else' } }))).toBe(false);
});

test('an approved summary is a collapsed, labelled AI section with attribution, disclaimer and source link; official fields unchanged', () => {
  page(summariesDoc());
  const a = card('Competition Bureau seeks to block Example acquisition');
  expect(within(a).getByTestId('ca-news-title')).toHaveAttribute('href', URL_A);
  expect(within(a).getByTestId('ca-news-excerpt')).toHaveTextContent('The Bureau filed an application with the Tribunal.');
  expect(within(a).getByTestId('ca-news-date')).toHaveTextContent(/December 12, 2026/);
  const s = within(a).getByTestId('ca-news-ai-summary');
  expect(s.tagName).toBe('DETAILS');
  expect(s).not.toHaveAttribute('open');
  expect(s).toHaveTextContent('AI summary');
  expect(within(s).getByTestId('ca-news-ai-text')).toHaveTextContent(SUMMARY_A);
  expect(within(s).getByTestId('ca-news-ai-status')).toHaveTextContent('Legal proceeding — not decided');
  const attr = within(s).getByTestId('ca-news-ai-attribution');
  expect(attr).toHaveTextContent(/Drafted by AI .* approved by a Civic Voice editor/);
  expect(attr).toHaveTextContent('not an official Government of Canada version');
  expect(within(attr).getByRole('link')).toHaveAttribute('href', URL_A);
  expect(screen.getByTestId('ca-news-attribution')).toHaveTextContent('AI summaries are marked, are not official versions');
});

test('no summary, a mismatched link or an invalid entry falls back to the official card alone', () => {
  const bad = summariesDoc();
  bad.summaries['canada_ca-b'] = { ...bad.summaries['canada_ca-a'], source_url: URL_A }; // points at another item
  bad.summaries['canada_ca-a'] = { ...bad.summaries['canada_ca-a'], summary: '<b>markup</b>' };
  page(bad);
  for (const t of ['Competition Bureau seeks to block Example acquisition', 'Building Canada Strong through sport']) {
    expect(within(card(t)).queryByTestId('ca-news-ai-summary')).toBeNull();
    expect(within(card(t)).getByTestId('ca-news-excerpt')).toBeInTheDocument();
  }
  expect(summaryFor(summariesDoc(), ITEMS[1])).toBeNull();
  expect(summaryFor(null, ITEMS[0])).toBeNull();
  expect(summaryFor(summariesDoc({ summaries: { 'canada_ca-a': { ...summariesDoc().summaries['canada_ca-a'], summary: 'word '.repeat(101).trim() } } }), ITEMS[0])).toBeNull();
});

test('without the summaries document the page is unchanged and says Civic Voice adds no summaries', () => {
  page(null);
  expect(screen.queryByTestId('ca-news-ai-summary')).toBeNull();
  expect(screen.queryByTestId('ca-news-contents')).toBeNull();
  expect(screen.getByTestId('ca-news-attribution')).toHaveTextContent('Civic Voice adds no summaries, ratings or cost estimates.');
});

test('Gazette contents lists are labelled as extracted from the official contents, not AI-generated', () => {
  page(summariesDoc());
  const g = card('Canada Gazette - Part I, December 12, 2026, volume 160, number 50');
  expect(within(g).queryByTestId('ca-news-ai-summary')).toBeNull();
  const c = within(g).getByTestId('ca-news-contents');
  expect(c.tagName).toBe('DETAILS');
  expect(c).toHaveTextContent('Commissions: 10');
  expect(c).toHaveTextContent('By-law Amending the Example By-law');
  expect(within(c).getByTestId('ca-news-contents-note')).toHaveTextContent('Extracted from the official table of contents. Not AI-generated.');
  expect(contentsListFor(summariesDoc({ contents_lists: { 'canada_gazette-g': { ...summariesDoc().contents_lists['canada_gazette-g'], generated_by: 'ai' } } }), ITEMS[2])).toBeNull();
});
