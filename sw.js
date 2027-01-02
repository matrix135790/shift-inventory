/* A service worker is one classic script with no page to share its scope with, so its top-level
   declarations are the worker's own globals. */
/* eslint-disable no-implicit-globals */
var CACHE = 'shift-inv-v21';
/* How long the network gets to answer a navigation before the copy already on the phone opens the
   app instead. A dead connection, a captive portal or one bar of signal in the shop can hold a
   request open far longer than anyone waits for an app to open, so the cached page wins after this
   and the slow answer refreshes the cache in the background for the next time. */
var NETWORK_WAIT_MS = 2500;
var ASSETS = [
  './',
  './index.html',
  './app.js',
  './sync.js',
  './analytics.js',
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

/* The page as it was the last time it opened with a network. */
function cachedPage() {
  return caches.match('./index.html').then(function (hit) {
    return hit || caches.match('./');
  });
}

/* The page from the network, stored for the next open. Resolves to null when the network gives
   nothing usable, and is not cancelled when the wait above has already picked the cached copy, so
   a slow answer still refreshes what is on the phone. */
function networkPage(req) {
  return fetch(req.url, { cache: 'no-cache' })
    .then(function (res) {
      /* A 4xx/5xx from the server is not the app: open the copy already on the phone instead. */
      if (!res || !res.ok) return null;
      var cp = res.clone();
      return caches
        .open(CACHE)
        .then(function (c) {
          return c.put('./index.html', cp);
        })
        .then(function () {
          return res;
        });
    })
    .catch(function () {
      return null;
    });
}

/* Opening the app: the network and the phone's copy race, and whichever is ready first opens the app.
   With no cached copy yet, the network is the only answer, so the wait is harmless. */
function openApp(req) {
  return new Promise(function (resolve) {
    var answered = false;
    var timer = setTimeout(function () {
      cachedPage().then(function (hit) {
        if (answered || !hit) return;
        answered = true;
        resolve(hit);
      });
    }, NETWORK_WAIT_MS);
    networkPage(req).then(function (res) {
      clearTimeout(timer);
      if (answered) return;
      answered = true;
      if (res) {
        resolve(res);
        return;
      }
      cachedPage().then(function (hit) {
        resolve(hit || Response.error());
      });
    });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    e.respondWith(openApp(req));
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
