// Cloudflare Worker that runs every minute: it looks for finished games of the players who asked for alerts and tells their browsers.
// It only reads Chess.com's public list of finished games, so nothing is sent about a game that is still being played.
import { push } from './webpush.js';

const SITE = 'https://free-chess-review.pages.dev';
const AT_ONCE = 20; // rows per run: one request to Chess.com and one alert each stay under the free plan's 50
const MINUTE = 60, HOUR = 3600, DAY = 86400;

/** The games that ended after `last`, newest first. The list of a busy month is over a megabyte, so only its end is read. */
export function newGames(text, last) {
  const START = '{"url":"https://www.chess.com/game/';
  let first = text.length;
  for (let at; first > 0 && (at = text.lastIndexOf(START, first - 1)) >= 0; first = at) {
    if (!(+text.slice(at, first).match(/"end_time":(\d+)/)?.[1] > last)) break;
  }
  return first === text.length ? [] : JSON.parse(`{"games":[${text.slice(first)}`).games.sort((a, b) => b.end_time - a.end_time);
}

const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
/** Worth an alert: a live game of normal chess that got past the first moves. Daily games end at any hour. */
const counts = g => g.rules === 'chess' && g.time_class !== 'daily' && / 5\. /.test(g.pgn ?? '');
/** How long to wait after a game, so that the alert comes after the last game of the evening and not in the middle of the next one. */
const pause = g => Math.min(30 * MINUTE, Math.max(10 * MINUTE, 2 * parseInt(g.time_control) + 2 * MINUTE || 0));

/** What the alert says about these games, newest first, and the game it opens: {title, body, game}. */
export function alertFor(games, user) {
  const seen = games.map(g => {
    const mine = g.white.username.toLowerCase() === user.toLowerCase() ? g.white : g.black, them = mine === g.white ? g.black : g.white;
    return { g, them: them.username, how: mine.result === 'win' ? 'won' : DRAWS.includes(mine.result) ? 'drew' : 'lost' };
  });
  const pick = seen.find(s => s.how === 'lost') ?? seen[0], game = pick.g.url.match(/\/(live\/\d+)$/)?.[1];
  if (!game) return null;
  const n = how => seen.filter(s => s.how === how).length;
  const title = seen.length === 1 ? { won: `You beat ${pick.them}`, drew: `You drew with ${pick.them}`, lost: `You lost to ${pick.them}` }[pick.how]
    : `${seen.length} games: ${['won', 'drew', 'lost'].filter(n).map(how => `${n(how)} ${how}`).join(', ')}`;
  const body = pick.how === 'lost' ? seen.length === 1 ? 'Tap to see what went wrong.' : `Tap to see what went wrong against ${pick.them}.` : seen.length === 1 ? 'Tap to review the game.' : `Tap to review the last one, against ${pick.them}.`;
  return { title, body, game };
}

/** Looks at one player: {last, etag, due, alert}, with `stop` if Chess.com wants us to slow down. */
export async function look(row, now, get = fetch) {
  const month = new Date((now - HOUR) * 1000).toISOString().slice(0, 7).replace('-', '/'); // a little late, for games that end at midnight
  const res = await get(`https://api.chess.com/pub/player/${encodeURIComponent(row.user.toLowerCase())}/games/${month}`,
    { headers: { 'User-Agent': 'chess-review-alerts/1.0', Accept: 'application/json', ...(row.etag && { 'If-None-Match': row.etag }) } });
  const idle = now - row.last, next = now + (idle < DAY ? 5 * MINUTE : idle < 7 * DAY ? 15 * MINUTE : HOUR), same = { last: row.last, etag: row.etag, due: next, alert: null };
  if (res.status === 429 || res.status === 403) return { ...same, due: now + 10 * MINUTE, stop: true };
  if (!res.ok) return same; // nothing new, no games this month, or a short breakdown
  const etag = res.headers.get('etag'), games = newGames(await res.text(), row.last), good = games.filter(counts);
  if (!games.length) return { ...same, etag };
  const quiet = good.length ? good[0].end_time + pause(good[0]) : 0;
  if (quiet > now) return { ...same, etag: null, due: Math.max(quiet, now + MINUTE) }; // perhaps still playing: look at the whole list again then
  const recent = good.filter(g => g.end_time > now - 12 * HOUR); // after a longer breakdown, old news stays quiet
  return { last: games[0].end_time, etag, due: now + 5 * MINUTE, alert: recent.length ? alertFor(recent, row.user) : null };
}

export async function run(env, now = Math.floor(Date.now() / 1000), { get = fetch, tell = push } = {}) {
  const { results } = await env.DB.prepare('SELECT * FROM alerts WHERE due <= ? ORDER BY due LIMIT ?').bind(now, AT_ONCE).all();
  if (!results.length) return { looked: 0, sent: 0 };
  const key = JSON.parse(env.VAPID_KEY), known = [], gone = [];
  let sent = 0;
  for (const row of results) { // one after the other, as Chess.com asks
    let found;
    try { found = await look(row, now, get); } catch { found = { last: row.last, etag: row.etag, due: now + 10 * MINUTE }; }
    const { alert, stop, ...state } = found;
    if (alert) {
      const status = await tell(row, alert, key, SITE).catch(() => 0);
      if (status === 404 || status === 410) { gone.push(row.endpoint); continue; }
      if (status >= 200 && status < 300) sent++;
    }
    known.push({ endpoint: row.endpoint, user: row.user, ...state });
    if (stop) break; // the others are still due in the next run
  }
  await env.DB.batch([
    env.DB.prepare(`UPDATE alerts SET last = j.value ->> 'last', etag = j.value ->> 'etag', due = j.value ->> 'due' FROM json_each(?) AS j
      WHERE alerts.endpoint = j.value ->> 'endpoint' AND alerts.user = j.value ->> 'user'`).bind(JSON.stringify(known)),
    env.DB.prepare('DELETE FROM alerts WHERE endpoint IN (SELECT value FROM json_each(?))').bind(JSON.stringify(gone)),
  ]);
  return { looked: known.length + gone.length, sent };
}

export default {
  scheduled: (event, env, ctx) => ctx.waitUntil(run(env)),
  fetch: () => new Response('Not found', { status: 404 }),
};
