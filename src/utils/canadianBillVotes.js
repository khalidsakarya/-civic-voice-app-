/**
 * The visitor's own civic vote on each Canadian bill (support / concerned / oppose), kept in this browser so the choice
 * survives reloads and every click is sent to Firestore as a correct step: a first vote (+1), a switch (-1 / +1) or a
 * retraction (-1). Vote identifiers and the shared submitVote write are unchanged.
 */

export const CA_BILL_VOTES_KEY = 'cvCaBillVotes';
export const CA_BILL_VOTE_TYPES = ['support', 'concerned', 'oppose'];

const isType = (v) => CA_BILL_VOTE_TYPES.includes(v);

/** { [billId]: voteType } from storage; anything malformed is dropped. */
export function loadCaBillVotes(storage) {
  try {
    const raw = storage && storage.getItem(CA_BILL_VOTES_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([id, v]) => typeof id === 'string' && id && isType(v)));
  } catch (_) {
    return {};
  }
}

export function saveCaBillVotes(storage, votes) {
  try { if (storage) storage.setItem(CA_BILL_VOTES_KEY, JSON.stringify(votes)); } catch (_) { /* storage full or disabled */ }
}

/**
 * What a click on `clicked` does given the stored choice: 'remove' or the current choice clears it; another type selects it.
 * `changed` is false when nothing should be written (e.g. 'remove' with no vote).
 */
export function nextCaBillVote(current, clicked) {
  const prev = isType(current) ? current : null;
  const next = clicked === prev || !isType(clicked) ? null : clicked;
  return { prev, next, changed: prev !== next };
}
