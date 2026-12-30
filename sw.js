// Abi-Planer – Service Worker: alle App-Dateien offline aus dem Cache.
// Bei jeder Änderung an einer App-Datei VERSION erhöhen: Dann lädt der Browser die neue Fassung
// im Hintergrund, und die App zeigt "Neue Version – neu laden" (erst der Tipp darauf schaltet um).
// tests.html prüft, dass ASSETS jedes Modul, Stylesheet und Icon enthält.

const VERSION = '2026-12-30.1';
const CACHE_PREFIX = 'abi-planer-';
const CACHE = `${CACHE_PREFIX}${VERSION}`;

const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './styles.css',
  './forms.css',
  './side.css',
  './phone.css',
  './path.css',
  './print.css',
  './actions.js',
  './app.js',
  './backup.js',
  './calendar.js',
  './cards.js',
  './dates.js',
  './db.js',
  './dialog.js',
  './editor.js',
  './feedback.js',
  './flags.js',
  './forms.js',
  './header.js',
  './leftovers.js',
  './parser-rules.js',
  './parser.js',
  './path-scroll.js',
  './path.js',
  './planner.js',
  './planning.js',
  './print.js',
  './pwa.js',
  './quick-entry.js',
  './search.js',
  './settings.js',
  './speech.js',
  './study-plan.js',
  './swipe.js',
  './sync-crypto.js',
  './sync-rules.js',
  './sync-server.js',
  './sync-ui.js',
  './sync.js',
  './transfer.js',
  './ui.js',
  './widget-feed.js',
  './views/day.js',
  './views/exams.js',
  './views/month.js',
  './views/notices.js',
  './views/path.js',
  './views/print.js',
  './views/week.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' umgeht den HTTP-Cache, damit wirklich die neue Fassung im Offline-Speicher landet.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cached = await caches.match(request, { cacheName: CACHE, ignoreSearch: true });
    return cached ?? fetch(request);
  })());
});
