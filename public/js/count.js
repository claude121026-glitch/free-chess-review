// Counts how often each part of the site is used, as totals per day. Only the name of the part is sent:
// no username, no game, no id for the visitor. Players who chose to share their username are counted by name as well (people.js). The site works the same when this fails or is blocked.
import { store } from './dom.js';
import { used } from './people.js';

/** 'new' the first time this browser uses the site, 'active' the first time each day. The browser remembers which were sent. */
function firsts() {
  const last = store.get('counted', ''), today = new Date().toDateString();
  if (last === today) return [];
  store.set('counted', today);
  if (store.get('counted', '') !== today) return []; // storage is blocked, so it would count again every time
  return last ? ['active'] : ['new', 'active'];
}

/** Is this visitor counted? The owner's browsers are left out (see stats.html), and so are copies of the site on localhost. */
export const counted = () => location.hostname !== 'localhost' && !navigator.webdriver && !store.get('uncounted', false);

/** `id` is 'connect', 'review', 'report', 'puzzle', 'line' or 'share'. */
export function count(id) {
  used(id);
  if (!counted()) return;
  fetch(new URL('../api/count', import.meta.url), { method: 'POST', body: [id, ...firsts()].join(' '), keepalive: true }).catch(() => {});
}
