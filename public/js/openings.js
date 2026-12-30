// Openings screen: learn a line, play it from memory, then carry on against Stockfish.
import { Chess } from '../vendor/chess.js';
import { Board } from './board.js';
import { count } from './count.js';
import { $, button, el, store } from './dom.js';
import { Engine } from './engine.js';
import { LINES, OPENINGS } from './lines.js';
import { owedAt } from './material.js';
import { bump } from './plan.js';
import { CLASSES, formatScore, terminalScore, topScore, toUci, winChance } from './review.js';
import { reasons, withReasons } from './explain.js';
import { LEVELS, LineRun, ending, labelMove, nextLine, pickReply } from './trainer-core.js';

let mode = 'list';   // 'list' | 'line' | 'play'
let R = null;        // line on the board: {run, learn, text, bad, busy, shown}
let G = null;        // game against Stockfish: {chess, side, before, verdict, thinking, hint, over, problem, from}
let view = null;     // ply being looked at, or null for the latest
let flipped = false;
let token = 0;       // changes whenever pending replies should be dropped
let review = () => {}, book = () => ({});
let board;

const wait = ms => new Promise(r => setTimeout(r, ms));
const settings = () => ({ level: 'easy', coach: true, side: 'w', ...store.get('trainer', {}) });
const save = change => store.set('trainer', { ...settings(), ...change });
const progress = () => store.get('lines', {});
const sideOf = line => line.side ?? OPENINGS[line.opening].side;
const titleOf = line => line.family ?? OPENINGS[line.opening].name;
let set = LINES;     // the lines being practised: all of them, or those of one opening
const chess = () => mode === 'line' ? R.run.chess : mode === 'play' ? G.chess : null;

/* ---------- Stockfish ---------- */

let engine = null, queue = Promise.resolve();
/** One search at a time. `current()` says whether the answer is still wanted when its turn comes. */
function ask(fen, options, current) {
  const job = queue.then(async () => {
    if (!current()) return null;
    try { return await (engine ??= new Engine()).search(fen, options); }
    catch (e) { engine?.quit(); engine = null; throw e; }
  });
  queue = job.catch(() => {});
  return job;
}
function drop() {
  token++;
  engine?.send('stop');
}
const playFrom = side => { save({ side }); startGame([], side); };

/* ---------- Learning a line ---------- */

function startLine(line, learn = !progress()[line.id]) {
  drop();
  mode = 'line';
  view = null;
  G = null;
  R = { run: new LineRun(withReasons(line, sideOf(line)), sideOf(line)), learn, text: '', bad: false, busy: false, shown: learn };
  flipped = R.run.side === 'b';
  render();
  opponent();
}

/** Plays the other side's moves until it is the player's turn. */
async function opponent() {
  const r = R, id = token;
  r.busy = true;
  while (!r.run.done && !r.run.mine) {
    await wait(r.run.at ? 650 : 400);
    if (id !== token) return;
    r.run.advance();
    render();
  }
  r.busy = false;
  if (r.run.done) finishLine();
  render();
}

function finishLine() {
  const { line, mistakes } = R.run, all = progress(), old = all[line.id];
  const known = R.learn ? old?.known ?? false : !mistakes;
  store.set('lines', { ...all, [line.id]: { known, t: Date.now() } });
  bump('line');
  count('line');
}

async function lineMove(move) {
  const r = R, id = token, result = r.run.play(move);
  if (result.ok) {
    r.text = r.run.note;
    r.bad = false;
    r.shown = r.learn;
    render();
    return opponent();
  }
  r.text = result.text;
  r.bad = true;
  if (r.run.tries >= 2) r.shown = true;
  r.busy = true;
  const { from, to, after } = result.move;
  board.locked = true;
  board.set({ fen: after, flipped, last: [from, to] });
  board.setBadge({ square: to, cls: 'blunder', glyph: '✕' });
  board.setArrow(null);
  draw();
  await wait(900);
  if (id !== token) return;
  r.busy = false;
  render();
}

/* ---------- Playing Stockfish ---------- */

/** Starts a game after `moves` (SAN). `from` is the line they come from, or {title, id} for a position from the player's own game. */
function startGame(moves, side, from = null) {
  drop();
  mode = 'play';
  view = null;
  R = null;
  const c = new Chess();
  moves.forEach(m => c.move(m));
  G = { chess: c, side, from, start: moves, before: null, verdict: null, thinking: false, hint: false, over: null, problem: '' };
  flipped = side === 'b';
  turn();
}

const score = fen => { const t = terminalScore(fen); return t && { ...t, lines: [] }; };

/** Moves the game on: Stockfish replies, or the position is studied while the player thinks. */
async function turn() {
  const g = G, id = token, current = () => id === token, fen = g.chess.fen();
  g.problem = '';
  g.hint = false;
  if (g.chess.isGameOver()) {
    g.over = ending(g.chess, g.side);
    g.now = score(fen) ?? { over: 'd', lines: [] };
    if (g.from?.title && g.over.result === (g.side === 'w' ? '1-0' : '0-1')) {
      bump('finish');
      store.set('finished', [...new Set([...store.get('finished', []), g.from.id])].slice(-300));
    }
    return render();
  }
  g.thinking = g.chess.turn() !== g.side;
  render();
  try {
    if (!g.thinking) {
      g.before = null;
      const ev = await (g.study = ask(fen, { go: 'depth 13 movetime 2500', multipv: 3 }, current));
      if (!current() || g.chess.fen() !== fen) return; // already moved on
      g.before = g.now = ev;
      return render();
    }
    const level = LEVELS[settings().level], started = Date.now();
    const ev = await ask(fen, { go: level.go, multipv: level.lines }, current);
    if (!current()) return;
    g.now = ev;
    judge(ev);
    const uci = pickReply(ev.lines, g.chess.turn(), level.slack);
    render();
    await wait(Math.max(300, 700 - (Date.now() - started)));
    if (!current()) return;
    g.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    turn();
  } catch (e) {
    if (!current()) return;
    g.problem = e.message;
    render();
  }
}

/** Labels the player's last move, once Stockfish has seen the position before and after it. */
function judge(after) {
  const g = G, moves = g.chess.history({ verbose: true }), move = moves.at(-1);
  g.verdict = g.last && move?.color === g.side && g.last.fen === move.before
    ? labelMove(move, g.last.ev, after, book(), owedAt(moves, moves.length - 1)) : null;
}

async function gameMove(move) {
  const g = G, id = token;
  const fen = g.chess.fen();
  g.chess.move(move);
  g.verdict = null;
  g.thinking = true;
  render();
  // The move can only be judged against a finished look at the position it was played from.
  const ev = g.before ?? await g.study?.catch(() => null);
  if (id !== token) return;
  g.last = ev ? { fen, ev } : null;
  if (g.chess.isGameOver()) judge(score(g.chess.fen()) ?? { over: 'd', lines: [] });
  turn();
}

function takeBack() {
  const g = G;
  drop();
  g.over = null;
  g.verdict = null;
  g.last = null;
  view = null;
  do g.chess.undo(); while (g.chess.turn() !== g.side);
  turn();
}
/** The player needs a move of their own to take back, made after the starting position. */
const canTakeBack = () => G.chess.history().length - G.start.length >= (G.chess.turn() === G.side ? 2 : 1);

function reviewIt() {
  const g = G, name = `Stockfish (${LEVELS[settings().level].label.toLowerCase()})`;
  const moves = g.chess.history({ verbose: true });
  const you = { name: 'You', rating: null }, it = { name, rating: null };
  review({ white: g.side === 'w' ? you : it, black: g.side === 'w' ? it : you, result: g.over?.result ?? '*',
    startFen: moves[0].before, moves, clocks: [], pgn: '' }, g.side === 'b');
}

/* ---------- Drawing ---------- */

const line = (text, className = '') => el('p', { textContent: text, className });
const row = (...kids) => el('div', { className: 'row' }, ...kids);
const disable = (b, off) => { b.disabled = off; return b; };
const colour = c => c === 'w' ? 'White' : 'Black';

function render() {
  const c = chess(), moves = c?.history({ verbose: true }) ?? [], at = view ?? moves.length;
  const move = moves[at - 1], fen = move?.after ?? new Chess().fen(), live = view == null;
  board.locked = !live || (mode === 'line' ? R.busy || !R.run.mine : mode === 'play' ? !!G.over || G.chess.turn() !== G.side : true);
  board.set({ fen, flipped, last: move ? [move.from, move.to] : null });

  const verdict = mode === 'play' && settings().coach && live ? G.verdict : null;
  const judged = verdict && moves.findLast(m => m.color === G.side);
  // The label sits on the player's move, unless Stockfish has just captured there.
  board.setBadge(judged && !(move !== judged && move.to === judged.to) ? { square: judged.to, cls: verdict.cls, glyph: CLASSES[verdict.cls].glyph } : null);

  let arrow = null;
  if (live && mode === 'line' && R.shown && !R.busy && R.run.mine) arrow = toUci(R.run.expected);
  if (live && mode === 'play' && G.hint && G.before) arrow = G.before.lines[0].pv[0];
  board.setArrow(arrow && { uci: arrow, kind: 'next' });
  drawBar(live);
  drawMoves(moves, at);
  draw();
}

function drawBar(live) {
  const bar = $('op-eval'), on = mode === 'play' && settings().coach;
  bar.classList.toggle('off', !on);
  if (!on) return;
  const s = live && G.now ? topScore(G.now) : null, win = s && winChance(s), text = bar.querySelector('.eval-text');
  bar.classList.toggle('flipped', flipped);
  bar.classList.toggle('unknown', !s);
  if (s) bar.querySelector('.eval-fill').style.setProperty('--win', win / 100);
  text.textContent = !s ? '' : s.cp != null ? Math.abs(s.cp / 100).toFixed(1) : formatScore(s).replace('-M', 'M');
  text.className = `eval-text ${s && win < 50 ? 'black' : 'white'}`;
}

function drawMoves(moves, at) {
  const box = $('op-moves');
  box.hidden = !moves.length;
  box.replaceChildren(...moves.flatMap((m, i) => {
    const b = button(m.san, () => look(i + 1));
    if (i === at - 1) b.setAttribute('aria-current', 'true');
    return m.color === 'w' ? [el('span', { className: 'num', textContent: `${(i >> 1) + 1}.` }), b] : [b];
  }));
}

function look(ply) {
  const n = chess()?.history().length ?? 0;
  view = ply >= n ? null : Math.max(0, ply);
  render();
}
const actions = {
  start: () => look(0),
  prev: () => look((view ?? chess()?.history().length ?? 0) - 1),
  next: () => look((view ?? Infinity) + 1),
  end: () => look(Infinity),
  flip: () => { flipped = !flipped; render(); },
};

function draw() {
  const box = $('op-box');
  box.replaceChildren();
  if (mode === 'list') return drawList(box);
  if (view != null) box.append(row(line('Looking at an earlier position.', 'hint'), button('Back to the latest move', () => look(Infinity), 'primary')));
  mode === 'line' ? drawLine(box) : drawGame(box);
}

function levelPicker() {
  const pick = el('select', { onchange: e => save({ level: e.target.value }) },
    ...Object.entries(LEVELS).map(([value, l]) => el('option', { value, textContent: l.label })));
  pick.value = settings().level;
  return el('label', { className: 'switch' }, 'Stockfish level ', pick);
}

function drawList(box) {
  const done = progress(), known = LINES.filter(l => done[l.id]?.known).length;
  box.append(line(known ? `You know ${known} of ${LINES.length} lines.` : `${LINES.length} lines to learn. The first time through, arrows show you the moves. Then play them from memory.`),
    row(button('Practise next line', () => startLine(nextLine(LINES, done)), 'primary')),
    el('div', { className: 'opening-group' }, el('h3', { textContent: 'Play Stockfish from the first move' }),
      row(button('Play White', () => playFrom('w')), button('Play Black', () => playFrom('b')), levelPicker())));
  for (const [id, o] of Object.entries(OPENINGS)) {
    box.append(el('section', { className: 'opening-group' }, el('h3', { textContent: `${o.name} (you play ${colour(o.side)})` }), line(o.idea, 'hint'),
      el('div', { className: 'line-list' }, ...LINES.filter(l => l.opening === id).map(l => {
        const b = button(l.name, () => startLine(l), done[l.id]?.known ? 'known' : '');
        if (done[l.id]?.known) b.setAttribute('aria-label', `${l.name}, known`);
        return b;
      }))));
  }
}

function drawLine(box) {
  const { run, learn } = R;
  const sans = run.chess.history();
  box.append(el('h3', { textContent: `${titleOf(run.line)}: ${run.line.name}` }),
    line(learn ? 'Learning: follow the arrows.' : 'From memory.', 'hint'));
  const said = el('p', { className: R.bad ? 'say bad' : 'say', role: 'status', textContent: R.text });
  if (run.done) {
    const clean = !run.mistakes;
    box.append(el('p', { className: 'to-move' }, el('b', { textContent: learn ? 'Line learned' : clean ? 'Perfect, no mistakes' : `Finished, with help on ${run.mistakes} ${run.mistakes === 1 ? 'move' : 'moves'}` })), said);
    const again = button(learn ? 'Now from memory' : 'Again from memory', () => startLine(run.line, false), learn || !clean ? 'primary' : '');
    const on = button('Play on against Stockfish', () => startGame(sans, run.side, run.line), !learn && clean ? 'primary' : '');
    box.append(row(...(learn || !clean ? [again, on] : [on, again])),
      row(button('Next line', () => startLine(nextLine(set, progress(), run.line.id))), button('All lines', openList), levelPicker()));
    return;
  }
  const mine = run.mine && !R.busy, expected = run.expected;
  box.append(said, el('p', { className: 'to-move' }, el('span', { className: 'swatch ' + run.side }),
    el('b', { textContent: !mine ? '…' : R.shown ? `Play ${expected.san}` : `Your move, ${colour(run.side)}` })));
  if (mine && R.shown) {
    const why = run.line.notes[run.key] || reasons(run.chess.fen(), toUci(expected)).slice(0, 2).join(' ');
    if (why) box.append(el('p', { className: 'why' }, el('b', { textContent: 'Why: ' }), why));
  }
  const show = disable(button('Show the move', () => { run.miss(); R.shown = true; R.bad = false; R.text = ''; render(); }), !mine || R.shown);
  box.append(row(learn ? '' : show, button('Start again', () => startLine(run.line, learn)), button('All lines', openList)),
    row(disable(button('Play Stockfish from here', () => startGame(sans, run.side, run.line), 'link'), !sans.length)));
}

function drawGame(box) {
  const g = G, { coach } = settings();
  const title = g.over ? g.over.title : g.thinking ? 'Stockfish is thinking…' : `Your move, ${colour(g.side)}`;
  if (g.from) box.append(line(g.from.title ?? `${titleOf(g.from)}: ${g.from.name}`, 'hint'));
  box.append(el('p', { className: 'to-move', role: 'status' }, el('span', { className: 'swatch ' + g.side }), el('b', { textContent: title })));
  if (g.problem) box.append(line(g.problem, 'bad'), row(button('Try again', turn, 'primary')));
  if (coach) {
    const v = g.verdict, say = el('p', { className: 'say' });
    if (v) {
      const badge = el('span', { className: 'badge', textContent: CLASSES[v.cls].glyph });
      badge.dataset.cls = v.cls;
      say.append(badge, el('span', { textContent: v.comment() }));
    }
    box.append(say);
  }
  const started = g.chess.history().length > 0;
  if (g.over) box.append(row(button('Analyse this game', reviewIt, 'primary'), button('Play again', () => startGame(g.start, g.side, g.from))));
  box.append(row(
    g.over ? '' : disable(button('Hint', () => { g.hint = true; render(); }), g.thinking || !g.before || g.hint),
    disable(button('Take back', takeBack), !canTakeBack()),
    g.over ? '' : disable(button('Analyse so far', reviewIt), g.thinking || !started),
    g.over ? '' : button('Restart', () => startGame(g.start, g.side, g.from)),
    g.start.length ? '' : button(`Play ${colour(g.side === 'w' ? 'b' : 'w')}`, () => playFrom(g.side === 'w' ? 'b' : 'w')),
    button('All lines', openList)));
  const check = el('input', { type: 'checkbox', checked: coach, onchange: e => { save({ coach: e.target.checked }); render(); } });
  box.append(row(levelPicker(), el('label', { className: 'switch' }, check, ' Score and move comments')));
}

/* ---------- Entry points ---------- */

function openList() {
  drop();
  mode = 'list';
  set = LINES;
  R = G = view = null;
  flipped = false;
  render();
}
export function openOpenings(play) {
  play ? startGame([], settings().side) : openList();
}
/** Learns `line` among the `lines` of one opening. */
export function learnLine(line, lines = LINES) { set = lines; startLine(line); }
export const playOut = (moves, side, from) => startGame(moves, side, from);
export function leaveOpenings() { if (mode !== 'list') openList(); }

export function initOpenings(onReview, getBook) {
  review = onReview;
  book = getBook;
  board = new Board($('op-board'), m => mode === 'line' ? lineMove(m) : gameMove(m));
  document.querySelectorAll('[data-op]').forEach(b => { b.onclick = () => actions[b.dataset.op](); });
  document.addEventListener('keydown', e => {
    if ($('openings').hidden || mode === 'list' || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('select, input')) return;
    const act = { ArrowLeft: 'prev', ArrowRight: 'next', Home: 'start', End: 'end', f: 'flip' }[e.key];
    if (act) { e.preventDefault(); actions[act](); }
  });
}
