// Puzzle rules without any screen code: solving, rating, and choosing what comes next.
import { Chess } from '../vendor/chess.js';

/** Puzzles are stored in files by rating: 400 means 400-499. The first and last also hold everything beyond them. */
export const BANDS = Array.from({ length: 23 }, (_, i) => 400 + i * 100);
export const bandOf = rating => Math.min(BANDS.at(-1), Math.max(BANDS[0], Math.floor(rating / 100) * 100));

export const THEMES = {
  mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', fork: 'Fork', pin: 'Pin', skewer: 'Skewer',
  discoveredAttack: 'Discovered attack', doubleCheck: 'Double check', hangingPiece: 'Hanging piece', trappedPiece: 'Trapped piece',
  sacrifice: 'Sacrifice', deflection: 'Deflection', attraction: 'Attraction', backRankMate: 'Back-rank mate',
  smotheredMate: 'Smothered mate', promotion: 'Promotion', defensiveMove: 'Defence', quietMove: 'Quiet move',
  opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame',
};

export const fromRow = ([id, fen, moves, rating, themes]) => ({ id, fen, moves: moves.split(' '), rating, themes: themes ? themes.split(' ') : [] });

const parts = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

/** One attempt at a puzzle. The first move belongs to the opponent and sets the puzzle up. */
export class Attempt {
  constructor(puzzle) {
    this.puzzle = puzzle;
    this.chess = new Chess(puzzle.fen);
    this.color = this.chess.turn() === 'w' ? 'b' : 'w';
    this.at = 0;
    this.last = null;
  }
  get fen() { return this.chess.fen(); }
  get expected() { return this.puzzle.moves[this.at]; }
  get solved() { return this.at >= this.puzzle.moves.length; }
  /** Plays the next move of the solution, whoever's it is. */
  advance() {
    this.last = this.chess.move(parts(this.expected));
    this.at++;
    return this.last;
  }
  /** The solver's move: 'solved', 'right' (more to find) or 'wrong' (the move is taken back). */
  play(move) {
    const uci = move.from + move.to + (move.promotion ?? '');
    const made = this.chess.move(move);
    if (uci !== this.expected && !this.chess.isCheckmate()) {
      this.chess.undo();
      this.wrong = made;
      return 'wrong';
    }
    this.last = made;
    this.at = this.chess.isCheckmate() ? this.puzzle.moves.length : this.at + 1;
    return this.solved ? 'solved' : 'right';
  }
}

/** Elo update. New players move fast, then the rating settles. */
export function newRating(rating, puzzleRating, won, played) {
  const k = played < 10 ? 64 : played < 30 ? 32 : 20;
  const expected = 1 / (1 + 10 ** ((puzzleRating - rating) / 400));
  const change = Math.round(k * ((won ? 1 : 0) - expected)) || (won ? 1 : -1);
  return Math.max(100, rating + change);
}

/** A random unseen puzzle close to `rating`; seen ones only if nothing else is left. */
export function choose(puzzles, rating, seen, random = Math.random) {
  if (!puzzles.length) return null;
  const fresh = puzzles.filter(p => !seen.has(p.id));
  const near = (fresh.length ? fresh : puzzles).sort((a, b) => Math.abs(a.rating - rating) - Math.abs(b.rating - rating)).slice(0, 40);
  return near[Math.floor(random() * near.length)];
}

/** Target rating of the next Puzzle Sprint puzzle. */
export const rushRating = solved => Math.min(2650, 450 + solved * 55);

/** Days since 1970 on the player's own calendar, so the daily puzzle changes at local midnight. */
export const dayNumber = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);

/** Days in a row up to today, or up to yesterday if today isn't solved yet. */
export function dayStreak(days, today) {
  const set = new Set(days);
  let d = set.has(today) ? today : today - 1, n = 0;
  while (set.has(d)) { n++; d--; }
  return n;
}
