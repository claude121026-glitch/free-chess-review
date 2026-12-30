// Puzzle screen: rated puzzles, themes, Puzzle Sprint, the daily puzzle and the player's own mistakes.
import { Chess } from '../vendor/chess.js';
import { Board } from './board.js';
import { count } from './count.js';
import { $, button, el, store } from './dom.js';
import { bump, doneToday, limits, upsell } from './plan.js';
import { Attempt, BANDS, THEMES, bandOf, choose, dayNumber, dayStreak, fromRow, newRating, rushRating } from './puzzle-core.js';
import { CLASSES, ERRORS, toUci, winChance } from './review.js';

const MODES = { rated: 'Rated', rush: 'Sprint', daily: 'Daily', themes: 'Themes', mine: 'My mistakes', choice: 'Which move?' };
const RUSH = { 3: '3 minutes', 5: '5 minutes', 0: 'Survival' };

let P = null;       // the puzzle on the board: {puzzle, attempt, state, clean, hinted, text, change}
let mode = 'rated';
let rush = null;    // {type, solved, strikes, log, ends, timer, over}
let queue = null;   // puzzles missed in a rush, being replayed
let analyse = () => {};
let board;

/* ---------- Saved progress ---------- */

const stats = () => store.get('puzzles', null) ?? { rating: startRating(), played: 0, solved: 0, streak: 0, best: 0 };

/** New players start near their connected chess rating, or at 1000. */
function startRating() {
  const ratings = store.get('accounts', []).flatMap(a => Object.values(a.ratings ?? {}));
  if (!ratings.length) return 1000;
  return Math.min(2200, Math.max(500, Math.round(ratings.reduce((a, b) => a + b, 0) / ratings.length)));
}
const seen = () => new Set(store.get('puzzles-seen', []));
function markSeen(id) {
  store.set('puzzles-seen', [...store.get('puzzles-seen', []).filter(x => x !== id), id].slice(-4000));
}

/* ---------- Mistakes from reviewed games ---------- */

const mistakes = () => store.get('mistakes', []);
export const savedMistakes = mistakes;
const unsolved = () => mistakes().filter(m => !m.solved);
/** What went wrong in the player's own game. Mistakes saved by older versions have no explanation. */
const inGame = q => `In your game: ${q.told ?? `${q.played} ${CLASSES[q.cls].text}.`}`;

/** Saves the player's own errors that had one clearly better move, so each has a fair answer. `older`: a game from before the ones already saved. */
export function collectMistakes(game, review, evals, older = false) {
  if (!game.mine || !game.id) return;
  const fair = i => {
    const [best, second] = evals[i].lines, mine = s => game.mine === 'w' ? winChance(s) : 100 - winChance(s);
    return best && second && mine(best) - mine(second) >= 10;
  };
  const found = game.moves.flatMap((m, i) => m.color === game.mine && ERRORS.includes(review.moves[i].cls) && i > 0 && fair(i) ? [{
    id: `${game.id}#${i}`, fen: game.moves[i - 1].before, moves: [toUci(game.moves[i - 1]), review.moves[i].bestUci],
    played: m.san, best: review.moves[i].bestSan, cls: review.moves[i].cls, told: review.moves[i].comment().replace(/ The best move was \S+$/, ''), against: (game.mine === 'w' ? game.black : game.white).name,
  }] : []);
  const old = new Map(mistakes().map(m => [m.id, m]));
  const fresh = found.map(m => ({ ...m, solved: old.get(m.id)?.solved ?? false }));
  for (const m of older ? [] : fresh) old.set(m.id, m);
  // The first ones go when there are too many, so those of older games are put in front.
  store.set('mistakes', [...older ? fresh.filter(m => !old.has(m.id)) : [], ...old.values()].slice(-300));
}

/* ---------- Loading ---------- */

const files = new Map();
function loadBand(band) {
  if (!files.has(band)) {
    files.set(band, fetch(new URL(`../puzzles/${band}.json`, import.meta.url)).then(r => {
      if (!r.ok) throw new Error();
      return r.json();
    }).then(rows => rows.map(fromRow)).catch(() => {
      files.delete(band);
      throw new Error("Couldn't load puzzles. Check your connection and try again.");
    }));
  }
  return files.get(band);
}
/** Puzzles in the bands up to `spread` steps either side of a rating. */
async function around(rating, spread) {
  const at = BANDS.indexOf(bandOf(rating));
  return (await Promise.all(BANDS.slice(Math.max(0, at - spread), at + spread + 1).map(loadBand))).flat();
}

async function pick() {
  if (queue) return queue.shift() ?? null;
  if (mode === 'choice') {
    if ((doneToday().choice ?? 0) >= limits().choices) return null;
    const recent = new Set(store.get('choices-seen', [])), all = mistakes(), fresh = all.filter(m => !recent.has(m.id)), from = fresh.length ? fresh : all;
    const m = from[Math.floor(Math.random() * from.length)];
    return m ? { ...m, themes: [], mine: true } : null;
  }
  if (mode === 'mine') {
    const todo = unsolved(), m = todo.find(x => x.id !== P?.puzzle.id) ?? todo[0];
    return m ? { ...m, themes: [], mine: true } : null;
  }
  if (mode === 'daily') {
    const list = await loadBand(1500), day = dayNumber();
    return list[(day * 367) % list.length];
  }
  if (rush) return choose(await around(rushRating(rush.solved), 0), rushRating(rush.solved), new Set([...seen(), ...rush.log.map(l => l.puzzle.id)]));
  const { rating } = stats();
  if (mode === 'rated') return choose(await around(rating, 1), rating, seen());
  const theme = $('puzzle-theme').value, used = seen();
  for (const spread of [1, 3, 6, BANDS.length]) {
    const list = (await around(rating, spread)).filter(p => p.themes.includes(theme));
    if (list.filter(p => !used.has(p.id)).length >= 10 || spread === BANDS.length) return choose(list, rating, used);
  }
}

/* ---------- Playing ---------- */

const wait = ms => new Promise(r => setTimeout(r, ms));
let request = 0;

async function next() {
  const id = ++request;
  let puzzle;
  try { puzzle = await pick(); } catch (e) {
    if (id === request) { P = null; board.locked = true; draw(e.message); }
    return;
  }
  if (id !== request) return;
  if (!puzzle) {
    P = null;
    queue = null;
    board.locked = true;
    return draw();
  }
  const p = P = { puzzle, attempt: new Attempt(puzzle), state: 'setup', clean: true, hinted: false, text: '', change: 0 };
  p.done = mode === 'daily' && !queue && store.get('daily', []).includes(dayNumber());
  show();
  await wait(rush ? 250 : 600);
  if (P !== p) return;
  p.attempt.advance();
  if (mode === 'choice') {
    const bad = new Chess(p.attempt.fen).move(puzzle.played);
    p.options = [{ uci: toUci(bad), san: puzzle.played }, { uci: puzzle.moves[1], san: puzzle.best, good: true }].sort(() => Math.random() - .5);
  }
  p.state = 'ask';
  show();
}

function show(badge = null) {
  const { attempt, state } = P;
  board.locked = state !== 'ask' || !!P.options;
  board.set({ fen: attempt.fen, flipped: attempt.color === 'b', last: attempt.last && [attempt.last.from, attempt.last.to] });
  board.setBadge(badge);
  board.setArrow(P.options && state === 'ask' ? P.options.map(o => ({ uci: o.uci, kind: 'next' })) : null);
  draw();
}

/** Which move?: one of the two was played in the game and went wrong. */
function decide(option) {
  const p = P, { puzzle } = p;
  bump('choice');
  store.set('choices-seen', [...store.get('choices-seen', []).filter(id => id !== puzzle.id), puzzle.id].slice(-200));
  p.attempt.advance();
  p.state = option.good ? 'solved' : 'shown';
  if (option.good) count('puzzle');
  p.text = `${option.good ? 'Yes' : 'No'}, ${puzzle.best} is right. ${inGame(puzzle)}`;
  show(mark(p.attempt.last.to, 'best'));
  $('puzzle-next')?.focus({ preventScroll: true });
}
const mark = (square, cls) => ({ square, cls, glyph: cls === 'best' ? '✓' : '✕' });

async function onMove(move) {
  const p = P, result = p.attempt.play(move);
  if (result === 'wrong') {
    const { to, from, after } = p.attempt.wrong;
    p.state = 'wrong';
    if (rush) return rushResult(false);
    fail(p);
    p.text = `${p.attempt.wrong.san} isn't it. Try again.`;
    board.locked = true;
    board.set({ fen: after, flipped: p.attempt.color === 'b', last: [from, to] });
    board.setBadge(mark(to, 'blunder'));
    draw();
    await wait(800);
    if (P !== p) return;
    p.state = 'ask';
    return show();
  }
  const good = mark(p.attempt.last.to, 'best');
  if (result === 'solved') {
    p.state = 'solved';
    count('puzzle');
    if (rush) return rushResult(true);
    finish(p);
    show(good);
    $('puzzle-next')?.focus({ preventScroll: true });
    return;
  }
  p.state = 'reply';
  p.text = 'Right. Keep going.';
  show(good);
  await wait(rush ? 200 : 450);
  if (P !== p) return;
  p.attempt.advance();
  p.state = 'ask';
  show();
}

/** Rating and streaks only come from rated mode. */
function record(p, won) {
  if (mode !== 'rated') return;
  const s = stats(), rating = newRating(s.rating, p.puzzle.rating, won, s.played);
  p.change = rating - s.rating;
  s.rating = rating;
  s.played++;
  if (won) s.solved++;
  s.streak = won ? s.streak + 1 : 0;
  s.best = Math.max(s.best, s.streak);
  store.set('puzzles', s);
}
/** First wrong move or a revealed answer. Later tries on the same puzzle cost nothing more. */
function fail(p) {
  if (p.clean && !p.hinted) { record(p, false); if (!p.puzzle.mine) markSeen(p.puzzle.id); }
  p.clean = false;
}
function finish(p) {
  if (p.clean && !p.hinted) record(p, true);
  if (p.puzzle.mine) bump('mine');
  else if (mode === 'themes') bump('theme');
  if (p.puzzle.mine) store.set('mistakes', mistakes().map(m => m.id === p.puzzle.id ? { ...m, solved: true } : m));
  else markSeen(p.puzzle.id);
  if (mode === 'daily' && !queue) store.set('daily', [...new Set([...store.get('daily', []), dayNumber()])].slice(-400));
  p.text = p.puzzle.mine ? `Yes, ${p.puzzle.best} is right. ${inGame(p.puzzle)}` : !p.clean ? 'You got there after a wrong try.' : p.hinted ? mode === 'rated' ? 'Solved with a hint, so your rating stays the same.' : 'Solved with a hint.' : 'Right first time.';
}

function hint() {
  if (P.clean) P.hinted = true;
  P.text = 'Move the highlighted piece.';
  board.select(P.attempt.expected.slice(0, 2), false);
  draw();
}

async function solution() {
  const p = P;
  fail(p);
  p.state = 'showing';
  p.text = '';
  show();
  while (!p.attempt.solved) {
    await wait(700);
    if (P !== p) return;
    p.attempt.advance();
    show();
  }
  p.state = 'shown';
  if (p.puzzle.mine) p.text = `The best move is ${p.puzzle.best}. ${inGame(p.puzzle)}`;
  show();
}

/* ---------- Puzzle Sprint ---------- */

function startRush(type) {
  stopRush();
  queue = null;
  rush = { type, solved: 0, strikes: 0, log: [], ends: +type ? Date.now() + type * 60e3 : null, over: false };
  if (rush.ends) rush.timer = setInterval(tick, 200);
  next();
}
function stopRush() {
  clearInterval(rush?.timer);
  rush = null;
}
const timeLeft = () => Math.max(0, Math.ceil((rush.ends - Date.now()) / 1000));
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function tick() {
  if (!timeLeft()) return endRush();
  const t = $('rush-time');
  if (t) t.textContent = clock(timeLeft());
}
function rushResult(won) {
  rush.log.push({ puzzle: P.puzzle, won });
  markSeen(P.puzzle.id);
  won ? rush.solved++ : rush.strikes++;
  if (rush.strikes >= 3) return endRush();
  next();
}
function endRush() {
  clearInterval(rush.timer);
  request++; // drop a puzzle that is still loading
  rush.over = true;
  const best = store.get('rush', {});
  rush.record = rush.solved > (best[rush.type] ?? 0);
  if (rush.record) store.set('rush', { ...best, [rush.type]: rush.solved });
  board.locked = true;
  board.select(null);
  if (P) P.state = 'over';
  draw();
}

/* ---------- Drawing ---------- */

const line = (text, className = '') => el('p', { textContent: text, className });
const row = (...kids) => el('div', { className: 'row' }, ...kids);
const figure = (label, value) => el('div', {}, el('strong', { textContent: value }), el('small', { textContent: label }));

function draw(problem = '') {
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  $('theme-row').hidden = mode !== 'themes' || !!queue;
  const box = $('puzzle-box');
  box.replaceChildren();
  drawFigures();
  if (problem) return box.append(line(problem, 'bad'), row(button('Try again', next, 'primary')));
  if (mode === 'rush' && !queue && (!rush || rush.over)) return drawRushMenu(box);
  if (!P) return drawEmpty(box);

  const { puzzle, attempt, state } = P, side = attempt.color === 'w' ? 'White' : 'Black';
  box.append(el('p', { className: 'to-move' }, el('span', { className: 'swatch ' + attempt.color }),
    el('b', { textContent: { setup: 'Watch the move', solved: 'Solved', showing: 'Solution', shown: 'Solution' }[state] ?? (P.options ? `Which move is better for ${side}?` : `Find the best move for ${side}`) })));
  if (puzzle.mine) box.append(line(`From your game against ${puzzle.against}.`, 'hint'));
  if (P.done && state === 'ask' && P.clean) box.append(line("You've already solved today's puzzle. You can play it again.", 'hint'));
  const text = el('p', { role: 'status', textContent: P.text });
  if (P.change) text.append(' ', el('b', { className: P.change > 0 ? 'won' : 'lost', textContent: `${P.change > 0 ? '+' : '−'}${Math.abs(P.change)}` }));
  box.append(text);
  if (rush && !rush.over) return;

  if (state === 'solved' || state === 'shown') {
    if (puzzle.rating) box.append(line([`Puzzle rating ${puzzle.rating}`, ...puzzle.themes.map(t => THEMES[t])].join(', '), 'hint'));
    const more = mode !== 'daily' || queue;
    const go = more && button(queue && !queue.length ? 'Finish' : 'Next puzzle', next, 'primary');
    if (go) go.id = 'puzzle-next';
    box.append(row(go, button('Analyse', () => analyse(attempt.fen, attempt.color === 'b'))));
    if (mode === 'daily' && !queue) box.append(line('A new puzzle arrives tomorrow.', 'hint'));
    return;
  }
  if (mode === 'choice') return box.append(row(...(P.options ?? []).map(o => button(o.san, () => decide(o), 'primary'))));
  const busy = state !== 'ask';
  const help = [button('Hint', hint), button('Show solution', solution)];
  help.forEach(b => { b.disabled = busy; });
  box.append(row(...help));
}

function drawFigures() {
  const s = stats(), box = $('puzzle-figures');
  if (rush && !rush.over) {
    const time = figure('time left', rush.ends ? clock(timeLeft()) : '∞');
    if (rush.ends) time.firstChild.id = 'rush-time';
    return box.replaceChildren(figure('solved', rush.solved), time, figure('strikes', `${rush.strikes} / 3`));
  }
  if (mode === 'rush') {
    const best = store.get('rush', {});
    return box.replaceChildren(...['3', '5', '0'].map(t => figure(`best, ${RUSH[t].toLowerCase()}`, best[t] ?? '–')));
  }
  if (mode === 'daily') {
    const days = store.get('daily', []);
    return box.replaceChildren(figure('day streak', dayStreak(days, dayNumber())), figure('daily puzzles solved', days.length));
  }
  if (mode === 'choice') {
    const { choices } = limits(), n = doneToday().choice ?? 0;
    return box.replaceChildren(figure('today', choices === Infinity ? n : `${n} / ${choices}`), figure('positions saved', mistakes().length));
  }
  if (mode === 'mine') {
    const left = unsolved().length;
    return box.replaceChildren(figure('to solve', left), figure('solved', mistakes().length - left));
  }
  box.replaceChildren(figure('puzzle rating', s.rating), figure('streak', s.streak), figure('best streak', s.best));
}

function drawRushMenu(box) {
  if (rush?.over) {
    const missed = rush.log.filter(l => !l.won).map(l => l.puzzle);
    box.append(el('p', { className: 'to-move' }, el('b', { textContent: `You solved ${rush.solved}` })),
      rush.record ? line('New personal best!') : '',
      el('p', { className: 'rush-log' }, ...rush.log.map(l => el('span', { className: l.won ? 'won' : 'lost', title: `Rated ${l.puzzle.rating}`, textContent: l.won ? '✓' : '✕' }))));
    if (missed.length) box.append(row(button(`Retry missed puzzles (${missed.length})`, () => { stopRush(); queue = missed; next(); })));
  } else box.append(line('Solve as many as you can. They get harder as you go, and three wrong moves end the run.'));
  box.append(row(...['3', '5', '0'].map(t => button(RUSH[t], () => startRush(t), 'primary'))));
}

function drawEmpty(box) {
  if (mode === 'choice' && mistakes().length) return box.append(line("That's today's free positions done. They start again tomorrow."), upsell('Premium has no daily limit.'));
  if (mode === 'mine' && unsolved().length) return box.append(line("That's the set done."), row(button('More of my mistakes', next, 'primary')));
  if (mode !== 'mine' && mode !== 'choice') return box.append(line('Loading…'));
  box.append(line(mistakes().length ? 'You have solved all your saved mistakes. Analyse more games to add new ones.'
    : 'No mistakes saved yet. Connect your account, then let My report study your games or analyse one yourself. Mistakes with one clearly better move will appear here.'));
}

/* ---------- Entry points ---------- */

/** `ids` limits My mistakes to those positions. */
function setMode(m, ids = null) {
  stopRush();
  request++;
  queue = ids && mistakes().filter(x => ids.includes(x.id)).map(x => ({ ...x, themes: [], mine: true }));
  P = null;
  mode = m;
  board.locked = true;
  board.set({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' });
  board.setBadge(null);
  board.setArrow(null);
  draw();
  if (m !== 'rush') next();
}
export function openPuzzles(m, { ids, theme } = {}) {
  if (theme) { store.set('theme', theme); $('puzzle-theme').value = theme; }
  setMode(m, ids);
}
/** Leaving the screen ends a running rush without recording it. */
export function leavePuzzles() {
  if (rush && !rush.over) setMode('rush');
}

/** Puzzle summary on the home screen. */
export function drawPuzzleHome() {
  const s = stats(), n = unsolved().length, doneToday = store.get('daily', []).includes(dayNumber());
  const note = (id, text) => { $(id).querySelector('small').textContent = text; };
  note('home-rated', s.played ? `Your rating: ${s.rating}` : 'At your level');
  note('home-daily', doneToday ? 'Solved today' : 'A new one every day');
  note('home-mine', n ? `${n} to solve` : 'From your own games');
}

export function initPuzzles(onAnalyse) {
  analyse = onAnalyse;
  board = new Board($('puzzle-board'), onMove);
  $('puzzle-modes').replaceChildren(...Object.entries(MODES).map(([m, label]) => {
    const b = button(label, () => setMode(m));
    b.dataset.mode = m;
    return b;
  }));
  $('puzzle-theme').replaceChildren(...Object.entries(THEMES).map(([value, textContent]) => el('option', { value, textContent })));
  $('puzzle-theme').value = store.get('theme', 'fork');
  $('puzzle-theme').onchange = e => { store.set('theme', e.target.value); setMode('themes'); };
  drawPuzzleHome();
}
