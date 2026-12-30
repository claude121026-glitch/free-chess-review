// Pure review logic: scores -> winning chance -> accuracy and move labels.
// Every score is from White's point of view: {cp} or {mate}.
// The curve, the limits and the accuracy formula were checked against 70 games reviewed elsewhere, by players rated 300 to 2750.
import { Chess } from '../vendor/chess.js';
import { compare, materialOffered, nameOf, owedAt, play, threats } from './material.js';
import { comment } from './explain.js';

export { biggestThreat, materialOffered, threats } from './material.js';

export const CLASSES = {
  brilliant:  { label: 'Brilliant',  glyph: '!!', text: 'is brilliant' },
  great:      { label: 'Great',      glyph: '!',  text: 'is a great move' },
  best:       { label: 'Best',       glyph: '★',  text: 'is the best move' },
  excellent:  { label: 'Excellent',  glyph: '✓',  text: 'is excellent' },
  good:       { label: 'Good',       glyph: '·',  text: 'is good' },
  book:       { label: 'Book',       glyph: '≡',  text: 'is a book move' },
  forced:     { label: 'Forced',     glyph: '→',  text: 'was the only legal move' },
  inaccuracy: { label: 'Inaccuracy', glyph: '?!', text: 'is an inaccuracy' },
  mistake:    { label: 'Mistake',    glyph: '?',  text: 'is a mistake' },
  miss:       { label: 'Miss',       glyph: '✕',  text: 'is a missed chance' },
  blunder:    { label: 'Blunder',    glyph: '??', text: 'is a blunder' },
};
export const ERRORS = ['mistake', 'miss', 'blunder'];

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export const epd = fen => fen.split(' ').slice(0, 4).join(' ');
export const toUci = m => m.from + m.to + (m.promotion || '');

/**
 * Engines count in pawns of different sizes. The limits below come from one that shows +4.4 where ours shows +3, so scores are converted first.
 * [our engine's pawns, the same advantage there, chance to win at club level in %]; straight lines in between.
 */
const SCALE = [[0, 0, 50], [.5, .5, 53.8], [1, 1.13, 59.9], [1.5, 1.74, 66.4], [2, 2.5, 72.8], [2.5, 3.4, 78.2], [3, 4.36, 83.2], [3.5, 5.45, 88.6], [4, 6.7, 94.3],
  [5, 8.4, 97.8], [6, 9.13, 98.7], [7, 9.57, 99.1], [8, 9.85, 99.3], [10, 10.6, 99.5], [15, 15, 100]];
function convert(cp, column) {
  const size = Math.min(Math.abs(cp) / 100, 15), k = Math.max(1, SCALE.findIndex(([p]) => p >= size)), a = SCALE[k - 1], b = SCALE[k];
  return a[column] + (b[column] - a[column]) * (size - a[0]) / (b[0] - a[0]);
}

/** White's winning chance, 0-100. */
export function winChance(score) {
  if (score.over) return { w: 100, b: 0, d: 50 }[score.over];
  if (score.mate != null) return score.mate > 0 ? 100 : 0;
  const chance = convert(score.cp, 2);
  return score.cp < 0 ? 100 - chance : chance;
}

export function formatScore(s) {
  if (!s) return '–';
  if (s.over) return s.over === 'w' ? '1-0' : s.over === 'b' ? '0-1' : '½-½';
  if (s.mate != null) return (s.mate < 0 ? '-' : '') + 'M' + Math.abs(s.mate);
  const v = s.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 1 : 2);
}

/** Score for a finished position, or null if play goes on. */
export function terminalScore(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { over: c.turn() === 'w' ? 'b' : 'w' };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { over: 'd' };
  return null;
}

/** Evaluations to fill in for a game. Only its last position can need none: over the board, play sometimes goes on after a dead draw. */
export function emptyEvals(fens) {
  const end = terminalScore(fens.at(-1));
  return fens.map((_, i) => end && i === fens.length - 1 ? { ...end, lines: [] } : null);
}

export const topScore = ev => ev.over ? { over: ev.over } : ev.lines[0];

/** All legal moves as from-to squares, the way the engine writes them. */
export const legalMoves = fen => new Chess(fen)._moves().map(m => nameOf(m.from) + nameOf(m.to) + (m.promotion ?? ''));

export const pvToSan = (fen, pv, max = 8) => play(fen, pv.slice(0, max)).map(m => m.san);

/* ---------- Accuracy ---------- */

// Accuracy uses a smooth curve of its own. Every move starts at 100 points and pays for the chance it gives away; a bad one goes below zero.
const STEEP = 0.23, PRICE = 900, WORST = -70;
const smooth = score => score.over || score.mate != null ? winChance(score) / 100 : 1 / (1 + Math.exp(-STEEP * Math.sign(score.cp) * convert(score.cp, 1)));

/** Points for one move, 100 at best. `before` and `after` are the scores around it. */
export const moveAccuracy = (before, after, color) => Math.max(WORST, 100 - PRICE * Math.max(0, (smooth(before) - smooth(after)) * (color === 'w' ? 1 : -1)));

/** Accuracy per side: the average of its moves, never below 0. `keep(i)` limits it to some of them. */
export function gameAccuracy(points, colors, keep = () => true) {
  const side = color => {
    const own = points.filter((_, i) => colors[i] === color && keep(i));
    return own.length ? Math.max(0, own.reduce((s, x) => s + x, 0) / own.length) : null;
  };
  return { w: side('w'), b: side('b') };
}

/* ---------- Labels ---------- */

/** Label one move. Winning chances are for the player who moved, 0-100. */
export function classify({ known, first, isBest, onlyMove, isMate, loss, before, after, second, sacrifice, easy, prevLoss = 0, costly = () => false, missed = () => false, careless = () => null }) {
  if (onlyMove) return 'forced';
  if (known && loss <= (first ? 10 : 5)) return 'book';
  if (isMate) return 'best';
  if ((isBest || loss <= 2) && sacrifice && after >= 45 && (second == null || second < 90)) return 'brilliant';
  if (isBest && second != null && before - second >= 10 && before >= 33 && !easy()) return 'great';
  if (isBest) return 'best';
  if (loss <= 10) {
    const plain = loss <= 2 ? 'excellent' : loss <= 5 ? 'good' : 'inaccuracy', found = careless();
    return found === 'good' ? plain === 'inaccuracy' ? plain : found : found ?? plain;
  }
  if (loss > 20 && costly()) return 'blunder';
  // The other side had just gone wrong and this gives the chance back, or it lets a won piece or a forced checkmate go.
  if (prevLoss >= 10 && loss <= 2 * prevLoss && before >= 33 || missed()) return 'miss';
  return 'mistake';
}

/** 'opening' | 'middlegame' | 'endgame' for each position, judged by pieces left and back ranks. */
export function phases(fens) {
  const order = ['opening', 'middlegame', 'endgame'];
  let at = 0;
  return fens.map(fen => {
    const rows = fen.split(' ')[0].split('/');
    const pieces = (rows.join('').match(/[nbrq]/gi) ?? []).length;
    const sparse = (rows[0].match(/[a-z]/g) ?? []).length < 4 || (rows[7].match(/[A-Z]/g) ?? []).length < 4;
    at = Math.max(at, pieces <= 6 ? 2 : pieces <= 10 || sparse ? 1 : 0);
    return order[at];
  });
}

/** How far the mover's score falls with a move, in centipawns; Infinity when checkmate comes into it. */
export function dropOf(move, evBefore, evAfter) {
  const b = topScore(evBefore), a = topScore(evAfter);
  return b.cp == null || a.cp == null ? Infinity : (b.cp - a.cp) * (move.color === 'w' ? 1 : -1);
}

/** What a move costs, lets go and wins beside the engine's first choice, as compare() gives it. `owed` is what the captures right before it left open. */
export function ledger(move, evBefore, evAfter, owed = null) {
  return compare(move.before, [toUci(move), ...(evAfter.lines?.[0]?.pv ?? [])], evBefore.lines[0].pv, owed, dropOf(move, evBefore, evAfter));
}

/** What went wrong with a move, judged by the engine's reply and its first choice: {kind, ...details}. */
export function whatWentWrong(move, evBefore, evAfter, owed = null) {
  const was = mateFor(move, evBefore), now = mateFor(move, evAfter);
  if (evAfter.over === 'd') return { kind: 'draw' };
  if (now < 0 && was >= 0 || hurried(was, now)) return { kind: 'mate', n: -now };
  if (was > 0 && now <= 0) return { kind: 'missedMate', n: was };
  const { cost, chance, kept } = ledger(move, evBefore, evAfter, owed), taken = cost?.steps[cost.key]?.took;
  if (cost?.net >= 2 && cost.key === 1) return { kind: 'hung', piece: taken.type, square: taken.on };
  if (cost?.net >= 2 && (taken || cost.made.length)) return { kind: 'tactic' };
  // Not taking back counts as missing something too.
  return { kind: cost?.net >= 2 || chance?.net >= 2 + (kept?.net ?? 0) ? 'missed' : 'other' };
}

const SOON = 7; // half-moves within which material has to fall for a move to be a plain blunder

/** Moves to checkmate for the side that plays `move`: 3 is its own mate in three, -3 the other side's; 0 when nobody has one. */
const mateFor = (move, ev) => (topScore(ev).mate ?? 0) * (move.color === 'w' ? 1 : -1);
/** Whether a side that was being mated anyway now goes much faster than it had to. */
const hurried = (was, now) => was < 0 && now < 0 && now >= -2 && now - was >= 3;

/** In a decided game the winning chance hardly moves. These things a person would point out anyway: a label, or null. */
function careless(move, evBefore, evAfter, before, cost) {
  const was = mateFor(move, evBefore), now = mateFor(move, evAfter);
  if (was === 1) return 'miss'; // checkmate was there on the spot
  if (was > 0 && now <= 0) return was <= 3 ? 'miss' : 'good';
  if (now < 0 && was >= 0) return now >= -3 ? 'mistake' : 'good';
  if (hurried(was, now)) return 'inaccuracy';
  const drop = dropOf(move, evBefore, evAfter);
  return before <= 15 && drop >= 200 && drop < Infinity && cost()?.net >= 2 && cost().k < SOON && !cost().made.length ? 'mistake' : null;
}

/** Taking back, or taking something that is simply free: not hard to find. */
export const easyCapture = (move, prev) => !!move.captured && (!!prev?.captured && prev.to === move.to || threats(move.before).some(t => t.square === move.to && t.gain >= 1));

/** The number of moves from the start that are known opening play; the other side may have reached a known position by another road. */
function bookEnd(moves, openings) {
  for (let i = Math.min(moves.length, 40) - 1; i >= 0; i--) if (openings[epd(moves[i].after)] !== undefined) return i + 1;
  return 0;
}

/**
 * @param moves verbose chess.js moves
 * @param evals moves.length + 1 evaluations: {lines:[{cp|mate, pv}]} or {over}
 * @param before what the captures before the first of these moves left open, as owedAt() gives it
 */
export function reviewGame(moves, evals, openings = {}, before = null) {
  const wins = evals.map(e => winChance(topScore(e))), known = bookEnd(moves, openings);
  const persp = (win, color) => color === 'w' ? win : 100 - win, open = before;
  let opening = '', prevLoss = 0;
  const out = moves.map((move, i) => {
    const me = move.color, evBefore = evals[i], evAfter = evals[i + 1];
    const best = evBefore.lines[0], bestUci = best.pv[0];
    const isBest = toUci(move) === bestUci;
    const before = persp(wins[i], me), after = persp(wins[i + 1], me);
    const loss = isBest ? 0 : Math.max(0, before - after);
    opening = openings[epd(move.after)] || opening;
    const second = evBefore.lines[1] ? persp(winChance(evBefore.lines[1]), me) : null, prev = moves[i - 1], owed = i ? owedAt(moves, i) : open;
    let found;
    const cost = () => (found ??= ledger(move, evBefore, evAfter, owed)).cost;
    const cls = classify({
      known: i < known, first: move.before.endsWith(' 1'), isBest, isMate: evAfter.over === me, onlyMove: legalMoves(move.before).length === 1,
      loss, before, after, second, prevLoss,
      sacrifice: !evAfter.over && loss <= 2 && materialOffered(move) >= 2,
      easy: () => easyCapture(move, prev),
      costly: () => !!evAfter.over || topScore(evAfter).mate != null || cost()?.k < SOON,
      missed: () => ['missed', 'missedMate'].includes(whatWentWrong(move, evBefore, evAfter, owed).kind),
      careless: () => careless(move, evBefore, evAfter, before, cost),
    });
    const gift = prevLoss >= 10 && prev.san;
    prevLoss = loss;
    const [bestSan] = pvToSan(move.before, [bestUci]), name = opening;
    return {
      cls, loss, isBest, known: i < known, better: loss > 2 && cls !== 'book', accuracy: isBest ? 100 : moveAccuracy(topScore(evBefore), topScore(evAfter), me), bestUci, bestSan, opening, owed, gift,
      // Written only when someone looks at the move.
      comment: reader => comment({ cls, move, owed, gift, evBefore, evAfter, bestSan: isBest ? '' : bestSan, opening: name, win: [before, after] }, reader),
    };
  });
  const counts = { w: {}, b: {} };
  out.forEach((r, i) => { const c = counts[moves[i].color]; c[r.cls] = (c[r.cls] || 0) + 1; });
  const colors = moves.map(m => m.color), accuracyOf = keep => gameAccuracy(out.map(r => r.accuracy), colors, keep);
  const at = phases(moves.map(m => m.before));
  return {
    moves: out, wins, counts, opening, accuracy: accuracyOf(),
    phases: Object.fromEntries(['opening', 'middlegame', 'endgame'].map(p => [p, accuracyOf(i => at[i] === p)])),
  };
}
