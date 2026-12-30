// Counting pieces: what a capture is worth, and what a whole engine line wins or loses. No words, no screen code.
import { Chess } from '../vendor/chess.js';

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const other = c => c === 'w' ? 'b' : 'w';
export const parts = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

// The public moves() writes out notation and a FEN for every move, about 20 times slower, and a review
// needs thousands of these lists. chess.js is vendored, so its internal list is safe to use here.
const captures = chess => chess._moves().filter(m => m.captured && (!m.promotion || m.promotion === 'q'));
export const nameOf = sq => 'abcdefgh'[sq & 15] + (8 - (sq >> 4));
/** Legal moves without notation: {piece, from, to, captured, promotion, uci}. */
export const quickMoves = (chess, square) => chess._moves({ square }).map(({ piece, from, to, captured, promotion }) => ({ piece, captured, promotion, from: nameOf(from), to: nameOf(to), uci: nameOf(from) + nameOf(to) + (promotion ?? '') }));

const kept = new Map(); // the same lines are read many times
function remember(map, key, make, most) {
  if (!map.has(key)) { if (map.size > most) map.clear(); map.set(key, make()); }
  return map.get(key);
}
/** An engine move played in `fen`, as a verbose chess.js move; null if it can't be played. */
export const played = (fen, uci) => remember(kept, fen + uci, () => { try { return new Chess(fen).move(parts(uci)); } catch { return null; } }, 4000);

/** The same position with the other side to move; null when passing isn't possible. */
export const passed = fen => remember(idle, fen, () => pass(fen), 2000);
const idle = new Map();
function pass(fen) {
  if (new Chess(fen).inCheck()) return null;
  const f = fen.split(' ');
  f[1] = other(f[1]);
  f[3] = '-';
  try { return new Chess(f.join(' ')).fen(); } catch { return null; }
}

/* ---------- One capture ---------- */

/** Net material the side to move wins by capturing on `to`. */
function exchange(chess, to) {
  const caps = captures(chess).filter(m => m.to === to);
  if (!caps.length) return 0;
  const m = caps.reduce((low, c) => VALUE[c.piece] < VALUE[low.piece] ? c : low);
  chess._makeMove(m);
  const gain = VALUE[m.captured] - exchange(chess, to);
  chess._undoMove();
  return Math.max(0, gain);
}

/** Everything the side to move can win by capturing: [{square, piece, gain}]. */
export const threats = fen => remember(seen, fen, () => {
  const chess = new Chess(fen), targets = new Map();
  for (const m of captures(chess)) targets.set(m.to, m.captured);
  return [...targets].map(([to, piece]) => ({ square: nameOf(to), piece, gain: exchange(chess, to) }));
}, 2000);
const seen = new Map(); // a review is labelled twice, after the first look and after the deep one

/** Tries every legal move, of one piece or of all: `look(chess, move)` sees the board after each. Gives the first move that satisfies it, as UCI, or null. */
export function firstMove(fen, look, square) {
  const chess = new Chess(fen);
  for (const m of chess._moves({ square })) {
    chess._makeMove(m);
    const found = look(chess, m);
    chess._undoMove();
    if (found) return nameOf(m.from) + nameOf(m.to) + (m.promotion ?? '');
  }
  return null;
}
/** What the piece that just moved to `to` can be taken for, in a position from firstMove(). */
export const atRisk = (chess, m) => exchange(chess, m.to);

/** Whether the piece on `square`, whose side is to move, loses material wherever it goes. */
export const trapped = (fen, square) => !firstMove(fen, (c, m) => atRisk(c, m) - (m.captured ? VALUE[m.captured] : 0) < 1, square);

/** Whether the side to move can keep the other one from winning what stands on `square`, by moving it away or in any other way. */
export function savable(fen, square) {
  const spot = 'abcdefgh'.indexOf(square[0]) + 16 * (8 - square[1]);
  return !!firstMove(fen, (chess, m) => !exchange(chess, m.from === spot ? m.to : spot));
}

export const biggestThreat = fen => threats(fen).reduce((best, t) => t.gain > best.gain ? t : best, { gain: 0 });

/** The piece `move` newly offers and what taking it would win, after what the move itself captured: {gain, piece, square}. Pieces that were lost already don't count; out of check nobody can tell, so there only the moved piece does. */
export function offered(move) {
  const fen = passed(move.before), now = threats(move.after).filter(t => t.piece !== 'p' && t.gain >= 2 && (fen || t.square === move.to));
  if (!now.length) return { gain: 0 };
  const before = new Map();
  if (fen) for (const t of threats(fen)) if (t.square !== move.from) before.set(t.square, t.gain); else if (trapped(move.before, move.from)) before.set(move.to, t.gain);
  const best = now.map(t => ({ ...t, gain: t.gain - (before.get(t.square) ?? 0) })).reduce((a, b) => b.gain > a.gain ? b : a);
  return { ...best, gain: best.gain - (move.captured ? VALUE[move.captured] : 0) };
}
export const materialOffered = move => offered(move).gain;

/** How many pawns' worth more `color` has on the board. */
export const balance = (fen, color) => new Chess(fen).board().flat().reduce((sum, p) => p && p.type !== 'k' ? sum + (p.color === color ? 1 : -1) * VALUE[p.type] : sum, 0);

/* ---------- A whole line ---------- */

/** The moves of an engine line that can be played from `fen`, as verbose chess.js moves. */
export function play(fen, line) {
  const out = [];
  for (const uci of line) {
    const m = played(out.at(-1)?.after ?? fen, uci);
    if (!m) break;
    out.push(m);
  }
  return out;
}

/**
 * Plays `line` out from `fen`. One step per move: {m, took, by, net, calm}.
 * `took` is the piece it captured {type, square, on}: where that stood at the start of the line, and where it was taken.
 * `by` is the piece that moved {type, square}, again where it stood at the start. `net` is what `color` has won so far.
 * `calm`: nobody is in the middle of taking something.
 */
export function walk(fen, line, color) {
  const home = new Map(), out = [];
  let net = 0;
  for (const m of play(fen, line)) {
    const on = m.flags.includes('e') ? m.to[0] + m.from[1] : m.to, by = { type: m.piece, square: home.get(m.from) ?? m.from };
    const took = m.captured ? { type: m.captured, square: home.get(on) ?? on, on } : null;
    home.delete(on);
    home.delete(m.from);
    home.set(m.to, by.square);
    if (/[kq]/.test(m.flags)) home.set((m.flags.includes('k') ? 'f' : 'd') + m.to[1], (m.flags.includes('k') ? 'h' : 'a') + m.to[1]);
    net += (m.color === color ? 1 : -1) * ((took ? VALUE[took.type] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0));
    out.push({ m, took, by, net });
  }
  out.forEach((s, k) => { const next = out[k + 1]?.m; s.calm = next ? !next.captured && !next.promotion : !biggestThreat(s.m.after).gain; });
  return out;
}

/** The counts at every calm moment of a line: [{k, net}]. A line that stops in the middle of an exchange ends with a guess at how it goes on. */
function calmPoints(steps, color) {
  const points = steps.flatMap((s, k) => s.calm ? [{ k, net: s.net }] : []), last = steps.at(-1);
  if (last && !last.calm) {
    const { gain } = biggestThreat(last.m.after);
    points.push({ k: steps.length - 1, net: last.net + (last.m.color === color ? -gain : gain), guess: true });
  }
  return points;
}

/** Takes away what both lists share, a knight counting as a bishop. */
function cancel(a, b) {
  for (const same of [(x, y) => x === y, (x, y) => 'nb'.includes(x) && 'nb'.includes(y)]) for (let i = a.length - 1; i >= 0; i--) {
    const j = b.findIndex(y => same(a[i], y));
    if (j >= 0) { a.splice(i, 1); b.splice(j, 1); }
  }
}
const worth = types => types.reduce((sum, t) => sum + VALUE[t], 0);
const heavyFirst = types => types.sort((a, b) => VALUE[b] - VALUE[a]);

/**
 * The captures in a row right before move `i`: {on, gone, got}, `on` being the last one's square. When they left the side to move
 * behind, `gone` is what it lost and `got` what it took: counting only starts fair at the last calm moment. Null after a quiet move.
 */
export function owedAt(moves, i) {
  if (!moves[i - 1]?.captured) return null;
  const me = moves[i - 1].color === 'w' ? 'b' : 'w', gone = [], got = [];
  for (let j = i - 1; moves[j]?.captured; j--) (moves[j].color === me ? got : gone).push(moves[j].captured);
  cancel(gone, got);
  return worth(gone) > worth(got) ? { on: moves[i - 1].to, gone, got } : { on: moves[i - 1].to, gone: [], got: [] };
}

/** What `color` has won and lost in these steps, on top of the given pieces: {won, lost, made}. Equal pieces cancel out, `made` are new ones from pawns. */
export function tally(steps, color, won = [], lost = []) {
  const made = [];
  for (const { m, took } of steps) {
    if (took) (m.color === color ? won : lost).push(took.type);
    if (m.promotion && m.color === color) made.push(m.promotion);
  }
  cancel(won, lost);
  cancel(made, lost);
  return { won: heavyFirst(won), lost: heavyFirst(lost), made };
}

const LONG = 10, PROOF = [4, 8]; // half-moves within which a gain has to show, and that a single pawn has to stay won

/** Whether the pawn won at step `k` is likely to stay won: the line goes on for long, or for a while with nothing about to be taken back at its end. */
function settled(steps, k, color) {
  const last = steps.at(-1).m, more = steps.length - 1 - k;
  if (more >= PROOF[1] || new Chess(last.after).isGameOver()) return true;
  const fen = more >= PROOF[0] && (last.color === color ? last.after : passed(last.after));
  return !!fen && !biggestThreat(fen).gain;
}

/**
 * What `color` wins with an engine line, or null if nothing stays won: {k, net, start, won, lost, made, steps, key}.
 * `won` and `lost` are the pieces left over after equal ones cancel out, `made` new pieces from pawns, all counted at step `k`.
 * `key` is the step that takes the piece the line is about, null if none does. `owed` is what owedAt() found before the line, `start` its worth to `color`.
 */
export function gainOf(fen, line, color, owed = null) {
  const steps = walk(fen, line, color);
  if (!steps.length) return null;
  const { got = [], gone = [] } = owed ?? {}, [won, lost] = steps[0].m.color === color ? [[...got], [...gone]] : [[...gone], [...got]], start = worth(won) - worth(lost);
  const points = calmPoints(steps, color).map(p => ({ ...p, net: p.net + start }));
  // It has to last: a piece that is taken back a move later was not won. A pawn may go again, and a side that is a queen up may give back a piece.
  const lasting = least => points.find((p, n) => !p.guess && p.k < LONG && p.net >= least && points.slice(n).every(q => q.net >= Math.max(1, p.net - (p.net > 7 ? 3 : 1))));
  const at = lasting(2) ?? [lasting(1)].find(p => p && settled(steps, p.k, color));
  if (!at) return null;
  const upTo = steps.slice(0, at.k + 1);
  return { k: at.k, net: at.net, start, ...tally(upTo, color, won, lost), steps, key: keyStep(upTo, color) };
}

/** The capture that brings the profit: captures on one square in a row belong together. */
function keyStep(steps, color) {
  const runs = [];
  steps.forEach((s, j) => {
    if (!s.took) return;
    const last = runs.at(-1), value = VALUE[s.took.type] * (s.m.color === color ? 1 : -1);
    if (last && last.on === s.m.to && last.end === j - 1) { last.end = j; last.profit += value; last.steps.push(j); } else runs.push({ on: s.m.to, end: j, profit: value, steps: [j] });
  });
  const best = runs.reduce((a, b) => !a || b.profit > a.profit ? b : a, null);
  const own = best?.profit > 0 ? best.steps.filter(j => steps[j].m.color === color) : [];
  return own.length ? own.reduce((a, b) => VALUE[steps[b].took.type] > VALUE[steps[a].took.type] ? b : a) : null;
}

// The score has to agree before material counts as the reason for it: 60 centipawns for each pawn's worth, 250 at most.
const felt = (net, drop) => drop >= Math.min(250, 60 * net);

/**
 * A move beside the best one, both as engine lines from `fen`: {cost, chance, kept, anyway}, each as gainOf() gives it, or null.
 * `cost` is what the move loses and the best one doesn't, `chance` what the best one wins and the move doesn't, `kept` what the move wins.
 * `anyway` is lost with the best move too. `drop` is the difference between their scores in centipawns.
 */
export function compare(fen, line, best, owed = null, drop = Infinity) {
  const me = fen.split(' ')[1], foe = other(me), real = g => g && felt(g.net, drop) ? g : null;
  const kept = gainOf(fen, line, me, owed), chance = real(gainOf(fen, best, me, owed)), anyway = gainOf(fen, best, foe, owed);
  // What was lost before and can't be won back is no part of this move: then counting starts here.
  const over = anyway && owed && anyway.net === anyway.start;
  let cost = real(gainOf(fen, line, foe, over ? null : owed));
  if (cost && anyway && !over) {
    if (anyway.net >= cost.net) cost = null;
    else { // Only what goes beyond the losses that nothing could stop counts against the move.
      const won = [...cost.won], lost = [...cost.lost], also = [...anyway.won], paid = [...anyway.lost];
      cancel(won, also);
      cancel(lost, paid);
      if (won.length && !also.length && !paid.length) cost = { ...cost, net: cost.net - anyway.net };
    }
  }
  return { cost, chance: chance && chance.net > (kept?.net ?? 0) ? chance : null, kept, anyway };
}
