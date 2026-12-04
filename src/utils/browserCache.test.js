import { readCache, writeCache, removeCache, cachedFetch, browserStorage } from './browserCache';

const mem = () => {
  const m = {};
  return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } };
};
const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

describe('readCache / writeCache', () => {
  test('a fresh value is returned; an expired one only with allowStale', () => {
    const st = mem();
    writeCache(st, 'k', [1, 2], NOW);
    expect(readCache(st, 'k', { ttlMs: HOUR, now: NOW + 1000 })).toEqual([1, 2]);
    expect(readCache(st, 'k', { ttlMs: HOUR, now: NOW + HOUR + 1 })).toBeNull();
    expect(readCache(st, 'k', { ttlMs: HOUR, now: NOW + HOUR + 1, allowStale: true })).toEqual([1, 2]);
  });
  test('validation, bad JSON, future timestamps, missing storage and storage errors all yield null without throwing', () => {
    const st = mem();
    writeCache(st, 'k', { a: 1 }, NOW);
    expect(readCache(st, 'k', { ttlMs: HOUR, now: NOW, validate: Array.isArray })).toBeNull();
    st.m['cv_cache_v1:bad'] = '{nope';
    expect(readCache(st, 'bad', { ttlMs: HOUR, now: NOW })).toBeNull();
    writeCache(st, 'future', [1], NOW + 10 * 60 * 1000);
    expect(readCache(st, 'future', { ttlMs: HOUR, now: NOW })).toBeNull();
    expect(readCache(null, 'k', { ttlMs: HOUR })).toBeNull();
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('x'); } };
    expect(readCache(broken, 'k', { ttlMs: HOUR })).toBeNull();
    expect(() => writeCache(broken, 'k', 1)).not.toThrow();
    expect(() => removeCache(broken, 'k')).not.toThrow();
  });
  test('removeCache deletes the entry; keys are namespaced', () => {
    const st = mem();
    writeCache(st, 'vote_counts', { a: 1 }, NOW);
    expect(Object.keys(st.m)).toEqual(['cv_cache_v1:vote_counts']);
    removeCache(st, 'vote_counts');
    expect(readCache(st, 'vote_counts', { ttlMs: HOUR, now: NOW })).toBeNull();
  });
});

describe('cachedFetch: fresh cache -> network -> stale cache', () => {
  test('a fresh cache hit makes no network call', async () => {
    const st = mem();
    writeCache(st, 'k', ['cached'], NOW);
    const fetcher = jest.fn(async () => ['net']);
    const r = await cachedFetch({ storage: st, key: 'k', ttlMs: HOUR, fetcher, now: () => NOW + 1 });
    expect(r).toEqual({ value: ['cached'], source: 'cache' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  test('an expired cache is refreshed from the network and rewritten', async () => {
    const st = mem();
    writeCache(st, 'k', ['old'], NOW);
    const r = await cachedFetch({ storage: st, key: 'k', ttlMs: HOUR, fetcher: async () => ['new'], now: () => NOW + 2 * HOUR });
    expect(r).toEqual({ value: ['new'], source: 'network' });
    expect(readCache(st, 'k', { ttlMs: HOUR, now: NOW + 2 * HOUR })).toEqual(['new']);
  });
  test('a failing or unusable network read falls back to the stale copy (e.g. quota exhausted)', async () => {
    const st = mem();
    writeCache(st, 'k', ['old'], NOW);
    const failing = await cachedFetch({ storage: st, key: 'k', ttlMs: HOUR, fetcher: async () => { throw new Error('429'); }, now: () => NOW + 5 * HOUR });
    expect(failing).toEqual({ value: ['old'], source: 'stale' });
    const empty = await cachedFetch({ storage: st, key: 'k', ttlMs: HOUR, fetcher: async () => [], validate: (v) => Array.isArray(v) && v.length > 0, now: () => NOW + 5 * HOUR });
    expect(empty).toEqual({ value: ['old'], source: 'stale' });
  });
  test('with no cache and a failing network the result is empty, never an exception', async () => {
    const r = await cachedFetch({ storage: mem(), key: 'k', ttlMs: HOUR, fetcher: async () => { throw new Error('down'); } });
    expect(r).toEqual({ value: null, source: 'none' });
    const r2 = await cachedFetch({ storage: null, key: 'k', ttlMs: HOUR, fetcher: async () => [1] });
    expect(r2).toEqual({ value: [1], source: 'network' });
  });
  test('browserStorage returns localStorage under jsdom', () => {
    expect(browserStorage()).toBe(window.localStorage);
  });
});
