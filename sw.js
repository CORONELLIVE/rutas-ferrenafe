const cacheName = 'ferre-rutas-v4';
const files = ['./','./index.html','./estilo.css','./leaflet.css','./leaflet.js','./mapa.js','./app.js','./google-config.js'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(key => key.startsWith('ferre-rutas-') && key !== cacheName).map(key => caches.delete(key)))
  ).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin || event.request.method !== 'GET') return;
  if (!files.some(file => new URL(file, self.registration.scope).pathname === url.pathname)) return;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(event.request, {ignoreSearch:true})) || fetch(event.request)));
});


