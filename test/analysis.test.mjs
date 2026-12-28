import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../public/vendor/chess.js';
import { analyseGame, rivals } from '../public/js/analysis.js';
import { reviewGame, terminalScore } from '../public/js/review.js';

const play = sans => { const c = new Chess(); return sans.split(' ').map(s => c.move(s)); };
const fensOf = moves => [moves[0].before, ...moves.map(m => m.after)];
const blank = fens => fens.map(f => { const t = terminalScore(f); return t && { ...t, lines: [] }; });
/** Stands in for Stockfish: every position is level and the first allowed move is best. */
const fakePool = log => ({
  async run(groups, onDone) {
    for (const g of groups) for (const job of g) {
      log.push(job);
      const only = job.go.match(/searchmoves (\S+)/)?.[1], m = new Chess(job.fen).moves({ verbose: true })[0];
      onDone(job, { depth: +job.go.match(/depth (\d+)/)[1], lines: [{ cp: 0, pv: [only ?? m.from + m.to + (m.promotion ?? '')] }] });
    }
  },
});

test('every position is searched quickly and then deeply, and finished positions are skipped', async () => {
  const moves = play('f3 e5 g4 Qh4#'), fens = fensOf(moves), evals = blank(fens), log = [];
  let atQuick;
  await analyseGame({ fens, moves, evals, depth: 15, pool: fakePool(log), onQuick: () => { atQuick = evals.map(e => e.depth ?? e.over); } });
  assert.deepEqual(atQuick, [9, 9, 9, 9, 'b']);
  assert.deepEqual(evals.map(e => e.depth ?? e.over), [15, 15, 15, 15, 'b']);
  assert.ok(log.every(j => !new Chess(j.fen).isGameOver()));
  assert.equal(reviewGame(moves, evals).moves.length, 4);
});

test('neighbouring positions stay together, last one first', async () => {
  const moves = play('e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6'), fens = fensOf(moves), sizes = [];
  const pool = { run: async (groups, onDone) => {
    sizes.push(groups.map(g => g.map(j => j.i)));
    return fakePool([]).run(groups, onDone);
  } };
  await analyseGame({ fens, moves, evals: blank(fens), depth: 12, pool });
  assert.deepEqual(sizes[0], [[7, 6, 5, 4, 3, 2, 1, 0], [10, 9, 8]]);
});

test('the second-best move is only looked up where something depends on it', () => {
  const moves = play('e4 e5 Nf3 Nc6'), ev = (cp, uci) => ({ depth: 15, lines: [{ cp, pv: [uci] }] });
  const evals = [ev(30, 'e2e4'), ev(30, 'c7c5'), ev(30, 'b1c3'), ev(300, 'g8f6'), ev(300, 'f1b5')];
  const list = rivals(moves, evals, 0);
  assert.equal(list.length, 19);
  assert.ok(!list.includes('e2e4'));
  assert.equal(rivals(moves, evals, 1), null, 'a fine move that is not the best');
  assert.equal(rivals(moves, [evals[0], evals[1], ev(300, 'b1c3'), ev(0, 'd7d5'), evals[4]], 2, { mine: 'b' }), null, "the opponent's mistake");
  assert.ok(rivals(moves, [evals[0], evals[1], ev(300, 'b1c3'), ev(0, 'd7d5'), evals[4]], 2, { mine: 'w' }), "the player's own mistake");
  assert.equal(rivals(moves, evals, 0, { book: { 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -': "King's Pawn" } }), null, 'book moves');
});
