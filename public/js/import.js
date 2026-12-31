// Game sources: chess.com and Lichess public APIs, plus pasted PGN or FEN.
import { Chess, validateFen } from '../vendor/chess.js';

async function get(url, options, who) {
  let res;
  try { res = await fetch(url, options); }
  catch { throw new Error(`Couldn't reach ${who}. Check your connection and try again.`); }
  if (res.status === 404) throw new Error(`No player with that username on ${who}.`);
  if (res.status === 429) throw new Error(`${who} is limiting requests. Wait a minute and try again.`);
  if (!res.ok) throw new Error(`${who} returned an error (${res.status}). Try again, or paste the PGN.`);
  return res;
}

const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];

/** One month of games. A month that is over never changes, so it is downloaded once and kept. */
async function chessComMonth(url) {
  const [, year, month] = url.match(/(\d{4})\/(\d\d)$/);
  const over = Date.now() > Date.UTC(+year, +month, 2); // a day's grace after the month ends
  const cache = over && globalThis.caches ? await caches.open('cr-months').catch(() => null) : null;
  const hit = await cache?.match(url).catch(() => null);
  if (hit) return hit.json();
  const res = await get(url, {}, 'Chess.com');
  // Chess.com writes "Saturday, 26-Dec-2026 21:33:01 GMT+0000", which not every browser can read.
  const updated = Date.parse(res.headers.get('last-modified')?.replace(/^\w+, /, '').replace(/-/g, ' ').replace('GMT+0000', 'GMT')) || null;
  // Storage can be full; then the month is just downloaded again next time.
  await cache?.put(url, res.clone()).catch(() => {});
  return { ...await res.json(), updated };
}

/** Returns {games, more, updated}: newest first; more() loads the next older batch. `updated` is when Chess.com last wrote this month's list. */
async function chessComGames(user) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/`;
  const ahead = new Map(); // months already being fetched
  const fetchAhead = url => {
    if (ahead.has(url)) return;
    ahead.set(url, chessComMonth(url));
    ahead.get(url).catch(() => {});
  };
  const now = new Date();
  const thisMonth = `${base}${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  // This month often fills the first list by itself, so ask for it without waiting for the list of months.
  fetchAhead(thisMonth);
  const archives = get(base + 'archives', {}, 'Chess.com').then(r => r.json()).then(r => r.archives);
  archives.catch(() => {});
  const queue = [];
  const take = month => queue.push(...month.games.filter(g => g.rules === 'chess' && g.pgn).reverse().map(g => ({
    white: { name: g.white.username, rating: g.white.rating },
    black: { name: g.black.username, rating: g.black.rating },
    result: g.white.result === 'aborted' ? '*' : g.white.result === 'win' ? '1-0' : DRAWS.includes(g.white.result) ? '½-½' : '0-1',
    speed: g.time_class, date: new Date(g.end_time * 1000), pgn: g.pgn, id: g.url,
  })));
  let months = null; // the older months, once they are needed
  const more = async () => {
    if (!months && queue.length < 30) {
      const known = await archives;
      months = known.filter(url => url !== thisMonth || !started);
    }
    while (months?.length && queue.length < 30) {
      const url = months.at(-1);
      fetchAhead(url);
      let month;
      try { month = await ahead.get(url); }
      finally { ahead.delete(url); }
      months.pop();
      take(month);
    }
    const games = queue.splice(0, 30);
    if (queue.length < 30) archives.then(known => {
      const next = (months ?? known.filter(url => url !== thisMonth)).at(-1);
      if (next) fetchAhead(next);
    }).catch(() => {});
    return { games, more: !months || months.length || queue.length ? more : null };
  };
  // No games this month answers 404; a passing failure is asked again through the list of months.
  const started = await ahead.get(thisMonth).then(month => { take(month); return month; }, () => null);
  ahead.delete(thisMonth);
  return { ...await more(), updated: started?.updated ?? null };
}

/** `versus` asks only for games against that player. Chess.com can't do that; its games are sorted out by the caller. */
async function lichessGames(user, size = 30, versus = '') {
  const more = async until => {
    const q = new URLSearchParams({ max: size, pgnInJson: true, clocks: true, perfType: 'ultraBullet,bullet,blitz,rapid,classical,correspondence' });
    if (until) q.set('until', until);
    if (versus) q.set('vs', versus);
    const res = await get(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?${q}`, { headers: { Accept: 'application/x-ndjson' } }, 'Lichess');
    const raw = (await res.text()).trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
    const side = p => ({ name: p.user?.name ?? (p.aiLevel ? `Stockfish level ${p.aiLevel}` : 'Anonymous'), rating: p.rating });
    const games = raw.filter(g => g.variant === 'standard').map(g => ({
      white: side(g.players.white), black: side(g.players.black),
      result: g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '½-½',
      speed: g.speed, date: new Date(g.createdAt), pgn: g.pgn, id: g.id,
    }));
    return { games, more: raw.length === size ? () => more(raw.at(-1).createdAt - 1) : null };
  };
  return more();
}

async function chessComProfile(user) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}`;
  const [info, stats] = await Promise.all([get(base, {}, 'Chess.com'), get(base + '/stats', {}, 'Chess.com')]
    .map(async r => (await r).json()));
  const ratings = {};
  for (const k of ['rapid', 'blitz', 'bullet']) if (stats[`chess_${k}`]?.last) ratings[k] = stats[`chess_${k}`].last.rating;
  // `username` is lower case; the profile URL keeps the player's own capitals.
  return { user: info.url?.split('/').pop() || info.username, avatar: info.avatar ?? null, ratings };
}

async function lichessProfile(user) {
  const info = await (await get(`https://lichess.org/api/user/${encodeURIComponent(user)}`, {}, 'Lichess')).json();
  if (info.disabled) throw new Error('That Lichess account is closed.');
  const ratings = {};
  for (const k of ['classical', 'rapid', 'blitz', 'bullet']) if (info.perfs?.[k]?.games) ratings[k] = info.perfs[k].rating;
  return { user: info.username, avatar: null, ratings };
}

/** One finished game by its number, as PGN. */
export async function lichessGame(id) {
  const res = await fetch(`https://lichess.org/game/export/${id}?clocks=true&literate=false`, { headers: { Accept: 'application/x-chess-pgn' } }).catch(() => null);
  if (!res?.ok) throw new Error(res?.status === 404 ? "Lichess doesn't have that game." : "The game couldn't be loaded from Lichess. Try again in a minute.");
  const pgn = await res.text();
  // No engine help while a game is being played.
  if (/\[Result "\*"\]/.test(pgn)) throw new Error('That game is still being played. Share it again once it is over.');
  return pgn;
}

export const SITES = {
  chesscom: { name: 'Chess.com', profile: chessComProfile, games: chessComGames },
  lichess: { name: 'Lichess', profile: lichessProfile, games: lichessGames },
};

export function parsePgn(pgn) {
  const chess = new Chess();
  // Lichess can put two comments after one move, which chess.js doesn't read.
  try { chess.loadPgn(pgn.replace(/\}\s*\{/g, ' ')); }
  catch (e) {
    const bad = e.message.match(/^Invalid move in PGN: (.+)/)?.[1];
    throw new Error(bad ? `That PGN couldn't be read: "${bad}" isn't a legal move there.` : "That text isn't a valid PGN. Copy the whole game, including the move numbers.");
  }
  const headers = chess.getHeaders(), moves = chess.history({ verbose: true });
  const clockAt = new Map(chess.getComments().map(c => [c.fen, c.comment?.match(/\[%clk ([\d:.]+)\]/)?.[1]]));
  const player = side => {
    const rating = headers[side + 'Elo'];
    const name = headers[side];
    return { name: name && name !== '?' ? name : side, rating: rating && !/^[?0]$/.test(rating) ? rating : null };
  };
  return {
    white: player('White'), black: player('Black'),
    result: (headers.Result ?? '*').replace('1/2-1/2', '½-½'),
    startFen: moves[0]?.before ?? headers.FEN ?? new Chess().fen(),
    moves, clocks: moves.map(m => clockAt.get(m.after)?.replace(/^0:/, '').replace(/\.\d+$/, '') ?? null), pgn,
  };
}

/** Pasted text: a FEN, one PGN, or a file of several games. */
export function parseText(text) {
  text = text.trim();
  if (!text) throw new Error('Paste a PGN or a FEN first.');
  if (/^([1-8pnbrqkPNBRQK]+\/){7}/.test(text)) {
    const f = text.split(/\s+/);
    const fen = [f[0], f[1] ?? 'w', f[2] ?? '-', f[3] ?? '-', f[4] ?? '0', f[5] ?? '1'].join(' ');
    const check = validateFen(fen);
    if (!check.ok) throw new Error(`That FEN isn't valid: ${check.error}`);
    return [{ white: { name: 'White' }, black: { name: 'Black' }, result: '*', startFen: fen, moves: [], clocks: [], pgn: '' }];
  }
  const games = text.split(/\n\s*\n(?=\[Event )/).map(parsePgn).filter(g => g.moves.length);
  if (!games.length) throw new Error('No moves found in that text. Paste the full PGN, including the moves.');
  return games;
}
