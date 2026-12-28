// Opening trainer rules without any screen code: walking through a line, and choosing Stockfish's replies.
import { Chess } from '../vendor/chess.js';
import { keyOf } from './lines.js';
import { ERRORS, reviewGame } from './review.js';

/** Weaker levels look at more moves and pick worse ones more often. `slack` is in hundredths of a pawn. */
export const LEVELS = {
  beginner: { label: 'Beginner', lines: 12, slack: 160, go: 'depth 12 movetime 1500' },
  easy: { label: 'Easy', lines: 8, slack: 80, go: 'depth 12 movetime 1500' },
  medium: { label: 'Medium', lines: 5, slack: 35, go: 'depth 13 movetime 1500' },
  hard: { label: 'Hard', lines: 3, slack: 12, go: 'depth 14 movetime 1500' },
  full: { label: 'Full strength', lines: 1, slack: 0, go: 'depth 20 movetime 2000' },
};

const centipawns = s => s.mate != null ? (s.mate > 0 ? 10000 - s.mate : -10000 - s.mate) : s.cp;

/** Picks a reply from engine lines (scores from White's side). A move that costs `slack` is e times less likely than the best. */
export function pickReply(lines, turn, slack, random = Math.random) {
  if (!slack) return lines[0].pv[0];
  const mine = s => centipawns(s) * (turn === 'w' ? 1 : -1), best = Math.max(...lines.map(mine));
  const weights = lines.map(l => Math.exp((mine(l) - best) / slack));
  let r = random() * weights.reduce((a, b) => a + b, 0);
  const i = weights.findIndex(w => (r -= w) < 0);
  return lines[Math.max(0, i)].pv[0];
}

/** One walk through a line. */
export class LineRun {
  constructor(line, side) {
    Object.assign(this, { line, side });
    this.sans = line.moves.split(' ');
    this.chess = new Chess();
    this.mistakes = 0;  // positions where the player needed help
    this.tries = 0;     // wrong tries in this position
  }
  get at() { return this.chess.history().length; }
  get done() { return this.at >= this.sans.length; }
  get mine() { return !this.done && this.chess.turn() === this.side; }
  get key() { return keyOf(this.at); }
  /** The next move of the line, whoever's it is. */
  get expected() { return this.done ? null : new Chess(this.chess.fen()).move(this.sans[this.at]); }
  get note() { return this.at ? this.line.notes?.[keyOf(this.at - 1)] ?? '' : ''; }
  advance() {
    this.tries = 0;
    return this.chess.move(this.sans[this.at]);
  }
  /** The player's move: {ok, move, text}. A wrong move is not played. */
  play(move) {
    const made = new Chess(this.chess.fen()).move(move);
    if (made.san === this.sans[this.at]) { this.advance(); return { ok: true, move: made }; }
    this.miss();
    return { ok: false, move: made, text: this.line.slips?.[this.key]?.[made.san] ?? `${made.san} isn't the move in this line.` };
  }
  /** Counts at most one mistake per position. */
  miss() { if (!this.tries++) this.mistakes++; }
}

/** The line to practise next: unseen first, then not yet known, then the one practised longest ago. */
export function nextLine(lines, progress, notId) {
  const rank = l => { const p = progress[l.id]; return !p ? 0 : p.known ? 2 : 1; };
  const pool = lines.length > 1 ? lines.filter(l => l.id !== notId) : lines;
  return pool.reduce((a, b) => rank(b) < rank(a) || (rank(b) === rank(a) && (progress[b.id]?.t ?? 0) < (progress[a.id]?.t ?? 0)) ? b : a);
}

/** Label and comment for one move. Bad moves can have opening names too (Fool's Mate), so those are not called book moves. */
export function labelMove(move, before, after, book) {
  const plain = reviewGame([move], [before, after]).moves[0];
  return ['inaccuracy', ...ERRORS].includes(plain.cls) ? plain : reviewGame([move], [before, after], book).moves[0];
}

/** How a finished game ended for `side`: {title, result}. */
export function ending(chess, side) {
  if (chess.isCheckmate()) {
    const won = chess.turn() !== side;
    return { title: won ? 'Checkmate. You won!' : 'Checkmate. Stockfish won.', result: chess.turn() === 'w' ? '0-1' : '1-0' };
  }
  const why = chess.isStalemate() ? 'stalemate' : chess.isThreefoldRepetition() ? 'the position came up three times' : chess.isInsufficientMaterial() ? 'not enough pieces left to win' : '50 moves without a capture or pawn move';
  return { title: `Draw: ${why}.`, result: '½-½' };
}
