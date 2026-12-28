import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Attempt, BANDS, THEMES, bandOf, choose, dayStreak, fromRow, newRating, rushRating } from '../public/js/puzzle-core.js';

const load = band => JSON.parse(readFileSync(new URL(`../public/puzzles/${band}.json`, import.meta.url))).map(fromRow);
const all = BANDS.flatMap(load);
const move = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

test('puzzles sit in the right file and ids are unique', () => {
  assert.ok(all.length > 15000);
  for (const b of BANDS) for (const p of load(b)) assert.equal(bandOf(p.rating), b);
  assert.equal(new Set(all.map(p => p.id)).size, all.length);
});

test('every theme has puzzles', () => {
  for (const t of Object.keys(THEMES)) assert.ok(all.filter(p => p.themes.includes(t)).length >= 100, t);
});

test('a wrong move is taken back', () => {
  const a = new Attempt(load(1500)[0]);
  a.advance();
  const fen = a.fen, wrong = a.chess.moves({ verbose: true }).find(m => m.from + m.to !== a.expected.slice(0, 4) && !m.san.endsWith('#'));
  assert.equal(a.play({ from: wrong.from, to: wrong.to, promotion: wrong.promotion }), 'wrong');
  assert.equal(a.fen, fen);
});

test('any checkmate solves the puzzle', () => {
  // Both rooks can mate on the back rank; the listed answer is only one of them.
  const a = new Attempt({ id: 'x', fen: '6k1/p4ppp/8/8/8/8/8/RR4K1 b - - 0 1', moves: ['a7a6', 'b1b8'] });
  a.advance();
  assert.equal(a.play({ from: 'b1', to: 'b8' }), 'solved');
  const b = new Attempt({ id: 'y', fen: '6k1/5ppp/p7/8/8/8/8/1RR3K1 b - - 0 1', moves: ['a6a5', 'b1b8'] });
  b.advance();
  assert.equal(b.play({ from: 'c1', to: 'c8' }), 'solved');
});

test('rating moves the right way and always moves', () => {
  assert.ok(newRating(1000, 1000, true, 0) > 1000);
  assert.ok(newRating(1000, 1000, false, 0) < 1000);
  assert.equal(newRating(2500, 400, true, 100), 2501);
  assert.equal(newRating(100, 100, false, 0), 100);
});

test('choosing prefers unseen puzzles near the rating', () => {
  const list = Array.from({ length: 200 }, (_, i) => ({ id: String(i), rating: 1000 + i }));
  assert.ok(Math.abs(choose(list, 1100, new Set()).rating - 1100) <= 20);
  assert.equal(choose(list, 1100, new Set(list.slice(1).map(p => p.id))).id, '0');
  assert.ok(choose(list, 1100, new Set(list.map(p => p.id))));
  assert.equal(choose([], 1100, new Set()), null);
});

test('rush gets harder and the day streak survives until midnight', () => {
  assert.ok(rushRating(0) < rushRating(10) && rushRating(100) === 2650);
  assert.equal(dayStreak([5, 6, 7], 7), 3);
  assert.equal(dayStreak([5, 6, 7], 8), 3);
  assert.equal(dayStreak([5, 6, 7], 9), 0);
});
