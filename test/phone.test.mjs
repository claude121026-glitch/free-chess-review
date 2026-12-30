import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { sharedGame } from '../public/js/phone.js';
import { lichessGame, parseText } from '../public/js/import.js';

const at = p => new URL(`../public/${p}`, import.meta.url);

test('a shared link names the game, with whatever text is around it', () => {
  const live = { kind: 'live', id: 191159598424 };
  for (const [text, found] of [
    ['Check out this #chess game: a vs b - https://www.chess.com/live/game/191159598424', live],
    ['https://www.chess.com/game/live/191159598424?username=someone', live],
    ['https://www.chess.com/game/191159598424/', live],
    ['https://www.chess.com/analysis/game/live/191159598424/review', live],
    ['Mira https://www.chess.com/es/game/live/191159598424.', live],
    ['https://www.chess.com/daily/game/812', { kind: 'daily', id: 812 }],
    ['https://lichess.org/q7ZvsdUF', { lichess: 'q7ZvsdUF' }],
    ['https://lichess.org/q7ZvsdUFabcd#12', { lichess: 'q7ZvsdUF' }],
    ['https://lichess.org/q7ZvsdUF/black', { lichess: 'q7ZvsdUF' }],
  ]) assert.deepEqual(sharedGame(text), found, text);
});

test('other links are no game', () => {
  for (const text of ['', 'hello', 'https://www.chess.com/home', 'https://www.chess.com/game/computer/5', 'https://www.chess.com/member/abc', 'https://lichess.org/training', 'https://lichess.org/analysis',
    'https://lichess.org/tournament/Ab3dEf7h', 'https://lichess.org/@/Someone1', 'https://example.com/game/live/12']) assert.equal(sharedGame(text), null, text);
});

test('a shared PGN is read, also with a line of text before it', () => {
  for (const text of ['[White "A"]\n[Black "B"]\n\n1. e4 e5 2. Nf3 *', 'My game\n[White "A"]\n[Black "B"]\n\n1. e4 e5 2. Nf3 *', '1. e4 e5 2. Nf3']) assert.equal(parseText(sharedGame(text).pgn)[0].moves.length, 3, text);
});

test('a Lichess game that is still being played is not analysed', async t => {
  let answer;
  t.mock.method(globalThis, 'fetch', async () => answer);
  answer = new Response('[Result "*"]\n\n1. e4 e5 *');
  await assert.rejects(lichessGame('q7ZvsdUF'), /still being played/);
  answer = new Response('[Result "1-0"]\n\n1. e4 e5 1-0');
  assert.match(await lichessGame('q7ZvsdUF'), /1\. e4/);
  answer = new Response('', { status: 404 });
  await assert.rejects(lichessGame('q7ZvsdUF'), /doesn't have that game/);
});

test('phones can install the site', () => {
  const m = JSON.parse(readFileSync(at('app.webmanifest'), 'utf8')), page = readFileSync(at('index.html'), 'utf8');
  assert.equal(m.display, 'standalone');
  assert.deepEqual(m.icons.map(i => i.sizes), ['192x192', '512x512', '512x512']);
  for (const i of m.icons) {
    const png = readFileSync(at(i.src.slice(1)));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, i.sizes, i.src);
  }
  for (const f of ['app.webmanifest', 'icons/180.png']) assert.ok(page.includes(`href="${f}"`) && existsSync(at(f)), f);
});
