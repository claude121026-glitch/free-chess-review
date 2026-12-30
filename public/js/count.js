// Counts how often each part of the site is used, as totals per day. Only the name of the part is sent:
// no username, no game, no id for the visitor. Players who chose to share their username are counted by name as well (people.js). The site works the same when this fails or is blocked.
import { store } from './dom.js';
import { used } from './people.js';

/** What was remembered under `key` before today, or null when it was already today. */
function firstToday(key) {
  const last = store.get(key, ''), today = new Date().toDateString();
  if (last === today) return null;
  store.set(key, today);
  return store.get(key, '') === today ? last : null; // storage is blocked, so it would count again every time
}

/** 'new' the first time this browser uses the site, 'active' the first time each day, and 'solver' with its first solved puzzle that day. The browser remembers which were sent. */
function firsts(id) {
  const last = firstToday('counted'), solver = id === 'puzzle' && firstToday('solved-on') !== null;
  return [...(last === null ? [] : last ? ['active'] : ['new', 'active']), ...(solver ? ['solver'] : [])];
}

/** Is this visitor counted? The owner's browsers are left out (see stats.html), and so are copies of the site on localhost. */
export const counted = () => location.hostname !== 'localhost' && !navigator.webdriver && !store.get('uncounted', false);

/** `id` is 'connect', 'review', 'report', 'puzzle', 'line' or 'share'. */
export function count(id) {
  used(id);
  if (!counted()) return;
  fetch(new URL('../api/count', import.meta.url), { method: 'POST', body: [id, ...firsts(id)].join(' '), keepalive: true }).catch(() => {});
}
