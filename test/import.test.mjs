import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES, parseText } from '../public/js/import.js';

const pad = n => String(n).padStart(2, '0');
const now = new Date(), BASE = 'https://api.chess.com/pub/player/someone/games/';
const month = back => {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  return `${BASE}${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}`;
};
const game = (url, i) => ({
  url: `${url}#${i}`, rules: 'chess', pgn: '1. e4 *', time_class: 'blitz', end_time: i,
  white: { username: 'someone', rating: 1, result: 'win' }, black: { username: 'x', rating: 1, result: 'resigned' },
});

/** Chess.com with `counts[k]` games k months ago; missing months answer 404. */
function fakeSite(counts) {
  const asked = [], kept = new Map();
  globalThis.fetch = async url => {
    asked.push(url);
    if (url.endsWith('/archives')) return Response.json({ archives: counts.map((n, k) => n && month(k)).filter(Boolean).reverse() });
    const n = counts[counts.findIndex((_, k) => month(k) === url)];
    return n ? Response.json({ games: Array.from({ length: n }, (_, i) => game(url, i)) }) : new Response('', { status: 404 });
  };
  globalThis.caches = { open: async () => ({ match: async u => kept.get(u)?.clone(), put: async (u, r) => { kept.set(u, r); } }) };
  return { asked, kept };
}

test('this month is asked for at once, and only once', async () => {
  const { asked } = fakeSite([50]);
  const { games, more } = await SITES.chesscom.games('Someone');
  assert.deepEqual([...asked].sort(), [month(0), BASE + 'archives'].sort());
  assert.equal(games.length, 30);
  assert.equal(games[0].id, `${month(0)}#49`);
  assert.equal((await more()).games.length, 20);
  assert.equal(asked.length, 2);
});

test('older months fill the list, in order, and finished months are downloaded once', async () => {
  const { asked, kept } = fakeSite([10, 0, 45, 5]);
  const all = async () => {
    const ids = [];
    for (let r = await SITES.chesscom.games('someone'); r; r = r.more && await r.more()) ids.push(...r.games.map(g => g.id));
    return ids;
  };
  const first = await all();
  assert.equal(first.length, 60);
  assert.equal(new Set(first).size, 60);
  assert.equal(first[0], `${month(0)}#9`);
  assert.equal(first[10], `${month(2)}#44`);
  assert.deepEqual([...kept.keys()].sort(), [month(2), month(3)].sort());
  asked.length = 0;
  assert.deepEqual(await all(), first);
  assert.deepEqual([...asked].sort(), [month(0), BASE + 'archives'].sort());
});

test('a player with no games this month still loads', async () => {
  fakeSite([0, 0, 3]);
  assert.equal((await SITES.chesscom.games('someone')).games.length, 3);
});

test('a full month is shown without waiting for the list of months', async () => {
  fakeSite([50, 5]);
  const answer = globalThis.fetch;
  let release;
  const held = new Promise(r => { release = r; });
  globalThis.fetch = async url => { if (url.endsWith('/archives')) await held; return answer(url); };
  const { games, more } = await SITES.chesscom.games('someone');
  assert.equal(games.length, 30);
  release();
  const next = await more();
  assert.equal(next.games.length, 25);
  assert.equal(next.games.at(-1).id, `${month(1)}#0`);
  assert.equal(next.more, null);
});

test('an unknown player is reported', async () => {
  globalThis.fetch = async () => new Response('', { status: 404 });
  await assert.rejects(SITES.chesscom.games('nobody'), /No player with that username/);
});

test("Chess.com's own date for the list is read", async () => {
  fakeSite([50]);
  const answer = globalThis.fetch;
  const dated = when => { globalThis.fetch = async url => { const r = await answer(url); if (when) r.headers.set('last-modified', when); return r; }; };
  dated('Saturday, 26-Dec-2026 21:33:01 GMT+0000');
  assert.equal((await SITES.chesscom.games('someone')).updated, Date.UTC(2026, 11, 26, 21, 33, 1));
  dated('Sat, 26 Dec 2026 21:33:01 GMT');
  assert.equal((await SITES.chesscom.games('someone')).updated, Date.UTC(2026, 11, 26, 21, 33, 1));
  dated(null);
  assert.equal((await SITES.chesscom.games('someone')).updated, null);
});

test('a move with two comments keeps its clock', () => {
  const [g] = parseText('[Event "x"]\n\n1. e4 { [%eval 0.18] [%clk 0:15:18] } { Best by test. } 1... c5 { [%clk 0:15:19] }\n{ Sicilian } 2. Nf3 1-0');
  assert.deepEqual(g.moves.map(m => m.san), ['e4', 'c5', 'Nf3']);
  assert.deepEqual(g.clocks, ['15:18', '15:19', null]);
});

test('Lichess is asked only for the games against one player', async () => {
  const asked = [];
  globalThis.fetch = async url => { asked.push(new URL(url)); return new Response(''); };
  await SITES.lichess.games('me', 100, 'Foe');
  await SITES.lichess.games('me');
  assert.deepEqual(asked.map(u => u.searchParams.get('vs')), ['Foe', null]);
});

test('an aborted game has no winner', async () => {
  fakeSite([1]);
  const plain = globalThis.fetch;
  globalThis.fetch = async url => {
    const res = await plain(url);
    if (!res.ok || url.endsWith('/archives')) return res;
    const { games } = await res.json();
    return Response.json({ games: games.map(g => ({ ...g, white: { ...g.white, result: 'aborted' }, black: { ...g.black, result: 'aborted' } })) });
  };
  assert.equal((await SITES.chesscom.games('someone')).games[0].result, '*');
});
