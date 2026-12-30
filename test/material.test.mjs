import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../public/vendor/chess.js';
import { compare, gainOf, offered, owedAt, passed, played, savable, threats } from '../public/js/material.js';

const line = (fen, ...sans) => { const c = fen ? new Chess(fen) : new Chess(); return sans.join(' ').split(' ').map(s => { const m = c.move(s); return m.from + m.to + (m.promotion ?? ''); }); };
const won = (fen, color, ...sans) => { const g = gainOf(fen, line(fen, ...sans), color); return g && [g.won.join(''), g.lost.join(''), g.net]; };
const ITALIAN = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1';

test('what a line wins is counted once the taking is over', () => {
  assert.deepEqual(won(ITALIAN, 'b', 'Nxe5 Nxe5 O-O Nxc4'), ['n', 'p', 2], 'the first thing won, not all that follows');
  assert.deepEqual(won(ITALIAN, 'b', 'Nxe5 Nxe5 O-O d6 Re1 Nxc4'), ['n', 'p', 2]);
  assert.equal(won(ITALIAN, 'w', 'Nxe5 Nxe5 O-O'), null);
  assert.equal(gainOf(ITALIAN, [], 'w'), null);
});

test('a piece that is taken back a little later was not won', () => {
  // White takes on e5, Black forks bishop and knight and gets the piece back.
  const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 0 1';
  assert.equal(won(fen, 'b', 'Nxe4 Nxe4 d5 Bd3 dxe4 Bxe4'), null, 'the centre fork wins nothing by itself');
  assert.deepEqual(won('4k3/8/8/3r4/8/8/3Q4/3K4 w - - 0 1', 'w', 'Qxd5'), ['r', '', 5]);
  assert.equal(won('4k3/4q3/8/3r4/4P3/8/3Q4/3K4 w - - 0 1', 'w', 'Qd3 Rxd3+'), null);
});

test('a line that stops in the middle of an exchange is finished by looking at the board', () => {
  assert.equal(won(ITALIAN, 'w', 'Nxe5'), null, 'the pawn is protected');
  assert.deepEqual(won('4k3/8/3p4/4n3/8/8/8/K3R3 w - - 0 1', 'b', 'Rxe5'), null, 'a guess is no proof');
});

test('new queens and pawns taken in passing count', () => {
  assert.deepEqual(gainOf('8/P6k/8/8/8/8/8/K7 w - - 0 1', ['a7a8q', 'h7g6'], 'w').made, ['q']);
  const fen = '4k3/8/8/8/2p5/8/3P4/4K3 w - - 0 1';
  assert.deepEqual(won(fen, 'b', 'd4 cxd3 Kd2 Kd7 Kxd3'), null, 'taken back');
  assert.equal(gainOf(fen, line(fen, 'd4 cxd3 Kf2 Kd7 Ke3 Kd6 Kxd3'), 'b'), null);
  const g = gainOf('4k3/8/8/8/2p5/8/3P4/7K w - - 0 1', line('4k3/8/8/8/2p5/8/3P4/7K w - - 0 1', 'd4 cxd3 Kg2 d2 Kf2 d1=Q'), 'b');
  assert.deepEqual([g.won, g.made, g.steps[1].took], [['p'], ['q'], { type: 'p', square: 'd2', on: 'd4' }]);
});

test('counting starts at the last calm moment', () => {
  const c = new Chess(), moves = 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6'.split(' ').map(s => c.move(s));
  assert.equal(owedAt(moves, 6), null, 'after a quiet move nothing is open');
  assert.deepEqual(owedAt(moves, 7), { on: 'c6', gone: ['n'], got: [] });
  const next = c.move('dxc6');
  assert.deepEqual(owedAt([...moves, next], 8), { on: 'c6', gone: [], got: [] }, 'a knight for a bishop is even');
  // Taking back only evens things out.
  const owed = owedAt(moves, 7), fen = moves[6].after;
  assert.equal(gainOf(fen, line(fen, 'dxc6 O-O Nf6 d3'), 'b', owed), null);
  const cost = compare(fen, line(fen, 'Nf6 Ba4'), line(fen, 'dxc6 O-O Nf6 d3'), owed).cost;
  assert.deepEqual([cost.won, cost.lost, cost.net], [['n'], [], 3], 'not taking back loses the piece');
});

test('a loss that nothing could stop is not held against the move', () => {
  // Black's rook takes one of two hanging pieces whatever White does.
  const fen = '1r4k1/5ppp/8/8/1N5N/8/5PPP/6K1 w - - 0 1';
  const both = compare(fen, line(fen, 'Kf1 Rxb4'), line(fen, 'Nf5 Rxb4'));
  assert.equal(both.cost, null);
  assert.equal(both.anyway.net, 3);
  assert.equal(compare(fen, line(fen, 'Kf1 Rxb4'), line(fen, 'Nd3 Rd8')).cost.net, 3);
  assert.equal(compare(fen, line(fen, 'Kf1 Rxb4'), line(fen, 'Nd3 Rd8'), null, 20).cost, null, 'the score has to agree');
});

test('captures are weighed with everything that can take back', () => {
  assert.deepEqual(threats('4k3/8/4p3/3q4/8/8/8/3RK3 w - - 0 1'), [{ square: 'd5', piece: 'q', gain: 4 }]);
  assert.equal(passed('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1'), null, 'nobody can pass in check');
  assert.equal(played(ITALIAN, 'a1a5'), null);
  assert.deepEqual([offered(new Chess('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1').move('Rd8#')).gain], [0]);
  assert.deepEqual(offered(new Chess('3r2k1/5ppp/8/8/8/8/5PPP/Q2R2K1 w - - 0 1').move('Qa8')).square, 'a8');
  assert.ok(offered(new Chess('6rk/p4p1p/1p1p4/1Pp5/P1P1P1Q1/3P4/4N3/R5K1 w - - 1 38').move('Qxg8+')).gain < 2, 'the queen was pinned and lost already');
});

test('a piece can be saved by moving it, by protecting it, or not at all', () => {
  assert.equal(savable('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', 'e4'), true, 'it moves on, or takes');
  assert.equal(savable('8/p4pkp/8/2pK4/2P5/6P1/5P1P/8 b - - 3 41', 'c5'), false, 'blocked, and nothing can protect it');
  assert.equal(savable('4k3/8/1p6/2pK4/8/8/8/8 b - - 0 1', 'c5'), true, 'already protected');
});
