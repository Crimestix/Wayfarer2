/*
 * Service Worker der Spieler-App: hält die App selbst (HTML, Skripte, Schrift, Symbole) auf dem Gerät bereit, damit
 * sie auch ohne Netz öffnet – den letzten Stand des Bogens liefert dann IndexedDB. Daten vom Tisch (/api/…) gehen nie
 * durch diesen Zwischenspeicher.
 *
 * - Seiten (Öffnen, Neuladen, Symbol auf dem Startbildschirm): zuerst das Netz (höchstens 4 s), sonst die gemerkte App.
 * - /assets/… (Namen mit Prüfsumme, ändern sich nie): zuerst der Zwischenspeicher.
 * Nach jedem frischen Laden der App fallen Dateien früherer Fassungen weg.
 */
const CACHE = 'weltwerk-spieler-v1';
const SHELL = '/index.html';
const STATIC = ['/manifest.webmanifest', '/symbol-256.png', '/symbol-512.png'];

/** Dateien, auf die eine Seite verweist (Skripte, Stile, Vorabladen). */
function assetsIn(html) {
  const out = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) out.add(m[1]);
  return [...out];
}

/** Schriften und Bilder, auf die ein Stil verweist. */
function urlsInCss(css) {
  const out = new Set();
  for (const m of css.matchAll(/url\(["']?(\/assets\/[^"')]+)["']?\)/g)) out.add(m[1]);
  return [...out];
}

/** Die App so ablegen, wie diese Seite sie braucht – und Älteres wegräumen. */
async function keepShell(html) {
  const cache = await caches.open(CACHE);
  await cache.put(SHELL, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  const wanted = new Set([...assetsIn(html), ...STATIC]);
  for (const url of assetsIn(html)) {
    if (!url.endsWith('.css')) continue;
    let res = await cache.match(url);
    if (!res) {
      res = await fetch(url).catch(() => null);
      if (res && res.ok) await cache.put(url, res.clone());
    }
    if (res && res.ok) for (const u of urlsInCss(await res.text())) wanted.add(u);
  }
  await Promise.all(
    [...wanted].map(async (url) => {
      if (await cache.match(url)) return;
      const res = await fetch(url).catch(() => null);
      if (res && res.ok) await cache.put(url, res);
    }),
  );
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path !== SHELL && !wanted.has(path)) await cache.delete(req);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch('/', { cache: 'no-store' })
      .then((res) => (res.ok ? res.text() : null))
      .then((html) => (html ? keepShell(html) : undefined))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

/** Netz mit Frist: hängt das Netz (Funkloch), gilt nach `ms` die gemerkte Fassung. */
function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Zeit')), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      withTimeout(fetch(req), 4000)
        .then((res) => {
          if (res.ok && (res.headers.get('Content-Type') || '').includes('text/html')) {
            const copy = res.clone();
            event.waitUntil(copy.text().then(keepShell).catch(() => undefined));
          }
          return res;
        })
        .catch(async () => (await caches.match(SHELL)) || Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/') || STATIC.includes(url.pathname)) {
    event.respondWith(
      caches.match(url.pathname).then(
        (hit) =>
          hit ||
          fetch(req).then(async (res) => {
            if (res.ok) await (await caches.open(CACHE)).put(url.pathname, res.clone());
            return res;
          }),
      ),
    );
  }
});
