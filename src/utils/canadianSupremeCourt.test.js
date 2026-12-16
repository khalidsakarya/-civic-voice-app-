import React from 'react';
import { render, screen, within, fireEvent } from '@testing-library/react';
import CaSupremeCourt from '../components/CaSupremeCourt';
import {
  CA_COURT_DOC_ID, CA_COURT_MANAGED_BY, CA_COURT_CACHE_KEY, isManagedCourtDoc, formatDate, formatDateRange, panelNames, outcomeOf, safeCourtLink,
  judgmentYears, filterJudgments, upcomingHearings, hubCardMeta, courtSearchItems, peekCourtDoc, ottawaToday,
} from './canadianSupremeCourt';

const judgment = (over = {}) => ({
  citation: '2026 SCC 43', year: 2026, number: 43, date: '2026-12-02', title: 'R. v. Giroux', dockets: ['42331'], appeal_from: 'the Court of Appeal of Quebec',
  panel: ['richard-wagner', 'suzanne-cote', 'glenn-d-joyal'], outcome: { category: 'allowed', text: 'Allowed' },
  links: {
    case_in_brief: 'https://www.scc-csc.ca/judgments-jugements/cb/2026/42331/',
    decision: 'https://decisions.scc-csc.ca/scc-csc/scc-csc/en/item/21779/index.do',
    case_information: 'https://www.scc-csc.ca/cases-dossiers/search-recherche/42331/',
  },
  source_lastmod: '2026-12-02',
  ...over,
});
const courtDoc = (over = {}) => ({
  id: CA_COURT_DOC_ID, kind: 'scc_overview', jurisdiction: 'CA-SCC', officialSource: 'scc-csc', court: 'Supreme Court of Canada', parser_version: 1,
  justices: [
    { slug: 'richard-wagner', name: 'Richard Wagner', role: 'Chief Justice of Canada', appointed: '2012-10-05', chief_justice_since: '2017-12-18', bio_url: 'https://www.scc-csc.ca/about-apropos/judges-juges/list-liste/richard-wagner/' },
    { slug: 'suzanne-cote', name: 'Suzanne Côté', role: 'Puisne judge', appointed: '2014-12-01', chief_justice_since: null, bio_url: 'https://www.scc-csc.ca/about-apropos/judges-juges/list-liste/suzanne-cote/' },
    { slug: 'glenn-d-joyal', name: 'Glenn D. Joyal', role: 'Puisne judge', appointed: '2026-07-15', chief_justice_since: null, bio_url: 'https://www.scc-csc.ca/about-apropos/judges-juges/list-liste/glenn-d-joyal/' },
  ],
  former_justices: [{ slug: 'sheilah-l-martin', name: 'Sheilah L. Martin', appointed: '2017-12-18', departed: '2026-05-30', bio_url: 'https://www.scc-csc.ca/about-apropos/judges-juges/list-liste/sheilah-l-martin/' }],
  judgments: [
    judgment(),
    judgment({ citation: '2026 SCC 41', number: 41, date: '2026-11-27', title: 'English Montreal School Board v. Quebec (Attorney General)', dockets: ['41231'], panel: ['richard-wagner', 'sheilah-l-martin'], outcome: { category: 'dismissed', text: 'Dismissed, without costs' } }),
    judgment({ citation: '2024 SCC 5', year: 2024, number: 5, date: '2024-02-09', title: 'Reference re An Act respecting First Nations, Inuit and Métis children, youth and families', dockets: ['40061'], outcome: null, links: { ...judgment().links, decision: null } }),
  ],
  hearings: [
    { docket: '41000', start_date: '2026-12-09', end_date: '2026-12-09', case_name: 'Past v. Hearing', descriptor: '(Ontario) (Civil) (By Leave)', status: 'Heard', webcast: 'Webcast archived', broadcast_live: true, case_url: 'https://www.scc-csc.ca/cases-dossiers/search-recherche/41000/' },
    { docket: '42169', start_date: '2027-01-13', end_date: '2027-01-14', case_name: 'Attorney General of Quebec v. A.B.', descriptor: '(Quebec) (Civil) (By Leave)', status: 'Scheduled for 9:30 a.m.', webcast: 'Will not be webcast live', broadcast_live: false, case_url: 'https://www.scc-csc.ca/cases-dossiers/search-recherche/42169/' },
    { docket: '41923', start_date: '2026-12-10', end_date: '2026-12-10', case_name: 'Nicholas Rhoden v. His Majesty the King', descriptor: '(Ontario) (Criminal) (As of Right)', status: 'Scheduled for 9:30 a.m.', webcast: 'Will be webcast live', broadcast_live: true, case_url: 'https://www.scc-csc.ca/cases-dossiers/search-recherche/41923/' },
  ],
  coverage: { first_year: 2024, judgments_by_year: { 2024: 43, 2025: 44, 2026: 43 }, citation_gaps: { 2024: [], 2025: [], 2026: [] }, outcomes_stated: 2, panels_recorded: 3 },
  data_source_retrieved_at: '2026-12-10T16:30:00.000Z',
  data_refresh: { managed_by: CA_COURT_MANAGED_BY, refreshed_at: '2026-12-10T16:30:00.000Z' },
  ...over,
});
const NOW = new Date('2026-12-10T15:00:00.000Z');

describe('Supreme Court of Canada helpers', () => {
  test('only the managed document is accepted', () => {
    expect(isManagedCourtDoc(courtDoc())).toBe(true);
    expect(isManagedCourtDoc({ ...courtDoc(), jurisdiction: 'CA' })).toBe(false);
    expect(isManagedCourtDoc({ ...courtDoc(), data_refresh: { managed_by: 'someone else' } })).toBe(false);
    expect(isManagedCourtDoc({ ...courtDoc(), judgments: undefined })).toBe(false);
    expect(isManagedCourtDoc(null)).toBe(false);
  });
  test('dates and ranges', () => {
    expect(formatDate('2026-12-02')).toBe('December 2, 2026');
    expect(formatDate('2026-12-10T16:30:00.000Z')).toBe('December 10, 2026');
    expect(formatDate('soon')).toBe('');
    expect(formatDateRange('2027-01-13', '2027-01-14')).toBe('January 13 to 14, 2027');
    expect(formatDateRange('2026-12-30', '2027-01-02')).toBe('December 30, 2026 to January 2, 2027');
    expect(ottawaToday(new Date('2026-12-11T03:00:00Z'))).toBe('2026-12-10');
  });
  test('panels use official names, including judges who have left; outcomes only in the recognised form', () => {
    const d = courtDoc();
    expect(panelNames(d, d.judgments[1])).toEqual(['Richard Wagner', 'Sheilah L. Martin']);
    expect(panelNames(d, { panel: null })).toBeNull();
    expect(outcomeOf(d.judgments[1])).toEqual({ category: 'dismissed', text: 'Dismissed, without costs' });
    expect(outcomeOf(d.judgments[2])).toBeNull();
    expect(outcomeOf({ outcome: { category: 'won', text: 'Won' } })).toBeNull();
  });
  test('only the Court\'s own links are used', () => {
    expect(safeCourtLink('https://www.scc-csc.ca/x/')).toBe('https://www.scc-csc.ca/x/');
    expect(safeCourtLink('https://decisions.scc-csc.ca/scc-csc/scc-csc/en/item/1/index.do')).toBeTruthy();
    expect(safeCourtLink('https://example.com/scc-csc.ca')).toBeNull();
    expect(safeCourtLink('javascript:alert(1)')).toBeNull();
  });
  test('years, filters, upcoming hearings (Ottawa date), hub line and search entries', () => {
    const d = courtDoc();
    expect(judgmentYears(d)).toEqual([2026, 2024]);
    expect(filterJudgments(d, { year: 2026 }).map((j) => j.citation)).toEqual(['2026 SCC 43', '2026 SCC 41']);
    expect(filterJudgments(d, { query: '40061' }).map((j) => j.citation)).toEqual(['2024 SCC 5']);
    expect(filterJudgments(d, { query: 'giroux' }).length).toBe(1);
    expect(upcomingHearings(d, NOW).map((h) => h.docket)).toEqual(['41923', '42169']);
    expect(hubCardMeta(d)).toBe('3 justices · 3 judgments since 2024');
    expect(hubCardMeta(null)).toBe('Official Supreme Court records');
    expect(courtSearchItems(d)[0]).toEqual({ id: 'scc-2026 SCC 43', name: 'R. v. Giroux', desc: '2026 SCC 43 · December 2, 2026', citation: '2026 SCC 43' });
    expect(courtSearchItems({ ...d, jurisdiction: 'CA' })).toEqual([]);
  });
  test('the browser cache is read without a Firestore request, and an invalid copy is ignored', () => {
    const store = new Map();
    const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
    expect(peekCourtDoc(storage)).toBeNull();
    store.set(`cv_cache_v1:${CA_COURT_CACHE_KEY}`, JSON.stringify({ t: Date.now() - 3 * 24 * 3600 * 1000, v: courtDoc() }));
    expect(peekCourtDoc(storage).id).toBe(CA_COURT_DOC_ID);
    store.set(`cv_cache_v1:${CA_COURT_CACHE_KEY}`, JSON.stringify({ t: Date.now(), v: { ...courtDoc(), jurisdiction: 'CA' } }));
    expect(peekCourtDoc(storage)).toBeNull();
  });
});

describe('CaSupremeCourt page', () => {
  test('"Last verified" shows the Ottawa date, not the UTC date, for an evening check', () => {
    // 7:21 pm in Ottawa on December 11 is already December 12 in UTC.
    const at = '2026-12-12T00:21:00.000Z';
    render(<CaSupremeCourt doc={{ ...courtDoc(), data_source_retrieved_at: at, data_refresh: { ...courtDoc().data_refresh, refreshed_at: at } }} status="ready" now={NOW} />);
    expect(screen.getByTestId('ca-scc-asof').textContent).toContain('Last verified against the Court\'s website December 11, 2026');
  });

  test('judgments: citation, date, dockets, panel, recorded outcome and official links; the latest year first', () => {
    render(<CaSupremeCourt doc={courtDoc()} status="ready" now={NOW} />);
    const cards = screen.getAllByTestId('ca-scc-judgment');
    expect(cards.map((c) => c.getAttribute('data-citation'))).toEqual(['2026 SCC 43', '2026 SCC 41']);
    const g = within(cards[0]);
    expect(g.getByText('R. v. Giroux')).toBeInTheDocument();
    expect(cards[0].textContent).toContain('December 2, 2026');
    expect(cards[0].textContent).toContain('Docket 42331');
    expect(g.getByTestId('ca-scc-outcome').textContent).toBe('Outcome recorded by the Registry: Allowed');
    expect(g.getByTestId('ca-scc-panel').textContent).toBe('Panel: Richard Wagner, Suzanne Côté, Glenn D. Joyal');
    expect(g.getByText('Full judgment ↗').closest('a').getAttribute('href')).toBe('https://decisions.scc-csc.ca/scc-csc/scc-csc/en/item/21779/index.do');
    expect(g.getByText('Case in Brief ↗').closest('a').getAttribute('href')).toBe('https://www.scc-csc.ca/judgments-jugements/cb/2026/42331/');
    expect(screen.getByTestId('ca-scc-asof').textContent).toContain('Last verified against the Court\'s website December 10, 2026');
    expect(screen.getByTestId('ca-scc-attribution').textContent).toMatch(/Cases in Brief, judgments and biographies are not reproduced/);
  });
  test('a judgment without a recognised outcome or full-judgment link says so instead of guessing', () => {
    render(<CaSupremeCourt doc={courtDoc()} status="ready" now={NOW} />);
    fireEvent.click(screen.getByRole('button', { name: /^2024/ }));
    const card = screen.getByTestId('ca-scc-judgment');
    expect(within(card).getByTestId('ca-scc-outcome').textContent).toBe('Outcome: see the judgment');
    expect(within(card).queryByText('Full judgment ↗')).toBeNull();
    fireEvent.change(screen.getByLabelText('Search judgments'), { target: { value: 'school board' } });
    expect(screen.getAllByTestId('ca-scc-judgment').map((c) => c.getAttribute('data-citation'))).toEqual(['2026 SCC 41']);
  });
  test('hearings: only upcoming ones, with dates, times, webcast status and case links', () => {
    render(<CaSupremeCourt doc={courtDoc()} status="ready" now={NOW} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Upcoming hearings' }));
    const h = screen.getAllByTestId('ca-scc-hearing');
    expect(h.length).toBe(2);
    expect(h[0].textContent).toContain('December 10, 2026 · Scheduled for 9:30 a.m.');
    expect(h[0].textContent).toContain('Will be webcast live');
    expect(h[1].textContent).toContain('January 13 to 14, 2027');
    expect(within(h[1]).getByText('Case information ↗').closest('a').getAttribute('href')).toBe('https://www.scc-csc.ca/cases-dossiers/search-recherche/42169/');
    expect(screen.queryByText('Past v. Hearing')).toBeNull();
  });
  test('justices: official appointment dates and biography links only; recent departures noted', () => {
    render(<CaSupremeCourt doc={courtDoc()} status="ready" now={NOW} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Justices' }));
    const j = screen.getAllByTestId('ca-scc-justice');
    expect(j.length).toBe(3);
    expect(j[0].textContent).toContain('Chief Justice of Canada');
    expect(j[0].textContent).toContain('Appointed to the Court October 5, 2012 · Chief Justice since December 18, 2017');
    expect(within(j[2]).getByText('Official biography ↗').closest('a').getAttribute('href')).toBe('https://www.scc-csc.ca/about-apropos/judges-juges/list-liste/glenn-d-joyal/');
    expect(screen.getByTestId('ca-scc-former').textContent).toContain('Sheilah L. Martin (May 30, 2026)');
    expect(screen.queryByText(/Appointed by/)).toBeNull();
  });
  test('loading and unavailable states link to the Court instead of showing old records', () => {
    const { rerender } = render(<CaSupremeCourt doc={null} status="loading" />);
    expect(screen.getByTestId('ca-scc-loading')).toBeInTheDocument();
    rerender(<CaSupremeCourt doc={{ ...courtDoc(), jurisdiction: 'CA' }} status="unavailable" />);
    expect(screen.getByTestId('ca-scc-unavailable').textContent).toContain('not available in Civic Voice right now');
    expect(screen.queryByTestId('ca-scc-judgment')).toBeNull();
  });
});
