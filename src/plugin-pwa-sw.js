/* Plugin PWA · install preview. No page, API, form or account caching. */
'use strict';

const base = self.registration.scope;
const bucket = 'plugin-pwa:install:v1:' + base;
const resources = new Set(['manifest.webmanifest', 'plugin-pwa-192.png', 'plugin-pwa-512.png']
    .map(path => new URL(path, base).href));

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET' || !resources.has(request.url)) return;
    event.respondWith((async () => {
        try {
            const stored = await caches.match(request.url, {cacheName: bucket});
            if (stored) return stored;
        } catch { /* Storage might be blocked or evicted. */ }
        return fetch(request);
    })());
});
