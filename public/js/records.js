// What the report knows about each studied game. Hundreds of them outgrow localStorage, so they live in the browser's database.
import { store } from './dom.js';
import { VERSION } from './report-core.js';

const MOST = 2000; // studied games remembered between visits
const records = new Map(); // id -> record
let db = null, loaded = null;

const done = request => new Promise((res, rej) => { request.onsuccess = () => res(request.result); request.onerror = () => rej(request.error); });
const table = () => db.transaction('studied', 'readwrite').objectStore('studied');

async function load() {
  try {
    const request = indexedDB.open('chess-review', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('studied', { keyPath: 'id' });
    db = await done(request);
    const all = (await done(table().getAll())).sort((a, b) => b.at - a.at);
    all.forEach((r, i) => { if (r.v === VERSION && i < MOST) records.set(r.id, r); else table().delete(r.id); });
  } catch { db = null; } // blocked, as in some private windows: remembered until the page closes
  // Records from before the database.
  for (const r of store.get('studied', [])) if (r.v === VERSION && !records.has(r.id)) keep(r);
  if (db) try { localStorage.removeItem('cr:studied'); } catch { /* storage is blocked */ }
  return records;
}

/** All studied games by id. The same Map each time; `keep` adds to it. */
export const studiedGames = () => loaded ??= load();
export function keep(record) {
  const r = { ...record, at: Date.now() };
  records.set(r.id, r);
  try { if (db) table().put(r); } catch { /* full: remembered until the page closes */ }
}
