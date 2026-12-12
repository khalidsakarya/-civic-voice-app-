import React from 'react';
import { render, screen, within, fireEvent } from '@testing-library/react';
import CaQuestionPeriod, { CaMpHouseActivity } from '../components/CaQuestionPeriod';
import {
  CA_QP_DOC_ID, CA_QP_MANAGED_BY, CA_QP_CACHE_KEY, isManagedQpDoc, formatDate, filterTopics, speakerOptions, partyOptions, topicOptions,
  speakerOf, languageNote, memberActivity, hubCardMeta, qpSearchItems, peekQpDoc, passageUrl, sittingUrl, safeHocLink,
} from './canadianQuestionPeriod';

// Values from the official Debates of sittings 182 (December 9, 2026) and 181 (December 8, 2026), as stored by
// engine/canada-hansard-update.cjs: metadata only.
const qpDoc = (over = {}) => ({
  id: CA_QP_DOC_ID, kind: 'hoc_question_period', jurisdiction: 'CA-HOC', officialSource: 'ourcommons-hansard', parser_version: 1,
  chamber: 'House of Commons of Canada', parliament: 45, session: 1,
  sittings: [{ n: 182, date: '2026-12-09', qp: true, sm: true }, { n: 181, date: '2026-12-08', qp: true, sm: true }],
  people: {
    25524: { name: 'Pierre Poilievre', riding: 'Battle River—Crowfoot', province: 'Alberta', caucus: 'Conservative' },
    28286: { name: 'Mark Carney', riding: 'Nepean', province: 'Ontario', caucus: 'Liberal' },
    59325: { name: 'Don Davies', riding: 'Vancouver Kingsway', province: 'British Columbia', caucus: 'NDP' },
    104669: { name: 'Yves-François Blanchet', riding: 'Beloeil—Chambly', province: 'Quebec', caucus: 'Bloc Québécois' },
    88961: { name: 'Bill Blair', riding: 'Scarborough Southwest', province: 'Ontario', caucus: 'Liberal', left: '2026-02-02' },
  },
  roles: ['Leader of the Opposition', 'Prime Minister'],
  ridings: ['Vancouver Kingsway', 'Beloeil—Chambly'],
  exchanges: [
    { s: 182, sec: 'sm', t: 'UFCW Local 232', v: [{ i: '13774140', k: 'Debate', p: '59325', pa: 'NDP', ri: 0, l: 'mixed' }], h: '14:00' },
    { s: 182, sec: 'qp', t: 'The Economy', h: '14:25', v: [
      { i: '13774255', k: 'Question', p: '25524', pa: 'CPC', ro: 0, l: 'fr' },
      { i: '13774259', k: 'Answer', p: '28286', pa: 'Lib.', ro: 1, l: 'fr' },
    ] },
    { s: 182, sec: 'qp', t: 'Small Business', h: '14:30', v: [
      { i: '13774287', k: 'Debate', p: '104669', pa: 'BQ', ri: 1, l: 'fr' },
      { i: '13774290', k: 'Answer', p: '28286', pa: 'Lib.', ro: 1, l: 'fr' },
    ] },
    { s: 181, sec: 'qp', t: 'The Economy', h: '14:20', v: [{ i: '13770001', k: 'Question', p: '25524', pa: 'CPC', ro: 0, l: 'en' }] },
    { s: 181, sec: 'qp', t: 'Public Safety', h: '14:40', v: [{ i: '13770050', k: 'Answer', p: '88961', pa: 'Lib.' }] },
  ],
  coverage: { sittings: 2, first: { n: 181, date: '2026-12-08' }, last: { n: 182, date: '2026-12-09' }, question_period_topics: 4, statements: 1, interventions: 7, speakers: 5, sittings_without_question_period: [] },
  licence: { publisher: 'House of Commons of Canada' },
  data_source_retrieved_at: '2026-12-12T03:32:29.184Z',
  data_refresh: { managed_by: CA_QP_MANAGED_BY, mode: 'manual', refreshed_at: '2026-12-12T03:32:29.184Z' },
  ...over,
});

const memoryStorage = (entries = {}) => {
  const m = new Map(Object.entries(entries));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

describe('Question Period helpers', () => {
  test('only the managed document is accepted', () => {
    expect(isManagedQpDoc(qpDoc())).toBe(true);
    expect(isManagedQpDoc(qpDoc({ data_refresh: { managed_by: 'someone else' } }))).toBe(false);
    expect(isManagedQpDoc(qpDoc({ jurisdiction: 'CA' }))).toBe(false); // the older member_recent_activity records
    expect(isManagedQpDoc(qpDoc({ exchanges: undefined }))).toBe(false);
    expect(isManagedQpDoc(null)).toBe(false);
  });

  test('official links only: sitting and passage anchors on ourcommons.ca', () => {
    expect(sittingUrl(qpDoc(), 182)).toBe('https://www.ourcommons.ca/documentviewer/en/45-1/house/sitting-182/hansard');
    expect(passageUrl(qpDoc(), 182, '13774255')).toBe('https://www.ourcommons.ca/documentviewer/en/45-1/house/sitting-182/hansard#Int-13774255');
    expect(safeHocLink('https://example.com/x')).toBeNull();
    expect(safeHocLink('javascript:alert(1)')).toBeNull();
  });

  test('speaker: current name, party and riding or role as printed in the Debates, former Members marked', () => {
    const d = qpDoc();
    expect(speakerOf(d, d.exchanges[1].v[0])).toMatchObject({ name: 'Pierre Poilievre', party: 'CPC', partyName: 'Conservative', role: 'Leader of the Opposition', riding: null, current: true });
    expect(speakerOf(d, d.exchanges[0].v[0])).toMatchObject({ name: 'Don Davies', partyName: 'NDP', riding: 'Vancouver Kingsway', role: null });
    expect(speakerOf(d, d.exchanges[4].v[0])).toMatchObject({ name: 'Bill Blair', current: false, left: '2026-02-02', role: null, riding: null });
    expect(languageNote('fr')).toBe('Spoken in French');
    expect(languageNote('mixed')).toBe('English and French');
    expect(languageNote('en')).toBeNull();
    expect(languageNote(undefined)).toBeNull();
  });

  test('filters: section, topic, MP, party and sitting', () => {
    const d = qpDoc();
    expect(filterTopics(d).map((e) => e.t)).toEqual(['UFCW Local 232', 'The Economy', 'Small Business', 'The Economy', 'Public Safety']);
    expect(filterTopics(d, { section: 'sm' }).map((e) => e.t)).toEqual(['UFCW Local 232']);
    expect(filterTopics(d, { topic: 'economy' }).map((e) => e.s)).toEqual([182, 181]);
    expect(filterTopics(d, { personId: '28286' }).map((e) => e.t)).toEqual(['The Economy', 'Small Business']);
    expect(filterTopics(d, { party: 'BQ' }).map((e) => e.t)).toEqual(['Small Business']);
    expect(filterTopics(d, { sitting: '181' }).map((e) => e.t)).toEqual(['The Economy', 'Public Safety']);
    expect(filterTopics(d, { sitting: '181', personId: '59325' })).toEqual([]);
    expect(filterTopics(d, { sitting: 182 })[0].date).toBe('2026-12-09');
  });

  test('filter options and search entries come from the document', () => {
    const d = qpDoc();
    expect(speakerOptions(d).map((s) => [s.name, s.count])).toEqual([['Bill Blair', 1], ['Don Davies', 1], ['Mark Carney', 2], ['Pierre Poilievre', 2], ['Yves-François Blanchet', 1]]);
    expect(partyOptions(d).map((p) => p.name)).toEqual(['Liberal', 'Conservative', 'NDP', 'Bloc Québécois']);
    expect(topicOptions(d)[0]).toEqual({ topic: 'The Economy', count: 2 });
    const items = qpSearchItems(d);
    expect(items.find((x) => x.name === 'The Economy')).toMatchObject({ section: 'qp', count: 2, latest: '2026-12-09', desc: 'Question Period · 2 topics · latest December 9, 2026' });
    expect(hubCardMeta(d)).toBe('2 sittings · 4 Question Period topics');
    expect(hubCardMeta(null)).toBe('Official House of Commons Debates');
    expect(qpSearchItems(null)).toEqual([]);
  });

  test('member activity: newest first with counts per section', () => {
    const a = memberActivity(qpDoc(), '25524');
    // Two topics with the same heading in one sitting stay two topics.
    const twice = qpDoc({ exchanges: [{ s: 182, sec: 'qp', t: 'Justice', v: [{ i: '1', k: 'Question', p: '25524' }] }, { s: 182, sec: 'qp', t: 'Justice', v: [{ i: '2', k: 'Question', p: '25524' }] }] });
    expect(memberActivity(twice, '25524').counts.qpTopics).toBe(2);
    expect(memberActivity(twice, '25524').groups).toHaveLength(2);
    expect(a.items.map((x) => [x.date, x.topic, x.type, x.id])).toEqual([['2026-12-09', 'The Economy', 'Question', '13774255'], ['2026-12-08', 'The Economy', 'Question', '13770001']]);
    expect(a.counts).toEqual({ qp: 2, qpTopics: 2, sm: 0, sittings: 2 });
    expect(a.groups.map((g) => [g.date, g.topic, g.count, g.firstId, g.language])).toEqual([['2026-12-09', 'The Economy', 1, '13774255', 'Spoken in French'], ['2026-12-08', 'The Economy', 1, '13770001', null]]);
    const carney = memberActivity(qpDoc({ exchanges: [{ s: 182, sec: 'qp', t: 'The Economy', h: '14:25', v: [
      { i: '1', k: 'Answer', p: '28286', l: 'fr' }, { i: '2', k: 'Question', p: '25524' }, { i: '3', k: 'Answer', p: '28286' }, { i: '4', k: 'Debate', p: '28286', l: 'mixed' },
    ] }] }), '28286');
    expect(carney.groups).toEqual([{ key: '0', sitting: 182, date: '2026-12-09', section: 'qp', topic: 'The Economy', time: '14:25', firstId: '1', count: 3, types: [{ type: 'Answer', count: 2 }, { type: 'Debate', count: 1 }], fr: 1.5, language: 'Partly in French' }]);
    expect(memberActivity(qpDoc(), '59325').counts).toEqual({ qp: 0, qpTopics: 0, sm: 1, sittings: 1 });
    expect(memberActivity(qpDoc(), '1').items).toEqual([]);
    expect(memberActivity(null, '25524')).toBeNull();
  });

  test('cached copy is read without Firestore and validated', () => {
    const good = memoryStorage({ [`cv_cache_v1:${CA_QP_CACHE_KEY}`]: JSON.stringify({ t: 1, v: qpDoc() }) });
    expect(peekQpDoc(good).id).toBe(CA_QP_DOC_ID);
    const bad = memoryStorage({ [`cv_cache_v1:${CA_QP_CACHE_KEY}`]: JSON.stringify({ t: 1, v: { id: CA_QP_DOC_ID } }) });
    expect(peekQpDoc(bad)).toBeNull();
    expect(formatDate('2026-12-09', { short: true })).toBe('Dec. 9');
  });
});

describe('Question Period page', () => {
  test('topics with speakers in source order, translation flags, Hansard links and no pairing', () => {
    render(<CaQuestionPeriod doc={qpDoc()} status="ready" canOpenMember={(pid) => pid !== '88961'} />);
    expect(screen.getByTestId('ca-qp-count')).toHaveTextContent('5 topics · 7 interventions');
    const cards = screen.getAllByTestId('ca-qp-topic');
    const economy = within(cards[1]);
    expect(economy.getByText('The Economy')).toBeInTheDocument();
    expect(economy.getByText('December 9, 2026')).toBeInTheDocument();
    const rows = economy.getAllByTestId('ca-qp-intervention');
    expect(rows.map((r) => r.getAttribute('data-person'))).toEqual(['25524', '28286']);
    expect(rows[0]).toHaveTextContent('Question');
    expect(rows[0]).toHaveTextContent('Pierre Poilievre');
    expect(rows[0]).toHaveTextContent('Conservative · Leader of the Opposition');
    expect(rows[0]).toHaveTextContent('Spoken in French');
    expect(within(rows[0]).getByText(/Hansard/).closest('a')).toHaveAttribute('href', 'https://www.ourcommons.ca/documentviewer/en/45-1/house/sitting-182/hansard#Int-13774255');
    // Former Member (not in the current MP list): links to the official Member page instead of a Civic Voice profile.
    const blair = within(cards[4]).getByText('Bill Blair');
    expect(blair.closest('a')).toHaveAttribute('href', 'https://www.ourcommons.ca/members/en/88961');
    expect(screen.getByTestId('ca-qp-asof')).toHaveTextContent('2 sittings, December 8, 2026 to December 9, 2026');
    expect(screen.getByTestId('ca-qp-asof')).toHaveTextContent('Last verified against the House of Commons website December 11, 2026'); // Ottawa date
    expect(screen.getByTestId('ca-qp-notes')).toHaveTextContent('does not pair questions with answers');
    expect(screen.getByTestId('ca-qp-attribution')).toHaveTextContent('the text of the debates is not reproduced');
  });

  test('filters narrow the list and report the change; MP names open the Civic Voice profile', () => {
    const changes = [];
    const opened = [];
    render(<CaQuestionPeriod doc={qpDoc()} status="ready" canOpenMember={() => true} onOpenMember={(pid) => opened.push(pid)} onFiltersChange={(f) => changes.push(f)} />);
    fireEvent.change(screen.getByLabelText('Filter by MP'), { target: { value: '28286' } });
    expect(screen.getByTestId('ca-qp-count')).toHaveTextContent('2 topics');
    fireEvent.change(screen.getByLabelText('Filter by sitting'), { target: { value: '181' } });
    expect(screen.getByTestId('ca-qp-no-results')).toBeInTheDocument();
    expect(changes[changes.length - 1]).toMatchObject({ personId: '28286', sitting: '181' });
    fireEvent.click(screen.getByText('Clear filters'));
    fireEvent.click(screen.getByRole('tab', { name: "Members' statements" }));
    expect(screen.getByTestId('ca-qp-count')).toHaveTextContent('1 topic · 1 intervention');
    fireEvent.click(screen.getByText('Don Davies'));
    expect(opened).toEqual(['59325']);
  });

  test('initial filters (from search or an MP profile) are applied', () => {
    render(<CaQuestionPeriod doc={qpDoc()} status="ready" initialFilters={{ topic: 'Small Business', section: 'qp' }} />);
    expect(screen.getAllByTestId('ca-qp-topic')).toHaveLength(1);
    expect(screen.getByLabelText('Filter by topic')).toHaveValue('Small Business');
  });

  test('loading and unavailable states link to the official Debates', () => {
    const { rerender } = render(<CaQuestionPeriod status="loading" />);
    expect(screen.getByTestId('ca-qp-loading')).toBeInTheDocument();
    rerender(<CaQuestionPeriod status="unavailable" doc={{ id: CA_QP_DOC_ID }} />);
    expect(screen.getByTestId('ca-qp-unavailable')).toHaveTextContent('House of Commons Debates');
  });
});

describe('MP profile: In the House', () => {
  test('counts and latest interventions with Hansard links', () => {
    const all = [];
    render(<CaMpHouseActivity personId="28286" doc={qpDoc()} status="ready" onOpenAll={(pid) => all.push(pid)} />);
    expect(screen.getByTestId('ca-mp-house-counts')).toHaveTextContent('2Question Period interventions (2 topics)');
    const items = screen.getAllByTestId('ca-mp-house-item');
    expect(items).toHaveLength(2); // one line per topic: The Economy and Small Business on December 9
    expect(items[0]).toHaveTextContent('Dec. 9');
    expect(items[0]).toHaveTextContent('The Economy');
    expect(items[0]).toHaveTextContent('Spoken in French');
    expect(within(items[0]).getByText(/Hansard/).closest('a')).toHaveAttribute('href', 'https://www.ourcommons.ca/documentviewer/en/45-1/house/sitting-182/hansard#Int-13774259');
    fireEvent.click(screen.getByTestId('ca-mp-house-all'));
    expect(all).toEqual(['28286']);
  });

  test('a Member with no intervention, and the unavailable state', () => {
    const { rerender } = render(<CaMpHouseActivity personId="1" doc={qpDoc()} status="ready" />);
    expect(screen.getByTestId('ca-mp-house-none')).toHaveTextContent('in the 2 sittings covered');
    rerender(<CaMpHouseActivity personId="1" doc={null} status="unavailable" />);
    expect(screen.getByTestId('ca-mp-house-activity')).toHaveTextContent('Not available here right now');
  });
});
