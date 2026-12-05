/* eslint-disable no-restricted-globals */
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { buildIdFromManifest, createNavigationHandler } from './swShared';

clientsClaim();

// The webpack build assets (CRA injects the manifest list here at build time)
const PRECACHE_MANIFEST = self.__WB_MANIFEST;
// The build this worker holds, e.g. "main.16250c20.js". The page asks for it (GET_BUILD_ID) so it does not offer an
// update it is already running.
const BUILD_ID = buildIdFromManifest(PRECACHE_MANIFEST);
const SHELL_URL = process.env.PUBLIC_URL + '/index.html';

// Page loads (SPA navigations, including "/") are network-first: the current deployment's index.html is used, and the
// precached shell only when offline, on an error, or after a 4 s timeout. Registered BEFORE precacheAndRoute so that
// the precache route does not answer "/" with an old index.html.
const fileExtensionRegexp = new RegExp('/[^/?]+\\.[^/]+$');
registerRoute(
  ({ request, url }) => {
    if (request.mode !== 'navigate') return false;
    if (url.pathname.startsWith('/_')) return false;
    if (url.pathname.match(fileExtensionRegexp)) return false;
    return true;
  },
  createNavigationHandler({ fetchFn: (request) => fetch(request), matchShell: () => matchPrecache(SHELL_URL) })
);

// Precache the build assets (content-hashed JS/CSS, used offline and by the fallback shell)
precacheAndRoute(PRECACHE_MANIFEST);

// Cache images with a Cache First strategy
registerRoute(
  ({ url }) =>
    url.origin === self.location.origin &&
    (url.pathname.endsWith('.png') || url.pathname.endsWith('.ico')),
  new CacheFirst({
    cacheName: 'civic-voice-images',
    plugins: [
      new ExpirationPlugin({ maxEntries: 50, maxAgeSeconds: 30 * 24 * 60 * 60 }),
    ],
  })
);

// SKIP_WAITING: sent by the page only after the visitor clicks "Refresh" (src/swUpdate.js).
// GET_BUILD_ID: answers which build this worker holds, on the MessageChannel port the page supplied.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data && event.data.type === 'GET_BUILD_ID' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ buildId: BUILD_ID });
  }
});
