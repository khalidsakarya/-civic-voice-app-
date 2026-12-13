/**
 * Canadian news reactions (Like, Concerned, Dislike): ballot transitions and counter steps, the transaction payloads
 * the security rules check, the counts query and cache, and the accessible reaction bar on official news cards only
 * (never on Royal Assent). The rules themselves are tested in the emulator: npm run test:rules:reactions.
 */
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import CaOfficialNews from './components/CaOfficialNews';
import { CA_NEWS_MANAGED_BY } from './utils/caOfficialNews';
import {
  nextReaction, reactionSteps, applySteps, isReactableId, caNewsReactionsEnabled, submitReaction, fetchReactionCounts,
  readCountsCache, writeCountsCache, readMyReactions, writeMyReaction, COUNTS_TTL_MS, COUNTS_CACHE_KEY, REACTION_ERROR,
  countsFromDoc, REACTIONS_NO_IDENTIFIER,
} from './utils/caNewsReactions';
import { createCaNewsReactionsClient } from './reactions/caNewsReactionsClient';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
};

describe('ballot transitions', () => {
  test('cast, switch and retract move each counter by one step', () => {
    expect(nextReaction(null, 'like')).toBe('like');
    expect(nextReaction('like', 'dislike')).toBe('dislike');
    expect(nextReaction('like', 'like')).toBe(null);
    expect(reactionSteps(null, 'like')).toEqual({ like: 1, concerned: 0, dislike: 0 });
    expect(reactionSteps('like', 'concerned')).toEqual({ like: -1, concerned: 1, dislike: 0 });
    expect(reactionSteps('dislike', null)).toEqual({ like: 0, concerned: 0, dislike: -1 });
    expect(applySteps({ like: 0, concerned: 2, dislike: 1 }, { like: -1, concerned: 0, dislike: 0 })).toEqual({ like: 0, concerned: 2, dislike: 1 });
  });

  test('only official news and Gazette ids take reactions; the feature is off unless explicitly enabled', () => {
    ['canada_ca-0123456789abcdef', 'pmo-fedcba9876543210', 'canada_gazette-00112233445566aa'].forEach((id) => expect(isReactableId(id)).toBe(true));
    ['news-alert-ca-e369a99c-6707-4c11-818f-95c7bc9a6a76', 'royal_assent-C-5', 'legisinfo-45-1-c-5', 'pmo-1', 'canada_ca-0123456789ABCDEF', undefined]
      .forEach((id) => expect(isReactableId(id)).toBe(false));
    expect(caNewsReactionsEnabled({})).toBe(false);
    expect(caNewsReactionsEnabled({ REACT_APP_CA_NEWS_REACTIONS: '1' })).toBe(false);
    expect(caNewsReactionsEnabled({ REACT_APP_CA_NEWS_REACTIONS: 'true' })).toBe(true);
  });
});

describe('transaction payloads', () => {
  const ID = 'pmo-fedcba9876543210';
  /** A fake transaction: the stored ballot is `existing`; records every write. */
  const fakeFs = (existing) => {
    const writes = [];
    const fs = {
      doc: (db, ...p) => p.join('/'),
      increment: (n) => ({ inc: n }),
      serverTimestamp: () => 'SERVER_TIME',
      runTransaction: async (db, fn) => fn({
        get: async () => ({ exists: () => !!existing, data: () => existing }),
        set: (ref, data, opts) => writes.push(['set', ref, data, opts]),
        update: (ref, data) => writes.push(['update', ref, data]),
        delete: (ref) => writes.push(['delete', ref]),
      }),
    };
    return { fs, writes };
  };
  const counter = (l, c, d) => ['set', `ca_news_reactions/${ID}`, { like: { inc: l }, concerned: { inc: c }, dislike: { inc: d }, updated: 'SERVER_TIME' }, { merge: true }];
  const ballot = `ca_news_reactions/${ID}/ballots/u1`;

  test('first reaction: new ballot with server times, counter +1, nothing else stored', async () => {
    const { fs, writes } = fakeFs(null);
    expect(await submitReaction(fs, {}, { itemId: ID, uid: 'u1', choice: 'concerned' })).toEqual({ prev: null, next: 'concerned', steps: { like: 0, concerned: 1, dislike: 0 } });
    expect(writes).toEqual([['set', ballot, { reaction: 'concerned', created: 'SERVER_TIME', updated: 'SERVER_TIME' }, undefined], counter(0, 1, 0)]);
  });

  test('switch keeps the ballot creation time; retract deletes the ballot', async () => {
    let t = fakeFs({ reaction: 'like', created: 'T0', updated: 'T0' });
    await submitReaction(t.fs, {}, { itemId: ID, uid: 'u1', choice: 'dislike' });
    expect(t.writes).toEqual([['update', ballot, { reaction: 'dislike', updated: 'SERVER_TIME' }], counter(-1, 0, 1)]);
    t = fakeFs({ reaction: 'like', created: 'T0', updated: 'T0' });
    await submitReaction(t.fs, {}, { itemId: ID, uid: 'u1', choice: 'like' });
    expect(t.writes).toEqual([['delete', ballot], counter(-1, 0, 0)]);
  });

  test('refuses non-official ids, unknown reactions and a missing identity before writing', async () => {
    const { fs, writes } = fakeFs(null);
    await expect(submitReaction(fs, {}, { itemId: 'royal_assent-C-5', uid: 'u1', choice: 'like' })).rejects.toThrow();
    await expect(submitReaction(fs, {}, { itemId: ID, uid: 'u1', choice: 'support' })).rejects.toThrow();
    await expect(submitReaction(fs, {}, { itemId: ID, uid: '', choice: 'like' })).rejects.toThrow();
    expect(writes).toEqual([]);
  });
});

describe('counts', () => {
  test('one "in" query per 30 ids; zeros for items nobody reacted to; invalid ids skipped', async () => {
    const ids = Array.from({ length: 45 }, (_, i) => `canada_ca-${String(i).padStart(16, '0')}`);
    const queries = [];
    const fs = {
      collection: (db, c) => c, documentId: () => '__id__', where: (f, op, v) => ({ f, op, v }), query: (c, w) => ({ c, w }),
      getDocs: async (q) => { queries.push(q); return [{ id: ids[1], data: () => ({ like: 3, concerned: 1, dislike: 0, updated: 'x' }) }]; },
    };
    const got = await fetchReactionCounts(fs, {}, [...ids, 'news-alert-ca-1', ids[0]]);
    expect(queries.map((q) => [q.c, q.w.op, q.w.v.length])).toEqual([['ca_news_reactions', 'in', 30], ['ca_news_reactions', 'in', 15]]);
    expect(Object.keys(got)).toHaveLength(45);
    expect(got[ids[1]]).toEqual({ like: 3, concerned: 1, dislike: 0 });
    expect(got[ids[2]]).toEqual({ like: 0, concerned: 0, dislike: 0 });
  });

  test('the browser cache holds counts for 10 minutes; own reactions are remembered for display only', () => {
    const s = memoryStorage();
    const a = 'canada_ca-0123456789abcdef';
    const b = 'pmo-fedcba9876543210';
    writeCountsCache(s, { [a]: { like: 2, concerned: 0, dislike: 1 }, 'bad-id': { like: 9 } }, 1000);
    expect(readCountsCache(s, [a, b], 1000 + COUNTS_TTL_MS)).toEqual({ fresh: { [a]: { like: 2, concerned: 0, dislike: 1 } }, missing: [b] });
    expect(readCountsCache(s, [a], 1001 + COUNTS_TTL_MS).missing).toEqual([a]);
    expect(Object.keys(JSON.parse(s.getItem(COUNTS_CACHE_KEY)))).toEqual([a]);
    writeMyReaction(s, a, 'concerned');
    writeMyReaction(s, b, 'like');
    writeMyReaction(s, b, null);
    expect(readMyReactions(s)).toEqual({ [a]: 'concerned' });
  });
});

describe('reaction bar on the news page', () => {
  const ITEMS = [
    { id: 'canada_ca-0123456789abcdef', kind: 'news_release', source: 'canada_ca', publisher: 'Canadian Heritage', title: 'Building Canada Strong through sport', excerpt: null, published_at: '2026-12-12T13:00:00-05:00', published_date: '2026-12-12', url: 'https://www.canada.ca/en/canadian-heritage/news/2026/12/building-canada-strong-through-sport.html', url_fr: null },
    { id: 'canada_gazette-00112233445566aa', kind: 'gazette_part1', source: 'canada_gazette', publisher: 'Canada Gazette', title: 'Canada Gazette - Part I, December 12, 2026, volume 160, number 50', excerpt: null, published_at: '2026-12-12T14:00:00-05:00', published_date: '2026-12-12', url: 'https://gazette.gc.ca/rp-pr/p1/2026/2026-12-12/html/index-eng.html', url_fr: null },
  ];
  const DOC = {
    id: 'ca-official-news', kind: 'ca_official_news', jurisdiction: 'CA', officialSource: 'gc-official-news', window_days: { news: 30, gazette: 90 },
    items: ITEMS, data_source_retrieved_at: '2026-12-13T19:48:24.334Z', data_refresh: { managed_by: CA_NEWS_MANAGED_BY },
  };
  const BILLS = [{ id: 'legisinfo-45-1-c-5', billNumber: 'C-5', title: 'One Canadian Economy Act', royalAssentDate: '2026-12-11', url: 'https://www.parl.ca/legisinfo/en/bill/45-1/c-5' }];
  const NOW = Date.parse('2026-12-13T20:00:00Z');
  const client = (over = {}) => ({
    counts: jest.fn(async (ids) => Object.fromEntries(ids.map((id) => [id, id === ITEMS[0].id ? { like: 4, concerned: 1, dislike: 0 } : { like: 0, concerned: 0, dislike: 0 }]))),
    react: jest.fn(async (id, choice) => ({ prev: null, next: choice, steps: { like: 0, concerned: 0, dislike: 0, [choice]: 1 } })),
    ...over,
  });
  const page = (reactions, storage = memoryStorage()) => render(<CaOfficialNews status="ready" doc={DOC} bills={BILLS} now={NOW} reactions={reactions} storage={storage} />);
  const cardOf = (title) => screen.getByText(title).closest('article');

  test('off: no reaction buttons, no counts read', () => {
    page(null);
    expect(screen.queryAllByTestId('ca-news-reactions')).toHaveLength(0);
    expect(screen.queryByTestId('ca-news-reactions-notice')).toBeNull();
  });

  test('on: three labelled toggle buttons on each official item, none on Royal Assent; counts read once for the cards shown', async () => {
    const r = client();
    page(r);
    const card = cardOf(ITEMS[0].title);
    await waitFor(() => expect(within(card).getByRole('button', { name: 'Like, 4 reactions' })).toBeInTheDocument());
    ['Like, 4 reactions', 'Concerned, 1 reaction', 'Dislike, 0 reactions'].forEach((name) => {
      expect(within(card).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false');
    });
    expect(within(card).getByRole('group', { name: `Visitor reactions to: ${ITEMS[0].title}` })).toBeInTheDocument();
    expect(within(cardOf(ITEMS[1].title)).getAllByRole('button', { pressed: false })).toHaveLength(3);
    expect(within(screen.getByTestId('ca-news-bill').closest('article')).queryByTestId('ca-news-reactions')).toBeNull();
    expect(r.counts).toHaveBeenCalledTimes(1);
    expect(r.counts.mock.calls[0][0].sort()).toEqual([ITEMS[0].id, ITEMS[1].id].sort());
    // Notice and privacy explanation; nothing generated or misleading.
    expect(screen.getByTestId('ca-news-reactions-notice')).toHaveTextContent('not a poll and do not represent Canadians');
    expect(screen.getByTestId('ca-news-reactions-privacy')).toHaveTextContent(/random anonymous identifier.*not your name, email, location or demographics.*aggregate statistical analysis, subject to applicable privacy review and consent/);
    const text = screen.getByTestId('ca-news').textContent;
    ['LIVE', 'Impact', 'Affected', 'Timeline', 'Support', 'Oppose'].forEach((w) => expect(text).not.toMatch(new RegExp(`\\b${w}\\b`)));
  });

  test('casting and retracting update the pressed state and the count; counts come from the cache on return', async () => {
    const storage = memoryStorage();
    const r = client({
      react: jest.fn()
        .mockResolvedValueOnce({ prev: null, next: 'concerned', steps: { like: 0, concerned: 1, dislike: 0 } })
        .mockResolvedValueOnce({ prev: 'concerned', next: null, steps: { like: 0, concerned: -1, dislike: 0 } }),
    });
    const { unmount } = page(r, storage);
    const card = cardOf(ITEMS[0].title);
    fireEvent.click(await within(card).findByRole('button', { name: 'Concerned, 1 reaction' }));
    const pressed = await within(card).findByRole('button', { name: 'Concerned, 2 reactions, your reaction (select again to remove)' });
    expect(pressed).toHaveAttribute('aria-pressed', 'true');
    expect(r.react).toHaveBeenCalledWith(ITEMS[0].id, 'concerned');
    expect(readMyReactions(storage)).toEqual({ [ITEMS[0].id]: 'concerned' });
    fireEvent.click(pressed);
    expect(await within(card).findByRole('button', { name: 'Concerned, 1 reaction' })).toHaveAttribute('aria-pressed', 'false');
    expect(readMyReactions(storage)).toEqual({});
    unmount();
    const again = client();
    page(again, storage);
    expect(await within(cardOf(ITEMS[0].title)).findByRole('button', { name: 'Concerned, 1 reaction' })).toBeInTheDocument();
    expect(again.counts).not.toHaveBeenCalled();
  });

  test('a failed save shows a message and changes nothing', async () => {
    const r = client({ react: jest.fn().mockRejectedValue(new Error('auth/admin-restricted-operation')) });
    page(r);
    const card = cardOf(ITEMS[0].title);
    fireEvent.click(await within(card).findByRole('button', { name: 'Dislike, 0 reactions' }));
    expect(await within(card).findByTestId('ca-news-react-error')).toHaveTextContent(REACTION_ERROR);
    expect(within(card).getByRole('button', { name: 'Dislike, 0 reactions' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('a closed item (retention clean-up) shows its final totals with the buttons disabled', async () => {
    expect(countsFromDoc({ like: 2, concerned: 0, dislike: 1, closed_at: { seconds: 1 } })).toEqual({ like: 2, concerned: 0, dislike: 1, closed: true });
    expect(countsFromDoc({ like: 2 })).toEqual({ like: 2, concerned: 0, dislike: 0 });
    const r = client({ counts: jest.fn(async (ids) => Object.fromEntries(ids.map((id) => [id, { like: 3, concerned: 0, dislike: 0, closed: true }]))) });
    page(r);
    const card = cardOf(ITEMS[0].title);
    const like = await within(card).findByRole('button', { name: 'Like, 3 reactions' });
    expect(like).toBeDisabled();
    expect(within(card).getByTestId('ca-news-react-closed')).toHaveTextContent('Reactions closed');
    fireEvent.click(like);
    expect(r.react).not.toHaveBeenCalled();
  });

  test('the identifier is shown only on request, and viewing it never signs in', async () => {
    const r = client({ identifier: jest.fn().mockResolvedValue('AbC123xyzAbC123xyzAbC123xyz') });
    page(r);
    expect(screen.queryByTestId('ca-news-reaction-uid')).toBeNull();
    expect(r.identifier).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: "Show this browser's reaction identifier" }));
    expect(await screen.findByTestId('ca-news-reaction-uid')).toHaveTextContent('AbC123xyzAbC123xyzAbC123xyz');
    expect(screen.getByText(/The identifier alone does not prove that the reactions are yours, so it is not enough to have them deleted or copied/)).toBeInTheDocument();
    expect(r.react).not.toHaveBeenCalled();

    const none = client({ identifier: jest.fn().mockResolvedValue(null) });
    page(none);
    fireEvent.click(screen.getAllByRole('button', { name: "Show this browser's reaction identifier" }).pop());
    expect(await screen.findByTestId('ca-news-reaction-no-uid')).toHaveTextContent(REACTIONS_NO_IDENTIFIER);
  });

  test('client: identifier() restores the existing identity and never calls signInAnonymously', async () => {
    const signInAnonymously = jest.fn();
    const withUser = createCaNewsReactionsClient({ load: async () => ({ m: { signInAnonymously }, auth: { currentUser: { uid: 'u1' } }, db: {} }) });
    const without = createCaNewsReactionsClient({ load: async () => ({ m: { signInAnonymously }, auth: { currentUser: null }, db: {} }) });
    expect(await withUser.identifier()).toBe('u1');
    expect(await without.identifier()).toBeNull();
    expect(signInAnonymously).not.toHaveBeenCalled();
  });
});

describe('in-app Privacy page', () => {
  // eslint-disable-next-line global-require
  const { PrivacyContent } = require('./components/LegalPages');

  test('off: no reactions section; usage statistics, notifications and location are described as they work today', () => {
    render(<PrivacyContent reactionsEnabled={false} />);
    expect(screen.queryByText('Reactions to official news')).toBeNull();
    expect(screen.getByText(/User accounts and email features are not currently enabled\. If they/)).toBeInTheDocument();
    // The old statements contradicted the app: usage events are recorded and push tokens are registered.
    expect(screen.queryByText(/push notifications, and email features are not currently enabled/)).toBeNull();
    expect(screen.queryByText(/not retained after your session ends/)).toBeNull();
    expect(screen.getByText(/records first-party usage events in our database.*what you type in search.*your home province or territory if you set one.*no name, email address, account or device identifier/)).toBeInTheDocument();
    expect(screen.getByText(/registers a push-notification token with Firebase Cloud Messaging.*stored in our database with the alert topic.*does not currently send push notifications automatically/)).toBeInTheDocument();
    expect(screen.getByText(/stored, without your name or any account, with your anonymous opinion votes and with the usage statistics/)).toBeInTheDocument();
  });

  test('on: pseudonymous identifier, not a unique person, purposes, separate review, removal and lost identifiers', () => {
    render(<PrivacyContent reactionsEnabled />);
    expect(screen.getByText('Reactions to official news')).toBeInTheDocument();
    const text = screen.getByText(/If you choose to react to an official news item/).textContent;
    [
      /pseudonymous/, /not proof of a unique person/, /not one per person and are not a poll/,
      /do not store your name, email, location, demographics or IP address/, /only to show totals, to keep one reaction per identifier per item/,
      /What Civic Voice stores:.*What Google processes as our service provider: technical data such as your IP address/,
      /deleted when the item leaves the news page and no later than about 180 days after it was published/, /Anonymous accounts unused for about 9 months are deleted/,
      /must be confirmed from the browser that made them: the identifier alone is not enough/,
      /count of the final reactions by the date each was last changed; these hold no identifier and are not a day-by-day history/,
      /personalised predictions or training AI models on reactions would require a separate privacy review and any necessary consent first/,
      /selecting the same button again, from the same browser/, /identifier is lost, earlier reactions stay in the totals and can no longer be changed or removed/,
    ].forEach((re) => expect(text).toMatch(re));
    expect(screen.getByText(/apart from the anonymous identifier created when you react to official news/)).toBeInTheDocument();
  });
});
