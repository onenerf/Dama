// Funciona sem internet: guarda os arquivos do app no aparelho.
const C = 'dama-v10', FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k))))); self.clients.claim(); });
// Cabeçalhos que liberam a memória compartilhada (vários núcleos do celular pensando juntos na mesma tabela).
const iso = r => { if (!r || r.status === 0 || r.type === 'opaque') return r; const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin'); return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h }); };
self.addEventListener('fetch', e => { if (e.request.method !== 'GET') return; e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return iso(r); }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')).then(iso))); });
