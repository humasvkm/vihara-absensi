const CACHE_VERSION = 'vkm-absensi-v2';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;

const PRECACHE_ASSETS = [
  '/',
  '/daftar',
  '/admin',
  '/presentasi',
  '/manifest.json',
  '/icon-192.png',
  '/VKM%20LOGO.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(ASSET_CACHE).then(async (cache) => {
      for (const asset of PRECACHE_ASSETS) {
        try {
          await cache.add(asset);
        } catch {
          // Abaikan aset yang gagal saat precache agar install tidak batal
        }
      }
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames
          .filter((name) => name !== SHELL_CACHE && name !== ASSET_CACHE)
          .map((name) => caches.delete(name))
      )
    )
  );
  self.clients.claim();
});

const isStaticAsset = (url) =>
  url.origin === self.location.origin &&
  /\.(png|jpg|jpeg|webp|svg|ico|woff2?|css|js)$/i.test(url.pathname);

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return;

  // Navigasi halaman: network-first agar rilis baru cepat tampil
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const copy = networkResponse.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          const fallbackRoot = await caches.match('/');
          if (fallbackRoot) return fallbackRoot;
          return new Response(
            '<!doctype html><html lang="id"><meta charset="utf-8"><title>Offline — Vihara Karuna Mukti</title><body style="font-family:system-ui,sans-serif;background:#F4F7F5;color:#5B7060;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center"><div><h2>Koneksi Sedang Terputus</h2><p>Buka kembali halaman absensi setelah jaringan aktif, atau gunakan data yang sudah tersimpan di perangkat.</p></div></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        })
    );
    return;
  }

  // Aset statis: cache-first dengan pembaruan ringan di latar belakang
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(ASSET_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      })
    );
  }
});
