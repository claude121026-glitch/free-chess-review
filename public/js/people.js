// Sharing a username with the site's maker. It happens only for players who tick the box, and can be undone.
import { store } from './dom.js';

/** A copy of the site on localhost has nobody to share with. */
export const canShareName = () => location.hostname !== 'localhost';

const send = (method, body) => fetch(new URL('../api/people', import.meta.url), { method, body: JSON.stringify(body), keepalive: true })
  .then(r => r.ok, () => false);

/** Gives the token that takes the name back, or null when it couldn't be shared. */
export async function shareName({ site, user }) {
  const token = crypto.randomUUID();
  if (await send('POST', { token, site, user })) return token;
  takeBack(token); // the name may have arrived although the answer didn't
  return null;
}

/** Takes names back. One that can't be reached now is tried again on the next visit. */
export async function takeBack(...tokens) {
  const left = [...new Set([...store.get('takeback', []), ...tokens])];
  if (!left.length) return;
  store.set('takeback', left);
  const done = await Promise.all(left.map(token => send('DELETE', { token })));
  store.set('takeback', store.get('takeback', []).filter(t => !done[left.indexOf(t)]));
}

/** Adds one to the reports of the accounts that are shared. */
export function madeReport() {
  for (const { token } of store.get('accounts', [])) if (token) send('POST', { token });
}
