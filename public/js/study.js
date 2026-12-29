// Learning from mistakes: cards that explain them, the opening / middlegame / endgame parts of the report, and the training screen.
import { Chess } from '../vendor/chess.js';
import { Board } from './board.js';
import { count } from './count.js';
import { $, button, el, store } from './dom.js';
import { LiveEngine } from './engine.js';
import { SKILLS, VAGUE, describe, explain, played } from './explain.js';
import { LINES, OPENINGS } from './lines.js';
import { ENDINGS, byEnding, byPhase, bySkill, topOpenings } from './report-core.js';
import { tellSetup } from './setup.js';
import { CLASSES, epd, terminalScore, topScore, toUci, winChance } from './review.js';

export const NAMES = { opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' };
const line = (text, className = '') => el('p', { textContent: text, className });
const row = (...kids) => el('div', { className: 'row' }, ...kids);
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const fixed = x => x == null ? '–' : x.toFixed(1);
const colour = c => c === 'w' ? 'White' : 'Black';
const figure = (label, value) => el('div', {}, el('strong', { textContent: value }), el('small', { textContent: label }));
const badge = cls => { const b = el('span', { className: 'badge', textContent: CLASSES[cls].glyph }); b.dataset.cls = cls; return b; };
export const moveName = e => { const f = e.fen.split(' '); return `${f[5]}${f[1] === 'w' ? '.' : '…'} ${e.san}`; };

/* ---------- One mistake, explained ---------- */

/** A small board: the move played in red, the better one in green. */
function picture(fen, flipped, bad, good) {
  const root = el('div', { className: 'mini', role: 'img', ariaLabel: 'The position before the move' }), b = new Board(root, () => {});
  b.locked = true;
  b.set({ fen, flipped });
  b.setArrow([bad && { uci: bad, kind: 'bad' }, good && { uci: good, kind: 'best' }].filter(Boolean));
  return root;
}

const because = (title, text, kind) => el('div', { className: `because ${kind}` }, el('b', { textContent: title }), el('span', { textContent: text }));
/** Why the move was wrong and why the other one works. */
export const lesson = (e, mine = true) => {
  const { wrong, right } = explain(e, mine);
  return [because(`Why ${e.san} is wrong`, wrong, 'no'), because(`Why ${e.best} is better`, right, 'yes'), e.o ? because('How it started', tellSetup(e.o, e.c, mine), 'how') : ''];
};

/** `mini` adds a board, for places without one. */
export function card(e, { mini = false, mine = true, note = '', actions = [] } = {}) {
  return el('article', { className: mini ? 'lesson with-board' : 'lesson' },
    mini ? picture(e.fen, (e.c === 'b') === mine, e.uci, e.pv[0]) : '',
    el('div', {}, el('h4', {}, badge(e.cls), el('span', { textContent: moveName(e) }), note && el('small', { textContent: note })),
      ...lesson(e, mine), actions.length ? row(...actions) : ''));
}

/* ---------- Parts of the report ---------- */

const isFixed = e => !!store.get('fixed', {})[`${e.game}#${e.i}`];
const left = list => list.filter(e => !isFixed(e)).length;
const SET = 10; // positions in one training
const trainButton = (list, title, s, primary = true) => {
  const n = left(list);
  return button(!n ? 'Train them again' : n > SET ? `Train the ${SET} costliest` : `Train ${n === 1 ? 'this mistake' : `these ${n} mistakes`}`,
    () => startDrill((n ? list.filter(e => !isFixed(e)) : list).slice(0, SET), title, s), primary && n ? 'primary' : '');
};

/** Three doors into the report, with the weakest part marked. */
export function phaseTiles(records, go) {
  const { all, worst } = byPhase(records);
  return el('div', { className: 'phase-tiles' }, ...all.map(p => {
    const b = el('button', { type: 'button', onclick: () => go(p.id === 'opening' ? 'openings' : p.id), className: p.id === worst ? 'weakest' : '' },
      el('b', { textContent: NAMES[p.id] }), p.id === worst && el('em', { textContent: 'Your weakest part' }),
      el('strong', { textContent: fixed(p.me) }), el('small', { textContent: p.games ? `your accuracy, opponents ${fixed(p.them)}` : 'none of these games got there' }),
      el('span', { textContent: p.weak.length ? `${plural(p.weak.length, 'mistake')} to learn from` : 'No mistakes found' }));
    return b;
  }));
}

let chosen = null; // the opening being looked at
export function openingsTab(s) {
  const all = topOpenings(s.records), box = el('div', { className: 'openings-tab' });
  const draw = () => {
    const now = all.find(o => o.id === chosen) ?? all[0];
    box.replaceChildren(
      el('div', { className: 'opening-pick', role: 'group', ariaLabel: 'Your top openings' }, el('h2', { textContent: all.length > 1 ? `Your top ${all.length} openings` : 'Your opening' }), ...all.map(o => {
        const b = el('button', { type: 'button', onclick: () => { chosen = o.id; draw(); } }, el('span', { className: `swatch ${o.side}` }), el('b', { textContent: o.name }),
          el('small', { textContent: `${plural(o.games, 'game')}, ${o.score}% score${o.mistakes.length ? `, ${plural(o.mistakes.length, 'mistake')}` : ''}` }));
        b.setAttribute('aria-pressed', o === now);
        return b;
      })), openingDetail(now, s));
  };
  draw();
  return box;
}

const families = new Map(); // line id -> the name the opening book gives it
function familyOf(l, book) {
  if (!families.has(l.id)) {
    const c = new Chess();
    let name = '';
    for (const san of l.moves.split(' ')) name = book[epd(c.move(san).after)] || name;
    families.set(l.id, name.split(':')[0].replace(/^[A-E]\d\d /, ''));
  }
  return families.get(l.id);
}

/** Wrong moves other players often make, from the checked lines, with the reason written there. */
function knownSlips(lines) {
  const seen = new Set();
  return lines.flatMap(l => Object.entries(l.slips ?? {}).flatMap(([key, wrong]) => {
    const ply = (parseInt(key) - 1) * 2 + (key.endsWith('b') ? 1 : 0), c = new Chess(), sans = l.moves.split(' ');
    sans.slice(0, ply).forEach(m => c.move(m));
    return Object.entries(wrong).flatMap(([san, text]) => {
      const id = `${epd(c.fen())} ${san}`;
      if (seen.has(id)) return [];
      seen.add(id);
      const fen = c.fen(), bad = new Chess(fen).move(san), good = new Chess(fen).move(sans[ply]);
      return [{ fen, bad, good, text, line: l }];
    });
  }));
}

function openingDetail(o, s) {
  const extra = LINES.filter(l => OPENINGS[l.opening].side === o.side && familyOf(l, s.book) === o.name);
  const lines = [...o.lines, ...extra.slice(0, Math.max(0, 5 - o.lines.length))], done = store.get('lines', {});
  const learn = l => s.app.learnLine(l, lines);
  const slips = knownSlips(extra).slice(0, Math.max(0, 5 - o.mistakes.length));
  return el('div', { className: 'opening-detail' },
    el('h2', { textContent: `${o.name}, as ${colour(o.side)}` }),
    el('div', { className: 'figures' }, figure('games', o.games), figure('score', `${o.score}%`), figure('accuracy in the opening', fixed(o.accuracy)),
      o.after == null ? '' : figure('winning chance after move 10', `${Math.round(o.after)}%`)),
    el('section', {}, el('h3', { textContent: 'Lines to know' }), el('ol', { className: 'lines-list' }, ...lines.map(l => el('li', {},
      el('div', {}, el('b', { textContent: l.name }), el('small', { textContent: l.games ? `${plural(l.games, 'game')}, ${l.score}% score` : 'A checked line, not in these games yet' }),
        el('p', { className: 'sans', textContent: written(l.moves) }),
        l.fix && el('p', { className: 'hint', textContent: `You played ${moveName(l.fix)} here. This line shows ${l.fix.best} instead.` })),
      button(done[l.id]?.known ? 'Known ✓' : 'Learn it', () => learn(l), done[l.id]?.known ? '' : 'primary')))),
    line('First you follow the arrows, with the reason for every move. Then you play the line from memory.', 'hint')),
    el('section', {}, el('h3', { textContent: 'Mistakes you make here' }),
      o.mistakes.length ? row(trainButton(o.mistakes, o.name, s)) : line('None in these games. Learn the lines above to keep it that way.', 'hint'),
      ...o.mistakes.map(e => card(e, { mini: true, note: e.times > 1 ? `in ${e.times} games` : '', actions: [button('See the game', () => s.open(e), 'link')] }))),
    slips.length ? el('section', {}, el('h3', { textContent: 'Mistakes many players make here' }), ...slips.map(x => el('article', { className: 'lesson with-board' },
      picture(x.fen, o.side === 'b', toUci(x.bad), toUci(x.good)),
      el('div', {}, el('h4', {}, el('span', { textContent: `${x.bad.san} instead of ${x.good.san}` })), because(`Why ${x.bad.san} is wrong`, x.text, 'no'),
        row(button('Learn the line', () => learn(x.line), 'link')))))) : '',
    o.gifts.length ? el('section', {}, el('h3', { textContent: 'What your opponents get wrong' }), line('Know these, and you can punish them next time.', 'hint'),
      ...o.gifts.map(e => card(e, { mini: true, mine: false, actions: [button('See the game', () => s.open(e), 'link')] }))) : '');
}
function written(moves) {
  return moves.split(' ').map((m, i) => i % 2 ? m : `${i / 2 + 1}.${m}`).join(' ');
}

/** Middlegame or endgame: the habits that cost the most, each explained and ready to train. */
export function phaseTab(id, s) {
  const p = byPhase(s.records).all.find(x => x.id === id), skills = bySkill(p.weak), most = Math.max(1, ...skills.map(k => k.cost));
  const box = el('div', { className: 'phase-tab' });
  if (!p.games) return box.append(line(`None of these games reached ${id === 'endgame' ? 'an endgame' : 'a middlegame'}.`), row(button(`${NAMES[id]} puzzles`, () => s.app.theme(id), 'primary'))), box;
  const top = skills.find(k => !VAGUE.includes(k.id) && k.times > 1) ?? skills[0];
  box.append(el('div', { className: 'figures' }, figure('games that got here', p.games), figure('your accuracy', fixed(p.me)), figure("opponents' accuracy", fixed(p.them)), figure('mistakes per game', (p.weak.length / p.games).toFixed(1))));
  if (top) box.append(el('section', { className: 'leak' }, el('h2', { textContent: `What hurts you most in the ${id}` }), el('p', { className: 'headline', textContent: SKILLS[top.id].label }),
    line(`${plural(top.times, 'time')} in ${plural(p.games, 'game')}. ${SKILLS[top.id].tip}`), row(trainButton(top.list, SKILLS[top.id].label, s), button('Puzzles like this', () => s.app.theme(SKILLS[top.id].theme)))));
  else box.append(line(`No mistakes found in your ${id}s. Well played.`));
  if (id === 'endgame') box.append(endings(s));
  if (skills.length) box.append(el('section', {}, el('h2', { textContent: 'Your weak spots, one by one' }), ...skills.map(k => {
    const d = el('details', { className: 'skill', open: k === top }, el('summary', {}, el('b', { textContent: SKILLS[k.id].label }),
      el('span', { className: 'meter', role: 'img', ariaLabel: `${k.cost} points of winning chance lost` }, el('i', { style: `width:${k.cost / most * 100}%` })), el('small', { textContent: plural(k.times, 'time') })),
      el('p', {}, el('b', { textContent: 'What to do: ' }), SKILLS[k.id].tip),
      row(trainButton(k.list, SKILLS[k.id].label, s, k !== top), button('Puzzles like this', () => s.app.theme(SKILLS[k.id].theme))),
      ...k.list.slice(0, 4).map(e => card(e, { mini: true, note: e.times > 1 ? `in ${e.times} games` : '', actions: [button('See the game', () => s.open(e), 'link')] })));
    d.dataset.id = `${id}-${k.id}`;
    return d;
  }), line('The bars show how much winning chance each habit cost you in total.', 'hint')));
  return box;
}

function endings(s) {
  const kinds = byEnding(s.records);
  return el('section', {}, el('h2', { textContent: 'Which endgames you get' }), el('table', { className: 'facts' },
    el('thead', {}, el('tr', {}, ...['Pieces left', 'Games', 'Chance at the start', 'Score'].map(t => el('th', { scope: 'col', textContent: t })))),
    el('tbody', {}, ...kinds.map(k => el('tr', {}, el('th', { scope: 'row', textContent: ENDINGS[k.type] }), ...[k.games, `${k.start}%`, `${k.score}%`].map(t => el('td', { textContent: t })))))),
  line('If your score is lower than your chance at the start, you lose points in that kind of endgame. Play one again from its first move:', 'hint'),
  el('div', { className: 'row' }, ...kinds.slice(0, 3).map(k => {
    const worst = [...k.list].sort((a, b) => (a.result === 'won') - (b.result === 'won'))[0];
    return button(`${ENDINGS[k.type]} against Stockfish`, () => playFrom(worst.id, worst.end.i, s, `Endgame from your game. ${ENDINGS[k.type]}.`));
  })));
}
function playFrom(id, i, s, title) {
  const game = s.find(id);
  s.app.playOut(game.moves.slice(0, i).map(m => m.san), game.mine, { id: `${id}#${i}`, title });
}

/* ---------- One part of one game, for the review screen ---------- */

export function gamePhase(id, { game, review, weak, plies, show, train, study }) {
  const box = el('div', { className: 'game-phase' }), mine = game.mine, at = plies.map((p, i) => p === id ? i : -1).filter(i => i >= 0);
  if (!at.length) return box.append(line(`This game ended before ${id === 'endgame' ? 'an endgame' : 'the middlegame'}.`)), box;
  const [from, to] = [at[0], at.at(-1)], no = i => +game.moves[i].before.split(' ')[5], side = mine ?? 'w', end = side === 'w' ? review.wins[to + 1] : 100 - review.wins[to + 1];
  const acc = review.phases[id], start = side === 'w' ? review.wins[from] : 100 - review.wins[from], who = c => mine ? c === mine ? 'you' : 'opponent' : colour(c);
  box.append(el('div', { className: 'figures' }, ...[side, side === 'w' ? 'b' : 'w'].map(c => figure(`accuracy, ${who(c)}`, fixed(acc[c]))),
    figure(`${mine ? 'your' : "White's"} winning chance`, `${Math.round(start)} → ${Math.round(end)}%`)),
    line(`Moves ${no(from)} to ${no(to)}.${id === 'opening' && review.opening ? ` ${review.opening.replace(/^[A-E]\d\d /, '')}.` : ''}`, 'hint'));
  if (id === 'opening') {
    const out = review.moves.findIndex(m => m.cls !== 'book');
    if (out > 0) box.append(line(`Both sides followed known opening moves until move ${no(out - 1)}. ${game.moves[out].san} was the first new move, by ${mine ? game.moves[out].color === mine ? 'you' : 'your opponent' : colour(game.moves[out].color)}.`));
  }
  const here = weak.filter(e => e.p === id), own = mine ? here.filter(e => e.c === mine) : here, theirs = mine ? here.filter(e => e.c !== mine) : [];
  const actions = e => [button('Show on the board', () => show(e.i + 1)), button('Try it yourself', () => train([e.i], e.c))];
  box.append(el('h3', { textContent: own.length ? `${plural(own.length, mine ? 'mistake of yours' : 'mistake', mine ? 'mistakes of yours' : 'mistakes')}` : mine ? 'No mistakes by you here' : 'No mistakes here' }));
  if (own.length > 1 && mine) box.append(row(button(`Practise all ${own.length}`, () => train(own.map(e => e.i), mine), 'primary')));
  box.append(...own.map(e => card(e, { mine: mine ? true : false, note: SKILLS[e.k].label, actions: actions(e) })));
  if (theirs.length) box.append(el('details', {}, el('summary', { textContent: `${plural(theirs.length, 'mistake')} by your opponent` }), ...theirs.map(e => card(e, { mine: false, actions: [button('Show on the board', () => show(e.i + 1))] }))));
  if (study && game.id) box.append(row(button(id === 'opening' ? 'Study your openings' : `All your ${id}s`, () => study(id === 'opening' ? 'openings' : id), 'link')));
  return box;
}

/* ---------- Training screen ---------- */

let D = null; // {list, title, k, state, text, tries, s, step}
let board, enter = () => {};
const live = new LiveEngine();

export function startDrill(list, title, s) {
  D = { list, title, s, k: 0, clean: 0 };
  enter();
  pose();
}
export const leaveDrill = () => live.stop();

function pose() {
  Object.assign(D, { state: 'ask', text: '', tries: 0, step: 0, other: null, hint: null });
  drawDrill();
}
const now = () => D.list[D.k];

async function onMove(m) {
  const d = D, k = d.k, e = now(), move = new Chess(e.fen).move(m), uci = toUci(move);
  if (uci === e.pv[0]) return solve(!d.tries);
  d.tries++;
  if (uci === e.uci) { d.text = `That is the move from the game. ${explain(e).wrong}`; return refuse(move); }
  d.state = 'checking';
  d.text = '';
  drawDrill(move);
  let ev = null;
  const over = terminalScore(move.after);
  if (over) ev = { ...over, lines: [] };
  else try { await live.analyze(move.after, r => { ev = r; }, { maxDepth: 14, multipv: 1 }); } catch { /* judged below */ }
  if (D !== d || d.k !== k || d.state !== 'checking') return;
  if (!ev) { d.text = `${move.san} isn't the move we are looking for.`; return refuse(move); }
  const mine = x => e.c === 'w' ? x : 100 - x, win = mine(winChance(topScore(ev))), loss = mine(winChance(e.s.mate != null ? { mate: e.s.mate } : { cp: e.s.cp })) - win;
  if (loss <= 4) { d.other = move.san; return solve(d.tries === 1); }
  const why = explain(describe(move, e.i, e.p, { cls: 'mistake', loss, bestSan: e.best, bestUci: e.pv[0] }, { lines: [{ ...e.s, pv: e.pv }] }, ev, [win + loss, win]));
  d.text = `${move.san} isn't it. ${why.wrong}`;
  refuse(move);
}
function refuse(move) {
  D.state = 'wrong';
  drawDrill(move);
}
function solve(clean) {
  const e = now();
  D.state = 'solved';
  if (clean) {
    count('puzzle');
    D.clean++;
    if (e.game) store.set('fixed', { ...store.get('fixed', {}), [`${e.game}#${e.i}`]: 1 });
  }
  D.step = 1;
  drawDrill();
}

function drawDrill(tried = null) {
  const box = $('study-box');
  box.replaceChildren();
  $('study-title').textContent = D.title;
  if (D.k >= D.list.length) {
    board.locked = true;
    return box.append(el('p', { className: 'to-move' }, el('b', { textContent: `${D.clean} of ${D.list.length} right first time` })),
      line(D.clean === D.list.length ? 'That habit is getting better. Come back in a few days and see whether it stays that way.' : 'Go through them once more. The reasons stick better the second time.'),
      row(button('Go again', () => { D.k = 0; D.clean = 0; pose(); }, D.clean === D.list.length ? '' : 'primary'), button('Done', () => history.back(), D.clean === D.list.length ? 'primary' : '')));
  }
  const e = now(), { state } = D, solved = state === 'solved', flipped = e.c === 'b';
  const path = [];
  for (let fen = e.fen, n = 0; solved && n < D.step; n++) { const m = played(fen, e.pv[n]); if (!m) break; path.push(m); fen = m.after; }
  const shown = solved ? path.at(-1) : tried;
  board.locked = state !== 'ask';
  board.set({ fen: shown?.after ?? e.fen, flipped, last: shown ? [shown.from, shown.to] : null });
  board.setBadge(!shown || state === 'checking' ? null : solved ? path.length === 1 ? { square: shown.to, cls: 'best', glyph: '✓' } : null : { square: shown.to, cls: 'blunder', glyph: '✕' });
  board.setArrow(state === 'ask' && D.hint === D.k ? { uci: e.pv[0], kind: 'next' } : null);

  const swatch = el('span', { className: `swatch ${e.c}` });
  box.append(line(`${D.k + 1} of ${D.list.length}`, 'hint'), el('p', { className: 'to-move', role: 'status' }, swatch, el('b', { textContent: solved ? `${e.best} is the move` : state === 'checking' ? 'Checking your move…' : `Find a better move than ${e.san}` })));
  if (!solved && !D.text) box.append(line(`${NAMES[e.p]}, move ${e.fen.split(' ')[5]}. In your game you played ${e.san}. ${SKILLS[e.k].tip}`));
  if (D.text && !solved) box.append(because('Not this one', D.text, 'no'));
  if (state === 'wrong') box.append(row(button('Try again', () => { D.state = 'ask'; drawDrill(); }, 'primary'), button('Show the answer', () => solve(false))));
  if (state === 'ask') box.append(row(button('Hint', () => { D.tries++; D.hint = D.k; drawDrill(); }), button('Show the answer', () => solve(false))));
  if (!solved) return;
  if (D.other) box.append(line(`${D.other} works too. This is the engine's first choice:`));
  const reply = e.pv.length > 1 && button(D.step < e.pv.length ? 'Next move of the line' : 'Back to the move', () => { D.step = D.step < e.pv.length ? D.step + 1 : 1; drawDrill(); });
  const [no, yes] = lesson(e);
  box.append(yes, no, 
    row(button(D.k + 1 < D.list.length ? 'Next' : 'Finish', () => { D.k++; D.k < D.list.length ? pose() : drawDrill(); }, 'primary'), reply,
      D.s && e.game ? button('Play it out against Stockfish', () => playFrom(e.game, e.i, D.s, `From your game, before ${moveName(e)}.`)) : ''));
}

export function initStudy(onEnter) {
  enter = onEnter;
  board = new Board($('study-board'), onMove);
}
