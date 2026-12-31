// Keeps the app in the browser, so opening or reloading it doesn't wait for the network.
// A few seconds after each load it compares its copy with the site; a changed site replaces
// the whole copy at once, and the next load uses it. Everything not listed goes to the network.
const APP = ['./', 'style.css', 'vendor/chess.js', 'vendor/pieces.svg', 'icons/logo.svg', 'vendor/hanken-grotesk.woff2', 'js/openings.json',
  ...['alerts', 'analysis', 'app', 'board', 'count', 'dom', 'engine', 'explain', 'home', 'import', 'lines', 'material', 'openings', 'people', 'phone', 'plan', 'puzzle-core', 'puzzles', 'records', 'report', 'report-core', 'review', 'setup', 'share', 'study', 'totals', 'trainer-core', 'versus']
    .map(n => `js/${n}.js`)].map(p => new URL(p, self.registration.scope).href);
const NAME = 'cr-app-';
const copies = async () => (await caches.keys()).filter(k => k.startsWith(NAME)).sort();

async function update() {
  const files = await Promise.all(APP.map(url => fetch(url, { cache: 'no-cache' })));
  if (files.some(r => !r.ok || r.redirected)) return; // try again after the next load
  const old = await copies(), current = old.length && await caches.open(old.at(-1));
  const same = async (res, i) => {
    const kept = current && await current.match(APP[i]);
    if (!kept) return false;
    const tag = res.headers.get('etag');
    return tag && tag === kept.headers.get('etag') || await res.clone().text() === await kept.text();
  };
  if ((await Promise.all(files.map(same))).every(Boolean)) return;
  const name = NAME + Date.now(), next = await caches.open(name);
  try { await Promise.all(files.map((r, i) => next.put(APP[i], r))); }
  catch { await caches.delete(name); return; } // storage is full
  await Promise.all(old.map(k => caches.delete(k)));
}

async function answer(request, url) {
  const newest = (await copies()).at(-1);
  return newest && await (await caches.open(newest)).match(url) || fetch(request);
}

/** An alert from alerts/worker.js: {title, body, game: 'live/123'}. A newer one takes the place of the last. */
self.addEventListener('push', e => {
  const { title, body, game } = e.data.json(), at = path => new URL(path, self.registration.scope).href;
  e.waitUntil(self.registration.showNotification(title, { body, icon: at('icons/192.png'), badge: at('icons/badge.png'), tag: 'game', renotify: true, data: { game } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const page = new URL(`./?alert=${Date.now()}#game=${e.notification.data.game}`, self.registration.scope).href; // a new address each time, so that an open page loads it
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async ([open]) => {
    if (!open) return self.clients.openWindow(page);
    await open.focus().catch(() => {});
    return open.navigate(page).catch(() => self.clients.openWindow(page));
  }));
});

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(update()); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = e.request.url.replace(/[?#].*$/, '').replace(/\/index\.html$/, '/');
  if (e.request.method !== 'GET' || !APP.includes(url)) return;
  e.respondWith(answer(e.request, url));
  if (e.request.mode === 'navigate') e.waitUntil(new Promise(r => setTimeout(r, 3000)).then(update).catch(() => {}));
});
