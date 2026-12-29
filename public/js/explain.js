// Why a move was wrong and why another one works, in words. Everything said here is read off the board
// or the engine's line, never guessed. No screen code.
import { Chess } from '../vendor/chess.js';
import { setup } from './setup.js';
import { ERRORS, materialSwing, phases, pvToSan, threats, toUci, whatWentWrong } from './review.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const HOME = { w: { n: ['b1', 'g1'], b: ['c1', 'f1'] }, b: { n: ['b8', 'g8'], b: ['c8', 'f8'] } };
const other = c => c === 'w' ? 'b' : 'w';
const parts = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const points = n => `${n} ${n === 1 ? 'point' : 'points'} of material`;
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;

/** Position after an engine move, as a verbose chess.js move; null if it can't be played. */
export function played(fen, uci) {
  try { return new Chess(fen).move(parts(uci)); } catch { return null; }
}
/** Engine moves with numbers: "10...Qb4+ 11.Nc3 Qxb3". */
export function numbered(fen, uciLine, max = 5) {
  const f = fen.split(' ');
  let n = +f[5], white = f[1] === 'w';
  return pvToSan(fen, uciLine, max).map((san, k) => {
    const text = white ? `${n}.${san}` : `${k ? '' : `${n}...`}${san}`;
    if (!white) n++;
    white = !white;
    return text;
  }).join(' ');
}

/* ---------- Why a move works ---------- */

const swapTurn = fen => { const f = fen.split(' '); f[1] = other(f[1]); f[3] = '-'; return f.join(' '); };
/** What the opponent of the side to move could win if it were their turn: Map(square -> gain). */
function dangers(fen) {
  if (new Chess(fen).inCheck()) return new Map();
  try { return new Map(threats(swapTurn(fen)).filter(t => t.gain >= 1).map(t => [t.square, t.gain])); } catch { return new Map(); }
}
const centre = sq => Math.max(Math.abs('abcdefgh'.indexOf(sq[0]) - 3.5), Math.abs(sq[1] - 4.5));

function isPassed(chess, sq, color) {
  const file = 'abcdefgh'.indexOf(sq[0]), dir = color === 'w' ? 1 : -1;
  for (let r = +sq[1] + dir; r > 1 && r < 8; r += dir) for (const f of [file - 1, file, file + 1]) {
    const p = f >= 0 && f < 8 && chess.get('abcdefgh'[f] + r);
    if (p && p.type === 'p' && p.color !== color) return false;
  }
  return true;
}

/** Facts in favour of `uci` in `fen`, strongest first, as sentences. `pv` is the engine's line starting with it. */
export function reasons(fen, uci, pv = [uci]) {
  const m = played(fen, uci);
  if (!m) return [];
  const out = [], after = new Chess(m.after), me = m.color, them = other(me);
  if (after.isCheckmate()) return ['It is checkmate.'];
  const swing = pv.length > 1 ? materialSwing(fen, pv, me) : 0;
  if (swing >= 2) out.push(`It wins material: you come out ${points(swing)} ahead.`);
  if (m.promotion) out.push(`The pawn becomes a ${PIECE[m.promotion]}.`);
  else if (m.captured) out.push(`It takes the ${PIECE[m.captured]} on ${m.to}.`);
  if (/[kq]/.test(m.flags)) out.push('It brings your king to safety and a rook into play.');

  // Real targets: worth more than the attacker, or not protected.
  const targets = after.board().flat().filter(p => p && p.color === them && p.type !== 'k' && after.attackers(p.square, me).includes(m.to)
    && (VALUE[p.type] > VALUE[m.promotion ?? m.piece] || !after.attackers(p.square, them).length));
  const named = targets.sort((a, b) => VALUE[b.type] - VALUE[a.type]).slice(0, 2).map(p => `the ${PIECE[p.type]} on ${p.square}`);
  if (after.inCheck()) out.push(named.length ? `It gives check and attacks ${list(named)} at the same time.` : 'It gives check, so the reply is forced.');
  else if (named.length) out.push(`It attacks ${list(named)}${named.length > 1 ? ' at the same time' : ''}.`);

  const before = dangers(fen), still = new Set(threats(m.after).filter(t => t.gain >= 1).map(t => t.square)), board = new Chess(fen);
  if (before.has(m.from) && !still.has(m.to)) out.push(`It moves your ${PIECE[m.piece]} out of danger.`);
  const saved = [...before.keys()].filter(sq => sq !== m.from && !still.has(sq) && VALUE[board.get(sq)?.type] < 100);
  if (saved.length) out.push(`It deals with the threat to your ${PIECE[board.get(saved[0]).type]} on ${saved[0]}.`);

  const stage = phases([fen])[0];
  if (stage !== 'endgame') {
    if (HOME[me][m.piece]?.includes(m.from)) out.push(`It brings the ${PIECE[m.piece]} into the game.`);
    if (m.piece === 'p' && !m.captured && /^[cdef][45]$/.test(m.to)) out.push('It takes space in the centre.');
  } else {
    if (m.piece === 'k' && centre(m.to) < centre(m.from)) out.push('It brings the king towards the centre, where it is a strong piece in an endgame.');
    if (m.piece === 'p' && !m.promotion && isPassed(after, m.to, me)) out.push('It pushes a passed pawn closer to becoming a queen.');
  }
  if (m.piece === 'r' && !/[kq]/.test(m.flags)) {
    const file = [1, 2, 3, 4, 5, 6, 7, 8].map(r => after.get(m.to[0] + r)).filter(Boolean);
    if (m.to[0] !== m.from[0] && !file.some(p => p.type === 'p')) out.push(`It puts the rook on the open ${m.to[0]}-file.`);
    else if (m.to[1] === (me === 'w' ? '7' : '2') && m.from[1] !== m.to[1]) out.push('It puts the rook where it can attack pawns from behind.');
  }
  if (!out.length) out.push(...quiet(m, after));
  return out;
}

/** What a move without a target still does. */
function quiet(m, after) {
  const me = m.color, before = new Chess(m.before), out = [];
  if (m.piece === 'p') {
    const freed = before.board().flat().find(p => p && p.color === me && 'bq'.includes(p.type) && reach(before, p.square, me) + 2 <= reach(after, p.square, me));
    if (freed) out.push(`It opens a path for the ${PIECE[freed.type]} on ${freed.square}.`);
    const file = 'abcdefgh'.indexOf(m.to[0]), rank = +m.to[1] + (me === 'w' ? 1 : -1);
    const held = [file - 1, file + 1].filter(f => f >= 0 && f < 8).map(f => 'abcdefgh'[f] + rank).filter(sq => !after.get(sq) && [4, 5].includes(rank));
    if (held.length) out.push(`It guards ${list(held)}, so enemy pieces can't settle there safely.`);
  } else if (m.piece !== 'k' && /^[c-f][3-6]$/.test(m.to) && centre(m.to) < centre(m.from)) out.push(`It brings the ${PIECE[m.piece]} closer to the centre, where it reaches more squares.`);
  else if ('bqr'.includes(m.piece) && reach(after, m.to, me) >= reach(before, m.from, me) + 2) out.push(`It gives the ${PIECE[m.piece]} more room.`);
  return out;
}
/** How many squares a piece reaches, whoever is to move. */
function reach(c, square, me) {
  let n = 0;
  for (const f of 'abcdefgh') for (let r = 1; r < 9; r++) if (f + r !== square && c.attackers(f + r, me).includes(square) && c.get(f + r)?.color !== me) n++;
  return n;
}

/* ---------- What went wrong ---------- */

/** Habits behind mistakes. `theme` picks puzzles that train the same thing. */
export const SKILLS = {
  placed: { label: 'Moving a piece where it can be taken', tip: 'Before you let go of a piece, look at every enemy piece that can reach its new square.', theme: 'hangingPiece' },
  ignored: { label: 'Not answering a threat', tip: "After every move by your opponent, ask first: what does it attack?", theme: 'defensiveMove' },
  tactic: { label: 'Walking into a tactic', tip: "Look at your opponent's checks and captures in the position you are about to create.", theme: 'fork' },
  missed: { label: 'Missing a winning move', tip: 'Check every capture and every check of your own before you play a normal move.', theme: 'fork' },
  mate: { label: 'Allowing checkmate', tip: 'Count the escape squares of your king whenever enemy pieces come near.', theme: 'mateIn2' },
  develop: { label: 'Leaving pieces at home', tip: 'Until your knights and bishops are out and you have castled, let each move bring out something new.', theme: 'opening' },
  queen: { label: 'Bringing the queen out too early', tip: 'An early queen gets chased, and every chase gives your opponent a free move.', theme: 'opening' },
  twice: { label: 'Moving the same piece twice', tip: 'In the first ten moves, move a piece again only if it is attacked or wins something.', theme: 'opening' },
  centre: { label: 'Giving up the centre', tip: 'Look for a pawn move to d4, e4, d5 or e5 before you play on the side.', theme: 'opening' },
  openplan: { label: 'Leaving the right path', tip: 'Learn the line below until these moves come by themselves.', theme: 'opening' },
  king: { label: 'Loosening your own king', tip: 'Leave the pawns in front of your castled king alone unless you must move them.', theme: 'backRankMate' },
  trade: { label: 'Making the wrong trade', tip: 'Before you take, look at what your opponent takes back with, and whose pieces are better afterwards.', theme: 'middlegame' },
  active: { label: 'Missing active moves', tip: 'Before a quiet move, ask which of your moves would attack something and make your opponent react.', theme: 'middlegame' },
  plan: { label: 'Moves without a purpose', tip: 'With nothing to win or defend, find your least useful piece and give it a better square.', theme: 'quietMove' },
  kingpassive: { label: 'Leaving the king out of play', tip: 'With the queens gone, your king is a fighting piece. Walk it towards the centre and the pawns.', theme: 'endgame' },
  pawnlate: { label: 'Not pushing the right pawn', tip: 'Look for a pawn with no enemy pawn in its way, count the moves to queen it, and go.', theme: 'promotion' },
  pawnwrong: { label: 'Pushing a pawn too soon', tip: 'Pawns never move back. Improve your king and pieces first, then push.', theme: 'endgame' },
  rook: { label: 'Passive rooks', tip: 'Rooks belong behind passed pawns and on open files, attacking, not guarding.', theme: 'endgame' },
  endplan: { label: 'Losing the thread in an endgame', tip: 'Find the one weak pawn on the board and bring everything towards it.', theme: 'endgame' },
};

/** Labels that only say no better one fits. */
export const VAGUE = ['openplan', 'plan', 'endplan'];

/** Something of the mover's that was in danger, that the best move saves and this one doesn't: [piece, square]. */
function unanswered(m, best) {
  if (!best) return null;
  const still = new Set(threats(m.after).map(t => t.square)), safe = new Set(threats(best.after).map(t => t.square)), board = new Chess(m.before);
  const at = [...dangers(m.before)].sort((a, b) => b[1] - a[1]).map(([sq]) => sq)
    .find(sq => sq !== m.from && still.has(sq) && (sq === best.from ? !safe.has(best.to) : !safe.has(sq)));
  return at ? [PIECE[board.get(at).type], at] : null;
}
const developing = m => HOME[m.color][m.piece]?.includes(m.from) || /[kq]/.test(m.flags);

const attacks = m => reasons(m.before, toUci(m)).some(s => /attacks|gives check/.test(s));

function skillOf(i, phase, m, best, w, lost, missedGain, danger) {
  if (w.kind === 'mate') return 'mate';
  if (w.kind === 'missedMate') return 'missed';
  if (w.kind === 'hung') return w.square !== m.to && dangers(m.before).has(w.square) ? 'ignored' : 'placed';
  if (lost <= -2) return 'tactic';
  if (w.kind === 'missed' || missedGain >= 2) return 'missed';
  if (danger) return 'ignored';
  if (phase === 'opening') {
    if (m.piece === 'q' && i < 16 && !m.captured) return 'queen';
    if (best && developing(best) && !developing(m)) return 'develop';
    if (/[nb]/.test(m.piece) && !HOME[m.color][m.piece].includes(m.from) && !m.captured) return 'twice';
    if (best?.piece === 'p' && /^[de][45]$/.test(best.to)) return 'centre';
    return 'openplan';
  }
  if (phase === 'middlegame') {
    const king = new Chess(m.before).board().flat().find(p => p?.type === 'k' && p.color === m.color).square;
    const home = m.color === 'w' ? '1' : '8', near = Math.abs(king.charCodeAt(0) - m.from.charCodeAt(0)) <= 1;
    if (m.piece === 'p' && !m.captured && near && king[1] === home && /[abcgh]/.test(king[0])) return 'king';
    return m.captured ? 'trade' : best && attacks(best) ? 'active' : 'plan';
  }
  if (best?.piece === 'k' && m.piece !== 'k') return 'kingpassive';
  if (best?.piece === 'p' && m.piece !== 'p') return 'pawnlate';
  if (m.piece === 'p' && best?.piece !== 'p') return 'pawnwrong';
  return best?.piece === 'r' ? 'rook' : best && attacks(best) ? 'active' : 'endplan';
}

/** Describes one weak move, small enough to be stored. `before` and `after` are the engine's evals around it. */
export function describe(m, i, phase, { cls, loss, bestSan, bestUci }, before, after, win) {
  const pv = before.lines[0].pv.slice(0, 7), re = (after.lines[0]?.pv ?? []).slice(0, 6), w = whatWentWrong(m, before, after);
  const lost = re.length ? materialSwing(m.before, [toUci(m), ...re], m.color) : 0;
  const gain = materialSwing(m.before, pv, m.color), best = played(m.before, bestUci), danger = unanswered(m, best);
  return { i, p: phase, c: m.color, san: m.san, uci: toUci(m), best: bestSan, cls, loss: Math.round(loss), ...(danger && { danger }), fen: m.before, pv, re, w, lost, s: { cp: before.lines[0].cp, mate: before.lines[0].mate }, win: win.map(Math.round),
    k: skillOf(i, phase, m, best, w, lost, gain, danger) };
}

/** Adds how a loss of material came about, as `o`. Needs the game's moves. */
const withSetup = (e, moves, idle) => ({ ...e, o: e.w.kind === 'hung' || e.lost <= -2 ? setup(moves, e.i, e.re, idle) : null });

/** Every inaccuracy or worse in a reviewed game, by both sides. */
export function weakMoves(game, review, evals) {
  const at = phases(game.moves.map(m => m.before));
  return game.moves.flatMap((m, i) => {
    const r = review.moves[i], win = [review.wins[i], review.wins[i + 1]].map(w => m.color === 'w' ? w : 100 - w);
    return ['inaccuracy', ...ERRORS].includes(r.cls) && !r.isBest ? [withSetup(describe(m, i, at[i], r, evals[i], evals[i + 1], win), game.moves, evals[i].idle)] : [];
  });
}

/** How many moves of a line to show so that its last capture is in it. */
function untilTaken(fen, line) {
  const c = new Chess(fen);
  let n = 1;
  line.forEach((u, i) => { try { if (c.move(parts(u)).captured) n = i + 1; } catch { /* the line ends here */ } });
  return n;
}

/** Two short texts for a weak move: {wrong, right}. `mine` false speaks about the opponent. */
export function explain(e, mine = true) {
  const side = e.c === 'w' ? 'White' : 'Black', you = mine ? 'you' : side, your = mine ? 'your' : `${side}'s`;
  const say = (verb, third = `${verb}s`) => `${you} ${mine ? verb : third}`;
  const { w } = e, after = played(e.fen, e.uci), reply = after && numbered(after.after, e.re, untilTaken(after.after, e.re)), first = after && pvToSan(after.after, e.re, 1)[0];
  const wrong = [];
  if (w.kind === 'mate') wrong.push(`It allows checkmate in ${w.n}${first ? `, starting with ${first}` : ''}.`);
  else if (w.kind === 'missedMate') wrong.push(`There was a forced checkmate in ${w.n}, and this lets it go.`);
  else if (w.kind === 'draw') wrong.push('It ends the game in a draw at once.');
  else if (w.kind === 'hung') wrong.push(`${w.replySan} wins the ${w.piece} on ${w.square}.${e.k === 'ignored' ? ' It was already under attack before this move.' : ''}`);
  else if (e.lost <= -2) wrong.push(`After ${reply}, ${say('lose')} ${points(-e.lost)}.`);
  else if (w.kind === 'missed') wrong.push(`It leaves the ${w.piece} on ${w.square} alone, and that could be won.`);
  else {
    wrong.push({
      ignored: e.danger && `The ${e.danger[0]} on ${e.danger[1]} was in danger, and this does nothing about it.`,
      active: "It lets the chance to attack something go by.",
      queen: `The queen comes out before the other pieces, and it can be chased.`,
      develop: `It doesn't bring a new piece into play, and ${your} development falls behind.`,
      twice: `It moves a piece that was already out, while others wait at home.`,
      centre: `It leaves the centre to the other side.`,
      king: `It moves a pawn in front of ${your} own king.`,
      trade: `The trade helps the other side more.`,
      kingpassive: `The king was needed, and it stays where it is.`,
      pawnlate: `A pawn move was needed first, and this loses time.`,
      pawnwrong: `The pawn goes too soon and can't go back.`,
    }[e.k] ?? 'Nothing is lost at once, but the position gets worse.');
    if (first) {
      const [why = ''] = reasons(after.after, e.re[0]), rival = mine ? 'their' : `${side === 'White' ? 'Black' : 'White'}'s`;
      wrong.push(`The strongest answer is ${first}.${why && ` ${why.replace(/\byour\b/g, rival)}`}`);
    }
  }
  wrong.push(`${mine ? 'Your' : your} winning chance drops from ${e.win[0]}% to ${e.win[1]}%.`);

  const good = reasons(e.fen, e.pv[0], e.pv).slice(0, 3).map(s => mine ? s : s.replace(/\byour\b/g, your).replace(/\byou come\b/g, `${side} comes`));
  if (w.kind === 'missedMate') good.unshift(`It forces checkmate in ${w.n}.`);
  const right = good.length ? good : [`There is no quick win in it. It keeps ${your} position together, at ${e.win[0]}%.`];
  if (right.length < 2 && e.pv.length > 2) right.push(`Then play can go ${numbered(e.fen, e.pv, 4)}.`);
  return { wrong: wrong.join(' '), right: right.join(' ') };
}

/** A line to learn move by move: every move of `side` without its own note gets a reason read off the board. */
export function withReasons(line, side) {
  const c = new Chess(), notes = {};
  line.moves.split(' ').forEach((san, ply) => {
    const fen = c.fen(), m = c.move(san), key = (ply >> 1) + 1 + m.color;
    if (m.color === side) notes[key] = line.notes?.[key] ?? (reasons(fen, toUci(m)).slice(0, 2).join(' ') || (line.family ? 'A quiet move that keeps your position sound.' : ''));
  });
  return { ...line, notes };
}
