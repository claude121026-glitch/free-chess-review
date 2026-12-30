// Reads the site's sentences back and tests every claim in them on the board, on its own: apart from chess.js it shares no code with
// the site, so a wrong idea there can't hide here. claims.test.mjs runs it on the games in games.json.
import { Chess } from '../public/vendor/chess.js';
import { explain, weakMoves } from '../public/js/explain.js';
import { owedAt } from '../public/js/material.js';
import { reviewGame, topScore, winChance } from '../public/js/review.js';

/* ---------- The board ---------- */

const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 1000 }, N = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
const F = 'abcdefgh', opp = c => c === 'w' ? 'b' : 'w';

const memo = new Map();
function legal(f) {
  if (memo.size > 3000) memo.clear();
  if (!memo.has(f)) memo.set(f, new Chess(f).moves({ verbose: true }));
  return memo.get(f);
}
/** The position with the other side to move; null in check. */
function pass(f) {
  if (new Chess(f).inCheck()) return null;
  const a = f.split(' ');
  a[1] = opp(a[1]);
  a[3] = '-';
  try { return new Chess(a.join(' ')).fen(); } catch { return null; }
}
/** A move given as "e2e4" or "Nf3", played on `f`; null when it isn't legal. */
function mv(f, x) {
  try { return new Chess(f).move(/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(x) ? { from: x.slice(0, 2), to: x.slice(2, 4), promotion: x[4] } : x); } catch { return null; }
}
function run(f, ucis) {
  const out = [];
  for (const u of ucis) { const m = mv(out.at(-1)?.after ?? f, u); if (!m) break; out.push(m); }
  return out;
}
const at = (f, s) => new Chess(f).get(s) || null;
const all = f => new Chess(f).board().flat().filter(Boolean);
const hits = (f, s, by) => new Chess(f).attackers(s, by);
const d = (a, b) => Math.max(Math.abs(F.indexOf(a[0]) - F.indexOf(b[0])), Math.abs(a[1] - b[1]));
const kingAt = (f, c) => all(f).find(p => p.type === 'k' && p.color === c).square;
/** How many squares the piece on `s` reaches. */
const reach = (f, s) => { const p = at(f, s); return [...F].flatMap(a => [1, 2, 3, 4, 5, 6, 7, 8].map(r => a + r)).filter(q => at(f, q)?.color !== p.color && hits(f, q, p.color).includes(s)).length; };
/** Knights and bishops still where they started. */
const home = (f, c) => ['b', 'g', 'c', 'f'].filter(x => { const p = at(f, x + (c === 'w' ? 1 : 8)); return p?.color === c && p.type === ('bg'.includes(x) ? 'n' : 'b'); }).length;

/** What the side to move wins on square `s` by taking there with its cheapest piece, each side free to stop. */
function see(f, s) {
  const caps = legal(f).filter(m => m.to === s && m.captured && (!m.promotion || m.promotion === 'q')).sort((a, b) => V[a.piece] - V[b.piece]);
  return caps.length ? Math.max(0, V[caps[0].captured] - see(caps[0].after, s)) : 0;
}
const can = (f, s) => legal(f).some(m => m.to === s && m.captured);
/** Whether `s` lies between `a` and `b` on a straight line. */
function lineOf(a, s, b) {
  const [ax, sx, bx] = [a, s, b].map(q => F.indexOf(q[0])), [ay, sy, by] = [a, s, b].map(q => +q[1]);
  return (sx - ax) * (by - ay) === (sy - ay) * (bx - ax) && d(a, s) + d(s, b) === d(a, b) && a !== s && s !== b && (ax === bx || ay === by || Math.abs(ax - bx) === Math.abs(ay - by));
}
/** Whether the enemy piece on `from` pins the piece on `s` to one of the kind `type`. */
function pinned(f, s, type, from) {
  const p = at(f, s), q = at(f, from);
  if (!p || !q || q.color === p.color) return false;
  const c = new Chess(f), behind = all(f).filter(x => x.color === p.color && x.type === type && lineOf(from, s, x.square) && !c.attackers(x.square, q.color).includes(from));
  c.remove(s);
  return behind.some(x => c.attackers(x.square, q.color).includes(from));
}

/* ---------- Counting pieces ---------- */

const COUNT = { a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
/** "a knight and two pawns" -> ['n', 'p', 'p']; a new queen is '+q'. Null when it can't be read. */
function parse(list) {
  const found = list.split(/, | and /).map(part => part.match(/^(\w+) (new )?(pawn|knight|bishop|rook|queen)s?$/));
  return found.every(m => m && COUNT[m[1]]) ? found.flatMap(m => Array(COUNT[m[1]]).fill((m[2] ? '+' : '') + N[m[3]])).sort() : null;
}
const alike = (x, y) => x === y || 'nb'.includes(x) && 'nb'.includes(y);
/** Both lists without what they share, a knight counting as a bishop. */
function minus(a, b) {
  [a, b] = [[...a], [...b]];
  for (const eq of [(x, y) => x === y, alike]) for (let i = a.length - 1; i >= 0; i--) {
    const j = b.findIndex(y => eq(a[i], y));
    if (j >= 0) { a.splice(i, 1); b.splice(j, 1); }
  }
  return [a.sort(), b.sort()];
}
const same = (a, b) => a.length === b.length && a.every((x, i) => alike(x, b[i]));
/** '' when `who` has won `haul` at some quiet moment of the line, counted from its start or from the last quiet moment before it (`owed`). */
function wins(f, ucis, who, haul, owed) {
  const why = wonFrom(f, ucis, who, haul, owed);
  return why && owed ? wonFrom(f, ucis, who, haul, null) && why : why;
}
function wonFrom(f, ucis, who, haul, owed) {
  const [w, l] = haul.split(' for ').map(parse), ms = run(f, ucis), got = [], gone = [], made = [], seen = [], mine = f.split(' ')[1] === who;
  if (!w) return 'cannot read ' + haul;
  if (owed) { (mine ? got : gone).push(...owed.got); (mine ? gone : got).push(...owed.gone); }
  for (const [k, m] of ms.entries()) {
    if (m.captured) (m.color === who ? got : gone).push(m.captured);
    if (m.promotion && m.color === who) made.push('+' + m.promotion);
    if (ms[k + 1]?.captured || ms[k + 1]?.promotion) continue;
    const [a, b] = minus(got, gone), fresh = [...made], lost = b.filter(x => { const n = fresh.indexOf('+' + x); return n < 0 || !fresh.splice(n, 1); }), now = [...a, ...fresh].sort();
    if (same(now, w) && same(lost, l ?? [])) return '';
    seen.push(`${k}:${now}/${lost}`);
  }
  return `no quiet moment with ${haul} (${seen.slice(0, 9).join(' ')})`;
}
/** What `who` is down at the quiet moments of the first `n` half-moves of a line, at worst. */
function worst(f, ucis, who, owed, n = Infinity) {
  const ms = run(f, ucis), sum = types => types.reduce((a, t) => a + V[t], 0);
  let now = owed ? (f.split(' ')[1] === who ? 1 : -1) * (sum(owed.got) - sum(owed.gone)) : 0, low = 0;
  for (const [k, m] of ms.entries()) {
    now += (m.color === who ? 1 : -1) * ((m.captured ? V[m.captured] : 0) + (m.promotion ? V[m.promotion] - 1 : 0));
    if (k < ms.length - 1 && k < n && !ms[k + 1].captured && !ms[k + 1].promotion) low = Math.min(low, now);
  }
  return low;
}

/** What `who` has taken and lost in these moves, without what both have: {got, gone, net}. */
function tally(ms, who) {
  const taken = c => ms.filter(m => m.captured && m.color === c).map(m => m.captured), [got, gone] = minus(taken(who), taken(opp(who))), sum = types => types.reduce((a, t) => a + V[t], 0);
  return { got, gone, net: sum(got) - sum(gone) };
}
const calm = (ms, k) => k < ms.length - 1 && !ms[k + 1].captured && !ms[k + 1].promotion;
/** The same, with a look at the board where the line ends. */
const rest = (ms, k) => k < ms.length - 1 ? calm(ms, k) : !all(ms[k].after).some(p => p.color === ms[k].color && see(ms[k].after, p.square) >= 1);
/** '' when the first move of a line is taken back at once by a piece worth about as much as it, in the words used for that. */
function trade(ms, words) {
  const [x, y, z] = ms, word = t => Object.keys(N).find(n => N[n] === t), m = words.match(new RegExp(`^trades (?:${P}s|${W} ${P} for a ${P})$`));
  if (!m || !x?.captured || y?.to !== x.to || !y.captured) return 'not such a trade';
  const own = m[1] ?? m[3], other = m[1] ?? m[4], got = V[x.piece] - V[x.captured] < 2 ? x.captured : z?.to === x.to && z.captured && Math.abs(V[z.captured] - V[x.piece]) < 2 ? z.captured : null;
  return first(need(got, 'gives more than it gets'), need(word(x.piece) === own && word(got) === other, 'other pieces'));
}
/** '' when the piece that just took something is lost and the line never makes up for it, or only after more than seven moves of both sides (`late`). */
function given(f, ms, name, danger, list, late) {
  const queens = l => l.reduce((n, z) => n + (z.promotion ? (z.color === l[0].color ? 1 : -1) * (V[z.promotion] - 1) : 0), 0);
  const [x, y] = ms, k = ms.findIndex((_, i) => i && calm(ms, i)), sums = ms.map((_, i) => tally(ms.slice(0, i + 1), x.color).net + queens(ms.slice(0, i + 1))), back = ms.findIndex((z, i) => i > 1 && z.captured && z.color === x.color && sums[i] >= -1 && sums.slice(i).every((s, j) => !rest(ms, i + j) || s >= -1) && sums.slice(i).some((_, j) => rest(ms, i + j)));
  return first(need(x.piece === N[name] && x.captured && y?.captured === x.piece && y.to === x.to && V[x.piece] - V[x.captured] >= 2, 'is not given up'), need(late ? back > 7 : back < 0, late ? 'does not come back that late' : 'comes back'), danger ? need(pass(f) && see(pass(f), x.from) >= 1, 'was not in danger') : '',
    need(same(parse(list) ?? [], [x.captured]) || k > 0 && same(parse(list) ?? [], tally(ms.slice(0, k + 1), x.color).got), 'gets something else'));
}
/** '' when `who` has what the words say once these first moves of a line are played, and keeps it. */
function regained(ms, n, who, words) {
  const t = tally(ms.slice(0, n), who), m = words.match(/^(?:only )?won the (piece|rook|queen) back$/), [w, l] = m ? [] : words.split(' for ').map(parse), last = ms[n - 1], name = 'nb'.includes(ms[0].piece) ? 'piece' : Object.keys(N).find(x => N[x] === ms[0].piece);
  return first(need(ms[0].color === who && ms[1]?.captured === ms[0].piece && ms[1].to === ms[0].to, 'was not taken'), need(last?.color === who && last.captured && n > 2, 'takes nothing back'), m ? need(m[1] === name && t.net >= -1, 'not won back') : need(w && l && same(t.got, w) && same(t.gone, l), `has ${t.got} for ${t.gone}`),
    need(ms.slice(n - 1).every((_, i) => !calm(ms, n - 1 + i) || tally(ms.slice(0, n + i), who).net >= -1), 'loses it again'));
}

/* ---------- What a move does ---------- */

const P = '(pawn|knight|bishop|rook|queen|king)', Q = '([a-h][1-8])', S = '((?:O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?)';
const W = "(your|White's|Black's)", WHO = '(you|White|Black)', SOME = `(?:${Object.keys(COUNT).join('|')}) (?:new )?(?:pawn|knight|bishop|rook|queen)s?`, HAUL = `(${SOME}(?:(?:,| and| for) ${SOME})*)`;
const need = (ok, why) => ok ? '' : why;
const first = (...e) => e.find(Boolean) ?? '';
const is = (f, s, name, c) => { const p = at(f, s); return need(p && p.type === N[name] && (!c || p.color === c), `no ${c ?? ''} ${name} on ${s}`); };
const passedPawn = (f, s) => { const p = at(f, s); if (!p || p.type !== 'p') return false; const up = p.color === 'w' ? 1 : -1; return !all(f).some(q => q.type === 'p' && q.color !== p.color && Math.abs(F.indexOf(q.square[0]) - F.indexOf(s[0])) < 2 && (q.square[1] - s[1]) * up > 0); };
const open = (f, file, c) => !all(f).some(p => p.type === 'p' && p.square[0] === file && (!c || p.color === c));
const mates = f => f ? legal(f).filter(m => m.san.endsWith('#')).map(m => m.san) : [];
const files = (s, t) => Math.abs(F.indexOf(s[0]) - 3.5) - Math.abs(F.indexOf(t[0]) - 3.5);
/** Whether nothing can be won on `s` after the first move of a line, nor, if that was a check or a capture that is taken back, once it has been answered. */
function safe(ms, s) {
  const [x, y] = ms;
  if (!x || see(x.after, s) >= 1) return false;
  if (!new Chess(x.after).inCheck() && !(x.captured && y?.to === x.to)) return true;
  const p = y && pass(y.after);
  return !!p && at(p, s)?.color === x.color && see(p, s) < 1;
}
/** '' when whatever the side to move plays, the other one wins what stands on `s`. */
const lost = (f, s) => need(legal(f).every(y => see(y.after, y.from === s ? y.to : s) >= 1), 'can be saved');
/** '' when the third move of a line takes something that could not be held, going by the board after the first. */
function overrun(ms) {
  const p = ms[2]?.captured && pass(ms[0].after);
  return need(ms[2]?.captured && (!p || see(p, ms[2].to) >= 1), 'nothing falls');
}
/** What a phrase about a move claims: [pattern, test]. The test gets {p0, x, line, col, prev, owed}: the position, the move, the line that starts with it, and whose colour a word means. */
const T = [
  [/^is checkmate$/, (m, c) => need(new Chess(c.x.after).isCheckmate(), 'not mate')],
  [`^stops ${W} threat of checkmate with ${S}$`, (m, c) => first(need(c.col(m[1]) !== c.x.color, 'wrong side'), need(mates(pass(c.p0)).includes(m[2]), 'no such threat'), need(!mates(c.x.after).length, 'mate still there'), new Chess(c.x.after).inCheck() ? (y => need(y && pass(y.after) && !mates(pass(y.after)).length, 'mate comes back after the check'))(run(c.p0, c.line)[1]) : '')],
  [`^threatens checkmate with ${S}$`, (m, c) => { const y = run(c.p0, c.line)[1]; return first(need(mates(pass(c.x.after)).includes(m[1]), 'no mate threat'), need(!(c.x.captured && y?.captured && y.to === c.x.to), 'is taken back at once')); }],
  [/^gives check$/, (m, c) => need(new Chess(c.x.after).inCheck(), 'no check')],
  [`^gives check, and ${S} is the only answer$`, (m, c) => need(new Chess(c.x.after).inCheck() && legal(c.x.after).length === 1 && legal(c.x.after)[0].san === m[1], 'no check, or other answers')],
  [`^gives check, and ${W} king has to move$`, (m, c) => need(new Chess(c.x.after).inCheck() && c.col(m[1]) !== c.x.color && legal(c.x.after).every(y => y.piece === 'k'), 'no check, or other answers')],
  [`^gives check and stops ${WHO} from castling$`, (m, c) => need(new Chess(c.x.after).inCheck() && c.col(m[1]) !== c.x.color && legal(c.x.after).every(y => y.piece === 'k' && !/O-O/.test(y.san)) && (c.x.color === 'b' ? /[KQ]/ : /[kq]/).test(c.x.after.split(' ')[2]), 'can still castle or never could')],
  [`^opens the ([a-h])-file for ${W} rook on ${Q}$`, (m, c) => first(is(c.x.after, m[3], 'rook', c.x.color), need(c.x.piece === 'p' && c.x.captured && c.x.from[0] === m[1] && m[3][0] === m[1] && open(c.x.after, m[1], c.x.color) && hits(c.x.after, c.x.from, c.x.color).includes(m[3]), 'opens nothing for it'))],
  [/^brings a pawn closer to the centre$/, (m, c) => need(c.x.piece === 'p' && files(c.x.from, c.x.to) > 0, 'not closer')],
  [`^leaves ${W} ${P} on ${Q}, where it protects the ${P} on ${Q}$`, (m, c) => first(is(c.x.after, m[3], m[2], c.x.color), is(c.x.after, m[5], m[4], c.x.color), need(c.other?.m.from === m[3] && c.other.reply.slice(2, 4) === m[5], 'another move or answer'), need(hits(c.x.after, m[5], c.x.color).includes(m[3]) && !hits(c.other.m.after, m[5], c.x.color).includes(c.other.m.to), 'protects it either way or not at all'))],
  [`^saves ${W} ${P} on ${Q}$`, (m, c) => { const p = pass(c.p0), after = (x, line) => safe(run(c.p0, line), m[3] === x.from ? x.to : m[3]); return first(is(c.p0, m[3], m[2], c.x.color), need(p && see(p, m[3]) >= 1, 'was not in danger'), need(after(c.x, c.line), 'still in danger'), need(c.other && after(c.other.m, c.other.line), 'not saved by the played move')); }],
  [/^puts the other rook on (the .*)$/, (m, c) => first(need(c.other?.m.piece === 'r' && c.other.m.from !== c.x.from, 'same rook'), fact('puts the rook on ' + m[1], c))],
  [`^gives check and attacks the ${P} on ${Q}$`, (m, c) => first(need(new Chess(c.x.after).inCheck(), 'no check'), is(c.x.after, m[2], m[1], opp(c.x.color)), need(hits(c.x.after, m[2], c.x.color).includes(c.x.to), 'does not attack it'))],
  [`^takes back on ${Q}$`, (m, c) => need(c.x.captured && c.x.to === m[1] && c.prev?.captured && c.prev.to === m[1], 'not a recapture')],
  [`^trades (?:${P}s|${W} ${P} for a ${P})$`, (m, c) => first(need(!m[2] || c.col(m[2]) === c.x.color, 'wrong side'), need(V[c.x.piece] - V[c.x.captured] < 2, 'gives more than it gets'), trade(run(c.p0, c.line), m[0]))],
  [`^takes the ${P} on ${Q} and (trades (?:${P}s|${W} ${P} for a ${P}))$`, (m, c) => first(need(c.x.captured === N[m[1]] && c.x.to === m[2], 'takes something else'), need(!m[5] || c.col(m[5]) === c.x.color, 'wrong side'), trade(run(c.p0, c.line), m[3]))],
  [`^takes the ${P} on ${Q}, and after (.*) ${WHO} ha(?:ve|s) (won the (?:piece|rook|queen) back|${HAUL})$`, (m, c) => { const l = played(c.x.after, m[3]); return first(need(c.x.captured === N[m[1]] && c.x.to === m[2], 'takes something else'), need(l && l.every((y, k) => y.from + y.to === c.line[k + 1]?.slice(0, 4)), 'line is not the engine line'), need(c.col(m[4]) === c.x.color, 'wrong side'), l && regained(run(c.p0, c.line), l.length + 1, c.x.color, m[5])); }],
  [`^gives up ${W} ${P}(, which was in danger anyway,)? for ${HAUL}(?:, but it (?:opens up ${W} king)?(?: and )?(wins the material back a few moves later)?)?$`, (m, c) => { const r = run(c.p0, c.line), foe = opp(c.x.color), k = kingAt(c.p0, foe), shield = f => all(f).filter(p => p.type === 'p' && p.color === foe && d(p.square, k) === 1).length;
    return first(need(c.col(m[1]) === c.x.color, 'wrong side'), given(c.p0, r, m[2], m[3], m[4], m[6]), m[5] ? need(c.col(m[5]) === foe && shield(r[1].after) < shield(c.p0) && r.slice(2, 5).some(y => y.color === c.x.color && new Chess(y.after).inCheck()), 'king is as safe as before') : ''); }],
  [`^(trades .*) and leaves ${WHO} with doubled pawns on the ([a-h])-file$`, (m, c) => { const r = run(c.p0, c.line)[1]; return first(fact(m[1], c), need(c.col(m[2]) !== c.x.color, 'wrong side'), need(all(r.after).filter(p => p.type === 'p' && p.color !== c.x.color && p.square[0] === m[3]).length > 1, 'no doubled pawns'), need(all(c.p0).filter(p => p.type === 'p' && p.color !== c.x.color && p.square[0] === m[3]).length < all(r.after).filter(p => p.type === 'p' && p.color !== c.x.color && p.square[0] === m[3]).length, 'were already doubled')); }],
  [`^takes the ${P} on ${Q}$`, (m, c) => need(c.x.captured === N[m[1]] && c.x.to === m[2], 'takes something else')],
  [`^turns the pawn into a ${P}$`, (m, c) => need(c.x.promotion === N[m[1]], 'no promotion')],
  [/^brings the king to safety and the rook into play$/, (m, c) => need(/O-O/.test(c.x.san), 'not castling')],
  [/^brings the king to safety and the rook to the open ([a-h])-file$/, (m, c) => need(/O-O/.test(c.x.san) && open(c.x.after, m[1]) && m[1] === (/O-O-O/.test(c.x.san) ? 'd' : 'f'), 'not an open file')],
  [/^gets out of check$/, (m, c) => need(new Chess(c.p0).inCheck() && c.x.piece === 'k' && !c.x.captured, 'was not in check')],
  [/^blocks the check$/, (m, c) => need(new Chess(c.p0).inCheck() && c.x.piece !== 'k' && !c.x.captured, 'no block')],
  [`^moves ${W} ${P} out of danger$`, (m, c) => { const p = pass(c.p0); return first(need(c.col(m[1]) === c.x.color && c.x.piece === N[m[2]], 'another piece'), need(p && see(p, c.x.from) >= 1, 'was not in danger'), need(safe(run(c.p0, c.line), c.x.to), 'still in danger')); }],
  [`^(protects|ends the threat to) ${W} ${P} on ${Q}$`, (m, c) => { const p = pass(c.p0); return first(is(c.x.after, m[4], m[3], c.x.color), need(p && see(p, m[4]) >= 1, 'was not in danger'), need(safe(run(c.p0, c.line), m[4]), 'still in danger'), m[1] === 'protects' ? need(hits(c.x.after, m[4], c.x.color).includes(c.x.to), 'does not protect it') : ''); }],
  [/^offers a trade of queens$/, (m, c) => { const q = all(c.x.after).find(p => p.type === 'q' && p.color !== c.x.color); return need(c.x.piece === 'q' && q && hits(c.x.after, q.square, c.x.color).includes(c.x.to), 'queens do not meet'); }],
  [`^threatens the ${P} on ${Q}(?: and the ${P} on ${Q})?$`, (m, c) => { const p = pass(c.x.after), y = run(c.p0, c.line)[1]; return first(need(!(c.x.captured && y?.captured && y.to === c.x.to), 'is taken back at once'), ...[[m[1], m[2]], [m[3], m[4]]].filter(a => a[0]).map(([a, s]) => first(is(c.x.after, s, a, opp(c.x.color)), need(p && see(p, s) >= 1, `taking on ${s} wins nothing`)))); }],
  [`^attacks the ${P} on ${Q}$`, (m, c) => first(is(c.x.after, m[2], m[1], opp(c.x.color)), need(hits(c.x.after, m[2], c.x.color).includes(c.x.to), 'does not attack it'))],
  [`^pins the ${P} on ${Q} to the (king|queen)$`, (m, c) => first(is(c.x.after, m[2], m[1], opp(c.x.color)), need(pinned(c.x.after, m[2], N[m[3]], c.x.to), 'no pin'))],
  [`^steps out of a pin, so ${W} ${P} on ${Q} is free again$`, (m, c) => first(is(c.x.after, m[3], m[2], c.x.color), need(all(c.p0).some(q => q.color !== c.x.color && pinned(c.p0, m[3], 'k', q.square)), 'was not pinned'), need(!all(c.x.after).some(q => q.color !== c.x.color && pinned(c.x.after, m[3], 'k', q.square)), 'still pinned'))],
  [`^offers (?:a|the) ${P}: if ${W} ${P} takes it, ${S} follows$`, (m, c) => { const r = run(c.p0, c.line); return need(c.x.piece === N[m[1]] && r[1]?.captured && r[1].to === c.x.to && r[1].piece === N[m[3]] && r[2]?.san === m[4], 'line goes otherwise'); }],
  [`^can go to ${Q} next, where it attacks the ${P} on ${Q} and the ${P} on ${Q}$`, (m, c) => { const y = legal(pass(c.x.after)).find(z => z.from === c.x.to && z.to === m[1]); return first(need(y, 'cannot go there'), y && first(is(y.after, m[3], m[2], opp(c.x.color)), is(y.after, m[5], m[4], opp(c.x.color)), need([m[3], m[5]].every(s => hits(y.after, s, c.x.color).includes(m[1])), 'attacks not both'), need(see(y.after, m[1]) < 1, 'could be taken there'))); }],
  [`^can go to ${Q} next, where it gives check and attacks the ${P} on ${Q}$`, (m, c) => { const y = legal(pass(c.x.after)).find(z => z.from === c.x.to && z.to === m[1]); return first(need(y, 'cannot go there'), y && first(is(y.after, m[3], m[2], opp(c.x.color)), need(new Chess(y.after).inCheck(), 'no check'), need(hits(y.after, m[3], c.x.color).includes(m[1]), 'attacks not'), need(see(y.after, m[1]) < 1, 'could be taken there'))); }],
  [`^pushes a pawn towards ${W} king$`, (m, c) => need(c.x.piece === 'p' && c.col(m[1]) !== c.x.color && Math.abs(F.indexOf(c.x.to[0]) - F.indexOf(kingAt(c.x.after, opp(c.x.color))[0])) < 2, 'not towards the king')],
  [`^brings the (other )?${P} into the game$`, (m, c) => need(c.x.piece === N[m[2]] && 'nb'.includes(c.x.piece) && c.x.from[1] === (c.x.color === 'w' ? '1' : '8'), 'not a developing move')],
  [/^takes space in the centre$/, (m, c) => need(c.x.piece === 'p' && /[de][45]/.test(c.x.to), 'no')],
  [/^fights for the centre$/, (m, c) => need(c.x.piece === 'p' && /[cf][45]/.test(c.x.to), 'no')],
  [/^takes space on the (queenside|kingside)$/, (m, c) => need(c.x.piece === 'p' && (m[1] === 'queenside' ? /[ab]/ : /[gh]/).test(c.x.to[0]) && /[45]/.test(c.x.to[1]), 'no')],
  [/^pushes a pawn that no enemy pawn can stop$/, (m, c) => need(c.x.piece === 'p' && passedPawn(c.x.after, c.x.to), 'not a passed pawn')],
  [`^blocks ${W} pawn on ${Q}, which no pawn can stop$`, (m, c) => need(passedPawn(c.x.after, m[2]) && at(c.x.after, m[2]).color !== c.x.color && c.x.to === m[2][0] + (+m[2][1] + (at(c.x.after, m[2]).color === 'w' ? 1 : -1)), 'not blocked')],
  [`^blocks ${W} pawn on ${Q}$`, (m, c) => need(at(c.x.after, m[2])?.type === 'p' && at(c.x.after, m[2]).color !== c.x.color && c.x.to === m[2][0] + (+m[2][1] + (at(c.x.after, m[2]).color === 'w' ? 1 : -1)), 'not blocked')],
  [`^brings the king next to the pawn on ${Q}, to help it forward$`, (m, c) => need(c.x.piece === 'k' && at(c.x.after, m[1])?.type === 'p' && at(c.x.after, m[1]).color === c.x.color && d(c.x.to, m[1]) === 1, 'no')],
  [`^heads for ${W} pawn on ${Q}$`, (m, c) => { const r = run(c.p0, c.line); return first(is(c.x.after, m[2], 'pawn', opp(c.x.color)), need(c.x.piece === 'k' && r.some(y => y.piece === 'k' && y.color === c.x.color && d(y.to, m[2]) < 2), 'never gets there')); }],
  [`^brings the king closer to ${W} passed pawn on ${Q}, to stop it$`, (m, c) => { const goal = m[2][0] + (at(c.x.after, m[2])?.color === 'w' ? 8 : 1); return need(c.x.piece === 'k' && passedPawn(c.x.after, m[2]) && at(c.x.after, m[2]).color !== c.x.color && d(c.x.to, goal) < d(c.x.from, goal), 'not closer'); }],
  [/^brings the king towards the centre, where it is a strong piece in an endgame$/, (m, c) => need(c.x.piece === 'k' && !all(c.x.after).some(p => p.type === 'q' && p.color !== c.x.color), 'a queen is around')],
  [`^puts the rook behind ${W} passed pawn on ${Q}$`, (m, c) => need(c.x.piece === 'r' && passedPawn(c.x.after, m[2]) && at(c.x.after, m[2]).color === c.col(m[1]) && c.x.to[0] === m[2][0] && (at(c.x.after, m[2]).color === 'w' ? c.x.to[1] < m[2][1] : c.x.to[1] > m[2][1]), 'not behind it')],
  [/^puts the rook on the open ([a-h])-file$/, (m, c) => need(c.x.piece === 'r' && c.x.to[0] === m[1] && open(c.x.after, m[1]), 'not open')],
  [/^puts the rook on the half-open ([a-h])-file$/, (m, c) => need(c.x.piece === 'r' && c.x.to[0] === m[1] && open(c.x.after, m[1], c.x.color) && !open(c.x.after, m[1]), 'not half-open')],
  [/^puts the rook on the (7th|2nd) row, next to the enemy pawns$/, (m, c) => need(c.x.piece === 'r' && c.x.to[1] === m[1][0] && all(c.x.after).some(p => p.type === 'p' && p.color !== c.x.color && p.square[1] === m[1][0]), 'no')],
  [`^joins the attack on ${W} ${P} on ${Q}$`, (m, c) => first(is(c.x.after, m[3], m[2], opp(c.x.color)), need(hits(c.x.after, m[3], c.x.color).includes(c.x.to) && (hits(c.x.after, m[3], c.x.color).length > 1 || (g => { g.remove(c.x.to); return g.attackers(m[3], c.x.color).length > 0; })(new Chess(c.x.after))), 'no second attacker'))],
  [`^puts pressure on ${W} ${P} on ${Q}$`, (m, c) => first(is(c.x.after, m[3], m[2], opp(c.x.color)), need(hits(c.x.after, m[3], c.x.color).includes(c.x.to), 'does not attack it'))],
  [`^gets ready to take the ${P} on ${Q}$`, (m, c) => first(is(c.x.after, m[2], m[1], opp(c.x.color)), need(run(c.p0, c.line)[2]?.to === m[2] && run(c.p0, c.line)[2].from === c.x.to, 'does not take it'))],
  [`^keeps ${W} ${P} away from ${Q}$`, (m, c) => { const y = legal(pass(c.p0) ?? c.p0).find(z => z.to === m[3] && z.piece === N[m[2]] && z.color !== c.x.color), z = legal(c.x.after).find(q => q.to === m[3] && q.piece === N[m[2]]); return first(need(y && see(y.after, m[3]) < 1, 'could not go there before'), need(!z || see(z.after, m[3]) >= 1, 'can still go there')); }],
  [/^makes room to castle$/, (m, c) => need(run(c.p0, c.line).some((y, k) => k && y.color === c.x.color && /O-O/.test(y.san)), 'no castling in the line')],
  [`^is on its way to ${Q}$`, (m, c) => need(run(c.p0, c.line)[2]?.from === c.x.to && run(c.p0, c.line)[2].to === m[1], 'goes elsewhere')],
  [`^supports the push ${S}$`, (m, c) => { const r = run(c.p0, c.line); return need(r[2]?.san === m[1] && r[2].piece === 'p' && hits(c.x.after, r[2].to, c.x.color).includes(c.x.to), 'no support'); }],
  [`^makes room for ${W} ${P} to go to ${Q}$`, (m, c) => { const y = run(c.p0, c.line)[2]; return need(y?.piece === N[m[2]] && y.to === m[3] && (y.to === c.x.from || lineOf(y.from, c.x.from, y.to)), 'was not in the way'); }],
  [`^aims the ${P} at the pawn on ${Q}, next to ${W} king$`, (m, c) => first(is(c.x.after, m[2], 'pawn', opp(c.x.color)), need(hits(c.x.after, m[2], c.x.color).includes(c.x.to) && d(m[2], kingAt(c.x.after, opp(c.x.color))) === 1, 'no'))],
  [`^gives ${W} king an escape square$`, (m, c) => { const k = kingAt(c.x.after, c.x.color), fl = f => legal(f).filter(y => y.from === k && y.to[1] !== k[1]).length; return need(c.x.piece === 'p' && !fl(c.p0) && fl(pass(c.x.after)), 'no'); }],
  [`^opens a path for the ${P} on ${Q}$`, (m, c) => first(is(c.x.after, m[2], m[1], c.x.color), need(reach(c.x.after, m[2]) > reach(c.p0, m[2]), 'no more room than before'))],
  [`^gives the ${P} more squares to go to$`, (m, c) => need(c.x.piece === N[m[1]] && reach(c.x.after, c.x.to) > reach(c.p0, c.x.from), 'no more squares')],
  [`^stops ${S}$`, (m, c) => first(need(c.other && !mv(c.x.after, c.other.reply), `${m[1]} is still possible`), need(c.other?.san === m[1], 'not the answer'))],
  [`^avoids ${S}$`, (m, c) => first(need(c.other?.san === m[1], 'not the answer'), need(!mv(c.x.after, c.other.reply)?.captured, 'the capture is still there'), /[+#]/.test(m[1]) && !/x/.test(m[1]) ? need(!/[+#]/.test(mv(c.x.after, c.other.reply)?.san), 'still check') : '')],
  [`^takes the square ${Q} away from ${W} ${P}$`, (m, c) => { const y = mv(c.x.after, c.other.reply); return first(need(c.other?.reply.slice(2, 4) === m[1], 'not the answer'), need(y && see(y.after, m[1]) >= 1, 'it can still go there')); }],
  [`^is ready to answer ${S} with ${S}$`, (m, c) => { const y = mv(c.x.after, m[1]); return need(y && legal(y.after).some(z => z.san === m[2] && z.from === c.x.to), 'cannot'); }],
  // tricks
  [`^takes ${W} ${P} on ${Q}, and nothing can take back$`, (m, c) => need(c.col(m[1]) !== c.x.color && c.x.captured === N[m[2]] && (c.x.to === m[3] || c.x.flags.includes('e')) && !can(c.x.after, c.x.to), 'can be taken back')],
  [`^takes ${W} ${P} on ${Q}(?: with just a ${P})?$`, (m, c) => need(c.col(m[1]) !== c.x.color && c.x.captured === N[m[2]] && (c.x.to === m[3] || c.x.flags.includes('e')) && (!m[4] || c.x.piece === N[m[4]] && V[c.x.piece] < V[c.x.captured]), 'takes something else')],
  [`^(?:takes ${W} ${P}, )?gives check and attacks ${W} ${P} on ${Q} at the same time$`, (m, c) => first(need(!m[1] || c.x.captured === N[m[2]], 'takes something else'), need(new Chess(c.x.after).inCheck(), 'no check'), is(c.x.after, m[5], m[4], opp(c.x.color)), need(hits(c.x.after, m[5], c.x.color).includes(c.x.to), 'does not attack it'))],
  [`^takes ${W} ${P} and attacks ${W} ${P} on ${Q} at the same time$`, (m, c) => first(need(c.x.captured === N[m[2]], 'takes something else'), is(c.x.after, m[5], m[4], opp(c.x.color)), need(hits(c.x.after, m[5], c.x.color).includes(c.x.to), 'does not attack it'))],
  [`^attacks ${W} ${P} on ${Q}, which is pinned to the king by ${W} ${P} on ${Q}( and can't move away)?$`, (m, c) => first(is(c.x.after, m[3], m[2], opp(c.x.color)), is(c.x.after, m[6], m[5], c.x.color), need(hits(c.x.after, m[3], c.x.color).includes(c.x.to), 'does not attack it'), need(pinned(c.x.after, m[3], 'k', m[6]), 'no pin'), m[7] ? need(!legal(c.x.after).some(y => y.from === m[3]), 'can move') : '')],
  [`^attacks ${W} ${P} on ${Q} and the ${P} on ${Q} at the same time$`, (m, c) => first(is(c.x.after, m[3], m[2], opp(c.x.color)), is(c.x.after, m[5], m[4], opp(c.x.color)), need([m[3], m[5]].every(s => hits(c.x.after, s, c.x.color).includes(c.x.to)), 'attacks not both'))],
  [`^attacks ${W} ${P} on ${Q}, which is stuck: if it moves, the ${P} on ${Q} falls$`, (m, c) => first(is(c.x.after, m[3], m[2], opp(c.x.color)), is(c.x.after, m[5], m[4], opp(c.x.color)), need(hits(c.x.after, m[3], c.x.color).includes(c.x.to), 'does not attack it'), need(all(c.x.after).some(q => q.color === c.x.color && pinned(c.x.after, m[3], N[m[4]], q.square)), 'nothing behind it'))],
  [`^attacks ${W} ${P} on ${Q}, which has no safe square to go to$`, (m, c) => first(is(c.x.after, m[3], m[2], opp(c.x.color)), need(hits(c.x.after, m[3], c.x.color).includes(c.x.to), 'does not attack it'), need(legal(c.x.after).filter(y => y.from === m[3]).every(y => see(y.after, y.to) - (y.captured ? V[y.captured] : 0) >= 1), 'has a safe square'))],
  [`^(?:gives check and )?attacks ${W} ${P} on ${Q}( once more)?$`, (m, c) => first(need(!/^gives check/.test(m[0]) || new Chess(c.x.after).inCheck(), 'no check'), is(c.x.after, m[3], m[2], opp(c.x.color)), need(hits(c.x.after, m[3], c.x.color).includes(c.x.to), 'does not attack it'), m[4] ? need(hits(c.x.after, m[3], c.x.color).length > 1, 'only attacker') : '')],
  [`^(?:takes ${W} ${P} and )?opens the way for ${W} ${P} on ${Q} to ${W} ${P} on ${Q}(, with check|, and attacks the ${P} on ${Q} as well)?$`, (m, c) => first(is(c.x.after, m[5], m[4], c.x.color), is(c.x.after, m[8], m[7], opp(c.x.color)), need(hits(c.x.after, m[8], c.x.color).includes(m[5]) && !hits(c.p0, m[8], c.x.color).includes(m[5]), 'way was open or is closed'), m[9]?.includes('check') ? need(new Chess(c.x.after).inCheck(), 'no check') : m[10] ? first(is(c.x.after, m[11], m[10], opp(c.x.color)), need(hits(c.x.after, m[11], c.x.color).includes(c.x.to), 'does not attack it')) : '')],
  [`^takes the ${P} that protected ${W} ${P} on ${Q}$`, (m, c) => first(need(c.x.captured === N[m[1]], 'takes something else'), is(c.x.after, m[4], m[3], opp(c.x.color)), need(hits(c.p0, m[4], opp(c.x.color)).includes(c.x.to), 'did not protect it'))],
  [`^gets a pawn through to the last row, where it becomes a ${P}$`, (m, c) => need(run(c.p0, c.line).some(y => y.color === c.x.color && y.promotion === N[m[1]]), 'no promotion in the line')],
].map(([r, f]) => [typeof r === 'string' ? new RegExp(r) : r, f]);
/** '' when true, a reason when false, null when the phrase is unknown. */
function fact(s, c) { let why = null; for (const [r, f] of T) { const m = s.match(r); if (m) { why = f(m, c); if (!why) return ''; } } return why; }
/** Splits "It a and b." into known phrases. */
function facts(s, c) {
  s = s.replace(/\.$/, '').replace(/^(It is also|It also|It|That is also|That also|That) /, x => /is also/.test(x) ? 'is ' : '');
  s = s.replace(/ and also (?=\w+s )/g, ' and ');
  const whole = fact(s, c); if (whole === '') return '';
  let why = whole; for (let i = s.indexOf(' and '); i > 0; i = s.indexOf(' and ', i + 1)) { const a = fact(s.slice(0, i), c), b = fact(s.slice(i + 5), c); if (a === '' && b === '') return ''; if (a != null && b != null) why = why || a || b; }
  return why ?? 'UNKNOWN';
}

/* ---------- What was wrong with a move ---------- */

/** The sentences of a text. One can start with a pawn move, so with a small letter. */
const parts = text => text.split(/(?<=[.!]) (?=[A-Z0-9]|[a-h]x?[a-h]?[1-8])/);
/** SANs of a printed line, checked move by move. */
function played(fen, text) {
  const out = [];
  for (const t of text.trim().split(' ')) {
    const f = out.at(-1)?.after ?? fen, [, num, san] = t.match(/^(?:(\d+)\.(?:\.\.)?)?(.+)$/), m = mv(f, san);
    if (!m || num && num !== f.split(' ')[5]) return null;
    out.push(m);
  }
  return out;
}
const cap = p => p.replace('your', 'Your').replace('you', 'You');

function checkWrong(e, text, ctx) {
  const { m, best, col, me, foe, after } = ctx, bad = [];
  const say = (s, why) => { if (why) bad.push(`"${s}" ${why}`); };
  const reply = e.re[0] && mv(m.after, e.re[0]);
  let last = null; // the answer the next "That ..." is about
  for (const s of parts(text)) {
    let x;
    const re = p => (x = s.match(new RegExp('^' + p + '$')));
    if (re(`${S} was checkmate on the spot\\.`)) say(s, need(mv(e.fen, x[1])?.san.endsWith('#'), 'not mate'));
    else if (re(`It allows checkmate on the next move: ${S}\\.`)) say(s, need(mv(m.after, x[1])?.san.endsWith('#'), 'not mate'));
    else if (re(`It allows a forced checkmate in (\\d+), starting with ${S}\\.`)) say(s, need(reply?.san === x[2] && Math.abs(after.mate) === +x[1] && (after.mate > 0) === (foe === 'w'), 'engine disagrees'));
    else if (re(`There was a forced checkmate in (\\d+), and this lets it go\\.`)) say(s, need(Math.abs(e.s.mate) === +x[1] && !(after.mate != null && (after.mate > 0) === (me === 'w')), 'engine disagrees'));
    else if (/^It is stalemate/.test(s)) say(s, need(new Chess(m.after).isStalemate(), 'no stalemate'));
    else if (/^It ends the game in a draw/.test(s)) say(s, need(new Chess(m.after).isDraw(), 'no draw'));
    else if (re(`It doesn't take back on ${Q}, so ${WHO} ha(?:s|ve) won ${HAUL}\\.`)) say(s, first(need(ctx.prev?.captured && ctx.prev.to === x[1] && m.to !== x[1], 'no capture there'), wins(e.fen, [e.uci, ...e.re], foe, x[3], e.owed)));
    else if (re(`It doesn't win back the ${P} that ${WHO} just took\\.`)) say(s, need(e.owed?.gone.includes(N[x[1]]) && col(x[2]) === foe && worst(e.fen, [e.uci, ...e.re], me, e.owed) < 0, 'was not taken or comes back'));
    else if (re(`(You|White|Black) ha(?:s|ve) just won ${HAUL}, and this doesn't change that\\.`)) say(s, first(need(col(x[1]) === foe && e.owed?.gone.length, 'nothing was just taken'), wins(e.fen, [e.uci, ...e.re], foe, x[2], e.owed), need(worst(e.fen, [e.uci, ...e.re], me, e.owed) < 0, 'comes back')));
    else if (re(`After this ${WHO} ha(?:s|ve) won ${HAUL}\\.`)) say(s, wins(e.fen, [e.uci, ...e.re], col(x[1]), x[2], e.owed));
    else if (re(`After (.*), ${WHO} ha(?:s|ve) won ${HAUL}\\.`)) { const l = played(e.fen, x[1]), line = run(e.fen, [e.uci, ...e.re]); say(s, first(need(l && l.every((y, k) => y.san === line[k]?.san), 'line is not the engine line'), need(col(x[2]) === foe, 'wrong side'), wins(e.fen, [e.uci, ...e.re], col(x[2]), x[3], e.owed))); }
    else if (re(`It takes a ${P}, but ${S} takes ${W} ${P}\\.`)) say(s, need(m.captured === N[x[1]] && reply?.san === x[2] && reply.to === m.to && reply.captured === N[x[4]], 'wrong capture'));
    else if (re(`${cap(W)} ${P} isn't safe on ${Q}: ${S} takes it\\.`)) say(s, need(m.to === x[3] && reply?.san === x[4] && reply.captured === N[x[2]] && (reply.to === x[3] || reply.flags.includes('e')), 'wrong capture'));
    else if (re(`${cap(W)} ${P} on ${Q} was already in danger, and this doesn't help it: ${S} takes it\\.`)) say(s, first(is(e.fen, x[3], x[2], me), need(pass(e.fen) && see(pass(e.fen), x[3]) >= 1, 'was not in danger'), need(reply?.san === x[4] && reply.captured === N[x[2]] && reply.to === x[3], 'wrong capture')));
    else if (re(`${cap(W)} ${P} was protecting the ${P} on ${Q}\\. ?`)) say(s, need(m.piece === N[x[2]] && hits(e.fen, x[4], me).includes(m.from), 'was not protecting it'));
    else if (re(`Now ${S} takes it\\.`)) say(s, need(reply?.san === x[1] && reply.captured, 'wrong capture'));
    else if (re(`It gets in the way of ${W} ${P} on ${Q}, which was protecting the ${P} on ${Q}\\.`)) say(s, first(is(e.fen, x[3], x[2], me), is(e.fen, x[5], x[4], me), need(hits(e.fen, x[5], me).includes(x[3]) && !hits(m.after, x[5], me).includes(x[3]), 'not cut off')));
    else if (re(`It opens the way for ${W} ${P} on ${Q}: ${S} takes ${W} ${P}\\.`)) say(s, first(is(m.after, x[3], x[2], foe), need(reply?.san === x[4] && reply.from === x[3] && reply.captured === N[x[6]] && !hits(e.fen, reply.to, foe).includes(x[3]), 'way was open')));
    else if (re(`${S} takes ${W} ${P} on ${Q}\\.`)) say(s, need(reply?.san === x[1] && reply.captured === N[x[3]] && (reply.to === x[4] || reply.flags.includes('e')), 'wrong capture'));
    else if (re(`${cap(W)} (?:best )?answer is ${S}\\.`)) { say(s, need(reply?.san === x[2] && col(x[1]) === foe, 'not the answer')); last = reply && { p0: m.after, x: reply, line: e.re, col, prev: m, owed: null }; }
    else if (re(`${cap(W)} best answer is ${S}, and a few moves later ${WHO} loses? ${HAUL}\\.`)) say(s, first(need(reply?.san === x[2], 'not the answer'), wins(e.fen, [e.uci, ...e.re], opp(col(x[3])), x[4], e.owed)));
    else if (last && /^That |^It also |^It is also /.test(s)) say(s, facts(s, last));
    else if (re(`Stopping that costs ${WHO} ${HAUL}\\.`)) say(s, wins(e.fen, [e.uci, ...e.re], opp(col(x[1])), x[2], e.owed));
    else if (re(`${cap(WHO)} ha(?:ve|s) to answer the check, and then the ${P} falls\\.`)) say(s, need(run(m.after, e.re)[2]?.captured === N[x[2]] && new Chess(reply.after).inCheck(), 'does not fall'));
    else if (re(`${cap(WHO)} can't save both\\.|${cap(WHO)} can't save it without losing something else\\.`)) say(s, need(run(m.after, e.re)[2]?.captured, 'nothing falls'));
    else if (re(`${cap(WHO)} can't save it\\.`)) say(s, need(run(m.after, e.re)[2]?.captured, 'nothing falls') || lost(reply.after, run(m.after, e.re)[2].to));
    else if (/^Now it isn't protected enough\.$/.test(s)) say(s, overrun(run(m.after, e.re)));
    else if (re(`${cap(WHO)} loses? ${HAUL}\\.`)) say(s, wins(e.fen, [e.uci, ...e.re], opp(col(x[1])), x[2], e.owed));
    else if (re(`After (.*), ${WHO} ha(?:ve|s) lost ${HAUL}\\.`)) { const l = played(m.after, x[1]); say(s, first(need(l && l.every((y, k) => y.from + y.to === e.re[k].slice(0, 4)), 'line is not the engine line'), wins(e.fen, [e.uci, ...e.re], opp(col(x[2])), x[3], e.owed))); }
    else if (re(`It takes a ${P}, but ${WHO} gets? (?:one|a ${P}) back with ${S}\\.`)) say(s, first(need(m.captured === N[x[1]], 'takes something else'), need(run(m.after, e.re).some(y => y.color === foe && y.san === x[4] && y.captured === (x[3] ? N[x[3]] : m.captured)), 'does not get it back')));
    else if (re(`It (only trades .*?|gives up .*?)(, but it wins the material back a few moves later)?(?:\\.|, and it (lets .* get away|misses the chance to win .*)\\.)`)) {
      const line = run(e.fen, [e.uci, ...e.re]), g = x[1].match(new RegExp(`^gives up ${W} ${P}(, which was in danger anyway,)? for ${HAUL}$`)), more = x[3] && checkWrong(e, `It ${x[3]}.`, ctx);
      say(s, first(need(!/your|White's|Black's/.test(x[1]) || col(x[1].match(new RegExp(W))[1]) === me, 'wrong side'), g ? given(e.fen, line, g[2], g[3], g[4], x[2]) : trade(line, x[1].replace('only ', '')), more?.length ? more.join(' ') : ''));
    }
    else if (re('It only leads to an even trade: (.*)\\.')) { const l = played(e.fen, x[1]), line = run(e.fen, [e.uci, ...e.re]); say(s, first(need(l && l.every((y, k) => y.san === line[k]?.san), 'line is not the engine line'), need(l && calm(line, l.length - 1) && [0, 1, 2, 3].every(k => !calm(line, l.length - 1 + k) || !tally(line.slice(0, l.length + k), me).net), 'not even'))); }
    else if (re(`After (.*), ${WHO} ha(?:ve|s) (only won the (?:piece|rook|queen) back|${HAUL})\\.`)) { const l = played(e.fen, x[1]), line = run(e.fen, [e.uci, ...e.re]); say(s, first(need(l && l.every((y, k) => y.san === line[k]?.san), 'line is not the engine line'), need(col(x[2]) === me, 'wrong side'), l && regained(line, l.length, me, x[3]))); }
    else if (re(`It wins ${HAUL}, but there was more\\.`)) say(s, wins(e.fen, [e.uci, ...e.re], me, x[1], e.owed));
    else if (re(`It (?:also )?lets ${W} ${P} on ${Q} get away\\.`)) say(s, first(is(e.fen, x[3], x[2], foe), need(!run(m.after, e.re).some(y => y.color === me && y.captured === N[x[2]] && y.to === x[3] && !run(m.after, e.re).slice(0, 1).some(z => z.from === x[3])), 'is taken anyway')));
    else if (re(`It (?:also )?misses the chance to win ${HAUL}\\.`)) say(s, wins(e.fen, e.pv, me, x[1], e.owed));
    else if (re(`${cap(WHO)} ha(?:s|ve) just gone wrong with ${S}, and this lets the chance go\\.`)) say(s, need(ctx.prev?.san === x[2] && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(ctx.prevCls), 'was no mistake'));
    else if (re(`The queen comes out while (\\w+) of ${W} knights and bishops are still at home\\.`)) say(s, need(m.piece === 'q' && COUNT[x[1]] === home(e.fen, me), 'no queen move, or another number'));
    else if (re(`${cap(W)} king was ready to castle, and this leaves it in the middle\\.`)) say(s, need(legal(e.fen).some(y => /O-O/.test(y.san)), 'cannot castle'));
    else if (re(`It leaves ${W} ${P} on ${Q} at home\\.`)) say(s, is(m.after, x[3], x[2], me));
    else if (re(`It moves the same ${P} again while (?:another piece is|(\\w+) other pieces are) still at home\\.`)) say(s, need(m.piece === N[x[1]] && home(e.fen, me) === home(m.after, me) && home(e.fen, me) === (COUNT[x[2]] ?? 1), 'another piece or number'));
    else if (re(`It moves a pawn in front of ${W} own king\\.`)) say(s, need(m.piece === 'p' && Math.abs(F.indexOf(m.from[0]) - F.indexOf(kingAt(m.after, me)[0])) < 2, 'not in front'));
    else if (re(`It stops protecting ${W} ${P} on ${Q}, and ${W} answer ${S} attacks it\\.`)) say(s, first(is(m.after, x[3], x[2], me), need(hits(e.fen, x[3], me).includes(m.from) && !hits(m.after, x[3], me).includes(m.to), 'still protected or never was'), need(reply?.san === x[5] && hits(reply.after, x[3], foe).includes(reply.to), 'does not attack it')));
    else if (re(`${cap(W)} king can't castle any more\\.`)) say(s, need(!(me === 'w' ? /[KQ]/ : /[kq]/).test(m.after.split(' ')[2]) && (me === 'w' ? /[KQ]/ : /[kq]/).test(e.fen.split(' ')[2]), 'castling rights are the same'));
    else if (re(`It shuts in ${W} bishop on ${Q}\\.`)) say(s, first(is(m.after, x[2], 'bishop', me), need(reach(m.after, x[2]) < reach(e.fen, x[2]), 'not fewer squares')));
    else if (re(`It leaves ${W} pawn on ${Q} without a pawn to protect it, and ${S} can attack it\\.`)) say(s, first(is(m.after, x[2], 'pawn', me), need(!hits(m.after, x[2], me).some(q => at(m.after, q).type === 'p') && hits(e.fen, x[2], me).some(q => at(e.fen, q).type === 'p'), 'pawn cover is the same'), need(run(m.after, e.re).some(y => y.san === x[3] && hits(y.after, x[2], foe).includes(y.to)), 'does not attack it')));
    else if (re(`It takes ${Q} away from ${W} knight on ${Q}\\.`)) say(s, first(is(m.after, x[3], 'knight', me), need(m.to === x[1] && legal(e.fen).some(y => y.from === x[3] && y.to === x[1]), 'could not go there')));
    else if (re(`It stands in the way of ${W} own pawn on ${Q}\\.`)) say(s, first(is(m.after, x[2], 'pawn', me), need(m.to === x[2][0] + (+x[2][1] + (me === 'w' ? 1 : -1)), 'not in front of it')));
    else if (/^It moves a pawn away from the centre\.$/.test(s)) say(s, need(m.piece === 'p' && files(m.from, m.to) < 0 && best.captured && best.to === m.to, 'not away, or no other way to take'));
    else if (re(`The ${P} has little to do on ${Q}\\.`)) say(s, need(m.piece === N[x[1]] && m.to === x[2] && reach(m.after, x[2]) < Math.min(4, reach(e.fen, m.from)) && !all(m.after).some(p => p.color === foe && hits(m.after, p.square, me).includes(m.to)), 'another piece, enough squares, or it attacks something'));
    else if (re(`After (.*), ${S} (.*)\\.`)) { const l = played(m.after, x[1]); const p0 = l?.at(-1).after, y = p0 && mv(p0, x[2]); say(s, first(need(l && l.every((z, k) => z.from + z.to === e.re[k].slice(0, 4)) && y && e.re[l.length].startsWith(y.from + y.to), 'line is not the engine line'), y && facts('It ' + x[3] + '.', { p0, x: y, line: e.re.slice(l.length), col, prev: l.at(-1), owed: null }))); }
    else if (/^Nothing is lost at once\.$/.test(s)) say(s, need(worst(e.fen, [e.uci, ...e.re], me, null, 6) >= 0, 'something is lost'));
    else if (re(`${cap(WHO)} (?:are|is) still (winning|losing)\\.`)) say(s, need(x[2] === 'winning' ? e.win[1] >= 90 : e.win[0] < 10 && e.win[1] < 10, 'numbers disagree'));
    else if (re(`${cap(W)} winning chance drops from (\\d+)% to (\\d+)%(?:: from ([a-z ]+) to ([a-z ]+))?\\.`)) say(s, need(+x[2] === e.win[0] && +x[3] === e.win[1] && +x[2] > +x[3], 'numbers disagree'));
    else say(s, 'UNKNOWN SENTENCE');
  }
  return bad;
}
function checkRight(e, text, ctx) {
  const { m, best, col, me, foe } = ctx, bad = [], say = (s, why) => { if (why) bad.push(`"${s}" ${why}`); };
  const c = { p0: e.fen, x: best, line: e.pv, col, prev: ctx.prev, owed: e.owed, other: e.re[0] && { m, reply: e.re[0], san: mv(m.after, e.re[0])?.san, line: [e.uci, ...e.re] } };
  /** A reason to prefer the best move can't be something the played one did as well. */
  const too = s => {
    const mine = c.other && run(e.fen, c.other.line), sq = [...s.matchAll(new RegExp(`(?:protects|ends the threat to) ${W} ${P} on ${Q}`, 'g'))].map(x => x[3]);
    if (!mine?.length) return '';
    if (new RegExp(`moves ${W} ${P} out of danger`).test(s)) sq.push(best.from);
    const aims = s.match(new RegExp(`threatens the ${P} on ${Q}(?: and the ${P} on ${Q})?`)), next = !new Chess(m.after).inCheck() && pass(m.after), old = pass(e.fen) && e.fen;
    return first(need(!sq.some(q => safe(mine, q === m.from ? m.to : q)), 'the played move did that too'), aims && next && old && need(![aims[2], aims[4]].filter(Boolean).every(q => see(next, q) >= 1 && see(old, q) < 1 && hits(m.after, q, me).includes(m.to)) || see(m.after, m.to) >= 1, 'the played move threatens that too'));
  };
  for (const s of parts(text)) {
    let x; const re = p => (x = s.match(new RegExp('^' + p + '$')));
    if (re('It is checkmate\\.')) say(s, need(best.san.endsWith('#'), 'not mate'));
    else if (re('It forces checkmate: (.*)\\.')) { const l = played(e.fen, x[1]); say(s, need(l && (l.length < 15 ? l.at(-1).san.endsWith('#') : true), 'line does not end in mate')); }
    else if (re(`${cap(WHO)} wins? ${HAUL}\\.`)) say(s, wins(e.fen, e.pv, col(x[1]), x[2], e.owed));
    else if (re(`After (.*), ${WHO} ha(?:ve|s) won ${HAUL}\\.`)) { const l = played(e.fen, x[1]); say(s, first(need(l && l.every((y, k) => y.from + y.to === e.pv[k].slice(0, 4)), 'line is not the engine line'), wins(e.fen, e.pv, col(x[2]), x[3], e.owed))); }
    else if (re(`A few moves later it wins ${HAUL}\\.`)) say(s, wins(e.fen, e.pv, me, x[1], e.owed));
    else if (re(`Stopping that costs ${WHO} ${HAUL}\\.`)) say(s, wins(e.fen, e.pv, opp(col(x[1])), x[2], e.owed));
    else if (re(`${cap(WHO)} ha(?:ve|s) to answer the check, and then the ${P} falls\\.`)) say(s, need(run(e.fen, e.pv)[2]?.captured === N[x[2]] && new Chess(best.after).inCheck(), 'does not fall'));
    else if (re(`${cap(WHO)} can't save both\\.|${cap(WHO)} can't save it without losing something else\\.`)) say(s, need(run(e.fen, e.pv)[2]?.captured, 'nothing falls'));
    else if (re(`${cap(WHO)} can't save it\\.`)) say(s, need(run(e.fen, e.pv)[2]?.captured, 'nothing falls') || lost(best.after, run(e.fen, e.pv)[2].to));
    else if (/^Now it isn't protected enough\.$/.test(s)) say(s, overrun(run(e.fen, e.pv)));
    else if (/^(Nothing gets lost|It loses nothing)\.$/.test(s)) say(s, need(worst(e.fen, e.pv, me, null) >= 0, 'something is lost in the line'));
    else if (/^It stops the checkmate\.$/.test(s)) say(s, need(e.s.mate == null && !legal(best.after).some(y => y.san.endsWith('#')), 'mate is still there'));
    else if (/^It holds out longer\.$/.test(s)) say(s, need(e.s.mate != null, 'no mate'));
    else if (re(`Like ${S}, it (.*), but (?:the engine likes it better(?: on ${Q})?|without allowing ${S}|it (?:also )?(.*))\\.`)) say(s, first(need(x[1] === m.san, 'not the played move'), facts('It ' + x[2] + '.', c), x[4] ? need(!legal(best.after).some(y => y.san === x[4]), 'still possible') : '', x[5] ? facts('It ' + x[5] + '.', c) || too(x[5]) : ''));
    else if (/^It wins nothing at once, but it is the engine's first choice\.$/.test(s)) ;
    else if (re('Play could go (.*)\\.')) { const l = played(e.fen, x[1]); say(s, need(l && l.every((y, k) => y.from + y.to === e.pv[k].slice(0, 4)), 'line is not the engine line')); }
    else if (/^It /.test(s)) say(s, facts(s, c) || too(s));
    else say(s, 'UNKNOWN SENTENCE');
  }
  return bad;
}
/** "How it started": the claims about earlier moves, tested on the game itself. */
function checkHow(e, text, ctx, moves) {
  const { m, col, me } = ctx, bad = [], say = (s, why) => { if (why) bad.push('"' + s + '" ' + why); };
  const num = i => +moves[i].before.split(' ')[5], find = (no, san) => moves.findIndex((x, i) => num(i) === no && x.san === san);
  let start = -1, spot = null;
  for (const s of parts(text)) {
    let x; const re = p => (x = s.match(new RegExp('^' + p + '$')));
    if (re(cap(W) + ' ' + P + ' on ' + Q + ' was already under attack before this move, and ' + Q + ' is no safer\\.')) { const p = pass(e.fen); say(s, first(is(e.fen, x[3], x[2], me), need(p && see(p, x[3]) >= 1 || p && run(p, e.idle ?? []).some(y => y.captured === N[x[2]]), 'was not attacked'), need(m.from === x[3] && m.to === x[4], 'another move'), need(run(m.after, e.re).some(y => y.captured && y.color !== me && y.captured === N[x[2]]), 'does not fall'))); }
    else if (re('The threat was there before this move: play starting with ' + S + ' would have won ' + W + ' ' + P + ' on ' + Q + '\\.')) { const p = pass(e.fen); say(s, first(is(e.fen, x[4], x[3], me), need(p && mv(p, x[1]), 'not possible'), need(p && (mv(p, x[1]).to === x[4] && see(p, x[4]) >= 1 || (e.idle ?? []).length && mv(p, e.idle[0])?.san === x[1] && run(p, e.idle).some(y => y.captured === N[x[3]] && y.color !== me)), 'wins nothing'))); }
    else if (re(S + " didn't solve that\\.")) say(s, need(x[1] === m.san, 'another move'));
    else if (re(cap(W) + ' ' + P + ' went to ' + Q + ' on move (\\d+), where nothing protected it\\.')) { start = moves.findIndex((y, i) => num(i) === +x[4] && y.color === me); spot = x[3]; const y = moves[start], here = y && (y.to === x[3] || y.flags.includes('k') && x[3] === 'f' + y.to[1] || y.flags.includes('q') && x[3] === 'd' + y.to[1]); say(s, first(need(here, 'did not go there'), is(y.after, x[3], x[2], me), need(!hits(y.after, x[3], me).length, 'was protected'))); }
    else if (re(cap(W) + ' move ' + S + ' \\(move (\\d+)\\) left ' + W + ' ' + P + ' on ' + Q + ' without protection\\.')) { start = find(+x[3], x[2]); spot = x[6]; const y = moves[start]; say(s, first(need(y && (col(x[1]) === y.color), 'no such move'), is(y.after, x[6], x[5], me), need(!hits(y.after, x[6], me).length, 'still protected'), need(hits(y.before, x[6], me).length, 'was not protected before'))); }
    else if (re('It stayed that way for (\\d+) moves, until a tactic could use it\\.')) say(s, first(need(moves.slice(start + 1, e.i + 1).filter(y => y.color === me).length === +x[1], 'wrong number'), need(moves.slice(start, e.i + 1).every(y => at(y.after, spot)?.color === me && !hits(y.after, spot, me).length), 'protected or gone in between')));
    else if (s === 'That made this tactic possible.') ;
    else say(s, 'UNKNOWN SENTENCE');
  }
  return bad;
}
function checkGood(text, r, ctx) {
  const { m, line, col, me, evB, evA, before, after, second } = ctx;
  if (evA.over === me) return text === m.san + ' is checkmate.' && new Chess(m.after).isCheckmate() ? [] : ['"' + text + '" not mate'];
  const bad = [], say = (s, why) => { if (why) bad.push('"' + s + '" ' + why); };
  const all = parts(text), HEAD = { brilliant: 'is brilliant', great: 'is a great move', best: 'is the best move', excellent: 'is excellent', good: 'is good', book: 'is a book move', forced: 'was the only legal move' };
  say(all[0], need(all[0] === m.san + ' ' + HEAD[r.cls] + '.', 'wrong head'));
  if (r.cls === 'forced') return say(all[0], need(legal(m.before).length === 1 && all.length === 1, 'not forced')), bad;
  if (r.cls === 'book') return bad;
  const pseudo = { fen: m.before, pv: line, re: [], owed: ctx.owed, s: {} }, rest = [];
  for (const s of all.slice(1)) {
    let x; const re = p => (x = s.match(new RegExp('^' + p + '$')));
    if (s === 'Every other move is clearly worse.') say(s, need(before - second >= 10, 'second best is close'));
    else if (re('The engine likes ' + S + ' a little more\\.')) say(s, need(mv(m.before, evB.lines[0].pv[0])?.san === x[1] && x[1] !== m.san, 'not the best move'));
    else if (re(S + ' forces checkmate in (\\d+)\\.')) say(s, need(mv(m.before, evB.lines[0].pv[0])?.san === x[1] && Math.abs(evB.lines[0].mate) === +x[2] && before === 100, 'engine disagrees'));
    else if (re('It offers the ' + P + '(?: on ' + Q + ')?(?:, and it works|, and checkmate follows in (\\d+)|, and it wins ' + HAUL + ' in return)\\.')) { const sq = x[2] ?? m.to; say(s, first(is(m.after, sq, x[1], me), need(see(m.after, sq) >= 2, 'cannot be taken for profit'), x[3] ? need(Math.abs(evA.lines[0].mate) === +x[3], 'mate number') : '', x[4] ? wins(m.before, line, me, x[4], ctx.owed) : '')); }
    else rest.push(s);
  }
  return [...bad, ...(rest.length ? checkRight(pseudo, rest.join(' '), { m, best: m, col, me, foe: opp(me), prev: ctx.prev }) : [])];
}

/* ---------- A whole game ---------- */

/**
 * Every text the site has for a game, as each side and as someone watching: {texts, sentences, bad}. `bad` lists the claims that don't hold.
 * `change` may alter a text first, to see whether the check notices.
 */
export function checkGame(moves, evals, book, change = text => text) {
  const review = reviewGame(moves, evals, book), weak = weakMoves({ moves }, review, evals), slips = new Set(weak.map(e => e.i)), bad = [];
  let texts = 0, sentences = 0;
  const note = (i, reader, text, found) => { texts++; sentences += parts(text).length; for (const f of found) bad.push(`${moves[i].before} ${moves[i].san} [${reader ?? '-'}] ${f}`); };
  const colour = reader => word => /^you/i.test(word) ? reader : /^White/.test(word) ? 'w' : 'b';
  moves.forEach((m, i) => {
    if (slips.has(i)) return;
    const win = s => m.color === 'w' ? winChance(s) : 100 - winChance(s), [evB, evA] = [evals[i], evals[i + 1]];
    for (const reader of ['w', 'b', null]) {
      const text = change(review.moves[i].comment(reader));
      note(i, reader, text, checkGood(text, review.moves[i], { m, line: [m.lan, ...(evA.lines?.[0]?.pv ?? [])], col: colour(reader), me: m.color, evB, evA,
        before: win(topScore(evB)), second: evB.lines[1] ? win(evB.lines[1]) : null, prev: moves[i - 1], owed: owedAt(moves, i) }));
    }
  });
  for (const e of weak) for (const reader of ['w', 'b', null]) {
    const m = moves[e.i], t = explain(e, reader), [wrong, right, how] = [t.wrong, t.right, t.how].map(x => x && change(x));
    const ctx = { m, best: mv(e.fen, e.pv[0]), col: colour(reader), me: e.c, foe: opp(e.c), after: topScore(evals[e.i + 1]), prev: moves[e.i - 1], prevCls: review.moves[e.i - 1]?.cls };
    note(e.i, reader, wrong, checkWrong(e, wrong, ctx));
    note(e.i, reader, right, checkRight(e, right, ctx));
    if (how) note(e.i, reader, how, checkHow({ ...e, idle: evals[e.i].idle }, how, ctx, moves));
  }
  return { texts, sentences, bad };
}
