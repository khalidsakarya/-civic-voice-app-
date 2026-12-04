/**
 * Small browser cache for public, read-only Firestore datasets (no personal data). It saves Firestore reads on the free
 * daily quota and keeps the app useful when Firestore cannot be read: a fresh copy is reused, otherwise the network is
 * tried, and if that fails (or returns nothing usable) a stale copy is used instead of nothing.
 *
 * Values must be plain JSON (no Firestore Timestamp objects). Every storage error is swallowed: the app works without it.
 */

const PREFIX = 'cv_cache_v1:';

/** @returns the cached value, or null when absent, expired (unless allowStale), invalid or unreadable. */
export function readCache(storage, key, { ttlMs, now = Date.now(), allowStale = false, validate = () => true } = {}) {
  try {
    const raw = storage && storage.getItem(PREFIX + key);
    if (!raw) return null;
    const { t, v } = JSON.parse(raw);
    if (!Number.isFinite(t) || t > now + 60 * 1000) return null; // a future timestamp is not trusted
    if (!allowStale && Number.isFinite(ttlMs) && now - t > ttlMs) return null;
    return validate(v) ? v : null;
  } catch (_) {
    return null;
  }
}

export function writeCache(storage, key, value, now = Date.now()) {
  try {
    if (storage) storage.setItem(PREFIX + key, JSON.stringify({ t: now, v: value }));
  } catch (_) { /* storage full or unavailable */ }
}

export function removeCache(storage, key) {
  try {
    if (storage) storage.removeItem(PREFIX + key);
  } catch (_) { /* ignore */ }
}

/**
 * Fresh cache -> network -> stale cache.
 * @returns {Promise<{ value: any, source: 'cache'|'network'|'stale'|'none' }>}
 */
export async function cachedFetch({ storage, key, ttlMs, fetcher, validate = () => true, now = () => Date.now() }) {
  const fresh = readCache(storage, key, { ttlMs, now: now(), validate });
  if (fresh !== null) return { value: fresh, source: 'cache' };
  let networkValue = null;
  try {
    networkValue = await fetcher();
  } catch (_) {
    networkValue = null;
  }
  if (networkValue != null && validate(networkValue)) {
    writeCache(storage, key, networkValue, now());
    return { value: networkValue, source: 'network' };
  }
  const stale = readCache(storage, key, { ttlMs, now: now(), allowStale: true, validate });
  if (stale !== null) return { value: stale, source: 'stale' };
  return { value: networkValue, source: 'none' };
}

/** The browser's localStorage, or null where it is unavailable (private mode, tests without jsdom, etc.). */
export function browserStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch (_) {
    return null;
  }
}
