import { sharedVoteCounts, displayCount } from './mpVoteDisplay';

const counts = { 'ca-mp:ziad_aboultaif': { support: 5, concerned: 1, oppose: 2 }, 'ca-mp:amanpreet_s_gill': { support: 3 } };

test('shared totals are looked up by the explicit voteId (including preserved legacy ids)', () => {
  expect(sharedVoteCounts(counts, 'ready', 'ca-mp:ziad_aboultaif')).toEqual({ available: true, support: 5, concerned: 1, oppose: 2 });
  expect(sharedVoteCounts(counts, 'ready', 'ca-mp:amanpreet_s_gill')).toEqual({ available: true, support: 3, concerned: 0, oppose: 0 });
  // the official-name form is a different identifier and must not pick up the preserved totals
  expect(sharedVoteCounts(counts, 'ready', 'ca-mp:amanpreet_gill')).toEqual({ available: true, support: 0, concerned: 0, oppose: 0 });
});

test('unavailable shared data is distinct from a genuine zero', () => {
  expect(sharedVoteCounts(counts, 'unavailable', 'ca-mp:ziad_aboultaif')).toEqual({ available: false, support: null, concerned: null, oppose: null });
  expect(sharedVoteCounts(counts, 'loading', 'ca-mp:ziad_aboultaif').available).toBe(false);
  expect(displayCount(null)).toBe('–');
  expect(displayCount(0)).toBe('0');
  expect(displayCount(1234)).toBe((1234).toLocaleString());
});

test('malformed aggregates never produce negative or non-numeric counts', () => {
  const bad = { x: { support: -3, concerned: 'many', oppose: NaN } };
  expect(sharedVoteCounts(bad, 'ready', 'x')).toEqual({ available: true, support: 0, concerned: 0, oppose: 0 });
  expect(sharedVoteCounts(null, 'ready', 'x')).toEqual({ available: true, support: 0, concerned: 0, oppose: 0 });
});
