import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Chess } from '../public/vendor/chess.js';
import { biggestThreat, classify, gameAccuracy, moveAccuracy, phases, reviewGame, terminalScore, winChance } from '../public/js/review.js';

const openings = JSON.parse(readFileSync(new URL('../public/js/openings.json', import.meta.url)));
const base = { isBook: false, isBest: false, onlyMove: false, loss: 0, before: 50, after: 50, second: 45, sacrifice: false, recapture: false, prevLoss: 0, beforePrev: 50 };

test('win chance is symmetric and bounded', () => {
  assert.equal(winChance({ cp: 0 }), 50);
  assert.ok(Math.abs(winChance({ cp: 150 }) + winChance({ cp: -150 }) - 100) < 1e-9);
  assert.equal(winChance({ over: 'w' }), 100);
  assert.ok(winChance({ mate: -3 }) < 3);
});

test('threats respect defenders', () => {
  assert.equal(biggestThreat('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1').gain, 3);
  assert.equal(biggestThreat('4k3/8/4p3/3n4/8/8/8/3RK3 w - - 0 1').gain, 0);
  assert.equal(biggestThreat('4k3/8/4p3/3q4/8/8/8/3RK3 w - - 0 1').gain, 4);
});

test('labels', () => {
  assert.equal(classify({ ...base, isBook: true, loss: 30 }), 'book');
  assert.equal(classify({ ...base, isBest: true, sacrifice: true, after: 70 }), 'brilliant');
  assert.equal(classify({ ...base, isBest: true, before: 70, second: 40 }), 'great');
  assert.equal(classify({ ...base, isBest: true, before: 70, second: 40, recapture: true }), 'best');
  assert.equal(classify({ ...base, loss: 25 }), 'blunder');
  assert.equal(classify({ ...base, loss: 25, prevLoss: 25, before: 75, after: 50 }), 'miss');
  assert.equal(classify({ ...base, loss: 7 }), 'inaccuracy');
});

test('accuracy', () => {
  assert.ok(moveAccuracy(0) > 99.9);
  assert.ok(moveAccuracy(30) < 30);
  const perfect = gameAccuracy([50, 50, 50, 50, 50], [100, 100, 100, 100]);
  assert.ok(perfect.w > 99.9 && perfect.b > 99.9);
  const black = gameAccuracy([50, 50, 80], [100, 10], 'w');
  assert.ok(black.b < 11 && black.w === 100);
});

test('finished positions', () => {
  assert.deepEqual(terminalScore('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'), { over: 'b' });
  assert.deepEqual(terminalScore('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), { over: 'd' });
  assert.equal(terminalScore(new Chess().fen()), null);
});

test("fool's mate review", () => {
  const c = new Chess();
  for (const m of ['f3', 'e5', 'g4', 'Qh4#']) c.move(m);
  const evals = [
    { lines: [{ cp: 30, pv: ['e2e4'] }, { cp: 25, pv: ['d2d4'] }] },
    { lines: [{ cp: -60, pv: ['e7e5'] }, { cp: -50, pv: ['d7d5'] }] },
    { lines: [{ cp: -70, pv: ['b1c3'] }, { cp: -80, pv: ['g1h3'] }] },
    { lines: [{ mate: -1, pv: ['d8h4'] }, { cp: 20, pv: ['d7d5'] }] },
    { over: 'b', lines: [] },
  ];
  const r = reviewGame(c.history({ verbose: true }), evals, {});
  assert.equal(r.moves[2].cls, 'blunder');
  assert.match(r.moves[2].comment, /allows mate in 1/);
  assert.equal(r.moves[3].comment, 'Qh4# is checkmate.');
  assert.ok(r.accuracy.b > 99 && r.accuracy.w < 70);
});

test('opening names come from the lookup', () => {
  const c = new Chess();
  for (const m of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']) c.move(m);
  const moves = c.history({ verbose: true });
  const evals = Array.from({ length: 6 }, () => ({ lines: [{ cp: 20, pv: ['a2a3'] }] }));
  evals.forEach((e, i) => { e.lines[0].pv = [moves[i] ? moves[i].from + moves[i].to : 'g8f6']; });
  const r = reviewGame(moves, evals, openings);
  assert.equal(r.moves[4].cls, 'book');
  assert.match(r.opening, /Italian Game/);
});

test('a capture that gets recaptured is not called a lost piece', () => {
  const c = new Chess();
  for (const m of ['e4', 'e5', 'Nf3', 'd6', 'd4', 'Bg4', 'dxe5', 'Bxf3']) c.move(m);
  const moves = c.history({ verbose: true });
  const evals = moves.map(m => ({ lines: [{ cp: 30, pv: [m.from + m.to] }] }));
  evals[7] = { lines: [{ cp: 30, pv: ['b8d7'] }] };
  evals.push({ lines: [{ cp: 130, pv: ['d1f3'] }] });
  const last = reviewGame(moves, evals, {}).moves[7];
  assert.equal(last.cls, 'inaccuracy');
  assert.doesNotMatch(last.comment, /isn't safe/);
});

test('brilliant needs a new sacrifice, not a piece that already hung', () => {
  const review = (fen, san) => {
    const c = new Chess(fen), m = c.move(san);
    return reviewGame([m], [{ lines: [{ cp: 100, pv: [m.from + m.to] }, { cp: 80, pv: ['a1a2'] }] }, { lines: [{ cp: 100, pv: ['a8a7'] }] }]).moves[0].cls;
  };
  // Rook offers itself on d7 for a knight's worth less than it costs.
  assert.equal(review('3rk3/3p4/8/8/8/8/8/K2R4 w - - 0 1', 'Rxd7'), 'brilliant');
  // Knight on d5 was already attacked by the pawn; a king step does not "sacrifice" it.
  assert.equal(review('4k3/8/4p3/3N4/8/8/8/K7 w - - 0 1', 'Kb2'), 'best');
});

test('game phases only move forward', () => {
  const at = phases([new Chess().fen(), 'r3k2r/pppq1ppp/8/8/8/8/PPPQ1PPP/R3K2R w KQkq - 0 1', '4k3/pppp4/8/8/8/8/PPPP4/4K2R w - - 0 1']);
  assert.deepEqual(at, ['opening', 'endgame', 'endgame']);
  assert.equal(phases(['r1bq1rk1/ppp2ppp/2n2n2/8/8/2N2N2/PPP2PPP/R1BQ1RK1 w - - 0 1'])[0], 'opening');
});

test('taking a piece the wrong way is not called missing it', () => {
  // Black can take the knight on d5 with the rook or the bishop.
  const fen = '1k1r3r/2p2pp1/2Q1b2p/3Nq3/6P1/P3P2P/1PP2P2/2KR3R b - - 0 1';
  const [move] = [new Chess(fen).move('Bxd5')];
  const line = (cp, pv) => ({ depth: 9, lines: [{ cp, pv }] });
  const { comment } = reviewGame([move], [line(-900, ['d8d5', 'd1d5']), line(200, ['d1d5', 'd8d5'])]).moves[0];
  assert.doesNotMatch(comment, /could have won a knight/);
});
