import { buildIdFromDocument, buildIdFromManifest, buildIdFromUrl, createNavigationHandler, NAVIGATION_TIMEOUT_MS } from './swShared';

// Pure tests: fake fetch / precache lookups, no service worker, no network.

describe('build ids', () => {
  test('the build is identified by its content-hashed entry bundle, from absolute or relative URLs', () => {
    expect(buildIdFromUrl('https://civic-voice-app.vercel.app/static/js/main.16250c20.js')).toBe('main.16250c20.js');
    expect(buildIdFromUrl('/static/js/main.7c2da7dd.js?x=1')).toBe('main.7c2da7dd.js');
    expect(buildIdFromUrl('/static/js/453.abc123.chunk.js')).toBeNull();
    expect(buildIdFromUrl(undefined)).toBeNull();
  });

  test('the worker reads it from its precache manifest; the page from its own script tags', () => {
    const manifest = [{ url: '/index.html', revision: 'r1' }, { url: '/static/css/main.aa11.css', revision: null }, { url: '/static/js/main.bb22.js', revision: null }];
    expect(buildIdFromManifest(manifest)).toBe('main.bb22.js');
    expect(buildIdFromManifest(undefined)).toBeNull();
    const doc = { scripts: [{ src: '' }, { src: 'https://x.test/static/js/main.bb22.js' }] };
    expect(buildIdFromDocument(doc)).toBe('main.bb22.js');
    expect(buildIdFromDocument(null)).toBeNull();
    expect(buildIdFromDocument(new EventTarget())).toBeNull();
  });
});

describe('network-first page loads', () => {
  const request = { url: 'https://civic-voice-app.vercel.app/', mode: 'navigate' };
  const fresh = { ok: true, body: 'current index.html' };
  const shell = { ok: true, body: 'precached index.html' };

  test('online: the current index.html from the network is used, not the precached one', async () => {
    const matchShell = jest.fn(async () => shell);
    const handler = createNavigationHandler({ fetchFn: jest.fn(async () => fresh), matchShell });
    await expect(handler({ request })).resolves.toBe(fresh);
    expect(matchShell).not.toHaveBeenCalled();
  });

  test('offline (fetch rejects) or an error response: the precached shell is used, so the app still opens', async () => {
    const offline = createNavigationHandler({ fetchFn: () => Promise.reject(new TypeError('Failed to fetch')), matchShell: async () => shell });
    await expect(offline({ request })).resolves.toBe(shell);
    const failing = createNavigationHandler({ fetchFn: async () => ({ ok: false, status: 503 }), matchShell: async () => shell });
    await expect(failing({ request })).resolves.toBe(shell);
  });

  test('a network slower than the timeout falls back to the precached shell', async () => {
    jest.useFakeTimers();
    try {
      const handler = createNavigationHandler({ fetchFn: () => new Promise(() => {}), matchShell: async () => shell });
      const pending = handler({ request });
      jest.advanceTimersByTime(NAVIGATION_TIMEOUT_MS + 1);
      await expect(pending).resolves.toBe(shell);
    } finally {
      jest.useRealTimers();
    }
  });

  test('no precached shell: the network answer is returned as it is (as without a service worker)', async () => {
    const notFound = { ok: false, status: 404 };
    const handler = createNavigationHandler({ fetchFn: async () => notFound, matchShell: async () => undefined });
    await expect(handler({ request })).resolves.toBe(notFound);
  });
});
