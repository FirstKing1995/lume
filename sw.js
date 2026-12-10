// Lume: rede primeiro para o app (pega atualizações), cache como reserva.
// Livros baixados ficam no cache "lume-livros", gravado pelo próprio app.
const APP = 'lume-app-v1'

self.addEventListener('install', e => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('lume-app-') && k !== APP).map(k => caches.delete(k))))
    .then(() => self.clients.claim())))

self.addEventListener('fetch', e => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== location.origin) return
  if (url.pathname.includes('/livros/')) {
    e.respondWith(caches.match(req, { cacheName: 'lume-livros' }).then(r => r || fetch(req)))
    return
  }
  e.respondWith((async () => {
    try {
      const resp = await fetch(req)
      if (resp.ok) {
        const c = await caches.open(APP)
        c.put(url.pathname.endsWith('catalogo.json') ? 'catalogo.json' : req, resp.clone())
      }
      return resp
    } catch {
      const c = await caches.open(APP)
      return (await c.match(req, { ignoreSearch: true }))
        || (url.pathname.endsWith('catalogo.json') ? c.match('catalogo.json') : undefined)
        || (req.mode === 'navigate' ? c.match('./') || c.match('index.html') : undefined)
        || Response.error()
    }
  })())
})
