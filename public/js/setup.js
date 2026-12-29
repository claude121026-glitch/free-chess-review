// How a loss of material came about: from the move itself, from a threat that was already there, or from a piece left
// unprotected earlier. Read off the moves and the engine's lines; anything they don't show is left unsaid. No screen code.
import { Chess } from '../vendor/chess.js';
import { materialSwing, pvToSan, threats, toUci, topScore, whatWentWrong, winChance } from './review.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const other = c => c === 'w' ? 'b' : 'w';
const parts = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

/** Ways a loss starts, as the report lists them. */
export const STARTS = {
  walked: { label: 'Moving a piece into it', tip: 'Before you let go of a piece, look at every capture and check your opponent has on its new square.' },
  opened: { label: 'Allowing it with another move', tip: 'Before you play a move, ask what it stops guarding and which lines it opens.' },
  threat: { label: 'Missing a threat that was already there', tip: "After each move by your opponent, ask what they would do if you passed." },
  loose: { label: 'Leaving a piece unprotected earlier', tip: 'Every few moves, find your pieces that nothing protects. Tactics aim at them.' },
};

/** The position before a move with the turn passed to the opponent; null when passing isn't possible. */
export function passed(fen) {
  if (new Chess(fen).inCheck()) return null;
  const f = fen.split(' ');
  f[1] = other(f[1]);
  f[3] = '-';
  try { return new Chess(f.join(' ')).fen(); } catch { return null; }
}

const loses = (move, before, after) => whatWentWrong(move, before, after).kind === 'hung'
  || !!after.lines[0] && materialSwing(move.before, [toUci(move), ...after.lines[0].pv], move.color) <= -2;

/** Moves that lose material, whose start depends on what the opponent was threatening before them: [{i, fen}]. */
export function openQuestions(moves, evals) {
  return moves.flatMap((m, i) => {
    const [b, a] = [evals[i], evals[i + 1]];
    if (b.over || b.idle || toUci(m) === b.lines[0].pv[0]) return [];
    const loss = (winChance(topScore(b)) - winChance(topScore(a))) * (m.color === 'w' ? 1 : -1);
    const fen = loss > 5 && loses(m, b, a) && passed(m.before);
    return fen ? [{ i, fen }] : [];
  });
}

/** The pieces of `color` that `line` wins from `fen`, in order: [{type, square, by, stayed, net}], `square` being where each stands in `fen`. */
function victims(fen, line, color, taken = null) {
  const c = new Chess(fen), from = new Map(), done = [], out = [];
  for (const u of line) { try { done.push(c.move(parts(u))); } catch { break; } }
  done.forEach((m, k) => {
    if (m.color === color) {
      from.set(m.to, from.get(m.from) ?? m.from);
      from.delete(m.from);
    } else if (m.captured) {
      const back = done[k + 1], gave = k ? done[k - 1] : taken;
      const net = VALUE[m.captured] - (back?.captured && back.to === m.to ? VALUE[m.piece] : 0) - (gave?.captured && gave.to === m.to ? VALUE[gave.captured] : 0);
      const square = from.get(m.to) ?? m.to;
      if (net >= 2) out.push({ net, type: m.captured, square, by: m.piece, stayed: square === m.to });
      from.delete(m.to);
    }
  });
  return out;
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
  const move = moves[i], me = move.color, v = victims(move.after, reply, me, move).reduce((a, b) => a?.net >= b.net ? a : b, null);
  if (!v || v.type === 'p' || v.type === 'k') return null;
  const was = cameFrom(move, v.square), fen = idle && passed(move.before);
  const easy = fen ? threats(fen).filter(t => t.gain >= 2) : [];
  // `calm`: the engine found nothing to win before this move either.
  const facts = { piece: PIECE[v.type], square: v.square, san: move.san, calm: !!fen && !easy.length && materialSwing(fen, idle, me) > -1 };
  // A threat is a capture that simply wins the piece, or one within the first two moves of the engine's line. Further on, lines differ from one search to the next.
  const taker = easy.some(t => t.square === was) && [...new Chess(fen).moves({ verbose: true })].filter(m => m.to === was).sort((a, b) => VALUE[a.piece] - VALUE[b.piece])[0];
  if (taker) return { ...facts, start: 'threat', was, threat: taker.san };
  if (fen && victims(fen, idle.slice(0, 4), me).some(x => x.square === was)) return { ...facts, start: 'threat', was, threat: pvToSan(fen, idle, 1)[0] };
  if (was !== v.square) return { ...facts, start: 'walked' };

  const loose = (at, sq) => !new Chess(at).attackers(sq, me).length;
  // Protection only helps where the piece stands, and against a taker worth about as much.
  if (!v.stayed || VALUE[v.by] < VALUE[v.type] - 1 || !loose(move.after, v.square)) return { ...facts, start: 'opened' };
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

/** The start in words. `mine` false speaks about the opponent, by colour. */
export function tellSetup(s, color, mine = true) {
  const side = color === 'w' ? 'White' : 'Black', foe = color === 'w' ? 'Black' : 'White';
  const your = mine ? 'your' : `${side}'s`, Your = mine ? 'Your' : your, Their = mine ? 'Their' : `${foe}'s`, it = `${your} ${s.piece} on ${s.square}`;
  const calm = s.calm ? 'Nothing was threatened before this move. ' : '';
  if (s.start === 'threat') return `The threat was there before this move: play starting with ${s.threat} would have won ${your} ${s.piece} on ${s.was}. ${s.san} didn't solve that.`;
  if (s.start === 'walked') return `${calm}${Your} ${s.piece} went to ${s.square}, right into it.`;
  if (s.guard) return `${calm}Until now ${it} was protected. ${s.san} took that away.`;
  if (s.start === 'opened') return `${calm}${s.san} itself let it happen.`;
  const cause = s.moved ? `${Your} ${s.piece} went to ${s.square} on move ${s.no}, where nothing protected it.`
    : `${s.own ? Your : Their} move ${s.by} (move ${s.no}) left ${it} without protection.`;
  return `${cause} ${s.turns > 1 ? `It stayed that way for ${s.turns} moves, until a tactic could use it.` : 'That made this tactic possible.'}`;
}
