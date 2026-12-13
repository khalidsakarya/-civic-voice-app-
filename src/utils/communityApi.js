/**
 * Browser client for the Civic Voice community API (Stage 2, Canada). Every call sends the signed-in person's Firebase ID
 * token; the server decides everything (invitation, membership, limits). Nothing here writes to Firestore.
 */
import { ELIGIBILITY_VERSION } from './communityAuth';

export class CommunityApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = extra.fields || null;
    this.retryAfterSeconds = extra.retry_after_seconds || null;
  }
}

const NETWORK_MESSAGE = 'Network problem. Check your connection and try again.';

/* global globalThis */
const defaultCrypto = () => (typeof globalThis !== 'undefined' && globalThis.crypto) || (typeof window !== 'undefined' && window.crypto) || null;

/**
 * A key for one draft, reused when the same draft is retried so it is never saved twice. It only has to be unique among
 * one person's own drafts (the server combines it with their account), so the last fallback needs no strong randomness.
 */
export function newIdempotencyKey(cryptoImpl = defaultCrypto()) {
  if (cryptoImpl && typeof cryptoImpl.randomUUID === 'function') return cryptoImpl.randomUUID();
  if (cryptoImpl && typeof cryptoImpl.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoImpl.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** The request body for a draft from the Create form (see src/utils/communityPetitions.js). */
export function submissionBody(type, draft) {
  const body = { kind: type, title: draft.title, description: draft.description, topic: draft.topic };
  if (type === 'petition') {
    body.addressee = draft.addressee;
    body.requestedAction = draft.requestedAction;
  }
  return body;
}

export function createCommunityApi({ getIdToken, fetchImpl = (...a) => window.fetch(...a), base = '/api/community' }) {
  async function request(path, { method = 'GET', body, headers = {} } = {}) {
    const token = await getIdToken();
    if (!token) throw new CommunityApiError(401, 'sign_in_required', 'Sign in to continue.');
    let res;
    try {
      res = await fetchImpl(`${base}/${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
        cache: 'no-store',
      });
    } catch (_) {
      throw new CommunityApiError(0, 'network', NETWORK_MESSAGE);
    }
    let data = null;
    try { data = await res.json(); } catch (_) { /* not JSON */ }
    if (!res.ok) {
      const e = (data && data.error) || {};
      throw new CommunityApiError(res.status, e.code || 'error', e.message || 'Something went wrong. Try again in a moment.', e);
    }
    return data;
  }

  return {
    me: () => request('me'),
    join: () => request('join', { method: 'POST', body: { age_ack: true, rules_ack: true, eligibility_version: ELIGIBILITY_VERSION } }),
    submit: (type, draft, idempotencyKey) => request('submit', {
      method: 'POST', body: submissionBody(type, draft), headers: { 'Idempotency-Key': idempotencyKey },
    }),
  };
}

export const SUBMISSION_STATUS_TEXT = Object.freeze({
  pending_screening: 'Waiting for review',
  pending_review: 'Waiting for review',
  approved: 'Approved and published',
  declined: 'Not published',
});
