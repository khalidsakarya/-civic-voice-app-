import { billRecordedVotes, billProgress, formatBillDate, billSessionLabel } from './canadianBillDetail';

const HOUSE_MANAGED = { managed_by: 'civic-voice-app engine/canada-house-records-update.cjs' };
const SENATE_MANAGED = { managed_by: 'civic-voice-app engine/canada-senate-records-update.cjs' };
const houseDoc = {
  officialSource: 'ourcommons', kind: 'divisions', parliament: 45, session: 1, data_refresh: HOUSE_MANAGED,
  source_name: 'House of Commons of Canada, recorded divisions (open data)', retrieved_at: '2026-12-06T10:00:00.000Z',
  divisions: [
    { number: 23, date: '2025-06-20', subject: 'Bill C-5 (report stage amendment) (Motion 1)', result: 'Negatived', yeas: 140, nays: 190, paired: 4, bill: 'C-5' },
    { number: 13, date: '2025-06-16', subject: '2nd reading of Bill C-5', result: 'Agreed To', yeas: 304, nays: 29, paired: 4, bill: 'C-5' },
    { number: 50, date: '2025-09-20', subject: 'Bill C-50', result: 'Agreed To', yeas: 1, nays: 2, paired: 0, bill: 'C-50' },
    { number: 51, date: '2025-09-21', subject: 'Opposition motion', result: 'Negatived', yeas: 1, nays: 2, paired: 0, bill: null },
  ],
};
const senateDoc = {
  officialSource: 'sencanada', kind: 'divisions', session: '45-1', data_refresh: SENATE_MANAGED,
  source_url: 'https://sencanada.ca/en/in-the-chamber/votes/45-1', retrieved_at: '2026-12-06T10:00:00.000Z',
  divisions: [
    { voteId: 665900, number: 4, date: '2025-06-26', title: 'Third reading of Bill C-5', bill: 'C-5', yeas: 70, nays: 10, abstentions: 2, result: 'Adopted', journals_url: 'https://sencanada.ca/en/content/sen/chamber/451/journals/x' },
    { voteId: 665901, number: 5, date: '2025-06-26', title: 'Motion', bill: null, yeas: 1, nays: 1, abstentions: 0, result: 'Defeated', journals_url: null },
  ],
};
const c5 = { billNumber: 'C-5', parliamentSession: '45-1' };

test('votes are linked only where the chamber record names the bill, newest first, with official links', () => {
  const v = billRecordedVotes(c5, houseDoc, senateDoc);
  expect(v.house.map((d) => d.number)).toEqual([23, 13]);
  expect(v.house[1].url).toBe('https://www.ourcommons.ca/members/en/votes/45/1/13');
  expect(v.senate.map((d) => d.voteId)).toEqual([665900]);
  expect(v.senate[0].url).toBe('https://sencanada.ca/en/in-the-chamber/votes/details/665900/45-1');
  expect(v.senateSource).toEqual({ name: 'Senate of Canada, Votes', url: 'https://sencanada.ca/en/in-the-chamber/votes/45-1', retrievedAt: '2026-12-06T10:00:00.000Z' });
  expect(v.houseSource.name).toMatch(/House of Commons/);
});

test('another session, an unmanaged or legacy document, or a missing bill number links nothing', () => {
  expect(billRecordedVotes({ billNumber: 'C-5', parliamentSession: '44-1' }, houseDoc, senateDoc)).toMatchObject({ house: [], senate: [] });
  expect(billRecordedVotes(c5, { ...houseDoc, data_refresh: null }, { ...senateDoc, officialSource: 'legacy' })).toMatchObject({ house: [], senate: [], houseSource: null, senateSource: null });
  expect(billRecordedVotes({ parliamentSession: '45-1' }, houseDoc, senateDoc)).toMatchObject({ house: [], senate: [] });
  expect(billRecordedVotes(c5, null, null)).toMatchObject({ house: [], senate: [] });
  expect(billRecordedVotes({ billNumber: 'C-7', parliamentSession: '45-1' }, houseDoc, senateDoc)).toMatchObject({ house: [], senate: [] });
});

test('progress groups the official stages by chamber, in the given order, with royal assent', () => {
  const p = billProgress({
    royalAssentDate: '2025-06-26',
    stages: [
      { chamber: 'House of Commons', stage: 'First reading', state: 'Completed', date: '2025-06-06' },
      { chamber: 'House of Commons', stage: 'Second reading', state: 'In progress', date: '2025-06-10' },
      { chamber: 'Senate', stage: 'First reading', state: 'Not reached', date: null },
    ],
  });
  expect(p.chambers.map((c) => c.chamber)).toEqual(['House of Commons', 'Senate']);
  expect(p.chambers[0].stages.map((s) => [s.stage, s.done, s.current])).toEqual([['First reading', true, false], ['Second reading', false, true]]);
  expect(p.royalAssentDate).toBe('2025-06-26');
  expect(billProgress({ stages: null })).toBeNull();
  expect(billProgress({ stages: [] })).toBeNull();
});

test('dates and session labels are formatted without time-zone shifts', () => {
  expect(formatBillDate('2025-06-01')).toBe('June 1, 2025');
  expect(formatBillDate(null)).toBe('');
  expect(formatBillDate('2025-6-1')).toBe('');
  expect(billSessionLabel('45-1')).toBe('45th Parliament, 1st session');
  expect(billSessionLabel('42-2')).toBe('42nd Parliament, 2nd session');
});

test('retrieval timestamps are shown as the calendar day in Ottawa, not the UTC day', () => {
  const { formatRetrieved } = require('./canadianBillDetail');
  expect(formatRetrieved('2026-12-07T02:10:00.000Z')).toBe('December 6, 2026');
  expect(formatRetrieved('2026-12-06T10:00:00.000Z')).toBe('December 6, 2026');
  expect(formatRetrieved('')).toBe('');
  expect(formatRetrieved('not a date')).toBe('');
});
