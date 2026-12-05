/**
 * Read-only, per-run Firestore query cache for the read-only ingestions.
 *
 * Several ingestions issue the same queries (for example `members where jurisdiction == 'CA'`, `vote_counts`, the
 * `politicianId` field of `citizen_votes`). Wrapping the Admin Firestore handle with this cache makes each distinct query
 * cost its reads once per run. The wrapper exposes only collection(...).where(...).select(...).get(): it has no doc(),
 * set(), update(), add(), delete() or batch(), so code using it cannot write.
 *
 * A Firestore quota error (gRPC code 8, RESOURCE_EXHAUSTED) is rethrown as FirestoreQuotaError so the caller can stop
 * the whole run instead of trying the remaining sources.
 */

'use strict';

class FirestoreQuotaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FirestoreQuotaError';
    this.code = 'FIRESTORE_QUOTA';
  }
}

function isQuotaError(err) {
  if (!err) return false;
  if (err instanceof FirestoreQuotaError || err.code === 'FIRESTORE_QUOTA') return true;
  return err.code === 8 || /RESOURCE_EXHAUSTED|quota exceeded/i.test(String(err.message || err));
}

/**
 * @param {object} db Admin Firestore instance (only collection() is used)
 * @returns {{ db: object, stats: { queries: number, cacheHits: number, documentsRead: number, estimatedReads: number } }}
 */
function createReadCache(db) {
  if (!db || typeof db.collection !== 'function') throw new Error('createReadCache needs a Firestore instance.');
  const cache = new Map();
  const stats = { queries: 0, cacheHits: 0, documentsRead: 0, estimatedReads: 0 };
  const wrap = (query, key) => ({
    where: (field, op, value) => wrap(query.where(field, op, value), `${key}|where:${field}${op}${JSON.stringify(value)}`),
    select: (...fields) => wrap(query.select(...fields), `${key}|select:${fields.join(',')}`),
    get: async () => {
      if (cache.has(key)) { stats.cacheHits += 1; return cache.get(key); }
      let snap;
      try {
        snap = await query.get();
      } catch (err) {
        if (isQuotaError(err)) throw new FirestoreQuotaError(`Firestore quota exhausted (${String(err.message || err).slice(0, 120)}). The run stopped; nothing was written.`);
        throw err;
      }
      stats.queries += 1;
      stats.documentsRead += snap.size;
      stats.estimatedReads += Math.max(1, snap.size); // an empty query result is billed as one read
      cache.set(key, snap);
      return snap;
    },
  });
  return { db: { collection: (name) => wrap(db.collection(name), `collection:${name}`) }, stats };
}

module.exports = { FirestoreQuotaError, isQuotaError, createReadCache };
