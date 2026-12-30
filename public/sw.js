// Keeps the app in the browser, so opening or reloading it doesn't wait for the network.
// A few seconds after each load it compares its copy with the site; a changed site replaces
// the whole copy at once, and the next load uses it. Everything not listed goes to the network.
const APP = ['./', 'style.css', 'vendor/chess.js', 'vendor/pieces.svg', 'vendor/hanken-grotesk.woff2', 'js/openings.json',
  ...['analysis', 'app', 'board', 'count', 'dom', 'engine', 'explain', 'home', 'import', 'lines', 'material', 'openings', 'people', 'phone', 'plan', 'puzzle-core', 'puzzles', 'records', 'report', 'report-core', 'review', 'setup', 'share', 'study', 'totals', 'trainer-core']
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

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(update()); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = e.request.url.replace(/[?#].*$/, '').replace(/\/index\.html$/, '/');
  if (e.request.method !== 'GET' || !APP.includes(url)) return;
  e.respondWith(answer(e.request, url));
  if (e.request.mode === 'navigate') e.waitUntil(new Promise(r => setTimeout(r, 3000)).then(update).catch(() => {}));
});
