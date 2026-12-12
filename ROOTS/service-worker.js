/* ROOTS service worker — offline-first shell, fresh data */
const VERSION = 'roots-v60';
const SHELL      = `${VERSION}-shell`;
const RUNTIME    = `${VERSION}-runtime`;
const IMAGES     = `${VERSION}-images`;

const SHELL_ASSETS = [
  './',
  'index.html',
  'reunion-countdown.html',
  'directory.html',
  'onboard.html',
  'profile.html',
  'account.html',
  'admin.html',
  'game/',
  'game/index.html',
  'game/game.css',
  'game/game.js',
  'game/admin.html',
  'game/admin.js',
  'games/',
  'games/index.html',
  'games/portal.css',
  'games/portal.js',
  'games/music-quiz/',
  'games/music-quiz/index.html',
  'games/music-quiz/music-quiz.css',
  'games/music-quiz/music-quiz.js',
  'games/democracy-chess/',
  'games/democracy-chess/index.html',
  'games/democracy-chess/chess.css',
  'games/democracy-chess/chess.js',
  'css/style.css',
  'css/preferences.css',
  'js/preferences.js',
  'css/account.css',
  'js/app.js',
  'js/directory.js',
  'js/account.js',
  'js/admin.js',
  'js/supabase.js',
  'assets/logo/logo.svg',
  'manifest.json'
];

const SHELL_URLS = SHELL_ASSETS.map((asset) => new URL(asset, self.registration.scope).href);

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(SHELL)
      .then((c) => c.addAll(SHELL_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.hostname.endsWith('.supabase.co')) {
    e.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(RUNTIME).then((c) => c.put(request, copy));
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  if (url.pathname.startsWith('/storage/v1/object/public/')) {
    e.respondWith(
      caches.match(request).then((hit) =>
        hit || fetch(request).then((res) => {
          const copy = res.clone();
          caches.open(IMAGES).then((c) => c.put(request, copy));
          return res;
        })
      )
    );
    return;
  }

  if (url.origin === self.location.origin) {
    e.respondWith(
      caches.match(request).then((hit) => {
        const net = fetch(request)
          .then((res) => {
            const copy = res.clone();
            caches.open(SHELL).then((c) => c.put(request, copy));
            return res;
          })
          .catch(() => hit);
        return hit || net;
      })
    );
  }
});


