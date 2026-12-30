import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../public/vendor/chess.js';
import { openQuestions, setup, tellSetup } from '../public/js/setup.js';

const line = (sans, fen) => { const c = fen ? new Chess(fen) : new Chess(); return sans.split(' ').map(s => c.move(s)); };

test('a piece left unprotected is traced to the move that left it', () => {
  // The rook goes to f7 with no protection; six moves later a skewer along the second rank and f-file wins it.
  const moves = line('Rf7 Rd2+ Ke4 Re2+ Kd3 Ra2 Ke3 Ra3+ Ke2 Ra2+ Kf3', '8/7p/6p1/3k1r2/7P/6BK/4R3/8 b - - 0 41');
  const s = setup(moves, 10, ['a2f2', 'f3e4', 'f2f7']);
  assert.equal(s.start, 'loose');
  assert.deepEqual([s.at, s.no, s.by, s.moved, s.square], [0, 41, 'Rf7', true, 'f7']);
  assert.match(tellSetup(s, 'b'), /^Your rook went to f7 on move 41, where nothing protected it\. It stayed that way for 5 moves/);
  assert.match(tellSetup(s, 'b', 'w'), /^Black's rook went to f7/);
  assert.match(tellSetup(s, 'b', null), /^Black's rook went to f7/);
});

test('moving a piece into a capture is told apart from allowing it', () => {
  const into = line('e4 c6 Nc3 d5 Nf3 d4 Ne2 e5 Nc3'), idle = ['f8d6', 'e2g3', 'h7h5'];
  const s = setup(into, 8, ['d4c3', 'f3e5', 'd8d4'], idle);
  assert.deepEqual([s.start, s.piece, s.calm], ['walked', 'knight', true]);
  assert.match(tellSetup(s, 'w'), /^Nothing was threatened before this move\. Your knight went to c3/);
  assert.equal(setup(into, 8, ['d4c3', 'f3e5', 'd8d4']).calm, false, 'without the engine check it claims nothing about before');
  assert.equal(setup(into, 8, ['d4c3']), null, 'a line that stops there proves nothing');

  // b3 stops the b-pawn guarding c3.
  const guard = line('b3', '1nbq1rk1/r4ppp/p2p1b2/1ppB4/4P3/2N2N2/PPP2PPP/R2Q1RK1 w - - 2 12');
  const g = setup(guard, 0, ['f6c3', 'e4e5', 'b5b4']);
  assert.deepEqual([g.start, g.guard], ['opened', true]);
  assert.match(tellSetup(g, 'w'), /b3 took that away/);
});

test('a threat that was already there is named', () => {
  const moves = line('Qd6', 'r2qkb1r/ppp3pp/2n2n2/3p4/4p3/2P4b/PP1PBPPP/RNBQ1RK1 b kq - 0 9');
  const s = setup(moves, 0, ['g2h3', 'd6e6', 'b1a3'], ['g2h3', 'd8d7', 'g1g2']);
  assert.deepEqual([s.start, s.threat, s.was], ['threat', 'gxh3', 'h3']);
});

test('only moves that lose material are asked about, and never from check', () => {
  const moves = line('Nc3', 'rnbqkbnr/pp3ppp/2p5/4p3/3pP3/5N2/PPPPNPPP/R1BQKB1R w KQkq - 0 5');
  const evals = [{ lines: [{ cp: 60, pv: ['f3e5'] }] }, { lines: [{ cp: -300, pv: ['d4c3', 'f3e5'] }] }];
  assert.deepEqual(openQuestions(moves, evals).map(q => [q.i, q.fen.split(' ')[1]]), [[0, 'b']]);
  assert.deepEqual(openQuestions(moves, [{ ...evals[0], idle: ['a7a6'] }, evals[1]]), [], 'once is enough');
  assert.equal(setup(moves, 0, ['h7h6']), null, 'no piece lost, nothing to say');
});
