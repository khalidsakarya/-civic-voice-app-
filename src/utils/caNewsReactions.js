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

/** Plain counts from a stored counter document (missing or invalid fields read as 0). */
export function countsFromDoc(data) {
  const c = zero();
  REACTION_KINDS.forEach((k) => { if (data && Number.isInteger(data[k]) && data[k] > 0) c[k] = data[k]; });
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
export const REACTIONS_PRIVACY = 'When you react, Firebase Authentication (Google) creates a random anonymous identifier for this browser. It is pseudonymous: it does not tell us who you are and is not proof of a unique person. Civic Voice stores your reaction with that identifier and the time; not your name, email, location or demographics. Select the same button again to remove your reaction; if this browser\'s identifier is lost (for example after clearing site data), earlier reactions stay in the totals and can no longer be changed. Reactions are shown as totals and may later contribute to aggregate statistical analysis, subject to applicable privacy review and consent.';

/** In-app Privacy Policy section (src/components/LegalPages.jsx), shown only when reactions are switched on. Mirrors CV-POL-001 §4.7. */
export const REACTIONS_PRIVACY_POLICY = 'If you choose to react to an official news item (Like, Concerned or Dislike), Firebase Authentication (Google) creates a random anonymous identifier for this browser, and we store your reaction with that identifier, the item and the time. The identifier is pseudonymous: it does not tell us who you are and it is not proof of a unique person. Anyone can react and one person can have several identifiers (a private window, another browser or cleared site data), so totals are not one per person and are not a poll. We do not store your name, email, location, demographics or IP address with a reaction, and we do not combine reactions with other information about you. We use reactions only to show totals and to keep one reaction per identifier per item. Totals may later contribute to aggregate statistical analysis, subject to applicable privacy review and consent; profiling individuals, inferring sensitive interests or training AI models on reactions would require a separate privacy review and any necessary consent first. Select the same button again to remove your reaction. If this browser\'s identifier is lost, earlier reactions stay in the totals and can no longer be changed or removed, because we cannot link them to you.';
