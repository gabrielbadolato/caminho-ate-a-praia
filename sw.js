/* Modo offline: tenta a rede primeiro (para pegar versão nova) e cai na cópia guardada quando não há sinal. */
const CACHE = 'caminho-praia-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  // as consultas ao Fogo Cruzado não passam pela cópia offline
  if (e.request.method !== 'GET' || new URL(e.request.url).hostname.endsWith('fogocruzado.org.br')) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r && (r.ok || r.type === 'opaque')) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
