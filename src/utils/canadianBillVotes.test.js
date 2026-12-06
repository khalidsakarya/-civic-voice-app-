import { CA_BILL_VOTES_KEY, loadCaBillVotes, saveCaBillVotes, nextCaBillVote } from './canadianBillVotes';

const memory = (init = {}) => {
  const m = { ...init };
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, dump: () => m };
};

test('a click is a first vote, a switch, a retraction, or nothing', () => {
  expect(nextCaBillVote(undefined, 'support')).toEqual({ prev: null, next: 'support', changed: true });
  expect(nextCaBillVote('support', 'oppose')).toEqual({ prev: 'support', next: 'oppose', changed: true });
  expect(nextCaBillVote('oppose', 'oppose')).toEqual({ prev: 'oppose', next: null, changed: true });
  expect(nextCaBillVote('concerned', 'remove')).toEqual({ prev: 'concerned', next: null, changed: true });
  expect(nextCaBillVote(null, 'remove')).toEqual({ prev: null, next: null, changed: false });
  expect(nextCaBillVote('bogus', 'support')).toEqual({ prev: null, next: 'support', changed: true });
});

test('stored choices round-trip; malformed storage is ignored', () => {
  const s = memory();
  saveCaBillVotes(s, { 'legisinfo-45-1-c-22': 'oppose' });
  expect(loadCaBillVotes(s)).toEqual({ 'legisinfo-45-1-c-22': 'oppose' });
  expect(loadCaBillVotes(memory({ [CA_BILL_VOTES_KEY]: '{"a":"support","b":"remove","c":5}' }))).toEqual({ a: 'support' });
  expect(loadCaBillVotes(memory({ [CA_BILL_VOTES_KEY]: 'not json' }))).toEqual({});
  expect(loadCaBillVotes(memory({ [CA_BILL_VOTES_KEY]: '["support"]' }))).toEqual({});
  expect(loadCaBillVotes(null)).toEqual({});
});
