/**
 * Public (shared) MP vote totals for display, read from the `vote_counts` aggregates the app already loads (and caches for
 * 10 minutes) into `firestoreVoteCounts`, keyed by each MP's explicit voteId. The visitor's own selection is separate and
 * comes from their browser. No Firestore reads happen here.
 *
 * Double counting is avoided by design: the shared totals are the only numbers shown, and `submitVote` already applies the
 * visitor's vote to `firestoreVoteCounts` once, optimistically; the browser-local tallies are no longer displayed.
 */

/** @returns {{ available: boolean, support: number|null, concerned: number|null, oppose: number|null }} */
export function sharedVoteCounts(voteCounts, status, voteId) {
  if (status !== 'ready') return { available: false, support: null, concerned: null, oppose: null };
  const c = (voteCounts && voteId && voteCounts[voteId]) || {};
  const n = (k) => (Number.isFinite(c[k]) && c[k] > 0 ? c[k] : 0);
  return { available: true, support: n('support'), concerned: n('concerned'), oppose: n('oppose') };
}

/** "–" when the shared totals could not be loaded (distinct from a genuine 0). */
export const displayCount = (n) => (n == null ? '–' : n.toLocaleString());

export const SHARED_COUNTS_UNAVAILABLE = 'Shared vote totals are temporarily unavailable';
