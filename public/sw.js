// P1152 — kill switch for the old portal's service worker. Leave this file here for good.
//
// Until P662 (Sep 30 2026) the portal was a PWA: vite-plugin-pwa registered /sw.js (Workbox,
// generateSW), which answered every page load from its own saved copy of the app. P662 dropped
// the worker but left nothing at /sw.js, so the SPA fallback answered with index.html. A browser
// that still had the old worker asked for /sw.js, got HTML, the update failed, and it kept
// showing the old saved portal ("Username or email") forever.
//
// This file is the update those browsers are waiting for. It takes over at once, throws away
// every saved copy, removes itself, and reloads any open portal tab onto the live site.
// No fetch handler: while it runs, everything goes straight to the network.
self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys()
      await Promise.all(keys.map((k) => caches.delete(k)))
    } catch { /* nothing saved, or no cache access */ }
    try {
      await self.registration.unregister()
    } catch { /* already gone */ }
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // A tab this worker doesn't control can't be navigated; skip it (it has no old worker either).
    await Promise.all(tabs.map((tab) => Promise.resolve().then(() => tab.navigate(tab.url)).catch(() => null)))
  })())
})
