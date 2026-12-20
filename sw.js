// Service worker: guarda os arquivos do app para funcionar offline
const VERSAO = 'carteira-v1.3';
const ARQUIVOS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/store.js', 'js/util.js', 'js/calc.js', 'js/api.js', 'js/drive.js',
  'js/ui.js', 'js/screens.js', 'js/forms.js', 'js/config.js', 'js/export.js', 'js/importar.js', 'js/perf.js', 'js/carteira.js', 'js/detalhes.js', 'js/valuation.js',
  'vendor/chart.umd.min.js', 'vendor/xlsx.mini.min.js', 'data/base_dividendos.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // APIs externas: sempre rede
  // arquivos do app: responde do cache e atualiza em segundo plano
  e.respondWith(
    caches.open(VERSAO).then(async (cache) => {
      const emCache = await cache.match(e.request, { ignoreSearch: true });
      const daRede = fetch(e.request.mode === 'navigate' ? e.request.url : e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) cache.put(e.request, r.clone()); return r; }).catch(() => null);
      return emCache || (await daRede) || (e.request.mode === 'navigate' ? cache.match('index.html') : Response.error());
    })
  );
});
