// Plans the engine work for a whole game: a quick look at every position, a deep one,
// then the second-best move only where a label or a puzzle depends on it.
import { doubtful } from './report-core.js';
import { openQuestions } from './setup.js';
import { epd, legalMoves, materialOffered, terminalScore, topScore, toUci, winChance } from './review.js';

const QUICK = 9;
const RUN = 8; // neighbouring positions one engine takes at a time, so its memory of the last one helps

/** Moves an engine should compare with its first choice at position `i`, or null if nothing depends on it. */
export function rivals(moves, evals, i, { book = {}, mine } = {}) {
  const move = moves[i], before = evals[i], after = evals[i + 1];
  if (!move || before.over || before.lines.length > 1 || book[epd(move.after)] !== undefined) return null;
  const best = before.lines[0].pv[0], prev = moves[i - 1];
  const win = s => move.color === 'w' ? winChance(s) : 100 - winChance(s);
  const loss = toUci(move) === best ? 0 : win(topScore(before)) - win(topScore(after));
  const recapture = prev?.captured && move.captured && prev.to === move.to;
  const matters = loss <= 0 && toUci(move) === best ? !recapture && win(topScore(before)) >= 15 || materialOffered(move) >= 2
    : loss <= 2 ? !after.over && materialOffered(move) >= 2
    : loss >= 10 && move.color === mine;
  if (!matters) return null;
  const others = legalMoves(move.before).filter(u => u !== best);
  return others.length ? others : null;
}

/** Runs of neighbours, walked backwards: what follows a position is then already searched. */
function runs(list) {
  const out = [];
  for (let i = 0; i < list.length; i += RUN) out.push(list.slice(i, i + RUN).reverse());
  return out;
}

const trim = r => ({ depth: r.depth, lines: r.lines.map(l => ({ ...l, pv: l.pv.slice(0, 8) })) });

/** What the opponent was threatening before each move that lost material, kept as `idle` on the position. */
const threats = (moves, evals, pool) => pool.run(runs(openQuestions(moves, evals).map(q => ({ ...q, go: 'depth 12 movetime 1500' }))),
  (job, r) => { evals[job.i].idle = r.lines[0].pv.slice(0, 8); });

/** A quicker look at a whole game, for reports: every position briefly, then the doubtful ones properly. Returns the evals. */
export async function scanGame({ game, pool, depth = 13 }) {
  const { moves } = game, fens = [game.startFen, ...moves.map(m => m.after)];
  const evals = fens.map(f => { const t = terminalScore(f); return t && { ...t, lines: [] }; });
  const pass = (list, d) => pool.run(runs(list.map(i => ({ i, fen: fens[i], go: `depth ${d} movetime 3000` }))), (job, r) => { evals[job.i] = trim(r); });
  await pass(fens.map((_, i) => i).filter(i => !evals[i]), QUICK);
  if (pool.closed) return null;
  // A deeper score beside a quick one can raise new doubts, so look again a few times.
  const checked = new Set();
  for (let round = 0; round < 3; round++) {
    const list = doubtful(moves, evals, checked).sort((a, b) => a - b);
    if (!list.length) break;
    await pass(list, depth);
    if (pool.closed) return null;
    list.forEach(i => checked.add(i));
  }
  // The player's own big mistakes also need a second-best move, to tell whether they make fair puzzles.
  const second = moves.map((m, i) => i).filter(i => moves[i].color === game.mine && checked.has(i)).map(i => ({ i, moves: rivals(moves, evals, i, { mine: game.mine }) }))
    .filter(x => x.moves).map(x => ({ i: x.i, fen: fens[x.i], go: `depth ${depth - 2} movetime 2000 searchmoves ${x.moves.join(' ')}` }));
  await pool.run(runs(second), (job, r) => { evals[job.i].lines.push(trim(r).lines[0]); });
  if (pool.closed) return null;
  await threats(moves, evals, pool);
  return pool.closed ? null : evals;
}

/**
 * Fills `evals` in place; entries already there are kept. `pool.run(groups, onDone)` does the searching.
 * onStep(stage, done, total) reports progress; onQuick() fires once every position has a first score.
 */
export async function analyseGame({ fens, moves, evals, depth, book, mine, pool, onStep, onQuick }) {
  const todo = fens.map((_, i) => i).filter(i => !evals[i]);
  const pass = async (stage, jobs, save) => {
    let done = 0;
    onStep?.(stage, 0, jobs.length);
    await pool.run(runs(jobs), (job, r) => { save(job.i, r); onStep?.(stage, ++done, jobs.length); });
  };
  const keep = (i, r) => { evals[i] = trim(r); };
  const job = d => i => ({ i, fen: fens[i], go: `depth ${d} movetime 8000` });

  await pass('quick', todo.map(job(QUICK)), keep);
  if (todo.length) onQuick?.();
  await pass('deep', todo.map(job(depth)), keep);
  const second = moves.map((_, i) => ({ i, moves: rivals(moves, evals, i, { book, mine }) })).filter(x => x.moves)
    .map(x => ({ i: x.i, fen: fens[x.i], go: `depth ${depth - 3} movetime 3000 searchmoves ${x.moves.join(' ')}` }));
  await pass('second', second, (i, r) => { evals[i].lines.push({ ...r.lines[0], pv: r.lines[0].pv.slice(0, 8) }); });
  if (!pool.closed) await threats(moves, evals, pool);
}
