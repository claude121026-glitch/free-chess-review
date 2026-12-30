// Cloudflare Pages Function that turns alerts on and off. alerts/worker.js sends them.
// It keeps the browser's alert address with its keys and the Chess.com usernames to watch, until alerts are turned off.
const USER = /^[\w-]{2,30}$/, KEY = /^[\w-]{87}$/, AUTH = /^[\w-]{22}$/;
// The alert services of the browsers. Alerts are sent to these addresses, so no others are taken.
const SERVICES = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)?push\.apple\.com|[\w-]+\.notify\.windows\.com)$/;
const MOST_USERS = 5, MOST_ROWS = 2000, NEW_PER_DAY = 300; // what the worker can look after, and so nobody can fill the table
const answer = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
/** The day in India, where the site is run from. */
const day = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

function isAddress(text) {
  try {
    const url = new URL(text);
    return text.length <= 1200 && url.protocol === 'https:' && !url.port && !url.username && SERVICES.test(url.hostname);
  } catch { return false; }
}

/** The message, or the status that turns it away. */
async function read(request) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return 403;
  if (!(Number(request.headers.get('Content-Length')) <= 2000)) return 413;
  try {
    const m = await request.json();
    return typeof m.endpoint === 'string' && isAddress(m.endpoint) ? m : 400;
  } catch { return 400; }
}

/** {endpoint, p256dh, auth, users}: this browser wants alerts for exactly these players. */
export async function onRequestPost({ request, env }) {
  const m = await read(request);
  if (typeof m === 'number') return answer(m);
  if (!KEY.test(m.p256dh) || !AUTH.test(m.auth) || !Array.isArray(m.users) || !m.users.length || m.users.length > MOST_USERS || !m.users.every(u => typeof u === 'string' && USER.test(u))) return answer(400);
  const { results: [{ others, today }] } = await env.DB.prepare('SELECT COUNT(*) AS others, COALESCE(SUM(since = ?), 0) AS today FROM alerts WHERE endpoint <> ?').bind(day(), m.endpoint).all();
  if (others >= MOST_ROWS || today >= NEW_PER_DAY) return answer(429);
  const users = JSON.stringify(m.users), now = Math.floor(Date.now() / 1000);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM alerts WHERE endpoint = ? AND user NOT IN (SELECT value FROM json_each(?))').bind(m.endpoint, users),
    env.DB.prepare(`INSERT INTO alerts (endpoint, user, p256dh, auth, since, last) SELECT ?, value, ?, ?, ?, ? FROM json_each(?) WHERE true
      ON CONFLICT (endpoint, user) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`).bind(m.endpoint, m.p256dh, m.auth, day(), now, users),
  ]);
  return answer(204);
}

/** {endpoint}: no more alerts in this browser. */
export async function onRequestDelete({ request, env }) {
  const m = await read(request);
  if (typeof m === 'number') return answer(m);
  await env.DB.prepare('DELETE FROM alerts WHERE endpoint = ?').bind(m.endpoint).run();
  return answer(204);
}

/** How many have alerts on, only for whoever has the key. Names and addresses are never given out. */
export async function onRequestGet({ request, env }) {
  if (!env.STATS_KEY || request.headers.get('Authorization') !== `Bearer ${env.STATS_KEY}`) return answer(401);
  const { results: [counts] } = await env.DB.prepare('SELECT COUNT(DISTINCT endpoint) AS browsers, COUNT(DISTINCT user) AS players FROM alerts').all();
  return Response.json(counts, { headers: { 'Cache-Control': 'no-store' } });
}
