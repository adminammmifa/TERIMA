/* Service worker TERIMA: menyimpan halaman pembuka supaya aplikasi bisa dipasang
   dan tetap menampilkan layar pembuka saat sinyal hilang.
   Data aplikasi (Google Apps Script) TIDAK disimpan di sini. */
var CACHE = 'terima-v3';
var FILES = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png',
             './icon-maskable-512.png', './apple-touch-icon.png', './favicon.png', './scanner.js'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }));
  self.clients.claim();
});

self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin || e.request.method !== 'GET') return;   // Google tidak disentuh
  e.respondWith(
    fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      return res;
    }).catch(function () {
      return caches.match(e.request).then(function (r) { return r || caches.match('./index.html'); });
    })
  );
});
