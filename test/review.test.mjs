import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Chess } from '../public/vendor/chess.js';
import { biggestThreat, classify, gameAccuracy, moveAccuracy, phases, reviewGame, terminalScore, winChance } from '../public/js/review.js';

const openings = JSON.parse(readFileSync(new URL('../public/js/openings.json', import.meta.url)));
const label = over => classify({ known: false, first: false, isBest: false, onlyMove: false, isMate: false, loss: 0, before: 50, after: 50, second: 45, sacrifice: false, easy: () => false, ...over });

test('win chance is symmetric and bounded', () => {
  assert.equal(winChance({ cp: 0 }), 50);
  assert.ok(Math.abs(winChance({ cp: 150 }) + winChance({ cp: -150 }) - 100) < 1e-9);
  assert.equal(winChance({ over: 'w' }), 100);
  assert.equal(winChance({ mate: -3 }), 0);
  let last = 0;
  for (let cp = -2000; cp <= 2000; cp += 10) { const now = winChance({ cp }); assert.ok(now >= last && now <= 100, cp); last = now; }
});

test('threats respect defenders', () => {
  assert.equal(biggestThreat('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1').gain, 3);
  assert.equal(biggestThreat('4k3/8/4p3/3n4/8/8/8/3RK3 w - - 0 1').gain, 0);
  assert.equal(biggestThreat('4k3/8/4p3/3q4/8/8/8/3RK3 w - - 0 1').gain, 4);
});

test('labels', () => {
  assert.equal(label({ onlyMove: true, isBest: true }), 'forced');
  assert.equal(label({ isMate: true, loss: 0 }), 'best');
  assert.deepEqual([0, 2, 2.1, 5, 5.1, 10, 10.1, 60].map(loss => label({ loss })), ['excellent', 'excellent', 'good', 'good', 'inaccuracy', 'inaccuracy', 'mistake', 'mistake']);
  assert.equal(label({ isBest: true }), 'best');
  assert.equal(label({ isBest: true, sacrifice: true, after: 70 }), 'brilliant');
  assert.equal(label({ isBest: true, sacrifice: true, after: 30, before: 30 }), 'best', 'giving something up in a bad position');
  assert.equal(label({ isBest: true, sacrifice: true, after: 95, second: 94 }), 'best', 'everything wins');
});

test('a great move is the only good one, hard to see, and not in a lost position', () => {
  const only = { isBest: true, before: 70, second: 40 };
  assert.equal(label(only), 'great');
  assert.equal(label({ ...only, second: 61 }), 'best');
  assert.equal(label({ ...only, easy: () => true }), 'best');
  assert.equal(label({ ...only, before: 30, second: 5 }), 'best');
});

test('book moves have to be sound', () => {
  assert.equal(label({ known: true, loss: 5 }), 'book');
  assert.equal(label({ known: true, loss: 8 }), 'inaccuracy');
  assert.equal(label({ known: true, first: true, loss: 8 }), 'book');
  assert.equal(label({ known: true, first: true, loss: 30, costly: () => true }), 'blunder');
});

test('a big mistake is a blunder when it costs material, and a miss when it lets a chance go', () => {
  assert.equal(label({ loss: 25 }), 'mistake');
  assert.equal(label({ loss: 25, costly: () => true }), 'blunder');
  assert.equal(label({ loss: 15, costly: () => true }), 'mistake');
  assert.equal(label({ loss: 15, missed: () => true }), 'miss');
  assert.equal(label({ loss: 25, prevLoss: 25, before: 75, after: 50 }), 'miss', 'the other side had just gone wrong');
  assert.equal(label({ loss: 25, prevLoss: 25, before: 75, after: 50, costly: () => true }), 'blunder');
  assert.equal(label({ loss: 1, careless: () => 'miss' }), 'miss', 'checkmate was there on the spot');
  assert.equal(label({ loss: 8, careless: () => 'good' }), 'inaccuracy', 'a mild label never hides a real loss');
});

test('checkmates count even when the game is decided', () => {
  // White has a queen and a rook against a bare king: any sensible move keeps the win.
  const fen = '7k/8/8/8/8/8/1Q6/K6R w - - 0 1', m = new Chess(fen).move('Ka2'), line = (score, uci) => ({ lines: [{ ...score, pv: [uci] }] });
  const rate = (before, after) => reviewGame([m], [line(before, 'b2b7'), line(after, 'h8g8')]).moves[0].cls;
  assert.equal(rate({ mate: 1 }, { mate: 4 }), 'miss', 'it was there on the spot');
  assert.equal(rate({ mate: 3 }, { cp: 1200 }), 'miss', 'a short one is worth finding');
  assert.equal(rate({ mate: 3 }, { mate: 4 }), 'excellent', 'still on its way');
  assert.equal(rate({ mate: 6 }, { cp: 1200 }), 'good');
  assert.equal(rate({ mate: 6 }, { cp: 100 }), 'miss', 'the win is gone with it');
  assert.equal(rate({ cp: -1200 }, { mate: -2 }), 'mistake', 'lost anyway, but this walks into it');
  assert.equal(rate({ cp: -1200 }, { mate: -6 }), 'good');
  assert.equal(rate({ mate: -7 }, { mate: -2 }), 'inaccuracy', 'far quicker than it had to be');
  assert.equal(rate({ mate: -2 }, { mate: -1 }), 'excellent', 'nothing else was left');
});

test('accuracy', () => {
  const [level, down, lost] = [{ cp: 0 }, { cp: -60 }, { cp: -900 }];
  assert.equal(moveAccuracy(level, level, 'w'), 100);
  assert.equal(moveAccuracy(level, lost, 'b'), 100, 'the other side gained nothing by it');
  assert.ok(moveAccuracy(level, down, 'w') < 80 && moveAccuracy(level, down, 'w') > 40);
  assert.equal(moveAccuracy(level, lost, 'w'), -70);
  assert.deepEqual(gameAccuracy([100, 80, 60, 40], ['w', 'b', 'w', 'b']), { w: 80, b: 60 });
  assert.deepEqual(gameAccuracy([-70, 100, 20], ['w', 'b', 'w']), { w: 0, b: 100 }, 'never below 0');
  assert.deepEqual(gameAccuracy([100, 80], ['w', 'b'], i => i === 0), { w: 100, b: null });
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
  assert.match(r.moves[2].comment(), /allows checkmate on the next move: Qh4#/);
  assert.equal(r.moves[3].comment(), 'Qh4# is checkmate.');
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
  assert.equal(last.cls, 'mistake');
  assert.match(last.comment(), /It only trades your bishop for a knight/);
  assert.doesNotMatch(last.comment(), /isn't safe/);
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
  assert.match(comment(), /only trades your bishop for a knight/);
  assert.doesNotMatch(comment(), /chance to win a knight/);
});

test('a move looked at by itself is not taken for the first move of the game', () => {
  const c = new Chess();
  for (const m of ['e4', 'e5', 'Nf3']) c.move(m);
  const m = c.move('f6'), ev = cp => ({ lines: [{ cp, pv: ['b8c6'] }] }), known = { [m.after.split(' ').slice(0, 4).join(' ')]: 'Damiano Defense' };
  assert.equal(reviewGame([m], [ev(30), ev(55)], known).moves[0].cls, 'book');
  assert.equal(reviewGame([m], [ev(30), ev(110)], known).moves[0].cls, 'inaccuracy');
});

test('the only legal move is not praised as a find', () => {
  const m = new Chess('6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1').move('Nf7#');
  assert.equal(reviewGame([m], [{ lines: [{ mate: 1, pv: ['g5f7'] }] }, { over: 'w', lines: [] }]).moves[0].cls, 'best');
  const stuck = new Chess('7k/8/8/8/8/6q1/8/7K w - - 0 1');
  assert.equal(stuck.moves().length, 0);
  const only = new Chess('k7/8/8/8/8/8/1q6/7K w - - 0 1');
  const forced = new Chess('k6r/8/8/8/8/8/1r6/7K w - - 0 1').move('Kg1');
  assert.ok(only.moves().length >= 1);
  assert.equal(reviewGame([forced], [{ lines: [{ cp: -900, pv: ['h1g1'] }] }, { lines: [{ cp: -900, pv: ['h8h5'] }] }]).moves[0].cls, 'forced');
});
