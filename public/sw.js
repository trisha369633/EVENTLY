const CACHE_NAME = 'evently-static-v1'
const CACHE_PREFIX = 'evently-static-'
const MAX_CACHE_ENTRIES = 100
const SAME_ORIGIN_STATIC_PATHS = [
  /^\/assets\/.+\.(?:js|css|woff2?|ttf|otf|eot|svg|png|jpe?g|webp|ico)$/i,
  /^\/(?:favicon-64x64\.png|icons\.svg|manifest\.webmanifest|apple-touch-icon\.png|pwa-(?:192x192|512x512|maskable-512x512)\.png)$/i,
]

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys()
    await Promise.all(cacheNames
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

function isStaticAsset(url) {
  if (url.origin === self.location.origin) {
    return SAME_ORIGIN_STATIC_PATHS.some((path) => path.test(url.pathname))
  }
  if (url.hostname === 'fonts.googleapis.com') return url.pathname === '/css2'
  if (url.hostname === 'fonts.gstatic.com') return /\.woff2?$/i.test(url.pathname)
  return false
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (!['http:', 'https:'].includes(url.protocol)) return
  if (url.hostname === 'supabase.co' || url.hostname.endsWith('.supabase.co')) return
  if (request.headers.has('authorization') || !isStaticAsset(url)) return

  event.respondWith((async () => {
    let cache
    try {
      cache = await caches.open(CACHE_NAME)
      const cachedResponse = await cache.match(request)
      if (cachedResponse) return cachedResponse
    } catch (error) {
      console.warn('Static asset cache is unavailable; using the network.', error)
      return fetch(request)
    }

    const response = await fetch(request)
    if (response.ok || response.type === 'opaque') {
      try {
        await cache.put(request, response.clone())
        const cachedRequests = await cache.keys()
        if (cachedRequests.length > MAX_CACHE_ENTRIES) {
          await Promise.all(cachedRequests
            .slice(0, cachedRequests.length - MAX_CACHE_ENTRIES)
            .map((cachedRequest) => cache.delete(cachedRequest)))
        }
      } catch (error) {
        console.warn('Static asset cache could not be updated.', error)
      }
    }
    return response
  })())
})
