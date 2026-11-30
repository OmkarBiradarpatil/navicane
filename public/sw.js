// Navicane service worker — offline app shell (network-first, cache fallback).
const CACHE = 'navicane-v1'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone()
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {})
        return res
      })
      .catch(async () => {
        const cached = await caches.match(req)
        return cached || caches.match('./index.html')
      })
  )
})
