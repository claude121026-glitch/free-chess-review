// Cloudflare Pages Function for usernames that players chose to share: the name, two dates and how often they use each part of the site.
// Never which games, puzzles or openings.
const TOKEN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, USER = /^[\w-]{2,30}$/, SITES = ['chesscom', 'lichess'];
const USES = { review: 'reviews', puzzle: 'puzzles', line: 'lines', share: 'shares' }; // counted only for players who agreed to it
const NEW_PER_DAY = 500; // so nobody can fill the table with made-up names
const KEEP_DAYS = 365;   // after the last sign of life
const answer = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
/** The day in India, where the site is run from. */
const day = (ago = 0) => new Date(Date.now() + 5.5 * 3600e3 - ago * 864e5).toISOString().slice(0, 10);

/** The message, or the status that turns it away. */
async function read(request) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return 403;
  if (!(Number(request.headers.get('Content-Length')) <= 200)) return 413;
  try {
    const m = await request.json();
    return TOKEN.test(m.token) ? m : 400;
  } catch { return 400; }
}

/** {token, site, user, features} shares a name; {token} alone says that player made a report, and {token, did} that they used something else. */
export async function onRequestPost({ request, env }) {
  const m = await read(request);
  if (typeof m === 'number') return answer(m);
  if (m.did !== undefined) {
    if (!Object.hasOwn(USES, m.did)) return answer(400);
    const column = USES[m.did];
    await env.DB.prepare(`UPDATE people SET ${column} = ${column} + 1, last = ? WHERE token = ? AND features = 1`).bind(day(), m.token).run();
    return answer(204);
  }
  if (m.site === undefined && m.user === undefined) {
    await env.DB.prepare('UPDATE people SET reports = reports + 1, last = ? WHERE token = ?').bind(day(), m.token).run();
    return answer(204);
  }
  if (!SITES.includes(m.site) || typeof m.user !== 'string' || !USER.test(m.user)) return answer(400);
  await env.DB.prepare('DELETE FROM people WHERE last < ?').bind(day(KEEP_DAYS)).run();
  const { results: [{ n }] } = await env.DB.prepare('SELECT COUNT(*) AS n FROM people WHERE since = ?').bind(day()).all();
  if (n >= NEW_PER_DAY) return answer(429);
  await env.DB.prepare('INSERT INTO people (token, site, user, since, last, features) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (token) DO NOTHING').bind(m.token, m.site, m.user, day(), day(), m.features === true ? 1 : 0).run();
  return answer(204);
}

/** Takes a name back. */
export async function onRequestDelete({ request, env }) {
  const m = await read(request);
  if (typeof m === 'number') return answer(m);
  await env.DB.prepare('DELETE FROM people WHERE token = ?').bind(m.token).run();
  return answer(204);
}

/** The names, only for whoever has the key. Tokens are never given out. */
export async function onRequestGet({ request, env }) {
  if (!env.STATS_KEY || request.headers.get('Authorization') !== `Bearer ${env.STATS_KEY}`) return answer(401);
  const { results } = await env.DB.prepare(`SELECT site, MAX(user) AS user, MIN(since) AS since, MAX(last) AS last, SUM(reports) AS reports,
    MAX(features) AS features, SUM(reviews) AS reviews, SUM(puzzles) AS puzzles, SUM(lines) AS lines, SUM(shares) AS shares
    FROM people GROUP BY site, LOWER(user) ORDER BY last DESC, reports DESC LIMIT 500`).all();
  return Response.json(results, { headers: { 'Cache-Control': 'no-store' } });
}
