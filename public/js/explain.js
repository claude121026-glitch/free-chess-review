// Why a move was wrong and why another one works, in words. Every sentence is read off the board or the engine's
// line; when neither shows a reason, none is given. No screen code.
import { Chess } from '../vendor/chess.js';
import { PIECE, VALUE, atRisk, balance, compare, firstMove, gainOf, nameOf, offered, other, passed, play, played, quickMoves, savable, tally, threats, trapped, walk } from './material.js';
import { setup, tellSetup } from './setup.js';
import { CLASSES, ERRORS, dropOf, phases, pvToSan, reviewGame, toUci, whatWentWrong } from './review.js';

const HOME = { w: { n: ['b1', 'g1'], b: ['c1', 'f1'] }, b: { n: ['b8', 'g8'], b: ['c8', 'f8'] } };
const FILES = 'abcdefgh';
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;
const cap = s => s[0].toUpperCase() + s.slice(1);

export { played } from './material.js';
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

/* ---------- Words ---------- */

/** How to speak about a side: "you" when it is the reader, its colour otherwise. */
export function voice(color, reader) {
  const you = color === reader, name = color === 'w' ? 'White' : 'Black';
  return { you, who: you ? 'you' : name, whose: you ? 'your' : `${name}'s`, does: (verb, third = `${verb}s`) => `${you ? 'you' : name} ${you ? verb : third}` };
}
const NUMBER = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
/** ['n', 'p', 'p'] -> "a knight and two pawns". */
const pieces = types => list([...new Set(types)].map(t => { const n = types.filter(x => x === t).length; return `${NUMBER[n]} ${PIECE[t]}${n > 1 ? 's' : ''}`; }));
/** What a line wins: "a knight for a pawn". */
function haul(g) {
  const won = [g.made.length && `a new ${PIECE[g.made[0]]}`, g.won.length && pieces(g.won)].filter(Boolean);
  return won.join(' and ') + (g.lost.length ? ` for ${pieces(g.lost)}` : '');
}
/** Up to two phrases as sentences about "it": "It gives check and attacks the rook on a8." */
function sentences(phrases, start = 'It') {
  const [a, b] = phrases;
  if (!a) return [];
  return !b ? [`${start} ${a}.`] : /,| and /.test(a + b) ? [`${start} ${a}.`, b.startsWith('is ') ? `It is also ${b.slice(3)}.` : `It also ${b}.`] : [`${start} ${a} and ${a.split(' ')[0] === b.split(' ')[0] ? 'also ' : ''}${b}.`];
}
const STATES = [[90, 'winning'], [75, 'clearly better'], [58, 'a bit better'], [42, 'about equal'], [25, 'a bit worse'], [10, 'clearly worse'], [-1, 'losing']];
const state = win => STATES.find(([least]) => win >= least)[1];

/* ---------- Facts about a position ---------- */

const at = (chess, square) => chess.get(square) || null;
const men = chess => chess.board().flat().filter(Boolean);
const centre = sq => Math.max(Math.abs(FILES.indexOf(sq[0]) - 3.5), Math.abs(sq[1] - 4.5));
const steps = (a, b) => Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(a[1] - b[1]));
const castles = m => /[kq]/.test(m.flags);
const movesFrom = (fen, square) => quickMoves(new Chess(fen), square);
const kingOf = (chess, color) => chess.findPiece({ type: 'k', color })[0];
/** What the side to move wins by simply taking: Map(square -> {gain, piece, square}). */
const winnable = fen => new Map(threats(fen).filter(t => t.gain >= 1).map(t => [t.square, t]));
/** What the other side could simply take if it were its turn. */
const dangers = fen => { const p = passed(fen); return p ? winnable(p) : new Map(); };
const dearest = targets => [...targets].sort((a, b) => b.gain - a.gain);
/**
 * A test for squares: can the other side win what stands there after a move? A check, or a capture that is taken back, only holds things
 * up. There it also counts how things stand once that has been answered, and without an answer in `line` nothing is safe.
 */
function exposed(m, line) {
  const now = winnable(m.after), [reply] = play(m.after, line.slice(1)), waits = new Chess(m.after).inCheck() || m.captured && reply?.to === m.to;
  if (!waits) return sq => now.has(sq);
  const next = reply && passed(reply.after), then = next && winnable(next), board = next && new Chess(next);
  return sq => now.has(sq) || !then || then.has(sq) || at(board, sq)?.color !== m.color;
}
const rightsOf = (fen, color) => fen.split(' ')[2].replace(color === 'w' ? /[^KQ]/g : /[^kq]/g, '');
const toMiddle = sq => Math.abs(FILES.indexOf(sq[0]) - 3.5);
/** Two ways to take the same thing. */
const twins = (a, b) => !!a.captured && !!b.captured && a.to === b.to && a.from !== b.from;

/** The enemy piece that pins the piece on `square` to its king, or to something bigger behind it: {to, on, from, by}. */
function pinOn(fen, square) {
  const c = new Chess(fen), p = at(c, square);
  if (!p || p.type === 'k') return null;
  const foe = other(p.color), prizes = men(c).filter(x => x.color === p.color && x.square !== square && VALUE[x.type] > VALUE[p.type]);
  const before = new Map(prizes.map(x => [x.square, c.attackers(x.square, foe)]));
  c.remove(square);
  for (const x of prizes.sort((a, b) => VALUE[b.type] - VALUE[a.type])) {
    const from = c.attackers(x.square, foe).find(sq => !before.get(x.square).includes(sq)), by = from && at(c, from).type;
    if (from && (x.type === 'k' || VALUE[by] < VALUE[x.type] || !c.attackers(x.square, p.color).length)) return { to: x.type, on: x.square, from, by };
  }
  return null;
}
/** Whether `reply` takes back what the capture `m` just took with: a piece that is gone at once threatens nothing. */
const swapped = (m, reply) => !!m.captured && !!reply?.captured && reply.to === m.to;

/** A checkmate `color` has ready if the other side does nothing, as a move. */
function mateThreat(fen, color) {
  const p = fen.split(' ')[1] === color ? fen : passed(fen), uci = p && firstMove(p, c => c.isCheckmate());
  return uci ? played(p, uci) : null;
}
/** Whether no enemy pawn can stop the pawn on `sq`. */
function isPassed(chess, sq, color) {
  const file = FILES.indexOf(sq[0]), up = color === 'w' ? 1 : -1;
  return !men(chess).some(p => p.type === 'p' && p.color !== color && Math.abs(FILES.indexOf(p.square[0]) - file) < 2 && (p.square[1] - sq[1]) * up > 0);
}
/** Whether the way from `a` to `b` goes over `square` or ends there. */
const crosses = (a, square, b) => { const [ax, sx, bx] = [a, square, b].map(s => FILES.indexOf(s[0])); return square !== a && steps(a, square) + steps(square, b) === steps(a, b) && (sx - ax) * (b[1] - a[1]) === (square[1] - a[1]) * (bx - ax); };
const isOpen = (chess, file) => !men(chess).some(p => p.type === 'p' && p.square[0] === file);
/** Squares of a move or a phrase. */
const squaresIn = s => s.match(/[a-h][1-8]/g) ?? [];
/** How many squares a piece reaches, whoever is to move. */
function reach(chess, square, color) {
  const { type } = at(chess, square), far = type !== 'n' && type !== 'k';
  let n = 0;
  for (const [x, y] of WAYS[type]) {
    for (let f = FILES.indexOf(square[0]) + x, r = +square[1] + y; f >= 0 && f < 8 && r > 0 && r < 9; f += x, r += y) {
      const p = at(chess, FILES[f] + r);
      if (p?.color !== color) n++;
      if (p || !far) break;
    }
  }
  return n;
}
const SLANTS = [[1, 1], [1, -1], [-1, 1], [-1, -1]], STRAIGHTS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const WAYS = { b: SLANTS, r: STRAIGHTS, q: [...SLANTS, ...STRAIGHTS], n: [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]] };
const atHome = (chess, color) => Object.entries(HOME[color]).flatMap(([type, squares]) => squares.filter(sq => { const p = at(chess, sq); return p?.type === type && p.color === color; }));
const developing = m => HOME[m.color][m.piece]?.includes(m.from) || castles(m);

/** Enemy pieces the piece on `square` attacks for real: worth more than it, or not protected. Biggest first. */
function hits(chess, square) {
  const { type, color } = at(chess, square), them = other(color);
  return men(chess).filter(p => p.color === them && p.type !== 'k' && chess.attackers(p.square, color).includes(square)
    && (VALUE[p.type] > VALUE[type] || !chess.attackers(p.square, them).length)).sort((a, b) => VALUE[b.type] - VALUE[a.type]);
}
const targets = m => hits(new Chess(m.after), m.to);

/** A square from which the piece that just moved would attack two things at once, if its side were to move again: {to, what}, or null. */
function forkNext(m) {
  const p = !new Chess(m.after).inCheck() && passed(m.after);
  let what = '';
  const uci = p && firstMove(p, (c, x) => {
    if (x.captured) return false;
    const check = c.inCheck(), hit = hits(c, nameOf(x.to)).filter(t => VALUE[t.type] >= 3 && (check || VALUE[t.type] > VALUE[x.piece] || t.type !== x.piece));
    if (hit.length + check < 2 || atRisk(c, x) >= 1) return false;
    return what = check ? `it gives check and attacks the ${PIECE[hit[0].type]} on ${hit[0].square}` : `it attacks ${list(hit.slice(0, 2).map(t => `the ${PIECE[t.type]} on ${t.square}`))}`;
  }, m.to);
  return uci ? { to: uci.slice(2, 4), what } : null;
}

/* ---------- How a line wins something ---------- */

/**
 * What the first move of a winning line does, as {does, then}: a phrase about the move, and a sentence on what follows.
 * Null when the point only shows later. `S` is the side playing it, `T` the other one.
 */
function trick(fen, g, S, T) {
  const { m } = g.steps[0], key = g.steps[g.key], after = new Chess(m.after), told = { then: '' };
  if (!key) return g.made.length ? { ...told, does: `gets a pawn through to the last row, where it becomes a ${PIECE[g.made[0]]}` } : null;
  const v = key.took, piece = PIECE[v.type], victim = `${T.whose} ${piece} on ${v.on}`;
  if (g.key === 0) {
    if (!quickMoves(after).some(x => x.to === m.to)) return { ...told, does: `takes ${victim}, and nothing can take back`, whole: true };
    return { ...told, does: `takes ${victim}${VALUE[m.piece] < VALUE[v.type] ? ` with just a ${PIECE[m.piece]}` : ''}` };
  }
  const mate = !after.inCheck() && !swapped(m, g.steps[1]?.m) && mateThreat(m.after, m.color);
  if (mate) return { does: `threatens checkmate with ${mate.san}`, then: `Stopping that costs ${T.who} ${haul(g)}.`, whole: true };
  if (g.key !== 2 || v.square !== v.on || !at(after, v.on)) return null;

  const first = m.captured ? `takes ${T.whose} ${PIECE[m.captured]}` : '', now = after.attackers(v.on, m.color), hit = new Chess(fen).attackers(v.on, m.color);
  if (key.by.square === m.from) {
    if (!now.includes(m.to)) return null;
    if (after.inCheck()) return { does: `${first ? `${first}, ` : ''}gives check and attacks ${victim} at the same time`, then: `${cap(T.does('have', 'has'))} to answer the check, and then the ${piece} falls.` };
    if (first) return { ...told, does: `${first} and attacks ${victim} at the same time` };
    const more = targets(m).find(p => p.square !== v.on), pin = pinOn(m.after, v.on);
    if (pin?.to === 'k') return { ...told, does: `attacks ${victim}, which is pinned to the king by ${S.whose} ${PIECE[pin.by]} on ${pin.from}${movesFrom(m.after, v.on).length ? '' : " and can't move away"}` };
    if (more) return { does: `attacks ${victim} and the ${PIECE[more.type]} on ${more.square} at the same time`, then: `${cap(T.who)} can't save both.` };
    if (pin) return { ...told, does: `attacks ${victim}, which is stuck: if it moves, the ${PIECE[pin.to]} on ${pin.on} falls` };
    if (v.type !== 'p' && trapped(m.after, v.on)) return { ...told, does: `attacks ${victim}, which has no safe square to go to` };
    return { does: `attacks ${victim}`, then: `${cap(T.who)} can't save it${savable(m.after, v.on) ? ' without losing something else' : ''}.` };
  }
  if (now.includes(key.by.square) && !hit.includes(key.by.square) && at(after, key.by.square)) {
    const more = targets(m).find(p => p.square !== v.on);
    return { ...told, does: `${first ? `${first} and ` : ''}opens the way for ${S.whose} ${PIECE[key.by.type]} on ${key.by.square} to ${victim}${after.inCheck() ? ', with check' : more ? `, and attacks the ${PIECE[more.type]} on ${more.square} as well` : ''}` };
  }
  if (first && new Chess(fen).attackers(v.on, other(m.color)).includes(m.to)) return { ...told, does: `takes the ${PIECE[m.captured]} that protected ${victim}` };
  const free = after.inCheck() ? g.steps[1]?.m.after : passed(m.after);
  if (now.includes(m.to) && hit.length && !winnable(fen).has(v.on) && free && winnable(free).has(v.on) && !swapped(m, g.steps[1]?.m)) return { does: `${after.inCheck() ? 'gives check and ' : ''}attacks ${victim} once more`, then: `Now it isn't protected enough.` };
  return null;
}

/** What a line wins, in sentences: how it starts, and what is won in the end. */
function winning(fen, line, g, S, T) {
  const t = trick(fen, g, S, T);
  if (!t) return [g.k < 7 ? `After ${numbered(fen, line, g.k + 1)}, ${S.does('have', 'has')} won ${haul(g)}.` : `A few moves later it wins ${haul(g)}.`];
  return [`It ${t.does}.`, t.then, t.whole && (g.key !== 0 || g.won.length === 1 && !g.lost.length) ? '' : `${cap(S.does('win'))} ${haul(g)}.`].filter(Boolean);
}

/* ---------- What a move without a win does ---------- */

/** Whether the other side's answer in `line` shows that it took the threat to `square` seriously. */
function taken(m, line, square) {
  const [reply, next] = play(m.after, line.slice(1, 3));
  return !reply || next?.to === square || !winnable(reply.after).has(square) || reply.from === square;
}

/** What the engine's line shows a quiet move is for: what it makes room for, or what the same piece does next. */
function plan(m, line, S, T) {
  const all = play(m.before, line), [, reply, next, , later] = all, me = m.color, before = new Chess(m.before), after = new Chess(m.after), out = [];
  if (!next) return out;
  const castling = [next, later].find(x => x && castles(x));
  if (castling && m.from[1] === castling.from[1] && (castling.flags.includes('k') ? 'fg' : 'bcd').includes(m.from[0])) out.push('makes room to castle');
  const there = x => { const p = at(after, x.to); return p && p.color !== me ? p : null; }, fresh = x => after.attackers(x.to, me).includes(m.to) && !before.attackers(x.to, me).includes(m.from);
  if (next.from === m.to && next.captured && there(next)) out.push(`gets ready to take the ${PIECE[next.captured]} on ${next.to}`);
  else {
    const k = all.findIndex((x, n) => n > 1 && x.color === me && x.captured && there(x) && fresh(x) && !all.slice(1, n).some(y => y.to === x.to));
    if (k > 0) out.push(`puts pressure on ${T.whose} ${PIECE[all[k].captured]} on ${all[k].to}`);
  }
  if (next.from === m.to && !next.captured && m.piece === 'n' && next.to !== m.from && !winnable(reply.after).has(m.to)) out.push(`is on its way to ${next.to}`);
  if (next.piece === 'p' && !next.captured && next.from !== m.to && fresh(next)) out.push(`supports the push ${next.san}`);
  if (!castles(next) && next.piece !== 'n' && next.from !== m.to && crosses(next.from, m.from, next.to)) out.push(`makes room for ${S.whose} ${PIECE[next.piece]} to go to ${next.to}`);
  return out;
}

/**
 * What a capture that is taken back at once comes down to, as `line` goes on; null for any other move. `steps` is the line as walk() gives it.
 * trade: a piece for one of its size, `get` (after a small capture first if `extra`). back: the bigger piece is won back at step `k`.
 * gives: it isn't, or only much later (`late`), and all there is for it at first is `won`. open: the line is too short to tell.
 */
function deal(m, line) {
  const steps = m.captured ? walk(m.before, line, m.color) : [], [, reply, next] = steps, own = VALUE[m.piece];
  if (!reply?.took || reply.m.to !== m.to) return null;
  if (own - VALUE[m.captured] < 2) return { kind: 'trade', get: m.captured, steps };
  if (next?.took && next.m.to === m.to && Math.abs(VALUE[next.took.type] - own) < 2) return { kind: 'trade', get: next.took.type, extra: true, steps };
  const regained = least => steps.findIndex((s, k) => k > 1 && s.took && s.m.color === m.color && s.net >= least && steps.slice(k).some(x => x.calm) && steps.slice(k).every(x => !x.calm || x.net >= -1));
  const ks = [0, -1].map(regained).filter(n => n > 0), k = ks.find(n => n < 8), quiet = steps.findIndex((s, n) => n && s.calm);
  if (k) return { kind: 'back', k, steps, ...tally(steps.slice(0, k + 1), m.color) };
  if (!ks.length && steps.length < 6 && !new Chess(steps.at(-1).m.after).isGameOver()) return { kind: 'open', steps };
  const { won, lost } = tally(steps.slice(0, quiet + 1), m.color);
  return { kind: 'gives', late: !!ks.length, steps, won: quiet > 1 && lost.length === 1 && lost[0] === m.piece && won.length ? won : [m.captured] };
}
const trading = (m, d, S) => d.get === m.piece ? `trades ${PIECE[m.piece]}s` : `trades ${S.whose} ${PIECE[m.piece]} for a ${PIECE[d.get]}`;
const giving = (m, d, S) => `gives up ${S.whose} ${PIECE[m.piece]}${dangers(m.before).has(m.from) ? ', which was in danger anyway,' : ''} for ${pieces(d.won)}`;
const LATE = 'wins the material back a few moves later';
/** Whether a piece given up takes away a pawn next to the enemy king, with a check to follow. */
function opensKing(m, d) {
  const king = kingOf(new Chess(m.before), other(m.color)), back = d.steps[1].m, gone = [m.captured === 'p' && m.to, back.piece === 'p' && back.from];
  return phases([m.before])[0] !== 'endgame' && gone.some(sq => sq && steps(sq, king) === 1) && d.steps.slice(2, 5).some(s => s.m.color === m.color && /[+#]/.test(s.m.san));
}
/** What the mover has once the piece is won back. */
const regaining = (m, d, S, only = '') => d.won.length && d.lost.length && !d.made.length ? `${S.does('have', 'has')} ${haul(d)}` : `${S.does('have', 'has')} ${only}won the ${'nb'.includes(m.piece) ? 'piece' : PIECE[m.piece]} back`;

/** What matters most, first. Everything else keeps its order behind these. */
const RANK = [/^is checkmate/, /^stops .* threat of checkmate/, /^threatens checkmate/, /^gives check and attacks/, /^threatens/, /^(stops|avoids|takes the square|leaves)/, /^(takes (?!space|back)|gives up)/, /^(moves|protects|ends the threat|takes back|gives check and stops)/,
  /^(attacks|joins|puts pressure|pins)/, /^can go to/, /^(pushes a pawn that|heads for|puts the rook behind|brings the king (next|closer))|which no pawn can stop/, /^(turns|trades|offers a pawn|offers the)/, /^gives check($|,)/, /^brings the king to safety/];
const rank = s => { const n = RANK.findIndex(r => r.test(s)); return n < 0 ? RANK.length : n; };
/** Sorted by weight, with one fact per target. */
const byRank = phrases => [...phrases].sort((a, b) => rank(a) - rank(b)).filter((s, i, all) => !squaresIn(s).length || !all.slice(0, i).some(t => squaresIn(s).every(q => squaresIn(t).includes(q))));

/** Facts in favour of a move, strongest first, as phrases about it. `S` plays it, `line` starts with it, `owed` as owedAt() gives it. `weak` ones say little on their own. */
function facts(m, S, T, { line = [toUci(m)], owed = null } = {}) {
  const out = [], weak = [], before = new Chess(m.before), after = new Chess(m.after), me = m.color, them = other(me), stage = phases([m.before])[0];
  if (after.isCheckmate()) return { out: ['is checkmate'], weak };
  const [reply, next] = play(m.after, line.slice(1)), stays = !swapped(m, reply);
  const check = after.inCheck(), mine = !check && stays && mateThreat(m.after, me), theirs = !before.inCheck() && mateThreat(m.before, them);
  const safe = !winnable(m.after).has(m.to), hit = safe && stays ? targets(m) : [];
  if (theirs && !after.moves().some(s => s.endsWith('#')) && (!check || reply && passed(reply.after) && !mateThreat(reply.after, them))) out.push(`stops ${T.whose} threat of checkmate with ${theirs.san}`);
  if (check) {
    const answers = quickMoves(after), flees = answers.every(x => x.piece === 'k');
    out.push(hit.length ? `gives check and attacks the ${PIECE[hit[0].type]} on ${hit[0].square}` : flees && rightsOf(m.after, them) ? `gives check and stops ${T.who} from castling`
      : answers.length === 1 ? `gives check, and ${played(m.after, answers[0].uci).san} is the only answer` : flees ? `gives check, and ${T.whose} king has to move` : 'gives check');
  }
  else if (mine) out.push(`threatens checkmate with ${mine.san}`);

  if (m.captured && owed?.on === m.to) out.push(`takes back on ${m.to}`);
  else if (m.captured) {
    const d = deal(m, line), plain = `takes the ${PIECE[m.captured]} on ${m.to}`, row = c => men(c).filter(p => p.type === 'p' && p.color === them && p.square[0] === m.to[0]).length;
    if (d?.kind === 'trade') out.push(d.extra ? `${plain} and ${trading(m, d, S)}` : trading(m, d, S) + (d.steps[1].m.piece === 'p' && row(new Chess(d.steps[1].m.after)) > Math.max(1, row(before)) ? ` and leaves ${T.who} with doubled pawns on the ${m.to[0]}-file` : ''));
    else if (d?.kind === 'back') out.push(`${plain}, and after ${numbered(m.after, line.slice(1), d.k)} ${regaining(m, d, S)}`);
    else if (d?.kind === 'gives') {
      const but = [opensKing(m, d) && `opens up ${T.whose} king`, d.late && LATE].filter(Boolean).join(' and ');
      out.push(giving(m, d, S) + (but && `, but it ${but}`));
    } else out.push(plain);
  }
  if (m.promotion) out.push(`turns the pawn into a ${PIECE[m.promotion]}`);
  if (castles(m)) out.push(`brings the king to safety and the rook ${isOpen(after, m.flags.includes('k') ? 'f' : 'd') ? `to the open ${m.flags.includes('k') ? 'f' : 'd'}-file` : 'into play'}`);
  if (before.inCheck() && !m.captured) out.push(m.piece === 'k' ? 'gets out of check' : 'blocks the check');

  // Danger that is gone after the move.
  const was = dangers(m.before), still = exposed(m, line);
  if (was.has(m.from) && !m.promotion && !still(m.to)) (m.piece === 'p' && m.captured ? weak : out).push(`moves ${S.whose} ${PIECE[m.piece]} out of danger`);
  const saved = dearest(was.values()).find(t => t.square !== m.from && !still(t.square) && at(after, t.square)?.color === me);
  if (saved) out.push(`${after.attackers(saved.square, me).includes(m.to) ? 'protects' : 'ends the threat to'} ${S.whose} ${PIECE[saved.piece]} on ${saved.square}`);

  const queen = m.piece === 'q' && !m.captured && safe && men(after).find(p => p.type === 'q' && p.color === them);
  if (queen && after.attackers(queen.square, me).includes(m.to) && after.attackers(queen.square, them).length) out.push('offers a trade of queens');

  // What could simply be taken next, if the other side's answer agrees that it matters.
  if (!check && safe && stays) {
    const then = winnable(m.before), next = passed(m.after);
    const fresh = next && !(mine && m.captured) ? dearest(winnable(next).values()).filter(t => t.square !== mine?.to && !(then.get(t.square)?.gain >= t.gain) && (!before.inCheck() || after.attackers(t.square, me).includes(m.to))) : [], sure = fresh.filter(t => taken(m, line, t.square));
    const aimed = fresh.find(t => after.attackers(t.square, me).includes(m.to));
    if (sure.length) out.push(`threatens ${list(sure.slice(0, 2).map(t => `the ${PIECE[t.piece]} on ${t.square}`))}`);
    else if (aimed) out.push(`attacks the ${PIECE[aimed.piece]} on ${aimed.square}`);
    else if ('brq'.includes(m.piece)) {
      const pinned = men(after).find(p => { if (p.color !== them || !'nbrq'.includes(p.type) || !after.attackers(p.square, me).includes(m.to)) return false; const pin = pinOn(m.after, p.square); return pin && 'kq'.includes(pin.to) && pin.from === m.to; });
      if (pinned) out.push(`pins the ${PIECE[pinned.type]} on ${pinned.square} to the ${PIECE[pinOn(m.after, pinned.square).to]}`);
    }
  }
  if (m.piece === 'k' && !castles(m)) {
    const freed = men(before).find(p => p.color === me && p.type !== 'k' && at(after, p.square) && pinOn(m.before, p.square)?.to === 'k' && !pinOn(m.after, p.square));
    if (freed) out.push(`steps out of a pin, so ${S.whose} ${PIECE[freed.type]} on ${freed.square} is free again`);
  }

  if (!check && !m.captured && reply?.captured && reply.to === m.to && next && next.to !== m.to) out.push(`offers ${m.piece === 'p' ? 'a pawn' : `the ${PIECE[m.piece]}`}: if ${T.whose} ${PIECE[reply.piece]} takes it, ${next.san} follows`);
  const fork = safe && stays && 'nbrq'.includes(m.piece) && !out.some(s => /^threatens/.test(s)) && forkNext(m);
  if (fork) out.push(`can go to ${fork.to} next, where ${fork.what}`);

  if (stage !== 'endgame') {
    const king = kingOf(after, them), own = kingOf(after, me), home = them === 'w' ? '1' : '8', far = me === 'w' ? m.to[1] > 3 : m.to[1] < 6;
    if (m.piece === 'p' && far && king[1] === home && /[abcgh]/.test(king[0]) && Math.abs(FILES.indexOf(king[0]) - FILES.indexOf(m.to[0])) < 2 && Math.abs(FILES.indexOf(own[0]) - FILES.indexOf(m.to[0])) > 1) out.push(`pushes a pawn towards ${T.whose} king`);
    if (HOME[me][m.piece]?.includes(m.from)) out.push(`brings the ${PIECE[m.piece]} into the game`);
    if (m.piece === 'p' && !m.captured && /^[de][45]$/.test(m.to)) out.push('takes space in the centre');
    else if (m.piece === 'p' && !m.captured && /^[cf][45]$/.test(m.to)) out.push('fights for the centre');
  } else {
    const runners = men(after).filter(p => p.type === 'p' && isPassed(after, p.square, p.color)), next = p => p.square[0] + (+p.square[1] + (p.color === 'w' ? 1 : -1));
    const trip = m.piece === 'k' ? [m, ...play(m.after, line.slice(1)).filter(x => x.piece === 'k' && x.color === me)] : [];
    const prey = trip.slice(1).find(x => { const p = x.captured === 'p' && at(after, x.to); return p && p.type === 'p' && p.color === them; }), last = p => p.square[0] + (p.color === 'w' ? 8 : 1);
    const goal = prey?.to ?? men(after).filter(p => p.type === 'p' && p.color === them && steps(p.square, m.from) > 1 && steps(p.square, m.to) <= steps(p.square, m.from) && trip.some(x => steps(x.to, p.square) < 2)).sort((a, b) => steps(a.square, m.to) - steps(b.square, m.to))[0]?.square;
    const chase = m.piece === 'k' && runners.find(p => p.color === them && steps(p.square, last(p)) < 5 && steps(m.to, last(p)) < steps(m.from, last(p)));
    const stop = runners.find(p => p.color === them && next(p) === m.to), help = runners.find(p => p.color === me && steps(p.square, m.to) === 1 && steps(p.square, m.from) > 1);
    if (m.piece === 'p' && !m.promotion && isPassed(after, m.to, me)) out.push('pushes a pawn that no enemy pawn can stop');
    else if (stop && m.piece !== 'p') out.push(`blocks ${T.whose} pawn on ${stop.square}, which no pawn can stop`);
    else if (m.piece === 'k' && help) out.push(`brings the king next to the pawn on ${help.square}, to help it forward`);
    else if (goal) out.push(`heads for ${T.whose} pawn on ${goal}`);
    else if (chase) out.push(`brings the king closer to ${T.whose} passed pawn on ${chase.square}, to stop it`);
    else if (m.piece === 'k' && centre(m.to) < centre(m.from) && !men(after).some(p => p.type === 'q' && p.color === them)) weak.push('brings the king towards the centre, where it is a strong piece in an endgame');
  }
  if (m.piece === 'r') {
    const row = me === 'w' ? '7' : '2', pawns = men(after).filter(p => p.type === 'p');
    const runner = stage === 'endgame' && pawns.find(p => p.square[0] === m.to[0] && isPassed(after, p.square, p.color) && (m.to[1] - p.square[1]) * (p.color === 'w' ? 1 : -1) < 0 && after.attackers(p.square, me).includes(m.to) && !before.attackers(p.square, me).includes(m.from));
    if (runner) out.push(`puts the rook behind ${(runner.color === me ? S : T).whose} passed pawn on ${runner.square}`);
    else if (m.to[0] !== m.from[0] && isOpen(after, m.to[0])) out.push(`puts the rook on the open ${m.to[0]}-file`);
    else if (m.to[0] !== m.from[0] && !pawns.some(p => p.color === me && p.square[0] === m.to[0])) weak.push(`puts the rook on the half-open ${m.to[0]}-file`);
    else if (m.to[1] === row && m.from[1] !== row && pawns.some(p => p.color === them && p.square[1] === row)) out.push(`puts the rook on the ${me === 'w' ? '7th' : '2nd'} row, next to the enemy pawns`);
  }
  const fresh = p => p.color === them && p.type !== 'k' && after.attackers(p.square, me).includes(m.to) && !before.attackers(p.square, me).includes(m.from), named = () => squaresIn(out.join(' '));
  const joined = safe && !m.captured && dearest(men(after).filter(p => fresh(p) && before.attackers(p.square, me).length && at(before, p.square)).map(p => ({ ...p, gain: VALUE[p.type] }))).find(p => !named().includes(p.square));
  if (joined) out.push(`joins the attack on ${T.whose} ${PIECE[joined.type]} on ${joined.square}`);
  // A small pawn move that keeps a piece away from its own side of the board.
  const kept = m.piece === 'p' && !m.captured && !check && passed(m.before);
  const barred = kept && quickMoves(new Chess(kept)).find(x => x.piece !== 'p' && x.piece !== 'k' && !x.captured && (me === 'w' ? x.to[1] < 5 : x.to[1] > 4) && after.attackers(x.to, me).includes(m.to) && !winnable(played(kept, x.uci).after).has(x.to)
    && (y => y && winnable(y.after).has(y.to))(played(m.after, x.uci)));
  if (barred) out.push(`keeps ${T.whose} ${PIECE[barred.piece]} away from ${barred.to}`);
  const seen = named();
  if (!m.captured) out.push(...plan(m, line, S, T).filter(s => !squaresIn(s).some(sq => seen.includes(sq)) && !(fork && s.startsWith('is on its way'))));

  const ring = stage !== 'endgame' && 'nbrq'.includes(m.piece) && men(after).filter(p => p.color === them && p.type === 'p' && steps(p.square, kingOf(after, them)) === 1 && after.attackers(p.square, me).includes(m.to) && !before.attackers(p.square, me).includes(m.from))[0];
  if (ring) weak.push(`aims the ${PIECE[m.piece]} at the pawn on ${ring.square}, next to ${T.whose} king`);
  if (m.piece === 'p' && !m.captured && !m.promotion) {
    const king = kingOf(after, me), flights = c => movesFrom(c, king).filter(x => x.to[1] !== king[1]).length, mine = passed(m.after), ahead = m.to[0] + (+m.to[1] + (me === 'w' ? 1 : -1)), stuck = at(after, ahead);
    if (!before.inCheck() && mine && king[1] === (me === 'w' ? '1' : '8') && !/[de]/.test(king[0]) && men(after).some(p => p.color === them && 'rq'.includes(p.type)) && !flights(m.before) && flights(mine)) out.push(`gives ${S.whose} king an escape square`);
    if (stuck?.type === 'p' && stuck.color === them) weak.push(`blocks ${T.whose} pawn on ${ahead}`);
    if (/^[abgh][45]$/.test(m.to)) weak.push(`takes space on the ${/[ab]/.test(m.to) ? 'queenside' : 'kingside'}`);
  }
  if (m.piece === 'p' && m.captured) {
    const [file] = m.from, rook = !men(after).some(p => p.type === 'p' && p.color === me && p.square[0] === file) && after.attackers(m.from, me).find(sq => sq[0] === file && at(after, sq).type === 'r');
    if (rook) out.push(`opens the ${file}-file for ${S.whose} rook on ${rook}`);
    if (stage !== 'endgame' && toMiddle(m.to) < toMiddle(m.from)) weak.push('brings a pawn closer to the centre');
  }
  if (m.piece === 'p') {
    const open = men(before).find(p => p.color === me && 'bq'.includes(p.type) && reach(before, p.square, me) + 2 <= reach(after, p.square, me));
    if (open) weak.push(`opens a path for the ${PIECE[open.type]} on ${open.square}`);
  } else if (m.piece !== 'k' && reach(after, m.to, me) >= reach(before, m.from, me) + 2) weak.push(`gives the ${PIECE[m.piece]} more squares to go to`);
  return { out: byRank(out), weak };
}

/** Facts in favour of `uci` in `fen`, as sentences to the player. `line` is what follows, starting with it. */
export function reasons(fen, uci, line = [uci]) {
  const m = played(fen, uci);
  if (!m) return [];
  const { out, weak } = facts(m, voice(m.color, m.color), voice(other(m.color), m.color), { line });
  return sentences(out.length ? out : weak);
}

/* ---------- What went wrong ---------- */

/** Habits behind mistakes. `theme` picks puzzles that train the same thing. */
export const SKILLS = {
  placed: { label: 'Moving a piece where it can be taken', tip: 'Before you let go of a piece, look at every enemy piece that can reach its new square.', theme: 'hangingPiece' },
  ignored: { label: 'Not answering a threat', tip: "After every move by your opponent, ask first: what does it attack?", theme: 'defensiveMove' },
  tactic: { label: 'Walking into a tactic', tip: "Look at your opponent's checks and captures in the position you are about to create.", theme: 'fork' },
  missed: { label: 'Missing a winning move', tip: 'Check every capture, every check and every attack on a piece before you play a normal move.', theme: 'fork' },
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

/** Whether something of the mover's was in danger that the best move saves and this one doesn't. */
function leavesDanger(m, best) {
  if (!best) return false;
  const still = winnable(m.after), safe = winnable(best.after);
  return [...dangers(m.before).keys()].some(sq => sq !== m.from && still.has(sq) && !safe.has(sq === best.from ? best.to : sq));
}
const attacks = m => facts(m, voice(m.color), voice(other(m.color))).out.some(s => /^(threatens|gives check)/.test(s));

function skillOf(i, phase, m, best, w) {
  if (w.kind === 'mate') return 'mate';
  if (w.kind === 'missed' || w.kind === 'missedMate') return 'missed';
  if (w.kind === 'hung') return w.square !== m.to && dangers(m.before).has(w.square) ? 'ignored' : 'placed';
  if (w.kind === 'tactic') return 'tactic';
  if (leavesDanger(m, best)) return 'ignored';
  const board = new Chess(m.before);
  if (phase === 'opening') {
    if (m.piece === 'q' && i < 16 && !m.captured && atHome(board, m.color).length >= 2) return 'queen';
    if (best && developing(best) && !developing(m)) return 'develop';
    if (/[nb]/.test(m.piece) && !HOME[m.color][m.piece].includes(m.from) && !m.captured && atHome(board, m.color).length && !dangers(m.before).has(m.from)) return 'twice';
    if (best?.piece === 'p' && /^[de][45]$/.test(best.to)) return 'centre';
    return 'openplan';
  }
  if (phase === 'middlegame') {
    const king = kingOf(board, m.color), home = m.color === 'w' ? '1' : '8', near = Math.abs(king.charCodeAt(0) - m.from.charCodeAt(0)) <= 1;
    if (m.piece === 'p' && !m.captured && near && king[1] === home && /[abcgh]/.test(king[0])) return 'king';
    return m.captured ? 'trade' : best && attacks(best) ? 'active' : 'plan';
  }
  if (best?.piece === 'k' && m.piece !== 'k') return 'kingpassive';
  if (best?.piece === 'p' && m.piece !== 'p') return 'pawnlate';
  if (m.piece === 'p' && best?.piece !== 'p') return 'pawnwrong';
  return best?.piece === 'r' ? 'rook' : best && attacks(best) ? 'active' : 'endplan';
}

const KEPT = 16; // half-moves of a line stored with a weak move

/**
 * Describes one weak move, small enough to be stored. `before` and `after` are the engine's evals around it, `owed` is what the captures
 * before it left open, `gift` the other side's last move if that was a mistake.
 */
export function describe(m, i, phase, { cls, loss, bestSan, bestUci }, before, after, win, { owed = null, gift = '' } = {}) {
  const w = whatWentWrong(m, before, after, owed), best = played(m.before, bestUci), drop = dropOf(m, before, after);
  return { i, p: phase, c: m.color, san: m.san, uci: toUci(m), best: bestSan, cls, loss: Math.round(loss), fen: m.before, pv: before.lines[0].pv.slice(0, KEPT), re: (after.lines[0]?.pv ?? []).slice(0, KEPT), w,
    ...(owed && { owed }), ...(gift && { gift }), ...(drop < Infinity && { d: drop }),
    s: { cp: before.lines[0].cp, mate: before.lines[0].mate }, win: win.map(Math.round), k: skillOf(i, phase, m, best, w) };
}

/** Adds how a loss of material came about, as `o`. Needs the game's moves. */
const withSetup = (e, moves, idle) => ({ ...e, o: ['hung', 'tactic'].includes(e.w.kind) ? setup(moves, e.i, e.re, idle) : null });

/** Every inaccuracy or worse in a reviewed game, by both sides. */
export function weakMoves(game, review, evals) {
  const stage = phases(game.moves.map(m => m.before)), weak = r => ['inaccuracy', ...ERRORS].includes(r?.cls);
  return game.moves.flatMap((m, i) => {
    const r = review.moves[i], win = [review.wins[i], review.wins[i + 1]].map(w => m.color === 'w' ? w : 100 - w);
    return weak(r) && !r.isBest ? [withSetup(describe(m, i, stage[i], r, evals[i], evals[i + 1], win, { owed: r.owed, gift: weak(review.moves[i - 1]) && r.gift }), game.moves, evals[i].idle)] : [];
  });
}

/** What is wrong with a move tried in place of the game's, as describe() gives it, or null if it is good enough. */
export function judge(move, before, after, owed = null) {
  return weakMoves({ moves: [move] }, reviewGame([move], [before, after], {}, owed), [before, after])[0] ?? null;
}

/** How a loss of material starts: what the answer takes, and why it can. */
function losing(e, m, best, cost, M, F) {
  const key = cost.steps[cost.key]?.took, before = new Chess(e.fen), after = new Chess(m.after);
  if (!key && !cost.made.length && e.owed?.gone.length) { // the loss came before the move
    if (best.to === e.owed.on) return [`It doesn't take back on ${e.owed.on}, so ${F.does('have', 'has')} won ${haul(cost)}.`];
    if (cost.won.length === 1 && !cost.lost.length && e.owed.gone.includes(cost.won[0])) return [`It doesn't win back the ${PIECE[cost.won[0]]} that ${F.who} just took.`];
    if (!cost.steps.slice(0, cost.k + 1).some(s => s.took)) return [`${cap(F.does('have', 'has'))} just won ${haul(cost)}, and this doesn't change that.`];
    return [`After ${cost.k < 8 ? numbered(e.fen, [e.uci, ...e.re], cost.k + 1) + ',' : 'this'} ${F.does('have', 'has')} won ${haul(cost)}.`];
  }
  // It takes a pawn and loses one: only the count from before the move is a pawn behind.
  const even = m.captured && e.owed?.gone.length && m.to !== e.owed.on && cost.net === 1 && cost.steps[cost.k].net <= 0;
  const first = cost.steps[1], { san } = first.m;
  if (cost.key === 1) {
    const name = `${M.whose} ${PIECE[key.type]}`, plain = cost.won.length === 1 && !cost.lost.length && cost.won[0] === key.type && (even || !cost.steps[2]?.took) ? '' : `${cap(M.does('lose'))} ${haul(cost)}.`;
    const say = text => [text, plain].filter(Boolean);
    if (key.on === m.to) return say(m.captured ? `It takes a ${PIECE[m.captured]}, but ${san} takes ${M.whose} ${PIECE[m.promotion ?? m.piece]}.` : `${cap(name)} isn't safe on ${key.on}: ${san} takes it.`);
    if (dangers(e.fen).has(key.square)) return say(`${cap(name)} on ${key.on} was already in danger, and this doesn't help it: ${san} takes it.`);
    if (before.attackers(key.on, m.color).includes(m.from) && !after.attackers(key.on, m.color).includes(m.to)) return say(`${cap(M.whose)} ${PIECE[m.piece]} was protecting the ${PIECE[key.type]} on ${key.on}. Now ${san} takes it.`);
    const cut = before.attackers(key.on, m.color).find(sq => sq !== m.from && at(after, sq) && !after.attackers(key.on, m.color).includes(sq));
    if (cut) return say(`It gets in the way of ${M.whose} ${PIECE[at(after, cut).type]} on ${cut}, which was protecting the ${PIECE[key.type]} on ${key.on}. Now ${san} takes it.`);
    if (!before.attackers(key.on, other(m.color)).includes(first.m.from)) return say(`It opens the way for ${F.whose} ${PIECE[first.by.type]} on ${first.m.from}: ${san} takes ${name}.`);
    return say(`${san} takes ${name} on ${key.on}.`);
  }
  // The answer's own story counts only if it is about the same piece.
  const g = gainOf(m.after, e.re, other(m.color)), same = g && (g.steps[g.key]?.took.on ?? null) === (key?.on ?? null) && g.net >= cost.net, t = same && trick(m.after, g, F, M);
  if (t) return [`${cap(F.whose)} answer is ${san}. That ${t.does}.`, t.then, /costs/.test(t.then) ? '' : `${cap(M.does('lose'))} ${haul(cost)}.`].filter(Boolean);
  if (even && undoing(e, m)) return [undoing(e, m, F)];
  return [cost.k < 8 ? `After ${numbered(m.after, e.re, cost.k)}, ${M.does('have', 'has')} lost ${haul(cost)}.` : `${cap(F.whose)} best answer is ${san}, and a few moves later ${M.does('lose')} ${haul(cost)}.`];
}

/** For a capture whose gain goes again: the first moment the other side is even, as a sentence once `F` is given. */
function undoing(e, m, F) {
  const step = walk(e.fen, [e.uci, ...e.re], e.c).find((s, k) => k && s.took && s.m.color !== e.c && s.net <= 0);
  return step && F ? `It takes a ${PIECE[m.captured]}, but ${F.does('get')} ${step.took.type === m.captured ? 'one' : `a ${PIECE[step.took.type]}`} back with ${step.m.san}.` : step;
}

/** What the best move does against the answer to the played one: a phrase, or ''. */
function against(m, best, re, M, F) {
  const [reply] = play(m.after, re), after = new Chess(best.after), idle = passed(m.before);
  if (reply && twins(m, best) && !after.inCheck()) {
    const { to } = reply, guard = reply.captured && at(after, to)?.color === m.color && after.attackers(to, m.color).includes(m.from) && !new Chess(m.after).attackers(to, m.color).includes(m.to);
    if (guard && to !== m.to) return `leaves ${M.whose} ${PIECE[m.piece]} on ${m.from}, where it protects the ${PIECE[at(after, to).type]} on ${to}`;
    const same = played(best.after, re[0]);
    if (!same?.captured && (reply.captured && to === best.from || /[+#]/.test(reply.san) && !/[+#]/.test(same?.san))) return `avoids ${reply.san}`;
  }
  if (!reply || !idle || reply.to === m.to || !played(idle, re[0]) || castles(reply) || after.inCheck() || new Chess(m.after).inCheck() || at(after, reply.from)?.type !== reply.piece) return '';
  if (reply.captured && best.from === reply.to) return `avoids ${reply.san}`;
  if (winnable(reply.after).has(reply.to)) return '';
  const same = played(best.after, re[0]);
  if (!same) return /[+#]/.test(reply.san) || at(after, reply.to)?.color === reply.color ? '' : `stops ${reply.san}`;
  if (reply.piece !== 'p' && !reply.captured && !same.san.includes('+') && winnable(same.after).has(same.to)) return `takes the square ${reply.to} away from ${F.whose} ${PIECE[reply.piece]}`;
  const hit = VALUE[best.piece] <= VALUE[reply.piece] && facts(reply, F, F, { line: re }).out.some(s => LOUD.test(s)) && movesFrom(same.after, best.to).filter(x => x.to === reply.to).map(x => played(same.after, x.uci))[0], old = at(new Chess(reply.after), best.from)?.color === best.color && movesFrom(reply.after, best.from).some(x => x.to === reply.to);
  return hit && !old ? `is ready to answer ${reply.san} with ${hit.san}` : '';
}

/** Something of the mover's that this move stops protecting and the answer then attacks. */
function loosened(m, reply) {
  const [before, after, then] = [m.before, m.after, reply.after].map(f => new Chess(f)), foe = other(m.color);
  return men(after).find(p => p.color === m.color && p.type !== 'k' && p.square !== m.to && before.attackers(p.square, m.color).includes(m.from) && !after.attackers(p.square, m.color).includes(m.to)
    && at(then, p.square)?.color === m.color && then.attackers(p.square, foe).includes(reply.to) && !after.attackers(p.square, foe).includes(reply.from));
}

/** A drawback anyone can see on the board, which the best move doesn't have; '' if there is none. */
function drawback(m, best, M, re) {
  const [before, after, ideal] = [m.before, m.after, best.after].map(f => new Chess(f)), me = m.color;
  if (rightsOf(m.before, me) && !rightsOf(m.after, me) && !castles(m) && (rightsOf(best.after, me) || castles(best))) return `${cap(M.whose)} king can't castle any more.`;
  const shut = phases([m.before])[0] !== 'endgame' && men(after).find(p => p.color === me && p.type === 'b' && p.square !== m.to && reach(after, p.square, me) < 3 && reach(before, p.square, me) >= reach(after, p.square, me) + 3
    && !(at(ideal, p.square) && reach(ideal, p.square, me) < 3));
  if (shut) return `It shuts in ${M.whose} bishop on ${shut.square}.`;
  if (m.piece === 'p') {
    const early = phases([m.before])[0] === 'opening', horse = early && !m.captured && HOME[me].n.find(sq => at(after, sq)?.type === 'n' && at(after, sq).color === me && movesFrom(m.before, sq).some(x => x.to === m.to));
    const guard = (c, sq) => c.attackers(sq, me).filter(x => at(c, x).type === 'p'), line = play(m.after, re);
    const bare = men(after).filter(p => p.type === 'p' && p.color === me && p.square !== m.to && guard(before, p.square).includes(m.from) && !guard(after, p.square).length && !(at(ideal, p.square) && !guard(ideal, p.square).length))
      .map(p => ({ p, x: line.find(x => x.color !== me && x.to !== p.square && new Chess(x.after).attackers(p.square, other(me)).includes(x.to) && at(new Chess(x.after), p.square)?.color === me) })).find(b => b.x);
    if (bare) return `It leaves ${M.whose} pawn on ${bare.p.square} without a pawn to protect it, and ${bare.x.san} can attack it.`;
    if (horse && best.to !== m.to) return `It takes ${m.to} away from ${M.whose} knight on ${horse}.`;
    if (twins(m, best) && toMiddle(m.to) > toMiddle(m.from) && phases([m.before])[0] !== 'endgame') return 'It moves a pawn away from the centre.';
  }
  const own = 'nbrq'.includes(m.piece) && phases([m.before])[0] === 'opening' && /^[de][36]$/.test(m.to) && m.to[1] === (me === 'w' ? '3' : '6') && at(after, m.to[0] + (me === 'w' ? 2 : 7));
  if (own?.type === 'p' && own.color === me && best.to !== m.to) return `It stands in the way of ${M.whose} own pawn on ${m.to[0]}${me === 'w' ? 2 : 7}.`;
  const room = 'nbrq'.includes(m.piece) && !men(after).some(p => p.color !== me && after.attackers(p.square, me).includes(m.to)) && [reach(before, m.from, me), reach(after, m.to, me)];
  return room && room[1] < 4 && room[0] >= room[1] + 3 ? `The ${PIECE[m.piece]} has little to do on ${m.to}.` : '';
}

/** Phrases that describe a normal, useful move. They don't add much once a reason has been given. */
const LOUD = /^(is checkmate|threatens|attacks|gives check and|takes|pushes a pawn|heads for|joins|puts pressure)/, EVERYDAY = /^(brings|makes room|takes space|fights for|supports|offers|trades|is on its way)/;

/** What a capture that is taken back at once was good for, for a move that wasn't good enough: a sentence without its full stop. */
function swapping(e, m, d, M) {
  if (d.kind === 'trade') return `It only ${trading(m, d, M)}`;
  if (d.kind === 'gives') return `It ${giving(m, d, M)}${d.late ? `, but it ${LATE}` : ''}`;
  if (d.kind === 'open') return `It takes a ${PIECE[m.captured]}, but ${d.steps[1].m.san} takes ${M.whose} ${PIECE[m.piece]}`;
  const line = [e.uci, ...e.re], even = d.steps.findIndex((s, k) => k > 1 && k < d.steps.length - 1 && s.calm && d.steps.slice(k, k + 4).every(x => !x.calm || !x.net));
  return even > 0 && even < 10 ? `It only leads to an even trade: ${numbered(e.fen, line, even + 1)}` : `After ${numbered(e.fen, line, d.k + 1)}, ${regaining(m, d, M, 'only ')}`;
}

/** What a move that loses no material did wrong: what it let go, a habit the board shows, or what the answer does. */
function quiet(e, m, best, chance, kept, M, F) {
  const [reply] = play(m.after, e.re), swap = deal(m, [e.uci, ...e.re]), line = walk(e.fen, [e.uci, ...e.re], e.c), out = [];
  if (m.captured && !swap && !kept && e.owed?.on !== m.to && undoing(e, m)) return [undoing(e, m, F)];
  const trade = swap ? swapping(e, m, swap, M) : '', and = verb => !trade ? `It ${verb}s` : ['trade', 'gives'].includes(swap.kind) && !swap.late ? `${trade}, and it ${verb}s` : `${trade}. It also ${verb}s`;
  if (chance && chance.net > (kept?.net ?? 0)) {
    const key = chance.steps[chance.key]?.took, gone = key && key.on === key.square && m.to !== key.on && !line.some(s => s.m.color === e.c && s.took?.square === key.square);
    if (kept) return [`It wins ${haul(kept)}, but there was more.`];
    if (gone && trick(e.fen, chance, M, F)) return [`${and('let')} ${F.whose} ${PIECE[key.type]} on ${key.on} get away.`];
    return trade && key?.on === m.to ? [`${trade}.`] : [`${and('misse')} the chance to win ${haul(chance)}.`];
  }
  if (trade) out.push(`${trade}.`);
  else if (e.gift) out.push(`${cap(F.does('have', 'has'))} just gone wrong with ${e.gift}, and this lets the chance go.`);
  else if (habit(e, m, best, M)) out.push(habit(e, m, best, M));
  const loose = reply && !swap && loosened(m, reply), flaw = !trade && out.length === 0 && drawback(m, best, M, e.re);
  if (loose) return [...out, `It stops protecting ${M.whose} ${PIECE[loose.type]} on ${loose.square}, and ${F.whose} answer ${reply.san} attacks it.`];
  if (flaw) out.push(flaw);
  const does = reply ? facts(reply, F, M, { line: e.re, owed: swap ? { on: m.to } : null }).out.filter(s => s !== 'gets out of check' && (swap ? /^(threatens|attacks|gives check|pins|brings)/.test(s) : !out.length || !EVERYDAY.test(s))) : [];
  if (does.length) {
    const both = /^gives check(?! and)/.test(does[0]) || does.slice(0, 2).every(s => LOUD.test(s)), say = does.slice(0, both ? 2 : 1).sort((a, b) => /^takes/.test(b) - /^takes/.test(a));
    out.push(`${cap(F.whose)} best answer is ${reply.san}.`, ...sentences(say, 'That'));
  }
  if (out.length) return out;
  // The point can come a little later in the line.
  const next = play(m.after, e.re.slice(0, 6));
  for (const k of [2, 4]) {
    const even = next[k] && swapped(next[k - 1], next[k]) && (VALUE[next[k].captured] <= VALUE[next[k - 1].captured] || next[k + 1]?.captured);
    const say = next[k] && !even && facts(next[k], F, M, { line: e.re.slice(k) }).out.find(s => LOUD.test(s));
    if (say) return [`After ${numbered(m.after, e.re, k)}, ${next[k].san} ${say}.`];
  }
  return ['Nothing is lost at once.'];
}

/** A habit of the opening or in front of the king, when the board shows it. */
function habit(e, m, best, M) {
  const home = atHome(new Chess(e.fen), e.c).length;
  if (e.k === 'queen') return `The queen comes out while ${NUMBER[home]} of ${M.whose} knights and bishops are still at home.`;
  if (e.k === 'develop') return castles(best) ? `${cap(M.whose)} king was ready to castle, and this leaves it in the middle.` : `It leaves ${M.whose} ${PIECE[best.piece]} on ${best.from} at home.`;
  if (e.k === 'twice') return `It moves the same ${PIECE[m.piece]} again while ${home === 1 ? 'another piece is' : `${NUMBER[home]} other pieces are`} still at home.`;
  return e.k === 'king' ? `It moves a pawn in front of ${M.whose} own king.` : '';
}

/** What the move costs, in numbers and in words. */
function dropping(e, M) {
  const [a, b] = e.win, was = state(a), now = state(b);
  if (was === now && (was === 'losing' || was === 'winning')) return `${cap(M.does('are', 'is'))} still ${was}.`;
  return `${cap(M.whose)} winning chance drops from ${a}% to ${b}%${was === now ? '' : `: from ${was} to ${now}`}.`;
}

/**
 * What a fact about the best move has in common with the played one, in words that fit both; '' when only the best move does it.
 * `shared` are the facts about the played move, `open` is exposed() for it.
 */
function common(s, m, best, shared, open, M) {
  const sq = /^moves .* out of danger$/.test(s) ? best.from : /^(protects|ends the threat to) /.test(s) ? squaresIn(s)[0] : '', alike = shared.includes(s) && best.from === m.from;
  if (sq) return open(sq === m.from ? m.to : sq) ? '' : alike || shared.includes(s) && squaresIn(s).length ? s : `saves ${M.whose} ${PIECE[at(new Chess(m.before), sq).type]} on ${sq}`;
  const verb = s.match(/^(threatens|attacks|joins the attack on) /)?.[1], aims = verbs => shared.filter(t => verbs.test(t)).flatMap(squaresIn), all = found => squaresIn(s).every(q => found.includes(q));
  if (alike || shared.includes(s) && !OTHER.test(s) || verb && all(aims(new RegExp('^' + verb)))) return s;
  // One threatens it, the other only attacks it, because there is an answer: "attacks" is true of both.
  const hit = x => { const c = new Chess(x.after); return squaresIn(s).every(q => c.attackers(q, x.color).includes(x.to)); };
  return /^(threatens|attacks)$/.test(verb) && all(aims(/^(threatens|attacks) /)) && hit(m) && hit(best) ? s.replace(verb, 'attacks') : '';
}
/** Facts that can be true of two pieces of a kind, one after the other. */
const OTHER = /^(brings|puts) the (?=(knight|bishop) into|rook on)/;
/** Up to two phrases as the second half of a sentence about "it": "it also gives check". */
function besides(phrases) {
  const text = phrases.slice(0, /,| and /.test(phrases.slice(0, 2).join('')) ? 1 : 2).join(' and ');
  return `it ${/^(avoids|stops|leaves|is|takes the square) /.test(text) ? '' : 'also '}${text}`;
}

/** Short texts for a weak move: {wrong, right, how}. `reader` is the side spoken to as "you", if any. `how` says how it started, when the board showed it before the move. */
export function explain(e, reader = e.c) {
  const M = voice(e.c, reader), F = voice(other(e.c), reader), { w, owed } = e, m = played(e.fen, e.uci), best = played(e.fen, e.pv[0]), line = [e.uci, ...e.re];
  const { cost, chance, kept } = compare(e.fen, line, e.pv, owed, e.d ?? Infinity), first = pvToSan(m.after, e.re, 1)[0];
  const mates = best.san.endsWith('#'), mated = !!first?.endsWith('#');
  const wrong = mates ? [`${e.best} was checkmate on the spot.`] : mated ? [`It allows checkmate on the next move: ${first}.`]
    : w.kind === 'mate' ? [`It allows a forced checkmate in ${w.n}, starting with ${first}.`]
    : w.kind === 'missedMate' ? [`There was a forced checkmate in ${w.n}, and this lets it go.`]
    : w.kind === 'draw' ? [new Chess(m.after).isStalemate() ? `It is stalemate: ${F.does('have', 'has')} no legal move, and that makes the game a draw.` : 'It ends the game in a draw at once.']
    : cost ? losing(e, m, best, cost, M, F) : quiet(e, m, best, chance, kept, M, F);

  let right;
  if (mates) right = ['It is checkmate.'];
  else if (w.kind === 'missedMate') right = [`It forces checkmate: ${numbered(e.fen, e.pv, Math.min(2 * w.n - 1, KEPT))}.`];
  else if (chance) right = winning(e.fen, e.pv, chance, M, F);
  else {
    // What the played move does just as well is no reason to prefer the other one.
    const { out, weak } = facts(best, M, F, { line: e.pv, owed }), own = facts(m, M, F, { line, owed }), shared = [...own.out, ...own.weak], open = exposed(m, line);
    const both = s => common(s, m, best, shared, open, M), alone = a => a.filter(s => !both(s)).map(s => shared.includes(s) ? s.replace(OTHER, '$1 the other ') : s);
    const [reply] = play(m.after, e.re), allows = reply?.captured && reply.to === m.to && !new Chess(best.after).moves().includes(first), stop = against(m, best, e.re, M, F), mine = alone(out);
    const good = stop && !mine.some(s => /^(stops|protects|moves|ends)/.test(s)) ? byRank([stop, ...mine]) : mine, more = good.length ? good : allows ? [] : alone(weak);
    const same = out.map(both).filter(Boolean), like = twins(m, best) ? same.find(s => /^(takes|trades)/.test(s)) : !good.length && same[0];
    right = like ? [`Like ${e.san}, it ${like}, but ${more.length ? besides(more) : allows ? `without allowing ${first}` : `the engine likes it better${best.from === m.from ? ` on ${best.to}` : ''}`}.`] : sentences(more.slice(0, 2));
    if ((mated || w.kind === 'mate') && !right.some(s => /checkmate/.test(s))) right.push(e.s.mate == null ? 'It stops the checkmate.' : 'It holds out longer.');
    else if (cost && !walk(e.fen, e.pv, other(e.c)).some(s => s.calm && s.net > 0)) right.push(right.length ? 'Nothing gets lost.' : 'It loses nothing.');
    if (!right.length) right.push("It wins nothing at once, but it is the engine's first choice.");
    if (/engine/.test(right[0])) right.splice(1, 0, `Play could go ${numbered(e.fen, e.pv, 4)}.`);
  }
  const told = wrong.some(s => /already in danger/.test(s)), how = e.o?.start === 'loose' || e.o?.start === 'threat' && !told;
  return { wrong: [...wrong, dropping(e, M)].join(' '), right: right.join(' '), how: how ? tellSetup(e.o, e.c, reader) : '' };
}

/* ---------- Every move ---------- */

/** Whether the engine's score has room for a gain: at least half of it, on top of the material that was there before. */
function shows(ev, m, g) {
  const s = ev.lines?.[0], sign = m.color === 'w' ? 1 : -1;
  return !s || (s.cp == null ? s.mate * sign > 0 : s.cp * sign / 100 >= balance(m.before, m.color) - g.start + g.net / 2);
}

/** One or two sentences for a move that wasn't a mistake. */
function praise(cls, m, evAfter, S, T, owed) {
  const line = [toUci(m), ...(evAfter.lines?.[0]?.pv ?? [])], found = gainOf(m.before, line, m.color, owed), g = found && shows(evAfter, m, found) ? found : null;
  if (cls === 'brilliant') {
    const o = offered(m), end = evAfter.lines?.[0]?.mate, prize = end != null && end * (m.color === 'w' ? 1 : -1) > 0 ? `, and checkmate follows in ${Math.abs(end)}` : g ? `, and it wins ${haul(g)} in return` : ', and it works';
    return [`It offers ${o.gain >= 1 ? `the ${PIECE[o.piece]}${o.square === m.to ? '' : ` on ${o.square}`}` : 'material'}${prize}.`];
  }
  if (g) return winning(m.before, line, g, S, T);
  const { out, weak } = facts(m, S, T, { line, owed });
  return sentences((out.length ? out : weak).slice(0, 2));
}

/** The text beside a move, for places without the two-part explanation. `reader` is the side spoken to as "you", if any. */
export function comment({ cls, move, owed, gift, evBefore, evAfter, bestSan, opening, win }, reader = move.color) {
  if (evAfter.over === move.color) return `${move.san} is checkmate.`;
  const head = `${move.san} ${CLASSES[cls].text}.`, S = voice(move.color, reader), T = voice(other(move.color), reader);
  if (cls === 'book') return opening ? `${head} ${opening}.` : head;
  if (cls === 'forced') return head;
  if (['inaccuracy', ...ERRORS].includes(cls)) {
    const found = { cls, loss: win[0] - win[1], bestSan, bestUci: evBefore.lines[0].pv[0] }, e = describe(move, move.before.split(' ')[5] * 2, phases([move.before])[0], found, evBefore, evAfter, win, { owed, gift });
    return `${head} ${explain(e, reader).wrong}${bestSan ? ` The best move was ${bestSan}.` : ''}`;
  }
  const w = cls === 'good' && bestSan ? whatWentWrong(move, evBefore, evAfter, owed) : null, better = w && (w.kind === 'missedMate' ? `${bestSan} forces checkmate in ${w.n}.` : `The engine likes ${bestSan} a little more.`);
  return [head, ...praise(cls, move, evAfter, S, T, owed), cls === 'great' && 'Every other move is clearly worse.', better].filter(Boolean).join(' ');
}

/** A line to learn move by move: every move of `side` without its own note gets a reason read off the board. */
export function withReasons(line, side) {
  const c = new Chess(), notes = {}, all = line.moves.split(' ').map(san => c.move(san)), ucis = all.map(toUci);
  all.forEach((m, ply) => {
    const key = (ply >> 1) + 1 + m.color;
    if (m.color === side) notes[key] = line.notes?.[key] ?? (reasons(m.before, ucis[ply], ucis.slice(ply)).join(' ') || (line.family ? 'A quiet move that keeps your position sound.' : ''));
  });
  return { ...line, notes };
}
