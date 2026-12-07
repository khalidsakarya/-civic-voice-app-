import { prepareSenatorVotingRecord, filterSenateVotingRows, prepareSenatorAttendance, prepareSenatorExpenses, sessionLabel, isManagedSenateRecord } from './canadianSenatorRecords';

const MANAGED = { managed_by: 'civic-voice-app engine/canada-senate-records-update.cjs' };
const base = { officialSource: 'sencanada', data_refresh: MANAGED, session: '45-1' };
const divisions = { ...base, count: 3, latest_date: '2026-12-02', divisions: [
  { voteId: 10, number: 1, date: '2025-06-04', title: 'Motion', bill: null, yeas: 2, nays: 1, abstentions: 0, result: 'Adopted' },
  { voteId: 11, number: 2, date: '2025-06-25', title: 'Bill S-2 – Third Reading', bill: 'S-2', yeas: 1, nays: 1, abstentions: 1, result: 'Adopted' },
  { voteId: 12, number: 4, date: '2026-12-02', title: 'Amendment', bill: null, yeas: 1, nays: 2, abstentions: 0, result: 'Defeated' },
] };
const member = (over = {}) => ({ ...base, ballots: { 11: 'A', 12: 'N' }, counts: { yea: 0, nay: 1, abstention: 1, recorded: 2 }, in_office: { votes_held: 2, ballots_recorded: 2, not_recorded: 0 }, ...over });

test('voting record joins votes, links bills and lists absences only when the in-office count is confirmed', () => {
  const v = prepareSenatorVotingRecord(divisions, member({ in_office: { votes_held: 3, ballots_recorded: 2, not_recorded: 1 } }), { nominationDate: '2025-01-01' });
  expect(v.listAbsences).toBe(true);
  expect(v.rows.map((r) => [r.voteId, r.ballotLabel])).toEqual([[12, 'Nay'], [11, 'Abstention'], [10, 'No recorded vote']]);
  expect(v.rows[1].billUrl).toBe('https://www.parl.ca/legisinfo/en/bill/45-1/s-2');
  expect(v.rows[0].voteUrl).toBe('https://sencanada.ca/en/in-the-chamber/votes/details/12/45-1');
  expect(filterSenateVotingRows(v.rows, { filter: 'none' }).map((r) => r.voteId)).toEqual([10]);
  expect(filterSenateVotingRows(v.rows, { filter: 'A' }).map((r) => r.voteId)).toEqual([11]);
  expect(filterSenateVotingRows(v.rows, { search: 's-2' }).map((r) => r.voteId)).toEqual([11]);

  // Appointed 2025-06-10: 2 votes since then, the record says 2 held -> the earlier vote is not listed as an absence.
  const later = prepareSenatorVotingRecord(divisions, member(), { nominationDate: '2025-06-10' });
  expect(later.listAbsences).toBe(true);
  expect(later.rows.map((r) => r.voteId)).toEqual([12, 11]);
  // Counts do not line up with the appointment date -> only recorded ballots, never a guessed absence.
  const unsure = prepareSenatorVotingRecord(divisions, member({ in_office: { votes_held: 5, ballots_recorded: 2, not_recorded: 3 } }), { nominationDate: '2025-01-01' });
  expect(unsure.listAbsences).toBe(false);
  expect(unsure.rows.every((r) => r.ballot)).toBe(true);
});

test('unmanaged or mismatched records are ignored; labels', () => {
  expect(prepareSenatorVotingRecord(divisions, member({ data_refresh: { managed_by: 'legacy' } }))).toBeNull();
  expect(prepareSenatorVotingRecord(divisions, member({ session: '44-1' }))).toBeNull();
  expect(isManagedSenateRecord({ member_name: 'X', officialSource: 'sencanada' })).toBe(false);
  expect(prepareSenatorAttendance({ ...base, as_of: 'October 2026', sitting_days: 98, present: 96 })).toMatchObject({ asOf: 'October 2026', sittingDays: 98, present: 96 });
  expect(prepareSenatorAttendance({ as_of: 'x' })).toBeNull();
  expect(prepareSenatorExpenses({ ...base, quarters: [{ house_officer_budget: true }] }).houseOfficer).toBe(true);
  expect(sessionLabel('45-1')).toBe('45th Parliament, 1st session');
});
