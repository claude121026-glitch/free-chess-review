// Review screen: board, coach, engine lines, move list and mistake practice.
import { Chess } from '../vendor/chess.js';
import { analyseGame } from './analysis.js';
import { Board, pieceSvg } from './board.js';
import { checkAlerts, fromAlert } from './alerts.js';
import { count } from './count.js';
import { $, button, el, store } from './dom.js';
import { EnginePool, LiveEngine } from './engine.js';
import { drawGames, followLink, initHome } from './home.js';
import { parseText } from './import.js';
import { collectMistakes, drawPuzzleHome, initPuzzles, leavePuzzles, openPuzzles } from './puzzles.js';
import { initOpenings, learnLine, leaveOpenings, openOpenings, playOut } from './openings.js';
import { initPhone, offerApp } from './phone.js';
import { drawPremium, initPlan, openPremium } from './plan.js';
import { initReport, leaveReport, makeWay, openReport } from './report.js';
import { explain, judge, weakMoves } from './explain.js';
import { owedAt, play } from './material.js';
import { gamePhase, initStudy, leaveDrill, lesson } from './study.js';
import { CLASSES, ERRORS, emptyEvals, epd, formatScore, phases, pvToSan, reviewGame, terminalScore, topScore, toUci, winChance } from './review.js';

const badge = cls => {
  const b = el('span', { className: 'badge', textContent: CLASSES[cls].glyph });
  b.dataset.cls = cls;
  return b;
};

let book = {};
const openings = fetch(new URL('./openings.json', import.meta.url)).then(r => r.json()).then(o => { book = o; }).catch(() => {});
const live = new LiveEngine();

// Reviews share one set of engines, so only the first review waits for Stockfish to start.
const poolSize = Math.min(6, navigator.hardwareConcurrency || 2);
let pool = null, poolTimer = 0;
function takePool() {
  clearTimeout(poolTimer);
  return pool ??= new EnginePool(poolSize);
}
function dropPool() {
  clearTimeout(poolTimer);
  pool?.quit();
  pool = null;
}
/** Idle engines hold memory, so they stop after two minutes without a review. */
function restPool() {
  clearTimeout(poolTimer);
  poolTimer = setTimeout(dropPool, 120000);
}

// The open game. `variation` is a side line starting at `ply`; `vply` is how far into it the board is.
let S = null; // {game, evals, review, info, ply, variation, vply, flipped, retry, busy, abort}
const SAVED = 2; // version of the saved reviews and scores; older ones are not used
const board = new Board($('board'), onBoardMove);

/* ---------- Screens ---------- */

function showScreen(name) {
  for (const id of ['home', 'review', 'puzzles', 'openings', 'report', 'premium', 'study']) $(id).hidden = id !== name;
  document.body.dataset.screen = name;
  const here = name === 'study' ? 'report' : name !== 'review' ? name : S.game.moves.length ? '' : 'analysis';
  document.querySelectorAll('[data-nav]').forEach(b => here === b.dataset.nav ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  scrollTo(0, 0);
}

/** Back and forward: games close for good, the puzzle screen can be returned to. */
window.onpopstate = e => {
  if (S) closeGame();
  replacing = false;
  leavePuzzles();
  leaveReport();
  leaveDrill();
  if (e.state?.screen === 'study') return showScreen('study');
  if (e.state?.screen === 'puzzles') return showScreen('puzzles');
  if (e.state?.screen === 'openings') return showScreen('openings');
  leaveOpenings();
  if (e.state?.screen === 'report') { showScreen('report'); return openReport(); }
  if (e.state?.screen === 'premium') return showScreen('premium');
  showScreen('home');
  drawGames();
  drawPuzzleHome();
};
let replacing = false;
/** Opens a screen on top of the current one; Back returns. */
function push(screen) {
  leaveReport();
  history[replacing ? 'replaceState' : 'pushState']({ screen }, '');
  replacing = false;
  showScreen(screen);
}
function showPuzzles(mode, options) {
  push('puzzles');
  openPuzzles(mode, options);
}
for (const [id, mode] of [['home-rated', 'rated'], ['home-rush', 'rush'], ['home-daily', 'daily'], ['home-mine', 'mine'], ['home-choice', 'choice']]) {
  $(id).onclick = () => showPuzzles(mode);
}
for (const id of ['puzzles-back', 'openings-back', 'report-back', 'premium-back', 'study-back']) $(id).onclick = () => history.back();
$('home-report').onclick = () => { push('report'); openReport(); };
$('home-premium').onclick = () => openPremium();

// Where tips go, such as a Buy Me a Coffee page. While it is empty, the site shows no support links.
const SUPPORT_URL = 'https://buymeacoffee.com/sohamkulkarni';
if (SUPPORT_URL) for (const n of document.querySelectorAll('.support')) { n.querySelector('a').href = SUPPORT_URL; n.hidden = false; }

/** The main menu. A game closes for good, so its place in the history goes to the screen that follows. */
const places = {
  home: () => { push('home'); drawGames(); drawPuzzleHome(); },
  report: () => { push('report'); openReport(); },
  puzzles: () => showPuzzles('rated'),
  openings: () => { push('openings'); openOpenings(false); },
  analysis: () => $('analysis').click(),
};
document.querySelectorAll('[data-nav]').forEach(b => {
  b.onclick = () => {
    if (b.getAttribute('aria-current')) return scrollTo({ top: 0, behavior: 'smooth' });
    if (S) { closeGame(); replacing = true; }
    leavePuzzles();
    places[b.dataset.nav]();
  };
});
for (const [id, play] of [['home-openings', false], ['home-play', true]]) {
  $(id).onclick = () => {
    push('openings');
    openOpenings(play);
  };
}

/* ---------- Opening and reviewing a game ---------- */

function start(game, flipped, ply = 0) {
  S = { tab: !game.moves.length ? 'moves' : ply ? phases(game.moves.map(m => m.before))[ply - 1] : 'summary', game, flipped, evals: [], review: null, info: null, ply, variation: [], vply: 0, retry: null, busy: false };
  push('review');
  showTab(S.tab);
  buildMoves();
  if (game.moves.length) runReview(+$('depth').value); else render();
}

function closeGame() {
  S.abort?.abort();
  stopThinking();
  S = null;
}
$('back').onclick = () => history.back();

async function runReview(depth) {
  const s = S, { game } = s;
  const abort = s.abort = new AbortController();
  const fens = [game.startFen, ...game.moves.map(m => m.after)];
  const key = game.startFen + game.moves.map(toUci).join('');
  const kept = store.get('reviews', []).filter(r => r.v === SAVED), saved = kept.find(r => r.key === key && r.depth >= depth);

  if (saved) s.evals = saved.evals;
  else {
    stopThinking();
    s.busy = true;
    // The screen keeps the first look, scores and labels together, until the deep pass is complete.
    const evals = emptyEvals(fens);
    const label = { quick: 'First look', deep: 'Checking deeper', second: 'Comparing second choices' };
    const onStep = (stage, done, total) => {
      if (S !== s || s.stopped) return;
      $('progress-text').textContent = `${label[stage]}: ${done} of ${total}`;
      $('progress-bar').value = total ? done / total : 1;
    };
    const showProgress = () => { $('progress').hidden = $('progress-bar').hidden = false; };
    const onQuick = () => {
      if (S !== s || s.stopped) return;
      s.evals = [...evals];
      s.review = reviewGame(game.moves, s.evals, book);
      buildMoves();
      showProgress();
      drawSummary();
      render();
    };
    showProgress();
    onStep('quick', 0, fens.length);
    render();
    const stop = new Promise(res => { abort.signal.addEventListener('abort', () => { res(); if (s.busy) dropPool(); }); });
    try {
      await openings;
      if (abort.signal.aborted) return;
      makeWay();
      await Promise.race([stop, analyseGame({ fens, moves: game.moves, evals, depth, book, mine: game.mine, pool: takePool(), onStep, onQuick })]);
    } catch (e) {
      if (abort.signal.aborted) return;
      dropPool();
      s.busy = false;
      if (S === s) { $('progress-text').textContent = e.message; $('progress-bar').hidden = true; }
      return;
    }
    if (S !== s || abort.signal.aborted) return;
    restPool();
    s.evals = evals;
    store.set('reviews', [{ v: SAVED, key, depth, evals: s.evals }, ...kept.filter(r => r.key !== key)].slice(0, 20));
    count('review');
  }
  await openings;
  if (S !== s) return;
  s.busy = false;
  s.review = reviewGame(game.moves, s.evals, book);
  fens.forEach((f, i) => remember(f, s.evals[i]));
  if (game.id) {
    const { w, b } = s.review.accuracy;
    const others = Object.entries(store.get('accuracy2', {})).filter(([id]) => id !== game.id);
    store.set('accuracy2', Object.fromEntries([...others, [game.id, [w, b]]].slice(-500)));
  }
  collectMistakes(game, s.review, s.evals);
  offerApp();
  buildMoves();
  drawSummary();
  render();
}
$('cancel').onclick = () => {
  S.abort.abort();
  S.stopped = true;
  S.busy = false;
  $('progress').hidden = true;
  render();
};

/* ---------- Moving around ---------- */

const path = () => S.variation.slice(0, S.vply);
const shownMove = () => S.vply ? S.variation[S.vply - 1] : S.ply ? S.game.moves[S.ply - 1] : null;
const shownFen = () => shownMove()?.after ?? S.game.startFen;

function setVariation(moves, at = moves.length) {
  S.variation = moves;
  S.vply = at;
}
function go(ply) {
  S.retry = null;
  setVariation([]);
  S.ply = Math.max(0, Math.min(S.game.moves.length, ply));
  render();
}
function step(d) {
  const to = S.vply + d;
  if (!S.variation.length || to < 0) return go(S.ply + d);
  if (to <= S.variation.length) { S.vply = to; render(); }
}
const actions = {
  start: () => go(0),
  prev: () => step(-1),
  next: () => step(1),
  end: () => go(S.game.moves.length),
  flip: () => { S.flipped = !S.flipped; render(); },
};
document.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => actions[b.dataset.go](); });
document.addEventListener('keydown', e => {
  if (!S || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('select')) return;
  const act = { ArrowLeft: 'prev', ArrowRight: 'next', ArrowUp: 'start', ArrowDown: 'end', Home: 'start', End: 'end', f: 'flip' }[e.key];
  if (act) { e.preventDefault(); actions[act](); }
});

function onBoardMove(m) {
  const move = new Chess(shownFen()).move(m);
  if (S.retry && S.retry.state !== 'solved') return tryRetry(move);
  const next = S.game.moves[S.ply], follows = S.variation[S.vply];
  if (follows && toUci(follows) === toUci(move)) S.vply++;
  else if (!S.vply && !S.retry && next && toUci(next) === toUci(move)) { S.ply++; setVariation([]); }
  else setVariation([...path(), move]);
  render();
}

/* ---------- Practising mistakes ---------- */

const errorsOf = color => S.review.moves.map((_, i) => i)
  .filter(i => S.game.moves[i].color === color && ERRORS.includes(S.review.moves[i].cls));

/** `list`: the plies to practise; all of a side's mistakes unless given. */
function startRetry(color, list = errorsOf(color)) {
  S.retry = { color, list, k: 0 };
  S.flipped = color === 'b';
  showRetry();
}
function showRetry() {
  S.ply = S.retry.list[S.retry.k];
  setVariation([]);
  S.retry.state = 'ask';
  render();
}

async function tryRetry(move) {
  const s = S, r = S.retry, k = r.k, i = r.list[k], info = s.review.moves[i];
  if (r.state === 'checking') return;
  const refuse = text => { r.state = 'wrong'; r.msg = text; setVariation([]); render(); };
  if (toUci(move) === toUci(s.game.moves[i])) return refuse(`${move.san} is the move from the game. Look for another one.`);
  setVariation([move]);
  if (toUci(move) === info.bestUci) {
    r.state = 'solved';
    r.msg = `${move.san} is the best move.`;
    return render();
  }
  r.state = 'checking';
  render();
  const over = terminalScore(move.after);
  let ev = over && { ...over, lines: [] };
  if (!ev) try { await live.analyze(move.after, x => { ev = x; }, { maxDepth: 14, multipv: 1 }); } catch { /* judged below */ }
  if (S !== s || s.retry !== r || r.k !== k || r.state !== 'checking') return;
  if (!ev) return refuse(`${move.san} isn't the move we are looking for. Try another one.`);
  const weak = judge(move, s.evals[i], ev, owedAt(s.game.moves, i));
  if (weak) return refuse(`${move.san} isn't it. ${explain(weak, r.color).wrong} Try another move.`);
  r.state = 'solved';
  r.msg = `${move.san} works too. The engine's first choice is ${info.bestSan}.`;
  render();
}

function drawRetry(box) {
  const r = S.retry, i = r.list[r.k], played = S.game.moves[i], info = S.review.moves[i];
  const last = r.k === r.list.length - 1, solved = r.state === 'solved';
  const text = r.state === 'ask' ? `${played.san} ${CLASSES[info.cls].text}. Find a better move for ${r.color === 'w' ? 'White' : 'Black'}.`
    : r.state === 'checking' ? 'Checking your move…' : r.msg;
  box.append(
    el('p', {}, el('b', { textContent: `Mistake ${r.k + 1} of ${r.list.length}` })),
    el('p', { textContent: text }),
    ...(solved ? lessonFor(i) : []),
    solved ? labelled('Line', bestLine(i)) : '',
    el('div', { className: 'row' },
      !solved && button('Show answer', () => {
        setVariation(play(played.before, [info.bestUci]));
        r.state = 'solved';
        r.msg = `The best move was ${info.bestSan}.`;
        render();
      }),
      !last && button('Next mistake', () => { r.k++; showRetry(); }, solved ? 'primary' : ''),
      button(last && solved ? 'Finish' : 'Stop practising', () => go(S.ply))));
}

/* ---------- Engine thinking ---------- */

const known = new Map(); // fen -> {depth, lines}
function remember(fen, ev) {
  if (!ev?.depth || (known.get(fen)?.depth ?? -1) > ev.depth) return;
  if (known.size > 2000) known.delete(known.keys().next().value);
  known.set(fen, ev);
}
function evalOf(fen) {
  const over = terminalScore(fen);
  return over ? { ...over, lines: [] } : known.get(fen);
}

let thinking = 0;
function stopThinking() { thinking++; live.stop(); }

async function think(fen, shown) {
  const id = ++thinking, move = S.vply ? shownMove() : null;
  try {
    // A move can only be judged against the position it was played from.
    if (move && !(evalOf(move.before)?.depth >= 10)) {
      await live.analyze(move.before, r => { if (id === thinking) remember(move.before, r); }, { maxDepth: 12, multipv: 2 });
      if (id !== thinking) return;
    }
    await live.analyze(fen, r => {
      if (id !== thinking) return;
      remember(fen, r);
      if (r.depth >= (shown?.depth ?? 0) || (r.depth >= 10 && r.lines.length > shown.lines.length)) showEval(r, fen);
      drawVerdict();
    }, { multipv: Math.max(2, lineCount()) });
  } catch (e) { $('live-depth').textContent = e.message; }
}

/** Label for a move the user tried, once both positions have been searched deeply enough. */
function verdictOnTry() {
  if (!S.vply || S.retry) return null;
  const move = shownMove(), before = evalOf(move.before), after = evalOf(move.after);
  if (!(before?.depth >= 10) || !(after?.over || after?.depth >= 10)) return null;
  const moves = [...S.game.moves.slice(0, S.ply), ...path()];
  return reviewGame([move], [before, after], book, owedAt(moves, moves.length - 1)).moves[0];
}

/* ---------- Drawing ---------- */

const lineCount = () => +$('line-count').value;

function render() {
  const { review, ply, retry } = S;
  const move = shownMove(), fen = shownFen();
  S.info = !S.vply && review && ply && !retry ? review.moves[ply - 1] : null;
  board.set({ fen, flipped: S.flipped, last: move ? [move.from, move.to] : null });
  setBadge(S.info);
  drawPlayer($('player-top'), S.flipped ? 'w' : 'b', fen);
  drawPlayer($('player-bottom'), S.flipped ? 'b' : 'w', fen);
  drawCoach();
  markCurrentMove();
  drawGraph();
  drawOpening();

  const hide = !!retry && retry.state !== 'solved';
  $('lines-box').hidden = hide;
  $('review').classList.toggle('practising', !!retry);
  if (hide) {
    showEval(null, fen);
    if (retry.state !== 'checking') stopThinking();
    return;
  }
  const ev = evalOf(fen) ?? (S.vply ? null : S.evals[ply]);
  showEval(ev, fen);
  drawVerdict();
  if (ev?.over || S.busy || !$('live').checked) return stopThinking();
  think(fen, ev);
}

function setBadge(info) {
  board.setBadge(info ? { square: shownMove().to, cls: info.cls, glyph: CLASSES[info.cls].glyph } : null);
}

/** Name of the opening so far; at the start of a game, the opening it became. */
function drawOpening() {
  const whole = !S.ply && !S.vply, played = whole ? S.game.moves : [...S.game.moves.slice(0, S.ply), ...path()];
  $('opening').textContent = played.reduce((name, m) => book[epd(m.after)] || name, '');
}

/** Move buttons with move numbers. `current` marks one of them. */
function moveButtons(fen, sans, pick, current = -1) {
  const fields = fen.split(' ');
  let n = +fields[5], white = fields[1] === 'w';
  const box = el('span', { className: 'line-moves' });
  sans.forEach((san, k) => {
    if (white || !k) box.append(el('span', { className: 'num', textContent: `${n}${white ? '.' : '…'}` }));
    const b = button(san, () => pick(k));
    if (k === current) b.setAttribute('aria-current', 'true');
    box.append(b);
    if (!white) n++;
    white = !white;
  });
  return box;
}

/** A clickable engine line: score, then each move. `pick(k)` shows the position after move k. */
const lineView = (fen, line, pick) => el('div', { className: 'line' },
  el('b', { className: winChance(line) < 50 ? 'score black' : 'score', textContent: formatScore(line) }),
  moveButtons(fen, pvToSan(fen, line.pv), pick));
const labelled = (label, line) => el('div', { className: 'labelled' }, el('span', { className: 'label', textContent: label }), line);

/** Engine line from the position at `ply` in the game, opened as a side line when clicked. */
function gameLine(ply, fen) {
  const line = S.evals[ply].lines[0];
  return lineView(fen, line, k => {
    S.ply = ply;
    setVariation(play(fen, line.pv), k + 1);
    render();
  });
}
const bestLine = i => gameLine(i, S.game.moves[i].before);

let pressing = false; // don't swap lines out from under a click
$('lines').addEventListener('pointerdown', () => { pressing = true; });
for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => setTimeout(() => { pressing = false; }));

function showEval(ev, fen) {
  const score = ev ? topScore(ev) : null, win = score ? winChance(score) : null;
  const bar = $('eval-bar'), text = $('eval-text');
  bar.classList.toggle('flipped', S.flipped);
  bar.classList.toggle('unknown', win == null);
  if (win != null) $('eval-fill').style.setProperty('--win', win / 100);
  text.textContent = !score ? '' : score.cp != null ? Math.abs(score.cp / 100).toFixed(1) : formatScore(score).replace('-M', 'M');
  text.className = `eval-text ${win != null && win < 50 ? 'black' : 'white'}`;

  const on = $('live').checked;
  $('live-depth').textContent = on && ev?.depth ? `Depth ${ev.depth}` : '';
  const next = on && $('show-arrow').checked && ev?.lines?.[0]?.pv[0];
  board.setArrow(S.info?.better ? { uci: S.info.bestUci, kind: 'best' } : next ? { uci: next, kind: 'next' } : null);
  if (pressing && ev) return;
  const lines = on && ev ? ev.lines.slice(0, lineCount()) : [], base = path();
  $('lines').style.setProperty('--rows', on ? lineCount() : 0);
  $('lines').replaceChildren(...lines.map(l => lineView(fen, l, k => {
    setVariation([...base, ...play(fen, l.pv)], base.length + k + 1);
    render();
  })));
}

const START = { p: 8, n: 2, b: 2, r: 2, q: 1 }, WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9 };
function drawPlayer(box, color, fen) {
  const p = color === 'w' ? S.game.white : S.game.black, other = color === 'w' ? 'b' : 'w';
  const placement = fen.split(' ')[0];
  const count = (c, t) => placement.split(c === 'w' ? t.toUpperCase() : t).length - 1;
  const worth = c => Object.keys(WORTH).reduce((sum, t) => sum + WORTH[t] * count(c, t), 0);
  const taken = el('span', { className: 'taken' });
  for (const t of 'pnbrq') for (let i = count(other, t); i < START[t]; i++) taken.append(pieceSvg(other + t));
  const lead = worth(color) - worth(other);
  if (lead > 0) taken.append(el('small', { textContent: `+${lead}` }));
  let i = S.ply - 1;
  while (i >= 0 && S.game.moves[i].color !== color) i--;
  const clock = S.game.clocks[i];
  box.replaceChildren(
    el('span', { className: 'swatch ' + color }), el('b', { textContent: p.name }),
    el('span', { className: 'rating', textContent: p.rating ?? '' }), taken,
    clock ? el('time', { textContent: clock }) : '');
}

function drawCoach() {
  const box = $('coach'), { info, variation } = S;
  box.replaceChildren();
  box.dataset.cls = info?.cls ?? '';
  if (S.retry) return drawRetry(box);
  if (variation.length) {
    const moves = moveButtons(variation[0].before, variation.map(m => m.san), k => { S.vply = k + 1; render(); }, S.vply - 1);
    moves.classList.add('your-line');
    box.append(el('p', {}, el('b', { textContent: 'Side line' })), moves, el('p', { id: 'verdict', className: 'verdict' }),
      el('div', { className: 'row' }, button(S.game.moves.length ? 'Back to the game' : 'Back to the start', () => go(S.ply))));
  } else if (info) {
    const i = S.ply - 1, e = S.weak?.find(x => x.i === i), why = e && explain(e, reader());
    box.append(el('p', { className: 'verdict' }, badge(info.cls), el('span', { textContent: e ? `${e.san} ${CLASSES[info.cls].text}. ${why.wrong}` : info.comment(reader()) })));
    if (e) box.append(el('p', { className: 'better' }, el('b', { textContent: `Better was ${e.best}. ` }), why.right));
    if (why?.how) box.append(el('p', { className: 'better' }, el('b', { textContent: 'How it started: ' }), why.how));
    const watch = (label, ply, fen) => button(label, () => { S.ply = ply; setVariation(play(fen, S.evals[ply].lines[0].pv), 1); render(); });
    if (e) box.append(el('div', { className: 'row' }, watch(`Show ${e.best}`, i, S.game.moves[i].before), S.evals[i + 1].lines.length ? watch('Show the reply', i + 1, S.game.moves[i].after) : '',
      e.o?.start === 'loose' ? button(`Go to move ${e.o.no}`, () => go(e.o.at + 1)) : '',
      button('Next mistake', () => { const next = S.weak.find(x => x.i > i && (!S.game.mine || x.c === S.game.mine)) ?? S.weak.find(x => !S.game.mine || x.c === S.game.mine); go(next.i + 1); })));
  } else if (S.review) {
    if (S.busy) return box.append(el('p', { textContent: 'Here is a first look. Some labels may change while Stockfish checks deeper.' }));
    box.append(el('p', { textContent: 'Step through the game, or open a part below to see what went wrong there and why.' }));
  } else if (!S.game.moves.length) {
    box.append(el('p', { textContent: 'Play moves for both sides, or click a move in an engine line.' }));
  }
}

/** Fills in the label for a tried move when the engine has an opinion. */
function drawVerdict() {
  const box = $('verdict');
  if (!box) return;
  const v = verdictOnTry(), text = v ? v.comment(reader()) : S.vply && $('live').checked ? 'Checking this move…' : '';
  if (box.dataset.text === text) return;
  box.dataset.text = text;
  $('coach').dataset.cls = v?.cls ?? '';
  box.replaceChildren(v ? badge(v.cls) : '', el('span', { textContent: text }));
  setBadge(v);
}

/** The side spoken to as "you": the player's own, or none in a game between others. */
const reader = () => S.game.mine ?? null;
const lessonFor = i => { const e = S.weak?.find(x => x.i === i); return e ? lesson(e) : []; };

/* ---------- The parts of the review ---------- */

function showTab(name) {
  S.tab = name;
  const phase = !['summary', 'moves'].includes(name);
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === name));
  $('pane-summary').hidden = name !== 'summary';
  $('pane-moves').hidden = name !== 'moves';
  $('pane-phase').hidden = !phase;
  $('pane-phase').scrollTop = 0;
  drawPhase();
  if (name === 'moves') markCurrentMove();
}
document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => showTab(b.dataset.tab); });

function drawPhase() {
  const box = $('pane-phase');
  if (box.hidden) return;
  if (!S.review) return box.replaceChildren(el('p', { className: 'hint', textContent: 'This part appears as soon as Stockfish has looked at every move.' }));
  box.replaceChildren(gamePhase(S.tab, { game: S.game, review: S.review, weak: S.weak, plies: phases(S.game.moves.map(m => m.before)),
    show: go, train: (list, color) => startRetry(color, list), study: tab => { closeGame(); replacing = true; push('report'); openReport(tab); } }));
}

/** The one thing to do after looking at the results. */
function drawNextStep() {
  const box = $('next-step'), { mine } = S.game;
  box.replaceChildren();
  if (!S.review || S.busy) return;
  const weak = S.weak.filter(e => !mine || e.c === mine);
  const foe = mine && S.game.id && S.game[mine === 'w' ? 'black' : 'white'].name;
  const versus = foe && el('p', {}, button(`What goes wrong for me against ${foe}?`, () => { closeGame(); replacing = true; push('report'); openReport('overview', foe); }, 'link'));
  if (!weak.length) return box.append(el('p', { textContent: 'No mistakes to fix in this game. Well played.' }), versus || '');
  const worst = [...weak].sort((a, b) => b.loss - a.loss)[0];
  box.append(el('p', {}, 'The move that cost the most: ', button(`${worst.fen.split(' ')[5]}${worst.c === 'w' ? '.' : '…'} ${worst.san}`, () => go(worst.i + 1), 'link'), `, ${worst.loss} points of winning chance.`),
    el('div', { className: 'row' }, ...(mine ? [mine] : ['w', 'b']).map(c => [c, S.weak.filter(e => e.c === c)]).filter(([, l]) => l.length).map(([c, l]) =>
      button(mine ? `Practise my mistakes (${l.length})` : `Practise ${c === 'w' ? 'White' : 'Black'}'s mistakes (${l.length})`, () => startRetry(c, l.map(e => e.i)), 'primary'))), versus || '');
}

const LISTED = ['brilliant', 'great', 'inaccuracy', ...ERRORS];
function buildMoves() {
  const { moves } = S.game, rows = [];
  moves.forEach((m, i) => {
    if (m.color === 'w' || !i) {
      rows.push(el('li', {}, el('span', { className: 'num', textContent: m.before.split(' ')[5] + '.' })));
      if (m.color === 'b') rows[0].append(el('span', { textContent: '…' }));
    }
    const b = el('button', { type: 'button', onclick: () => go(i + 1) }, m.san);
    b.dataset.ply = i + 1;
    const cls = S.review?.moves[i].cls;
    if (LISTED.includes(cls)) {
      b.append(badge(cls));
      b.setAttribute('aria-label', `${m.san}, ${CLASSES[cls].label}`);
    }
    rows.at(-1).append(b);
  });
  $('moves').replaceChildren(...rows);
  $('moves').hidden = !moves.length;
  $('progress').hidden = true;
  $('accuracy').hidden = $('counts').hidden = $('phases').hidden = !S.review;
  $('waiting').hidden = !!S.review || !S.busy;
  $('tabs').hidden = !moves.length;
  S.weak = S.review ? weakMoves(S.game, S.review, S.evals) : null;
  drawPhase();
  drawNextStep();
}

function markCurrentMove() {
  const box = $('moves');
  box.querySelector('[aria-current]')?.removeAttribute('aria-current');
  const b = box.querySelector(`[data-ply="${S.ply}"]`);
  if (!b) { box.scrollTop = 0; return; }
  b.setAttribute('aria-current', 'true');
  const a = b.getBoundingClientRect(), r = box.getBoundingClientRect();
  if (a.top < r.top || a.bottom > r.bottom) box.scrollTop += a.top - r.top - r.height / 2;
}

function drawSummary() {
  const { review, game } = S, fixed = x => x?.toFixed(1) ?? '–';
  const card = (c, p) => el('div', {}, el('span', { textContent: p.name }),
    el('strong', { textContent: fixed(review.accuracy[c]) }), el('small', { textContent: 'accuracy' }));
  $('accuracy').replaceChildren(card('w', game.white), card('b', game.black));
  const cell = (cls, c) => {
    const n = review.counts[c][cls];
    if (!n) return el('td', { className: 'zero', textContent: '0' });
    const b = button(n, () => {
      const hits = review.moves.map((_, i) => i + 1).filter(p => review.moves[p - 1].cls === cls && game.moves[p - 1].color === c);
      go(hits.find(p => p > S.ply) ?? hits[0]);
    });
    b.setAttribute('aria-label', `${n} ${CLASSES[cls].label}, go to the next one`);
    return el('td', {}, b);
  };
  const head = first => el('thead', {}, el('tr', {}, ...[first, 'White', 'Black'].map(t => el('th', { scope: 'col', textContent: t }))));
  $('counts').replaceChildren(head('Move type'),
    el('tbody', {}, ...Object.keys(CLASSES).filter(cls => cls !== 'forced').map(cls => el('tr', {},
      el('th', { scope: 'row' }, el('span', {}, badge(cls), CLASSES[cls].label)), cell(cls, 'w'), cell(cls, 'b')))));
  $('phases').replaceChildren(head('Accuracy'),
    el('tbody', {}, ...Object.entries(review.phases).map(([name, p]) => el('tr', {},
      el('th', { scope: 'row' }, button(name[0].toUpperCase() + name.slice(1), () => showTab(name), 'link')),
      el('td', { textContent: fixed(p.w) }), el('td', { textContent: fixed(p.b) })))));
}

function drawGraph() {
  const box = $('graph'), n = S.game.moves.length;
  const pts = S.evals.map((e, i) => e && [i, 100 - winChance(topScore(e))]).filter(Boolean);
  box.hidden = pts.length < 2;
  if (box.hidden) return;
  const line = pts.map(([x, y]) => `${x},${y.toFixed(2)}`).join(' L');
  const dots = !S.review ? '' : S.review.moves.map((r, i) => ['brilliant', 'great', ...ERRORS].includes(r.cls)
    ? `<i data-cls="${r.cls}" style="left:${(i + 1) / n * 100}%;top:${100 - S.review.wins[i + 1]}%"></i>` : '').join('');
  box.innerHTML = `<svg viewBox="0 0 ${n} 100" preserveAspectRatio="none" role="img" aria-label="Win chance through the game, White's share at the bottom">
    <path class="area" d="M${pts[0][0]},100 L${line} L${pts.at(-1)[0]},100Z"/><line class="mid" x1="0" x2="${n}" y1="50" y2="50"/></svg>
    ${dots}<span class="cursor" style="left:${S.ply / n * 100}%"></span>`;
}
function scrub(e) {
  const r = $('graph').getBoundingClientRect(), n = S.game.moves.length;
  const ply = Math.max(0, Math.min(n, Math.round((e.clientX - r.left) / r.width * n)));
  if (ply !== S.ply || S.variation.length) go(ply);
}
// A finger that lands on the graph may only want to scroll the page, so it picks a move by tapping or moving sideways.
let finger = null;
$('graph').onpointerdown = e => {
  $('graph').setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch') finger = e.clientX;
  else scrub(e);
};
$('graph').onpointermove = e => {
  if (finger != null && Math.abs(e.clientX - finger) < 8) return;
  finger = null;
  if (e.buttons) scrub(e);
};
$('graph').onpointerup = e => { if (finger != null) scrub(e); finger = null; };
$('graph').onpointercancel = () => { finger = null; };
window.addEventListener('resize', () => { if (S) markCurrentMove(); });

const settings = store.get('engine', { live: true, arrow: true, lines: 3 });
$('live').checked = settings.live;
$('show-arrow').checked = settings.arrow;
$('line-count').value = settings.lines;
for (const id of ['live', 'show-arrow', 'line-count']) {
  $(id).onchange = () => {
    store.set('engine', { live: $('live').checked, arrow: $('show-arrow').checked, lines: lineCount() });
    render();
  };
}

initHome(start);
initPuzzles((fen, flipped) => start(parseText(fen)[0], flipped));
initOpenings(start, () => book);
initPlan(() => { push('premium'); drawPremium(); });
initReport({
  takePool, restPool, dropPool, reviewing: () => !!S?.busy,
  getBook: async () => { await openings; return book; },
  openGame: (game, ply) => start(game, game.mine === 'b', ply),
  practise: ids => showPuzzles('mine', { ids }),
  theme: theme => showPuzzles('themes', { theme }),
  lines: () => { push('openings'); openOpenings(false); },
  learnLine: (line, lines) => { push('openings'); learnLine(line, lines); },
  playOut: (moves, side, from) => { push('openings'); playOut(moves, side, from); },
});
initStudy(() => push('study'));
initPhone();
history.replaceState({ screen: 'home' }, '');
fromAlert();
followLink();
checkAlerts();

// Keeps the app in the browser for fast loads (see sw.js). Not on localhost, where edits should show at once.
if (navigator.serviceWorker && location.hostname !== 'localhost') {
  const keep = () => navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
  if (document.readyState === 'complete') keep(); else window.addEventListener('load', keep);
}

// Cloudflare Web Analytics, on the live site only. It is loaded here because Cloudflare's own switch turned itself off
// after wrangler.toml was added. Leave that switch off, or visits count twice.
if (location.hostname === 'free-chess-review.pages.dev') {
  const beacon = Object.assign(document.createElement('script'), { src: 'https://static.cloudflareinsights.com/beacon.min.js', defer: true });
  beacon.dataset.cfBeacon = '{"token": "ad9053ae5fea4f97b64b84c2d9706d2b"}';
  document.head.append(beacon);
}
