// Pure review logic: scores -> win chance -> accuracy, move labels and comments.
// Every score is from White's point of view: {cp} or {mate}.
import { Chess } from '../vendor/chess.js';

export const CLASSES = {
  brilliant:  { label: 'Brilliant',  glyph: '!!', text: 'is brilliant' },
  great:      { label: 'Great',      glyph: '!',  text: 'is a great move' },
  best:       { label: 'Best',       glyph: '★',  text: 'is the best move' },
  excellent:  { label: 'Excellent',  glyph: '✓',  text: 'is excellent' },
  good:       { label: 'Good',       glyph: '·',  text: 'is good' },
  book:       { label: 'Book',       glyph: '≡',  text: 'is a book move' },
  inaccuracy: { label: 'Inaccuracy', glyph: '?!', text: 'is an inaccuracy' },
  mistake:    { label: 'Mistake',    glyph: '?',  text: 'is a mistake' },
  miss:       { label: 'Miss',       glyph: '✕',  text: 'is a missed chance' },
  blunder:    { label: 'Blunder',    glyph: '??', text: 'is a blunder' },
};
export const ERRORS = ['mistake', 'miss', 'blunder'];

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export const epd = fen => fen.split(' ').slice(0, 4).join(' ');
export const toUci = m => m.from + m.to + (m.promotion || '');

/** White's win chance (0-100), using lichess's published curve. */
export function winChance(score) {
  if (score.over) return score.over === 'w' ? 100 : score.over === 'b' ? 0 : 50;
  const cp = score.mate != null ? (score.mate > 0 ? 1000 : -1000) : clamp(score.cp, -1000, 1000);
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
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

// The public moves() writes out notation and a FEN for every move, about 20 times slower, and a review
// needs thousands of these lists. chess.js is vendored, so its internal list is safe to use here.
const captures = chess => chess._moves().filter(m => m.captured && (!m.promotion || m.promotion === 'q'));
const nameOf = sq => 'abcdefgh'[sq & 15] + (8 - (sq >> 4));
const numberOf = square => (8 - square[1]) * 16 + square.charCodeAt(0) - 97;

/** All legal moves as from-to squares, the way the engine writes them. */
export const legalMoves = fen => new Chess(fen)._moves().map(m => nameOf(m.from) + nameOf(m.to) + (m.promotion ?? ''));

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
export function threats(fen) {
  if (seen.has(fen)) return seen.get(fen);
  const chess = new Chess(fen), targets = new Map();
  for (const m of captures(chess)) targets.set(m.to, m.captured);
  const found = [...targets].map(([to, piece]) => ({ square: nameOf(to), piece, gain: exchange(chess, to) }));
  if (seen.size > 2000) seen.clear();
  seen.set(fen, found);
  return found;
}
const seen = new Map(); // a review is labelled twice, after the first look and after the deep one

export const biggestThreat = fen => threats(fen).reduce((best, t) => t.gain > best.gain ? t : best, { gain: 0 });

/** Material `move` newly offers, after what it captured. Pieces that already hung don't count. */
export function materialOffered(move) {
  const now = threats(move.after).filter(t => t.piece !== 'p' && t.gain >= 2);
  if (!now.length) return 0;
  const before = new Map();
  if (!new Chess(move.before).inCheck()) {
    const f = move.before.split(' ');
    f[1] = f[1] === 'w' ? 'b' : 'w';
    f[3] = '-';
    for (const t of threats(f.join(' '))) if (t.square !== move.from) before.set(t.square, t.gain);
  }
  return Math.max(...now.map(t => t.gain - (before.get(t.square) ?? 0))) - (move.captured ? VALUE[move.captured] : 0);
}

export function pvToSan(fen, pv, max = 8) {
  const c = new Chess(fen), out = [];
  for (const u of pv.slice(0, max)) {
    try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; }
  }
  return out;
}

export const moveAccuracy = loss => clamp(103.1668 * Math.exp(-0.04354 * loss) - 3.1669, 0, 100);

/** Label one move. Win values are for the player who moved, 0-100. */
export function classify({ isBook, isBest, onlyMove, isMate, loss, before, after, second, sacrifice, recapture, prevLoss, beforePrev }) {
  if (isBook) return 'book';
  if (onlyMove || isMate) return 'best';
  if ((isBest || loss <= 2) && sacrifice && after >= 45 && (second == null || second < 90)) return 'brilliant';
  if (isBest && second != null && before - second >= 15 && !recapture) return 'great';
  if (isBest) return 'best';
  if (loss >= 10 && prevLoss >= 10 && after >= beforePrev - 5) return 'miss';
  if (loss <= 2) return 'excellent';
  if (loss <= 5) return 'good';
  if (loss <= 10) return 'inaccuracy';
  if (loss <= 20) return 'mistake';
  return 'blunder';
}

const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const stdev = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };

/** Accuracy per side: average of volatility-weighted mean and harmonic mean. `keep(i)` limits it to some moves. */
export function gameAccuracy(wins, accs, firstTurn = 'w', keep = () => true) {
  if (!accs.length) return { w: null, b: null };
  const size = clamp(Math.round(accs.length / 10), 2, 8);
  const weights = accs.map((_, i) => {
    const start = Math.max(0, i + 2 - size);
    return clamp(stdev(wins.slice(start, Math.max(start + size, i + 2))), 0.5, 12);
  });
  const side = parity => {
    const idx = accs.map((_, i) => i).filter(i => i % 2 === parity && keep(i));
    if (!idx.length) return null;
    const total = idx.reduce((s, i) => s + weights[i], 0);
    const weighted = idx.reduce((s, i) => s + accs[i] * weights[i], 0) / total;
    const harmonic = idx.length / idx.reduce((s, i) => s + 1 / Math.max(accs[i], 1), 0);
    return (weighted + harmonic) / 2;
  };
  const p = firstTurn === 'w' ? 0 : 1;
  return { w: side(p), b: side(1 - p) };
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

/** What went wrong with a move, judged by the engine's reply and its first choice: {kind, ...details}. */
export function whatWentWrong(move, evBefore, evAfter) {
  const sign = move.color === 'w' ? 1 : -1, b = topScore(evBefore), a = topScore(evAfter);
  if (evAfter.over === 'd') return { kind: 'draw' };
  if (a.mate != null && a.mate * sign < 0 && !(b.mate != null && b.mate * sign < 0)) return { kind: 'mate', n: Math.abs(a.mate) };
  if (b.mate != null && b.mate * sign > 0 && !(a.mate != null && a.mate * sign > 0)) return { kind: 'missedMate', n: Math.abs(b.mate) };
  const reply = evAfter.lines?.[0]?.pv?.[0];
  const [replySan] = reply ? pvToSan(move.after, [reply]) : [];
  const threat = biggestThreat(move.after);
  const taken = move.captured ? VALUE[move.captured] : 0, net = threat.gain - taken;
  if (net >= 2 && reply?.slice(2, 4) === threat.square) return { kind: 'hung', replySan, piece: PIECE[threat.piece], square: threat.square };
  const bestMove = evBefore.lines[0].pv[0], c = new Chess(move.before);
  const bm = c.move({ from: bestMove.slice(0, 2), to: bestMove.slice(2, 4), promotion: bestMove[4] });
  if (bm.captured && VALUE[bm.captured] - exchange(c, numberOf(bm.to)) - taken >= 2) return { kind: 'missed', piece: PIECE[bm.captured], square: bm.to };
  return { kind: 'other', replySan };
}

/** Material `color` has gained (or lost, below zero) once an engine line has been played out. */
export function materialSwing(fen, pv, color) {
  const c = new Chess(fen), gains = [0];
  for (const u of pv.slice(0, 7)) {
    let m;
    try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    const won = (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0);
    gains.push(gains.at(-1) + (m.color === color ? won : -won));
  }
  // The line can stop halfway through an exchange, so trust the smaller of the last two counts.
  const [a, b] = gains.slice(-2).concat(gains.length < 2 ? 0 : []);
  return Math.sign(a) !== Math.sign(b) ? 0 : Math.sign(a) * Math.min(Math.abs(a), Math.abs(b));
}

function comment({ cls, move, evBefore, evAfter, bestSan, opening }) {
  const head = `${move.san} ${CLASSES[cls].text}.`;
  if (evAfter.over === move.color) return `${move.san} is checkmate.`;
  if (cls === 'book') return opening ? `${head} ${opening}.` : head;
  if (cls === 'brilliant') return `${head} It gives up material and it works.`;
  if (cls === 'great') return `${head} Nothing else comes close here.`;
  if (cls === 'best') return head;
  const best = bestSan ? ` ${bestSan} was best.` : '';
  if (cls === 'excellent' || cls === 'good') return head + best;

  const w = whatWentWrong(move, evBefore, evAfter);
  const why = {
    draw: ' It ends the game in a draw.',
    mate: ` It allows mate in ${w.n}.`,
    missedMate: ` There was a mate in ${w.n}.`,
    hung: ` ${w.replySan} wins material: your ${w.piece} on ${w.square} isn't safe.`,
    missed: ` You could have won a ${w.piece} on ${w.square}.`,
    other: w.replySan ? ` The strongest reply is ${w.replySan}.` : '',
  }[w.kind];
  return head + why + best;
}

/**
 * @param moves verbose chess.js moves
 * @param evals moves.length + 1 evaluations: {lines:[{cp|mate, pv}]} or {over}
 */
export function reviewGame(moves, evals, openings = {}) {
  const wins = evals.map(e => winChance(topScore(e)));
  const persp = (win, color) => color === 'w' ? win : 100 - win;
  let inBook = true, opening = '', prevLoss = 0;
  const out = moves.map((move, i) => {
    const me = move.color, evBefore = evals[i], evAfter = evals[i + 1];
    const best = evBefore.lines[0], bestUci = best.pv[0];
    const isBest = toUci(move) === bestUci;
    const before = persp(wins[i], me), after = persp(wins[i + 1], me);
    const loss = isBest ? 0 : Math.max(0, before - after);
    const name = openings[epd(move.after)];
    inBook = inBook && name !== undefined;
    if (name) opening = name;
    const second = evBefore.lines[1] ? persp(winChance(evBefore.lines[1]), me) : null;
    const sacrifice = !evAfter.over && loss <= 2 && materialOffered(move) >= 2;
    const prev = moves[i - 1];
    const cls = classify({
      isBook: inBook, isBest, isMate: evAfter.over === me, onlyMove: legalMoves(move.before).length === 1,
      loss, before, after, second, sacrifice,
      recapture: !!(prev?.captured && move.captured && prev.to === move.to),
      prevLoss, beforePrev: i ? persp(wins[i - 1], me) : 50,
    });
    prevLoss = loss;
    const [bestSan] = pvToSan(move.before, [bestUci]);
    return {
      cls, loss, isBest, better: loss > 2 && cls !== 'book', accuracy: moveAccuracy(loss), bestUci, bestSan, opening,
      comment: comment({ cls, move, evBefore, evAfter, bestSan: isBest ? '' : bestSan, opening }),
    };
  });
  const counts = { w: {}, b: {} };
  out.forEach((r, i) => { const c = counts[moves[i].color]; c[r.cls] = (c[r.cls] || 0) + 1; });
  const accuracyOf = keep => gameAccuracy(wins, out.map(r => r.accuracy), moves[0]?.color, keep);
  const at = phases(moves.map(m => m.before));
  return {
    moves: out, wins, counts, opening, accuracy: accuracyOf(),
    phases: Object.fromEntries(['opening', 'middlegame', 'endgame'].map(p => [p, accuracyOf(i => at[i] === p)])),
  };
}
