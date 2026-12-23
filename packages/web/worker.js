// Only static bundle files are cached. Profile data never enters Cache Storage.
const scope = self.registration.scope
const files = new Set(assets.map(path => new URL(path, scope).href))
self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(assets)))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('aura-shell-') && key !== version) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  const target = url.origin + url.pathname === scope ? new URL('index.html', scope).href : url.href
  if (!files.has(target)) return
  event.respondWith(caches.open(version).then(async cache => (await cache.match(target)) ?? fetch(event.request)))
})
