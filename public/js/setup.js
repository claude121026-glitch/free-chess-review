// How a loss of material came about: from the move itself, from a threat that was already there, or from a piece left
// unprotected earlier. Read off the moves and the engine's lines; anything they don't show is left unsaid. No screen code.
import { Chess } from '../vendor/chess.js';
import { voice } from './explain.js';
import { PIECE, VALUE, gainOf, other, owedAt, passed, played, quickMoves, threats } from './material.js';
import { pvToSan, toUci, topScore, whatWentWrong, winChance } from './review.js';

/** Ways a loss starts, as the report lists them. */
export const STARTS = {
  walked: { label: 'Moving a piece into it', tip: 'Before you let go of a piece, look at every capture and check your opponent has on its new square.' },
  opened: { label: 'Allowing it with another move', tip: 'Before you play a move, ask what it stops guarding and which lines it opens.' },
  threat: { label: 'Missing a threat that was already there', tip: "After each move by your opponent, ask what they would do if you passed." },
  loose: { label: 'Leaving a piece unprotected earlier', tip: 'Every few moves, find your pieces that nothing protects. Tactics aim at them.' },
};

const loses = (moves, i, evals) => ['hung', 'tactic'].includes(whatWentWrong(moves[i], evals[i], evals[i + 1], owedAt(moves, i)).kind);

/** Moves that lose material, whose start depends on what the opponent was threatening before them: [{i, fen}]. */
export function openQuestions(moves, evals) {
  return moves.flatMap((m, i) => {
    const [b, a] = [evals[i], evals[i + 1]];
    if (b.over || b.idle || toUci(m) === b.lines[0].pv[0]) return [];
    const loss = (winChance(topScore(b)) - winChance(topScore(a))) * (m.color === 'w' ? 1 : -1);
    const fen = loss > 5 && loses(moves, i, evals) && passed(m.before);
    return fen ? [{ i, fen }] : [];
  });
}

/** The piece of `color` that `line` wins from `fen`: {type, square, by, stayed}, `square` being where it stands in `fen`. */
function victim(fen, line, color) {
  const g = gainOf(fen, line, other(color)), key = g?.net >= 2 && g.steps[g.key];
  return key ? { type: key.took.type, square: key.took.square, by: key.by.type, stayed: key.took.square === key.took.on, taker: key.m.from } : null;
}

/** Where the piece that stood on `square` is after `m`, a move by its own side. */
function wentTo(m, square) {
  if (m.from === square) return m.to;
  const rank = m.from[1];
  if (m.flags.includes('k') && square === 'h' + rank) return 'f' + rank;
  if (m.flags.includes('q') && square === 'a' + rank) return 'd' + rank;
  return square;
}

/** Where the piece now on `square` stood before `m`, a move by its own side. */
function cameFrom(m, square) {
  if (m.to === square) return m.from;
  const rank = m.from[1];
  if (m.flags.includes('k') && square === 'f' + rank) return 'h' + rank;
  if (m.flags.includes('q') && square === 'd' + rank) return 'a' + rank;
  return square;
}

/**
 * How `moves[i]` came to lose material, or null if the engine's `reply` doesn't show a piece being won.
 * `idle` is the opponent's best line had the player passed, when it was looked up.
 * {start, piece, square, san, calm, was?, threat?, guard?, at?, no?, by?, moved?, turns?}
 */
export function setup(moves, i, reply, idle = null) {
  const move = moves[i], me = move.color, v = victim(move.before, [toUci(move), ...reply], me);
  if (!v || v.type === 'p') return null;
  const was = v.square, square = wentTo(move, was), fen = idle && passed(move.before);
  const easy = fen ? threats(fen).filter(t => t.gain >= 2) : [];
  // `calm`: the engine found nothing to win before this move either.
  const facts = { piece: PIECE[v.type], square, san: move.san, calm: !!fen && !easy.length && !gainOf(fen, idle, other(me)) };
  // A threat is a capture that simply wins the piece, or one within the first moves of the engine's line. Further on, lines differ from one search to the next.
  const taker = easy.some(t => t.square === was) && quickMoves(new Chess(fen)).filter(m => m.to === was).sort((a, b) => VALUE[a.piece] - VALUE[b.piece])[0];
  if (taker) return { ...facts, start: 'threat', was, threat: played(fen, taker.uci).san };
  if (fen && victim(fen, idle.slice(0, 5), me)?.square === was) return { ...facts, start: 'threat', was, threat: pvToSan(fen, idle, 1)[0] };
  if (was !== square) return { ...facts, start: 'walked' };

  const loose = (at, sq) => !new Chess(at).attackers(sq, me).length;
  // Protection only helps where the piece stands, and against a taker worth about as much.
  if (!v.stayed || VALUE[v.by] < VALUE[v.type] - 1 || !loose(move.after, square)) return { ...facts, start: 'opened' };
  if (!loose(move.before, was)) return { ...facts, start: 'opened', guard: true };
  let sq = was, at = -1, moved = false;
  for (let j = i - 1; j >= 0; j--) {
    const prior = moves[j].color === me ? cameFrom(moves[j], sq) : sq;
    if (prior !== sq || !loose(moves[j].before, prior)) { at = j; moved = prior !== sq; break; }
  }
  if (at < 0) return { ...facts, start: 'opened' }; // a rook at home, for one, was never protected: nothing to learn there
  const m = moves[at];
  return { ...facts, start: 'loose', at, no: +m.before.split(' ')[5], by: m.san, own: m.color === me, moved, turns: moves.slice(at + 1, i + 1).filter(x => x.color === me).length };
}

/** The start in words, for a loss by `color`. `reader` is the side spoken to as "you", if any. */
export function tellSetup(s, color, reader = color) {
  const cap = t => t[0].toUpperCase() + t.slice(1), your = voice(color, reader).whose, Your = cap(your), Their = cap(voice(other(color), reader).whose), it = `${your} ${s.piece} on ${s.square}`;
  const calm = s.calm ? 'Nothing was threatened before this move. ' : '';
  if (s.start === 'threat' && s.was !== s.square) return `${Your} ${s.piece} on ${s.was} was already under attack before this move, and ${s.square} is no safer.`;
  if (s.start === 'threat') return `The threat was there before this move: play starting with ${s.threat} would have won ${your} ${s.piece} on ${s.was}. ${s.san} didn't solve that.`;
  if (s.start === 'walked') return `${calm}${Your} ${s.piece} went to ${s.square}, right into it.`;
  if (s.guard) return `${calm}Until now ${it} was protected. ${s.san} took that away.`;
  if (s.start === 'opened') return `${calm}${s.san} itself let it happen.`;
  const cause = s.moved ? `${Your} ${s.piece} went to ${s.square} on move ${s.no}, where nothing protected it.`
    : `${s.own ? Your : Their} move ${s.by} (move ${s.no}) left ${it} without protection.`;
  return `${cause} ${s.turns > 1 ? `It stayed that way for ${s.turns} moves, until a tactic could use it.` : 'That made this tactic possible.'}`;
}
