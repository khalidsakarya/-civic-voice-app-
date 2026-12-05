/**
 * Small pure helpers shared by the Workbox service worker (src/service-worker.js) and the page's update controller
 * (src/swUpdate.js). No browser globals are read here; everything is passed in, so the helpers are unit-tested
 * directly (src/swShared.test.js).
 */

// The build is identified by its content-hashed entry bundle, e.g. "main.16250c20.js".
const BUILD_RE = /\/static\/js\/(main\.[0-9a-f]+\.js)(?:[?#]|$)/;

/** "https://host/static/js/main.16250c20.js" or "/static/js/main.16250c20.js" -> "main.16250c20.js"; else null. */
export function buildIdFromUrl(url) {
  if (typeof url !== 'string') return null;
  const m = url.match(BUILD_RE);
  return m ? m[1] : null;
}

/** The build id of a Workbox precache manifest (entries of { url, revision } or plain strings). */
export function buildIdFromManifest(entries) {
  if (!Array.isArray(entries)) return null;
  for (const entry of entries) {
    const id = buildIdFromUrl(typeof entry === 'string' ? entry : entry && entry.url);
    if (id) return id;
  }
  return null;
}

/** The build id of the JavaScript this page is actually running (from its <script> tags). */
export function buildIdFromDocument(doc) {
  const scripts = doc && doc.scripts;
  if (!scripts) return null;
  for (const script of Array.from(scripts)) {
    const id = buildIdFromUrl(script && script.src);
    if (id) return id;
  }
  return null;
}

export const NAVIGATION_TIMEOUT_MS = 4000;

/**
 * Network-first handler for page loads (navigations).
 *
 * Before: page loads were answered from the precached index.html, so a returning visitor ran the OLD build until the
 * new worker took over. Now the current index.html is fetched from the network; the precached shell is only used when
 * the network fails, answers with an error, or is slower than `timeoutMs` (offline use keeps working).
 *
 * @param {{ fetchFn: (request: any) => Promise<any>, matchShell: () => Promise<any>, timeoutMs?: number }} deps
 */
export function createNavigationHandler({ fetchFn, matchShell, timeoutMs = NAVIGATION_TIMEOUT_MS }) {
  return async ({ request }) => {
    let raw;
    try {
      raw = Promise.resolve(fetchFn(request));
    } catch (e) {
      raw = Promise.reject(e);
    }
    const network = raw.then((r) => (r && r.ok ? r : null), () => null);
    let timer = null;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    const fresh = await Promise.race([network, timeout]);
    clearTimeout(timer);
    if (fresh) return fresh;
    let shell = null;
    try {
      shell = await matchShell();
    } catch {
      shell = null;
    }
    if (shell) return shell;
    return raw; // no precached shell (not expected): behave as if there were no service worker
  };
}
