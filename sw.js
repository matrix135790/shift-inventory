/* A service worker is one classic script with no page to share its scope with, so its top-level
   declarations are the worker's own globals. */
/* eslint-disable no-implicit-globals */
var CACHE = 'shift-inv-v16';
var ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
  './apple-touch-icon.png',
];
self.addEventListener('install', function (e) {
  e.waitUntil(
    caches
      .open(CACHE)
      .then(function (c) {
        return c.addAll(ASSETS);
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});
self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches
      .keys()
      .then(function (ks) {
        return Promise.all(
          ks
            .filter(function (k) {
              return k !== CACHE;
            })
            .map(function (k) {
              return caches.delete(k);
            })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req.url, { cache: 'no-cache' })
        .then(function (res) {
          if (res && res.ok) {
            var cp = res.clone();
            return caches
              .open(CACHE)
              .then(function (c) {
                return c.put('./index.html', cp);
              })
              .then(function () {
                return res;
              });
          }
          /* A 4xx/5xx from the server is not the app: open the copy already on the phone instead. */
          return caches.match('./index.html').then(function (hit) {
            return hit || res;
          });
        })
        .catch(function () {
          return caches.match('./index.html').then(function (hit) {
            return hit || caches.match('./');
          });
        })
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok && req.url.indexOf(self.location.origin) === 0) {
          var cp = res.clone();
          caches.open(CACHE).then(function (c) {
            c.put(req, cp);
          });
        }
        return res;
      });
    })
  );
});
