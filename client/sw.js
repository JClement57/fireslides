// Keeps the app's own files on the device so it opens without a connection. Songs are kept separately, in src/library.ts.
const CACHE = 'app-__ID__';
const FILES = ['__FILES__'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([new Request('/', { cache: 'reload' }), ...FILES])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') e.respondWith(page(e.request));
  else if (url.pathname.startsWith('/assets/')) e.respondWith(caches.match(e.request).then((r) => r ?? keep(e.request)));
});

/** Fetch a part of the app that is not needed by everyone, and keep it for next time. */
async function keep(request) {
  const r = await fetch(request);
  if (r.ok) { const c = await caches.open(CACHE); await c.put(request, r.clone()).catch(() => {}); }
  return r;
}

/** The newest version if the server answers soon, otherwise the saved one. */
async function page(request) {
  const saved = await caches.match('/');
  if (!saved) return fetch(request);
  const late = new Promise((ok) => setTimeout(ok, 3000, saved));
  const fresh = fetch(request).then((r) => (r.ok ? r : saved), () => saved);
  return Promise.race([fresh, late]);
}
