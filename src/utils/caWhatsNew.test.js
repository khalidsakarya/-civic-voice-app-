import {
  billStageEvents, baselineState, markEventRead, whatsNewFeed, readWhatsNewState, writeWhatsNewState, latestRetrieval,
  CA_WHATS_NEW_KEY, CA_PUSH_PROMPTS_ENABLED,
} from './caWhatsNew';

const bill = (n, stage, date, over = {}) => ({
  billNumber: n, title: `Bill ${n}`, latestStage: stage, latestStageDate: date, status: stage,
  url: `https://www.parl.ca/legisinfo/en/bill/45-1/${n.toLowerCase()}`, data_source_retrieved_at: '2026-12-11T03:35:07.952Z',
  sponsor: { name: 'Dominic LeBlanc' }, ...over,
});
const TODAY = new Date('2026-12-13T12:00:00Z');
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

const day1 = [bill('C-5', 'Royal assent', '2025-06-26'), bill('C-39', 'Second reading', '2026-12-09'), bill('S-209', 'Third reading', '2026-12-10', { sponsor: { name: 'Julie Miville-Dechêne' } })];

describe('bill stage events', () => {
  test('newest first, with official date, stage, LEGISinfo link and sponsor', () => {
    const ev = billStageEvents(day1, { today: TODAY });
    expect(ev.map((e) => e.billNumber)).toEqual(['S-209', 'C-39', 'C-5']);
    expect(ev[0]).toMatchObject({ id: 'S-209|Third reading|2026-12-10', stage: 'Third reading', date: '2026-12-10', sourceUrl: 'https://www.parl.ca/legisinfo/en/bill/45-1/s-209', sponsor: 'Julie Miville-Dechêne' });
    expect(latestRetrieval(ev)).toBe('2026-12-11T03:35:07.952Z');
    expect(ev[0].chamber).toBeNull(); // no stage history in this record
    const [c21] = billStageEvents([bill('C-21', 'Second reading', '2026-12-09', { stages: [{ chamber: 'House of Commons', stage: 'Second reading', date: '2026-12-09' }] })], { today: TODAY });
    expect(c21.chamber).toBe('House of Commons');
  });

  test('skips records without a usable number, stage or date, future dates, and non-LEGISinfo links', () => {
    const ev = billStageEvents([
      bill('C-1', 'First reading', '2026-12-20'), // after today
      bill('C-2', 'First reading', '2026-12-12'), // after the record was retrieved (12-11)
      bill('C-3', '', '2026-12-01'),
      bill('C-4', 'First reading', 'Dec 1'),
      bill('X-9', 'First reading', '2026-12-01'),
      bill('C-6', 'First reading', '2026-12-01', { url: 'https://example.com/c-6', sourceUrl: null }),
    ], { today: TODAY });
    expect(ev.map((e) => e.billNumber)).toEqual(['C-6']);
    expect(ev[0].sourceUrl).toBeNull();
  });
});

describe('unread state', () => {
  test('first visit: nothing unread; the baseline is the newest date and every listed event', () => {
    const ev = billStageEvents(day1, { today: TODAY });
    expect(whatsNewFeed(ev, null).unreadCount).toBe(0);
    expect(baselineState(ev)).toEqual({ v: 1, since: '2026-12-10', seen: ev.map((e) => e.id) });
    expect(baselineState([])).toBeNull();
  });

  test('a new stage after the last check is unread; reloading the same data is not', () => {
    const state = baselineState(billStageEvents(day1, { today: TODAY }));
    expect(whatsNewFeed(billStageEvents(day1, { today: TODAY }), state).unreadCount).toBe(0);
    const day2 = [...day1.filter((b) => b.billNumber !== 'C-39'), bill('C-39', 'Report stage', '2026-12-11')];
    const feed = whatsNewFeed(billStageEvents(day2, { today: TODAY }), state);
    expect(feed.unreadCount).toBe(1);
    expect(feed.items.find((i) => i.unread)).toMatchObject({ billNumber: 'C-39', stage: 'Report stage' });
  });

  test('a new stage on the same day as the last check is unread', () => {
    const state = baselineState(billStageEvents(day1, { today: TODAY }));
    const feed = whatsNewFeed(billStageEvents([...day1, bill('C-40', 'First reading', '2026-12-10')], { today: TODAY }), state);
    expect(feed.items.filter((i) => i.unread).map((i) => i.billNumber)).toEqual(['C-40']);
  });

  test('older data or a backfilled old stage never creates an unread item', () => {
    const state = baselineState(billStageEvents(day1, { today: TODAY }));
    // An older cached copy: C-39 still at an earlier stage.
    const older = [bill('C-5', 'Royal assent', '2025-06-26'), bill('C-39', 'First reading', '2026-11-20')];
    expect(whatsNewFeed(billStageEvents(older, { today: TODAY }), state).unreadCount).toBe(0);
    // A bill that appears for the first time with an old stage date.
    expect(whatsNewFeed(billStageEvents([...day1, bill('C-77', 'First reading', '2026-10-01')], { today: TODAY }), state).unreadCount).toBe(0);
  });

  test('reading one item, then all items', () => {
    const state = baselineState(billStageEvents(day1, { today: TODAY }));
    const ev = billStageEvents([...day1, bill('C-40', 'First reading', '2026-12-11'), bill('C-41', 'First reading', '2026-12-11')], { today: TODAY });
    expect(whatsNewFeed(ev, state).unreadCount).toBe(2);
    const one = markEventRead(state, 'C-40|First reading|2026-12-11', ev);
    expect(whatsNewFeed(ev, one).unreadCount).toBe(1);
    expect(whatsNewFeed(ev, baselineState(ev)).unreadCount).toBe(0);
  });

  test('state is stored under one key and invalid stored values are ignored', () => {
    const s = memory();
    expect(readWhatsNewState(s)).toBeNull();
    writeWhatsNewState(s, { v: 1, since: '2026-12-10', seen: ['a'] });
    expect(readWhatsNewState(s)).toEqual({ v: 1, since: '2026-12-10', seen: ['a'] });
    s.setItem(CA_WHATS_NEW_KEY, '{"v":1,"since":"soon","seen":[]}');
    expect(readWhatsNewState(s)).toBeNull();
    s.setItem(CA_WHATS_NEW_KEY, 'not json');
    expect(readWhatsNewState(s)).toBeNull();
  });
});

describe('feed order and limits', () => {
  test('recent bills sponsored by a followed MP come first; old ones keep their date order', () => {
    const many = Array.from({ length: 12 }, (_, i) => bill(`C-${100 + i}`, 'First reading', `2026-12-${String(10 - (i % 10)).padStart(2, '0')}`, { sponsor: { name: `MP ${i}` } }));
    const ev = billStageEvents([...many, bill('C-5', 'Royal assent', '2025-06-26'), bill('S-209', 'Third reading', '2026-12-01', { sponsor: { name: 'Followed MP' } })], { today: TODAY });
    const feed = whatsNewFeed(ev, null, { followedMps: { 'Followed MP': true, 'Dominic LeBlanc': true } });
    expect(feed.items).toHaveLength(10);
    expect(feed.items[0]).toMatchObject({ billNumber: 'S-209', followed: true });
    expect(feed.items.map((i) => i.billNumber)).not.toContain('C-5'); // followed, but its stage is over 30 days old
  });

  test('push permission prompts stay off for Canada until delivery exists', () => {
    expect(CA_PUSH_PROMPTS_ENABLED).toBe(false);
  });
});
