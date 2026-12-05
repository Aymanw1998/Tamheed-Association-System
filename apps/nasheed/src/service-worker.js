/* eslint-disable no-restricted-globals */
import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

// The nasheed site opens without internet (owner, 2026-12-03): the built
// site is kept here; a page is fetched fresh when there is a connection and
// falls back to the kept one when there is none. API answers and recordings
// are not kept here: the downloads (src/offline/store.js) hold what plays
// offline.
self.skipWaiting();
clientsClaim();

registerRoute(
  new NavigationRoute(async ({ request }) => {
    try {
      return await fetch(request);
    } catch {
      return (await matchPrecache("/index.html")) || Response.error();
    }
  }, { denylist: [/^\/api(\/|$)/i, /\/[^/?]+\.[^/]+$/] }),
);

// pdf.js (the «استيراد من ملف» screen only, 2026-12-05) is fetched when used,
// not downloaded by every visitor.
precacheAndRoute(self.__WB_MANIFEST.filter((entry) => !/pdfjs/.test(entry.url)));
cleanupOutdatedCaches();
