/**
 * MP vote display: shared Firestore totals (by voteId) on the House of Commons cards, the visitor's own selection kept
 * separate, the optimistic update counted exactly once, and "–" when the shared totals cannot be loaded.
 * Firestore is mocked per collection (no network); the mocked writes record what would be sent.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from './App';

const mockState = { voteCountsFail: false, writes: [] };
const mockMember = (pid, name, voteId) => ({
  id: `ca-mp-${pid}`, data: () => ({
    jurisdiction: 'CA', officialSource: 'ourcommons', chamber: 'House of Commons', personId: pid, name,
    firstName: name.split(' ')[0], lastName: name.split(' ').slice(-1)[0], riding: `Riding ${pid}`, province: 'Alberta',
    party: 'Conservative', startDate: '2025-04-28', status: 'sitting', voteId, sourceUrl: `https://www.ourcommons.ca/members/en/${pid}`,
  }),
});
const mockMembers = [mockMember(89156, 'Ziad Aboultaif', 'ca-mp:ziad_aboultaif'), mockMember(123418, 'Amanpreet Gill', 'ca-mp:amanpreet_s_gill')];
const mockVoteCounts = [{ id: 'ca-mp:ziad_aboultaif', data: () => ({ support: 5, concerned: 1, oppose: 2 }) }];

jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  const snap = (docs) => ({ docs, empty: !docs.length, size: docs.length, forEach: (fn) => docs.forEach(fn) });
  // plain functions: CRA resets jest.fn implementations before each test
  return {
    ...actual,
    collection: (_db, name) => ({ __col: name }),
    query: (base) => ({ __col: base.__col }),
    where: () => ({}),
    limit: () => ({}),
    orderBy: () => ({}),
    doc: (_db, col, id) => ({ __col: col, id }),
    getDocs: async (q) => {
      if (q.__col === 'members') return snap(mockMembers);
      if (q.__col === 'vote_counts') { if (mockState.voteCountsFail) throw new Error('quota'); return snap(mockVoteCounts); }
      return snap([]);
    },
    getDoc: async () => ({ exists: () => false, data: () => undefined }),
    getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    addDoc: async (col, data) => { mockState.writes.push(['add', col.__col, data]); return { id: 'x' }; },
    setDoc: async (ref, data) => { mockState.writes.push(['set', `${ref.__col}/${ref.id}`, data]); },
    increment: (n) => ({ __inc: n }),
    serverTimestamp: () => 'ts',
  };
});

const openHouse = async () => {
  fireEvent.click((await screen.findAllByText('Explore Government'))[0]);
  fireEvent.click((await screen.findAllByText('Explore Federal'))[0]);
  fireEvent.click((await screen.findAllByText('Federal Parliament'))[0]);
  fireEvent.click((await screen.findAllByRole('button', { name: /House of Commons/ }))[0]);
};
const card = async (name) => {
  const h = await screen.findByText(name, { selector: 'h3' });
  return h.closest('.rounded-xl');
};
const voteButtons = (c) => within(c).getAllByRole('button').filter((b) => /^(\d[\d,]*|–)$/.test(b.textContent.trim()));
const counts = (c) => voteButtons(c).map((b) => b.textContent.trim());

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('cvHomeRegion', 'Alberta');
  window.localStorage.setItem('cvLocationGrantedAt', String(Date.now()));
  mockState.voteCountsFail = false;
  mockState.writes = [];
});

test('cards show the shared totals by voteId, a vote is counted once, and the own selection is separate', async () => {
  render(<App />);
  await openHouse();
  const ziad = await card('Ziad Aboultaif');
  await waitFor(() => expect(counts(ziad)).toEqual(['5', '1', '2'])); // support, concerned, oppose (shared)
  expect(counts(await card('Amanpreet Gill'))).toEqual(['0', '0', '0']); // genuine zero (no aggregate yet)

  fireEvent.click(voteButtons(ziad)[0]); // support
  await waitFor(() => expect(counts(ziad)).toEqual(['6', '1', '2'])); // +1 once, not +2
  expect(voteButtons(ziad)[0].className).toMatch(/ring-1/); // own selection highlighted
  expect(mockState.writes).toEqual(expect.arrayContaining([
    ['set', 'vote_counts/ca-mp:ziad_aboultaif', { support: { __inc: 1 } }],
    ['add', 'citizen_votes', expect.objectContaining({ politicianId: 'ca-mp:ziad_aboultaif', voteType: 'support', country: 'CA' })],
  ]));

  fireEvent.click(voteButtons(ziad)[2]); // switch to oppose
  await waitFor(() => expect(counts(ziad)).toEqual(['5', '1', '3']));
  fireEvent.click(voteButtons(ziad)[2]); // withdraw
  await waitFor(() => expect(counts(ziad)).toEqual(['5', '1', '2']));
  expect(JSON.parse(window.localStorage.getItem('cvCaMemberVotes'))['Ziad Aboultaif'].userVote).toBeNull();
}, 60000);

test('when the shared totals cannot be loaded, "–" is shown instead of 0', async () => {
  mockState.voteCountsFail = true;
  render(<App />);
  await openHouse();
  const ziad = await card('Ziad Aboultaif');
  await waitFor(() => expect(counts(ziad)).toEqual(['–', '–', '–']));
  expect(voteButtons(ziad)[0].querySelector('span').getAttribute('title')).toMatch(/unavailable/);
}, 60000);
