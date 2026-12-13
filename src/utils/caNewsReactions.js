/**
 * Visitor reactions (Like, Concerned, Dislike) to official Canadian news items. No Firebase imports: the Firestore
 * functions are passed in, so the same code runs in the app, in Jest and against the Firestore emulator
 * (engine/test-firestore-rules-news-reactions.cjs).
 *
 * Storage, kept apart from the official content (news_alerts/ca-official-news is never client-writable):
 *   ca_news_reactions/{itemId}               public counts { like, concerned, dislike, updated }
 *   ca_news_reactions/{itemId}/ballots/{uid} one ballot per Firebase Auth identity { reaction, created, updated }
 * itemId is the official item's stable id (`${source}-${sha256(url).slice(0, 16)}`), so counts and later aggregate
 * snapshots can always be joined to the announcement. A ballot holds no location, demographics or other personal data.
 * The security rules (docs/firestore-rules-proposal/news-reactions) accept a counter change only together with the
 * caller's own ballot change and only by the step that change implies. See docs/ca-news-reactions.md.
 */

export const REACTIONS_COLLECTION = 'ca_news_reactions';
export const BALLOTS = 'ballots';
export const REACTION_KINDS = ['like', 'concerned', 'dislike'];
export const REACTION_INFO = {
  like: { label: 'Like', icon: '👍', active: 'bg-green-50 border-green-600 text-green-900' },
  concerned: { label: 'Concerned', icon: '⚠️', active: 'bg-amber-50 border-amber-600 text-amber-900' },
  dislike: { label: 'Dislike', icon: '👎', active: 'bg-red-50 border-red-600 text-red-900' },
};
/** Official news and Gazette items only; Royal Assent cards (bills) have no reactions. Same pattern as the rules. */
const ITEM_ID = /^(canada_ca|pmo|canada_gazette)-[0-9a-f]{16}$/;
export const isReactableId = (id) => typeof id === 'string' && ITEM_ID.test(id);

export const COUNTS_CACHE_KEY = 'cv_ca_news_reaction_counts_v1';
export const COUNTS_TTL_MS = 10 * 60 * 1000;
const COUNTS_CACHE_MAX = 1000;
export const MINE_KEY = 'cv_ca_news_reactions_v1';
export const IN_LIMIT = 30; // Firestore 'in' query limit

/**
 * PROPOSED retention DEADLINES (pending owner / legal approval; CV-POL-001 §12): ballots deleted no later than
 * ballotDeadlineDays after the item's publication (earlier if the item leaves the news page); anonymous reaction
 * accounts deleted no later than accountDeadlineDays after their last activity. engine/ca-news-reactions-retention.cjs
 * acts earlier than each deadline by its run interval, so that a monthly manual run meets them.
 */
export const REACTIONS_RETENTION = Object.freeze({ ballotDeadlineDays: 180, accountDeadlineDays: 270 });

/**
 * Reactions appear only when REACT_APP_CA_NEWS_REACTIONS is exactly 'true' at build time: set it only after Anonymous
 * sign-in is enabled and the rules are deployed (both approval-gated). Off, nothing is read, written or signed in.
 */
export function caNewsReactionsEnabled(env = process.env) {
  return env.REACT_APP_CA_NEWS_REACTIONS === 'true';
}

const zero = () => ({ like: 0, concerned: 0, dislike: 0 });

/** Clicking the current reaction retracts it; any other click casts or switches. */
export function nextReaction(prev, choice) {
  return prev === choice ? null : choice;
}

/** Per-kind counter steps for a ballot change (+1 cast, -1/+1 switch, -1 retract). */
export function reactionSteps(prev, next) {
  const s = zero();
  if (prev && s[prev] !== undefined) s[prev] -= 1;
  if (next) s[next] += 1;
  return s;
}

export function applySteps(counts, steps) {
  const c = { ...zero(), ...(counts || {}) };
  REACTION_KINDS.forEach((k) => { c[k] = Math.max(0, (c[k] || 0) + steps[k]); });
  return c;
}

/**
 * Plain counts from a stored counter document (missing or invalid fields read as 0), plus `closed: true` when the
 * retention clean-up has closed the item (`closed_at`): its totals are final and it takes no more reactions.
 */
export function countsFromDoc(data) {
  const c = zero();
  REACTION_KINDS.forEach((k) => { if (data && Number.isInteger(data[k]) && data[k] > 0) c[k] = data[k]; });
  if (data && (data.closed_at != null || data.closed === true)) c.closed = true;
  return c;
}

/**
 * Cast, switch or retract the caller's reaction in one transaction: read the caller's own ballot, then write the ballot
 * and the counter together. `fs` = { runTransaction, doc, increment, serverTimestamp } from firebase/firestore.
 * @returns {Promise<{ prev: string|null, next: string|null, steps: object }>}
 */
export async function submitReaction(fs, db, { itemId, uid, choice }) {
  if (!isReactableId(itemId)) throw new Error('This item does not take reactions');
  if (!REACTION_KINDS.includes(choice)) throw new Error('Unknown reaction');
  if (typeof uid !== 'string' || !uid) throw new Error('No visitor identity');
  const ballotRef = fs.doc(db, REACTIONS_COLLECTION, itemId, BALLOTS, uid);
  const counterRef = fs.doc(db, REACTIONS_COLLECTION, itemId);
  return fs.runTransaction(db, async (tx) => {
    const snap = await tx.get(ballotRef);
    const stored = snap.exists() ? snap.data().reaction : null;
    const prev = REACTION_KINDS.includes(stored) ? stored : null;
    const next = nextReaction(prev, choice);
    if (!snap.exists()) tx.set(ballotRef, { reaction: next, created: fs.serverTimestamp(), updated: fs.serverTimestamp() });
    else if (next) tx.update(ballotRef, { reaction: next, updated: fs.serverTimestamp() });
    else tx.delete(ballotRef);
    const steps = reactionSteps(prev, next);
    tx.set(counterRef, {
      like: fs.increment(steps.like), concerned: fs.increment(steps.concerned), dislike: fs.increment(steps.dislike), updated: fs.serverTimestamp(),
    }, { merge: true });
    return { prev, next, steps };
  });
}

/**
 * Counts for the given items: one 'in' query per 30 ids, so only stored counters are read (an item nobody reacted to
 * costs nothing beyond the query's minimum). `fs` = { collection, query, where, documentId, getDocs }.
 * @returns {Promise<Object<string, {like, concerned, dislike}>>} every requested id, zeros when none stored
 */
export async function fetchReactionCounts(fs, db, ids) {
  const wanted = [...new Set(ids.filter(isReactableId))];
  const out = {};
  wanted.forEach((id) => { out[id] = zero(); });
  for (let i = 0; i < wanted.length; i += IN_LIMIT) {
    const chunk = wanted.slice(i, i + IN_LIMIT);
    const snap = await fs.getDocs(fs.query(fs.collection(db, REACTIONS_COLLECTION), fs.where(fs.documentId(), 'in', chunk)));
    snap.forEach((d) => { if (out[d.id]) out[d.id] = countsFromDoc(d.data()); });
  }
  return out;
}

// ── browser storage (counts cache and this browser's own reactions; display only) ──────────────────────────────
const readJson = (storage, key) => {
  try { const v = storage && JSON.parse(storage.getItem(key) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; }
};
const writeJson = (storage, key, v) => { try { if (storage) storage.setItem(key, JSON.stringify(v)); } catch (_) { /* full or unavailable */ } };

/** @returns {{ fresh: Object<string, counts>, missing: string[] }} */
export function readCountsCache(storage, ids, now = Date.now()) {
  const all = readJson(storage, COUNTS_CACHE_KEY);
  const fresh = {};
  const missing = [];
  ids.filter(isReactableId).forEach((id) => {
    const e = all[id];
    if (e && Number.isFinite(e.t) && e.t <= now + 60000 && now - e.t <= COUNTS_TTL_MS) fresh[id] = countsFromDoc(e.c);
    else missing.push(id);
  });
  return { fresh, missing };
}

export function writeCountsCache(storage, counts, now = Date.now()) {
  const all = readJson(storage, COUNTS_CACHE_KEY);
  Object.entries(counts).forEach(([id, c]) => { if (isReactableId(id)) all[id] = { t: now, c: countsFromDoc(c) }; });
  const kept = Object.entries(all).filter(([, e]) => e && Number.isFinite(e.t) && now - e.t <= 24 * 3600 * 1000)
    .sort((a, b) => b[1].t - a[1].t).slice(0, COUNTS_CACHE_MAX);
  writeJson(storage, COUNTS_CACHE_KEY, Object.fromEntries(kept));
}

/** This browser's own reactions, remembered locally to highlight the buttons; the stored ballot is what counts. */
export function readMyReactions(storage) {
  const v = readJson(storage, MINE_KEY);
  return Object.fromEntries(Object.entries(v).filter(([id, r]) => isReactableId(id) && REACTION_KINDS.includes(r)));
}

export function writeMyReaction(storage, itemId, reaction) {
  const v = readMyReactions(storage);
  if (reaction) v[itemId] = reaction; else delete v[itemId];
  writeJson(storage, MINE_KEY, v);
}

/** Accessible name of a reaction button, e.g. "Like, 12 reactions" or "Concerned, 1 reaction, your reaction (…)". */
export function reactionAriaLabel(kind, count, mine) {
  const n = Number.isInteger(count) ? `, ${count} ${count === 1 ? 'reaction' : 'reactions'}` : '';
  return `${REACTION_INFO[kind].label}${n}${mine ? ', your reaction (select again to remove)' : ''}`;
}

export const REACTION_ERROR = 'Your reaction could not be saved. Please try again later.';

export const REACTIONS_NOTE = 'Visitor reactions are not a poll and do not represent Canadians: anyone can react, and a new browser or private window counts as a new visitor.';
export const REACTIONS_PRIVACY = `When you react, Firebase Authentication (Google) creates a random anonymous identifier for this browser. It is pseudonymous: it does not tell us who you are and is not proof of a unique person. Civic Voice stores your reaction with that identifier, the item and the server time; not your name, email, location or demographics. Google, as our service provider, processes technical data such as your IP address to provide sign-in and the database; we do not store it with your reaction. Select the same button again to remove your reaction. Individual reactions are deleted when the item leaves this page, and no later than about ${REACTIONS_RETENTION.ballotDeadlineDays} days after it was published; the item's totals are kept. If this browser's identifier is lost (for example after clearing site data), its reactions stay in the totals and can no longer be changed from the app. Reactions are shown as totals and may later contribute to aggregate statistical analysis, subject to applicable privacy review and consent.`;

export const REACTIONS_CLOSED = 'Reactions closed';

/** Shown with this browser's identifier (ReactionsNotice). */
export const REACTIONS_IDENTIFIER_HELP = 'Mention this identifier if you contact Civic Voice about your reactions. The identifier alone does not prove that the reactions are yours, so it is not enough to have them deleted or copied: such a request must be confirmed from this browser (see the Privacy Policy).';
export const REACTIONS_NO_IDENTIFIER = 'This browser has no reaction identifier: it has not reacted here, or its site data was cleared. Reactions made under an earlier identifier cannot be found from this browser.';

/** In-app Privacy Policy section (src/components/LegalPages.jsx), shown only when reactions are switched on. Mirrors CV-POL-001 §4.7, §12 and §14. */
export const REACTIONS_PRIVACY_POLICY = `If you choose to react to an official news item (Like, Concerned or Dislike), Firebase Authentication (Google) creates a random anonymous identifier for this browser. What Civic Voice stores: your reaction, the item, the server times it was made and last changed, and that identifier; and, for each item, totals that hold no identifier. What Google processes as our service provider: technical data such as your IP address and browser details, to provide sign-in and the database and to prevent abuse, under its own retention; Firebase keeps the anonymous account's creation and last-activity times. We do not store your name, email, location, demographics or IP address with a reaction, and we do not combine reactions with other information about you. The identifier is pseudonymous: it does not tell us who you are and it is not proof of a unique person. One person can have several identifiers (a private window, another browser or cleared site data), so totals are not one per person and are not a poll. We use reactions only to show totals, to keep one reaction per identifier per item, and to protect the feature from misuse. Retention: individual reactions are deleted when the item leaves the news page and no later than about ${REACTIONS_RETENTION.ballotDeadlineDays} days after it was published. The totals are kept, with a count of the final reactions by the date each was last changed; these hold no identifier and are not a day-by-day history. Anonymous accounts unused for about ${Math.round(REACTIONS_RETENTION.accountDeadlineDays / 30)} months are deleted. You can remove a reaction by selecting the same button again, from the same browser. Under "How reactions are recorded" on the news page you can view this browser's identifier. A request to delete or copy reactions must be confirmed from the browser that made them: the identifier alone is not enough, because anyone who has seen it could quote it. If the identifier is lost, earlier reactions stay in the totals and can no longer be changed or removed, because we cannot link them to you. Totals may later contribute to aggregate statistical analysis, subject to applicable privacy review and consent; profiling individuals, inferring political or other sensitive interests, personalised predictions or training AI models on reactions would require a separate privacy review and any necessary consent first.`;
