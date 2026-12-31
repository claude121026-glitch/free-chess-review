import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePgn } from '../public/js/import.js';
import { scanGame } from '../public/js/analysis.js';
import { reviewGame, toUci } from '../public/js/review.js';
import { clockLeft, doubtful, headToHead, planFor, studyGame, summarise } from '../public/js/report-core.js';

const PGN = `[White "me"]
[Black "you"]
[Result "0-1"]
[TimeControl "100+0"]
[Termination "you won on time"]

1. e4 {[%clk 0:01:30]} e5 {[%clk 0:01:40]} 2. Qh5 {[%clk 0:00:09]} Nc6 {[%clk 0:01:39]} 3. Qxf7+ {[%clk 0:00:08]} Kxf7 {[%clk 0:01:38]} 0-1`;
const game = { ...parsePgn(PGN), id: 'g1', mine: 'w', result: '0-1' };
/** Scores by position, best moves as played unless given. */
const evalsOf = (cps, best = {}) => cps.map((cp, i) => ({ depth: 9, lines: [{ cp, pv: [best[i] ?? (game.moves[i] ? toUci(game.moves[i]) : 'g8f6')] }] }));

test('a studied game keeps causes, time trouble and lost wins', () => {
  // White is winning before throwing the queen away on f7.
  const evals = evalsOf([20, 20, 30, 20, 600, -900, -900], { 4: 'f1c4', 5: 'e8f7' });
  evals[3].lines[0].pv = ['g7g6'];
  const g = studyGame(game, reviewGame(game.moves, evals), evals);
  assert.equal(g.result, 'lost');
  assert.deepEqual(g.me.slips.map(s => [s.i, s.cause, s.best]), [[4, 'hung', 'Bc4']]);
  assert.equal(g.them.slips.length, 1);
  assert.equal(g.flagged, true);
  // The queen was lost with 9 of 100 seconds left.
  assert.deepEqual(g.clock, { calm: [2, 0], low: [1, 1] });
  assert.equal(g.me.ahead, null, 'one good position is not yet a winning game');
  const long = evalsOf([600, 600, 600, 600, 600, -900, -900], { 4: 'f1c4' });
  assert.deepEqual(studyGame(game, reviewGame(game.moves, long), long).me.ahead, { won: false, last: 4 });
});

test('a report adds games up and ranks causes by what they cost', () => {
  const slip = (cause, loss) => ({ i: 30, cause, loss, san: 'x', best: 'y' });
  const one = (id, slips, more = {}) => ({ id, mine: 'w', opening: 'Italian Game', result: 'lost', me: { accuracy: 60, ahead: null, slips }, them: { accuracy: 70, ahead: { won: true, last: 9 }, slips: [] },
    early: [{ i: 6, key: 'k', san: 'd3', best: 'O-O', loss: 6 }], after: 40, clock: null, flagged: false, ...more });
  const r = summarise([one('a', [slip('hung', 12), slip('hung', 12)]), one('b', [slip('mate', 40)], { result: 'won', me: { accuracy: 80, ahead: { won: true, last: 8 }, slips: [slip('mate', 40)] } })]);
  assert.deepEqual(r.causes.slice(0, 2).map(c => [c.id, c.me, c.cost]), [['hung', 2, 24], ['mate', 1, 40]]);
  assert.equal(r.leak.id, 'hung', 'the leak is what happens most beyond the opponents');
  assert.equal(r.me.accuracy, 70);
  assert.deepEqual([r.me.kept, r.me.ahead, r.them.ahead, r.thrown.length], [1, 1, 2, 0]);
  assert.deepEqual(r.repeats.map(x => [x.san, x.times]), [['d3', 2]]);
  assert.deepEqual(r.openings.map(o => [o.name, o.games, o.score, o.after]), [['Italian Game', 2, 50, 40]]);
  assert.equal(r.clock, null);
  assert.deepEqual(planFor(r, 3).map(t => [t.id, t.goal]), [['mine', 3], ['theme', 8], ['line', 2]]);
});

test('scanning checks doubtful moves deeper, both ends, once', async () => {
  const quick = [20, 20, 30, 20, 20, -900, -900], asked = [];
  const pool = { async run(groups, done) {
    for (const job of groups.flat()) {
      const deep = job.go.startsWith('depth 13');
      if (deep) asked.push(job.i);
      done(job, { depth: deep ? 13 : 9, lines: [{ cp: /searchmoves/.test(job.go) ? -50 : quick[job.i], pv: [job.i === 4 ? 'f1c4' : game.moves[job.i] ? toUci(game.moves[job.i]) : 'g8f6'] }] });
    }
  } };
  const evals = await scanGame({ game, pool });
  assert.deepEqual(asked, [5, 4]);
  assert.equal(evals[4].lines.length, 2, 'the big mistake gets a second choice');
  assert.deepEqual(doubtful(game.moves, evals, new Set([4, 5])), []);
});

test('ways of losing material are counted for both sides and always have their examples', () => {
  const evals = evalsOf([20, 20, 30, 20, 600, -900, -900], { 4: 'f1c4', 5: 'e8f7' });
  evals[4].idle = ['g7g6', 'h5e5'];
  const g = studyGame(game, reviewGame(game.moves, evals), evals), r = summarise([g]);
  assert.deepEqual(r.starts.filter(s => s.me).map(s => [s.id, s.me, s.examples.length, s.examples[0].san]), [['walked', 1, 1, 'Qxf7+']]);
  assert.equal(r.starts.length, 4);
});

test('games against one player give a score per colour and advice', () => {
  const slip = (cause, loss) => ({ i: 30, cause, loss, san: 'x', best: 'y' });
  const one = (id, mine, result, mineSlips, theirSlips, ahead = null) => ({ id, mine, result, opening: mine === 'w' ? 'French Defense' : 'Italian Game', early: [], after: 40, clock: null, flagged: false,
    me: { accuracy: 60, ahead, slips: mineSlips }, them: { accuracy: 70, ahead: null, slips: theirSlips } });
  const r = headToHead([
    one('a', 'w', 'lost', [slip('mate', 40)], [slip('hung', 20)], { won: false, last: 30 }), one('b', 'w', 'lost', [slip('mate', 30)], [slip('hung', 20)], { won: false, last: 30 }),
    one('c', 'w', 'drew', [], []), one('d', 'b', 'won', [], [], { won: true, last: 40 })]);
  assert.deepEqual(r.sides, { w: { games: 3, won: 0, drew: 1, lost: 2, score: 17 }, b: { games: 1, won: 1, drew: 0, lost: 0, score: 100 } });
  assert.deepEqual(r.advice, [{ id: 'leak', cause: 'mate', times: 2 }, { id: 'finish', times: 2, lost: 2, ahead: 3 },
    { id: 'opening', name: 'French Defense', side: 'w', games: 3, score: 17, after: 40 }, { id: 'theirs', cause: 'hung', times: 2 }]);
  assert.deepEqual(headToHead(['a', 'b', 'c'].map(id => one(id, 'b', 'lost', [], [])), () => .6).advice[0], { id: 'rushed', games: 3, left: 60 });
  assert.equal(clockLeft(PGN, 'w'), .08);
  assert.equal(clockLeft(PGN, 'b'), .98);
  assert.equal(clockLeft('1. e4 e5 *', 'w'), null);
  const single = headToHead([one('d', 'b', 'won', [], [])]);
  assert.deepEqual(single.advice, [], 'one clean game gives nothing to say');
  assert.equal(single.sides.w.score, null);
});
