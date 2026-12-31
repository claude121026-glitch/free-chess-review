// My report: studies the player's latest games on their own device and shows what costs them points.
import { scanGame } from './analysis.js';
import { count } from './count.js';
import { $, button, el, store } from './dom.js';
import { foeOf as enemy, gamesAgainst, isBlack, newestGames, outcome, toGame } from './home.js';
import { FREE_GAMES, SIZES, doneToday, isPremium, limits, openPremium, upsell } from './plan.js';
import { collectMistakes, savedMistakes } from './puzzles.js';
import { CAUSES, VERSION, byPhase, clockLeft, headToHead, planFor, studyGame, summarise } from './report-core.js';
import { keep, studiedGames } from './records.js';
import { openingsTab, phaseTab, phaseTiles } from './study.js';
import { reviewGame } from './review.js';
import { STARTS, tellSetup } from './setup.js';
import { advice, gamesList, sidesTable } from './versus.js';
import { cardFor, shareReport } from './share.js';
import { addTotals, shareTotals, sharesTotals } from './totals.js';

const MIN = 5;    // games needed before patterns mean anything; against one player every game counts
const FEW = 10;   // new games that join a report without asking

let app;            // {takePool, restPool, dropPool, reviewing, getBook, openGame, practise, theme, lines, playOut}
let games = [];     // the games in the report, newest first
let listed = {};    // what `games` holds: {key, at, problems}
let run = null;     // the study in progress: {stopped}
let known = new Map(); // studied games by id
let loading = 0;
let tab = 'overview';
let shown = 0;      // games in the report on screen
let book = {};
let foe = '';       // the one opponent this report is about, or everyone
let halt = false;  // the search for games against them was stopped

const short = g => g.moves ? g : toGame(g);
const find = id => games.find(g => g.id === id);
const least = () => foe ? 1 : MIN;
const them = () => foe || 'your opponents';
const Them = () => foe || 'Your opponents';
const missing = () => games.filter(g => !known.has(g.id));
const usable = () => games.map(g => known.get(g.id)).filter(r => r && !r.skip);

/* ---------- Studying games ---------- */

/** `against` is one opponent's username, '' for everyone, and left out to stay with the last choice. */
export async function openReport(name, against) {
  const id = ++loading, count = limits().games, speed = $('report-speed').value;
  if (name) tab = name;
  if (against != null) foe = against;
  drawSizes();
  drawFoe();
  const key = JSON.stringify([count, speed, foe.toLowerCase(), store.get('accounts', []).map(a => [a.site, a.user])]);
  if (run && listed.key !== key) stop();
  if (!run && (listed.key !== key || listed.problems.length || Date.now() - listed.at > 300000)) {
    $('report-tabs').hidden = $('report-fresh').hidden = true;
    $('report-body').replaceChildren();
    progress('Getting your games…');
    const { batch, problems } = foe ? await search(id, count, speed)
      : await newestGames(count, speed, n => { if (id === loading && count > 30) progress(`Getting your games: ${n} of ${count}`); });
    if (id !== loading) return;
    if (foe && batch.length) foe = enemy(batch[0]); // with the player's own capitals
    drawFoe();
    games = batch;
    listed = { key, at: Date.now(), problems };
  }
  [book, known] = await Promise.all([app.getBook(), studiedGames()]);
  if (id !== loading) return;
  if (!run) progress(listed.problems.join(' '));
  draw();
  const left = missing().length;
  if (left && left <= FEW && left < games.length) study();
}
/** Finds the games against one player. Chess.com lists games by month only, so the first search can take a while. */
async function search(id, count, speed) {
  const met = new Map();
  halt = false;
  progress(`Looking for your games against ${foe}…`, 0);
  const found = await gamesAgainst(foe, count, speed, { met, enough: () => halt || id !== loading,
    onLook: (looked, n) => { if (id === loading) progress(`Looking for your games against ${foe}: ${n} found in your last ${looked}`, n / count); } });
  if (id === loading) {
    if (met.size > 1) remember(met);
    if (halt) found.problems.push('The search was stopped, so older games are missing.');
  }
  return found;
}
/** The players met most, for the suggestions. Kept on this device only. */
function remember(met) {
  store.set('met', [...met].filter(([, n]) => n > 2).sort((a, b) => b[1] - a[1]).slice(0, 30));
}
function drawFoe() {
  $('report-title').textContent = foe ? `You against ${foe}` : 'My report';
  $('report-all').hidden = !foe;
  $('report-foe').value = foe;
  const met = store.get('met', []);
  $('report-foes').replaceChildren(...met.map(([value]) => el('option', { value })));
  $('report-met').hidden = !!foe || !met.length;
  $('report-met').replaceChildren('Players you meet most: ', ...met.slice(0, 4).map(([name, n]) => button(`${name} (${n})`, () => openReport('overview', name), 'link')));
}
/** Studying goes on while the player does something else; only loading the list of games stops. */
export function leaveReport() {
  loading++;
  if (!run) progress('');
}
/** A review needs the engines now. The study starts its current game again afterwards. */
export function makeWay() {
  if (run) app.dropPool();
}
function stop() {
  if (!run) return;
  run.stopped = true;
  run = null;
  app.dropPool();
  progress('');
}
function progress(text, part = null) {
  $('report-status').textContent = text;
  $('report-bar').hidden = $('report-stop').hidden = part == null;
  if (part != null) $('report-bar').value = part;
  const nav = document.querySelector('[data-nav=report]');
  nav.classList.toggle('working', part != null);
  nav.style.setProperty('--part', part ?? 0);
}

/** Searches one game; begins again when a review took the engines. Null once the study is stopped. */
async function scan(game, r) {
  while (!r.stopped) {
    if (app.reviewing()) { await new Promise(res => setTimeout(res, 300)); continue; }
    const pool = app.takePool();
    try {
      const evals = await scanGame({ game, pool });
      if (evals) return evals;
    } catch (e) { if (!pool.closed) throw e; }
  }
  return null;
}

const minutes = ms => { const m = Math.round(ms / 60000); return m < 1 ? 'less than a minute' : m < 90 ? `about ${plural(m, 'minute')}` : `about ${plural(Math.round(m / 60), 'hour')}`; };

async function study() {
  if (run) return;
  const r = run = { stopped: false }, todo = missing(), times = [], found = [];
  draw();
  try {
    for (const [n, g] of todo.entries()) {
      const pace = times.length >= 3 ? times.reduce((a, b) => a + b, 0) / times.length : 0;
      progress(`Studying game ${n + 1} of ${todo.length}${pace && todo.length > FEW ? `, ${minutes(pace * (todo.length - n))} left` : ''}`, n / todo.length);
      let record = { v: VERSION, id: g.id, skip: true }; // too short, or notation that can't be read
      let game = null;
      try { game = toGame(g); } catch { /* skipped */ }
      if (game?.moves.length >= 10) {
        const began = Date.now(), evals = await scan(game, r);
        if (r.stopped) return;
        const review = reviewGame(game.moves, evals, book);
        collectMistakes(game, review, evals, n > 0 && todo.length > FEW);
        record = studyGame(game, review, evals);
        if (g.account) found.push({ site: g.account.site, rating: (isBlack(g) ? g.black : g.white).rating, record });
        times.push(Date.now() - began);
        if (times.length > 20) times.shift();
        if (times.length >= 3) store.set('pace', times.reduce((a, b) => a + b, 0) / times.length);
      }
      keep(record);
      offerFresh();
      await new Promise(res => setTimeout(res)); // let the page breathe
      if (r.stopped) return;
    }
    progress('');
    if (todo.length) { count('report'); if (!foe) addTotals(found); } // one opponent's games say little about a level
  } catch (e) {
    if (r.stopped) return;
    app.dropPool();
    progress(e.message);
  }
  if (run === r) run = null;
  app.restPool();
  offerFresh(true);
}

/** Newly studied games go into the report by themselves only while nobody can be reading it. */
function offerFresh(last = false) {
  const more = usable().length - shown;
  if (shown < least() ? last || more + shown >= least() : last && scrollY < 80) return draw();
  $('report-fresh').hidden = !(more >= FEW || last && more);
  $('report-fresh').textContent = `Add ${plural(more, 'newly studied game')} to the report`;
}

function drawSizes() {
  const now = limits().games;
  $('report-size').replaceChildren(...[...isPremium() ? [] : [FREE_GAMES], ...SIZES].map(n =>
    el('option', { value: n, selected: n === now, textContent: `Last ${n} games${n > FREE_GAMES && !isPremium() ? ' (Premium)' : ''}` })));
}

/* ---------- Drawing ---------- */

const line = (text, className = '') => el('p', { textContent: text, className });
const row = (...kids) => el('div', { className: 'row' }, ...kids);
const section = (title, ...kids) => el('section', {}, el('h2', { textContent: title }), ...kids);
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const moveNo = i => `move ${(i >> 1) + 1}`;
const table = (head, rows) => el('table', { className: 'facts' },
  el('thead', {}, el('tr', {}, ...head.map(t => el('th', { scope: 'col', textContent: t })))),
  el('tbody', {}, ...rows.map(([first, ...rest]) => el('tr', {}, el('th', { scope: 'row' }, first), ...rest.map(t => el('td', { textContent: t }))))));
const fixed = x => x == null ? '–' : x.toFixed(1);

function draw() {
  const box = $('report-body');
  const opened = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.id));
  const records = usable(), left = missing().length;
  shown = records.length;
  $('report-fresh').hidden = true;
  box.replaceChildren();
  $('report-tabs').hidden = true;
  if (!games.length && foe) return box.append(line(`No games against ${foe} were found. Check the spelling of the username${$('report-speed').value ? ', or choose all time controls' : ''}.`));
  if (!games.length) return box.append(line('No standard chess games found. Connect an account on the home page, or choose another time control.'));
  if (left && !run) {
    const pace = store.get('pace', 0), long = left > FEW && (pace ? ` This takes ${minutes(pace * left)}.` : ' This takes a few minutes for every 100 games, and longer on a phone.');
    box.append(el('div', { className: 'unstudied' }, line(`${records.length ? `${plural(left, 'game')} not studied yet.`
      : `Stockfish will go through your ${games.length === 1 ? 'game' : `last ${games.length} games`}${foe ? ` against ${foe}` : ''} on this device and show what costs you the most. Each game is only studied once.`}${long
      ? `${long} It goes on while you use the rest of the site, as long as this page stays open. If you stop, it carries on from the same place next time.` : ''}`),
    row(button(records.length ? `Study ${left === 1 ? 'it' : `these ${left}`}` : 'Study my games', study, 'primary'))));
  }
  if (records.length < least()) {
    if (!left && foe) box.append(line(`Your games against ${foe} are too short to learn from.`));
    else if (!left) box.append(line(`A report needs at least ${MIN} games. You have ${records.length} here.`));
    return;
  }
  $('report-tabs').hidden = false;
  document.querySelectorAll('[data-report]').forEach(b => b.setAttribute('aria-pressed', b.dataset.report === tab));
  const ctx = { records, book, find: id => short(find(id)), open: e => app.openGame(short(find(e.game)), e.i + 1), app };
  if (tab === 'openings') return box.append(openingsTab(ctx));
  if (tab !== 'overview') return box.append(phaseTab(tab, ctx));
  const report = foe ? headToHead(records, g => clockLeft(find(g.id).pgn, g.mine)) : summarise(records);
  const column = (...parts) => el('div', {}, ...parts.filter(Boolean));
  const leak = worst(report, records);
  leak.className = 'leak';
  const go = { theme: app.theme, finish: () => replay(report.thrown[0]), openings: () => showTab('openings'), open: (g, i) => app.openGame(short(g), i) };
  box.append(figures(report), foe ? advice(report, foe, go) : '', phaseTiles(records, showTab), leak, el('div', { className: 'columns' },
    column(foe ? sidesTable(report) : today(report), causes(report), starts(report), clocks(report)),
    column(winning(report), repeats(report), foe ? gamesList(games.map(g => ({ game: g, how: outcome(g), record: known.get(g.id) })), foe, go) : trend(records))), scope(report));
  for (const d of box.querySelectorAll('details')) d.open = opened.has(d.dataset.id);
}

function figures(r) {
  const figure = (label, value) => el('div', {}, el('strong', { textContent: value }), el('small', { textContent: label }));
  return el('div', { className: 'figures' }, figure('games', r.games), figure('won, drawn, lost', `${r.won}–${r.drew}–${r.lost}`),
    figure('your accuracy', fixed(r.me.accuracy)), figure(`${foe || 'opponents'}${foe ? "'s" : "'"} accuracy`, fixed(r.them.accuracy)));
}

const practisable = examples => {
  const saved = new Set(savedMistakes().map(m => m.id));
  return examples.map(e => `${e.game}#${e.i}`).filter(id => saved.has(id));
};

function worst(r, records) {
  const share = foe ? '' : button('Share my report', () => shareReport(cardFor(r, byPhase(records).all, { speed: $('report-speed').value, newest: r.games === games.length })));
  const top = r.leak;
  if (!top) return section('Your biggest leak', line('No big mistakes in these games. Well played.'), row(share));
  const ids = practisable(top.examples).slice(0, 10);
  const compare = `${Them()} did it ${plural(top.them, 'time')}${top.extra > 0 ? '' : ', so they lose points the same way'}.`;
  return section('Your biggest leak', el('p', { className: 'headline', textContent: CAUSES[top.id].label }),
    line(`This happened ${plural(top.me, 'time')} in ${plural(r.games, 'game')}. ${compare} ${CAUSES[top.id].tip}`),
    row(ids.length ? button(`Practise ${ids.length === 1 ? 'this position' : `these ${ids.length} positions`}`, () => app.practise(ids), 'primary') : '',
      button('Puzzles like this', () => app.theme(CAUSES[top.id].theme)), share));
}

function today(r) {
  if (!isPremium()) return section("Today's training", upsell('Premium picks three short exercises a day from your report.'));
  const done = doneToday(), go = {
    mine: () => app.practise(null), theme: t => app.theme(t.theme), line: () => app.lines(), finish: () => replay(r.thrown[0]),
  };
  return section("Today's training", el('ul', { className: 'plan' }, ...planFor(r, savedMistakes().filter(m => !m.solved).length + (done.mine ?? 0)).map(t => {
    const n = Math.min(t.goal, done[t.id] ?? 0), over = n >= t.goal;
    return el('li', {}, el('span', { className: over ? 'won' : 'count', textContent: over ? '✓ Done' : `${n} of ${t.goal}` }),
      el('span', { textContent: t.text }), button(over ? 'More' : n ? 'Continue' : 'Start', () => go[t.id](t), over ? '' : 'primary'));
  })));
}

/** Rows of a label and two bars, the player beside the opponents they met; each opens to the moments behind it. */
function compared(rows, names, prefix = '') {
  const most = Math.max(1, ...rows.flatMap(c => [c.me, c.them]));
  const bar = (who, n) => el('span', { className: `bar ${who}` }, el('i', { style: `width:${n / most * 100}%` }), el('b', { textContent: n }));
  return [el('p', { className: 'legend' }, el('span', { className: 'key me' }), 'You', el('span', { className: 'key them' }), `${Them()}, in the same games`),
    ...rows.filter(c => c.me || c.them).map(c => {
      const d = el('details', { className: 'cause' }, el('summary', {}, el('span', { textContent: names[c.id].label }),
        el('span', { className: 'bars', role: 'img', ariaLabel: `You ${c.me}, ${them()} ${c.them}` }, bar('me', c.me), bar('them', c.them))));
      d.dataset.id = prefix + c.id;
      d.append(c.me ? el('ul', { className: 'moments' }, ...c.examples.slice(0, 8).map(moment)) : line('Not once by you.', 'hint'));
      return d;
    })];
}
function causes(r) {
  return section('Where the big mistakes come from', ...compared(r.causes, CAUSES),
    line('A big mistake costs at least 10 points of winning chance. Open a row to see yours, costliest first.', 'hint'));
}
/** Losing material, by what made it possible. */
function starts(r) {
  const all = r.starts.reduce((n, s) => n + s.me, 0), [top] = r.starts;
  if (!all) return null;
  return section('How losing material starts', line(`You lost material to a tactic or a capture ${plural(all, 'time')}. Most often: ${STARTS[top.id].label.toLowerCase()} (${plural(top.me, 'time')}). ${STARTS[top.id].tip}`),
    ...compared(r.starts, STARTS, 'start-'), line('Open a row to see how each one started.', 'hint'));
}
function moment(e) {
  const g = find(e.game);
  return el('li', {}, button(`${e.san} against ${enemy(g)}, ${moveNo(e.i)}`, () => app.openGame(short(g), e.i + 1), 'link'), el('span', { className: 'hint', textContent: `${e.best} was best` }),
    e.o && el('p', { textContent: tellSetup(e.o, e.c) }));
}

const share = (kept, ahead) => ahead ? `${kept} of ${ahead} (${Math.round(100 * kept / ahead)}%)` : 'none';
function replay(t) {
  const g = find(t.game), game = short(g);
  app.playOut(game.moves.slice(0, t.i).map(m => m.san), game.mine, { id: g.id, title: `You were winning here against ${enemy(g)}. Finish it this time.` });
}
function winning(r) {
  const most = limits().finish, finished = new Set(store.get('finished', []));
  const list = [...r.thrown].sort((a, b) => finished.has(a.game) - finished.has(b.game)), more = list.length - most;
  return section('Winning positions', table(['', 'You', foe || 'Opponents'], [['Clearly winning, and won', share(r.me.kept, r.me.ahead), share(r.them.kept, r.them.ahead)]]),
    list.length ? line('Games you were winning but did not win. Play them again from that moment, against Stockfish:') : line('You won every game where you were clearly ahead.', 'hint'),
    el('ul', { className: 'moments' }, ...list.slice(0, Math.min(most, 10)).map(t => {
      const g = find(t.game);
      return el('li', {}, button(foe ? `${known.get(t.game).opening}, ${g.date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${moveNo(t.i)}` : `Play on against ${enemy(g)}, ${moveNo(t.i)}`, () => replay(t), 'link'),
        el('span', { className: finished.has(t.game) ? 'won' : 'hint', textContent: finished.has(t.game) ? '✓ Won since' : t.result === 'lost' ? 'you lost' : 'drawn' }));
    })),
    more > 0 && upsell(`${plural(more, 'more position')} like this with Premium.`));
}

function clocks(r) {
  const c = r.clock;
  if (!c) return null;
  const rate = k => c[k].moves ? `${(100 * c[k].slips / c[k].moves).toFixed(1)} per 100 moves` : '–';
  const few = c.low.moves < 100;
  return section('Time trouble', table(['', 'Moves', 'Big mistakes'], [
    ['With time on the clock', c.calm.moves, rate('calm')], ['In your last tenth of the time', c.low.moves, rate('low')]]),
  line(`You lost ${plural(c.flagged, 'game')} on time.${few ? ' You were short of time too rarely to compare fairly.' : ''}`));
}

function repeats(r) {
  if (!r.repeats.length) return section('Opening mistakes you repeat', line('None in these games.', 'hint'));
  const most = limits().repeats, more = r.repeats.length - most;
  return section('Opening mistakes you repeat', el('ul', { className: 'moments' }, ...r.repeats.slice(0, Math.min(most, 12)).map(e => {
    const [id] = practisable([e]);
    return el('li', {}, el('span', {}, el('b', { textContent: `${(e.i >> 1) + 1}${e.i % 2 ? '…' : '.'} ${e.san}` }), ` in ${plural(e.times, 'game')} (${e.opening}). ${e.best} is better.`),
      row(button('See it', () => app.openGame(short(find(e.game)), e.i + 1), 'link'), id ? button('Practise', () => app.practise([id]), 'link') : ''));
  })), more > 0 && upsell(`${plural(more, 'more repeated mistake')} with Premium.`));
}

function trend(records) {
  if (!isPremium()) return section('Progress', upsell('Premium compares your newest games with the ones before.'));
  const half = Math.floor(records.length / 2);
  if (half < 10) return section('Progress', line(`This needs 20 studied games. You have ${records.length}.`, 'hint'));
  const [now, before] = [summarise(records.slice(0, half)), summarise(records.slice(half, 2 * half))];
  const pair = f => [f(before), f(now)];
  return section('Progress', table(['', `${half} games before`, `Newest ${half}`], [
    ['Accuracy', ...pair(r => fixed(r.me.accuracy))],
    ['Big mistakes per game', ...pair(r => fixed(r.me.slips / r.games))],
    ['Winning positions won', ...pair(r => share(r.me.kept, r.me.ahead))],
    ['Games won', ...pair(r => `${Math.round(100 * r.won / r.games)}%`)]]));
}

const scope = r => el('div', { className: 'scope' }, !isPremium() ? upsell(foe ? `This covers your last ${plural(r.games, 'game')} against ${foe}. Premium looks at up to 500.` : `This covers your last ${r.games} games. Premium looks at the last 100 to 500, which shows habits more reliably.`)
  : games.length < limits().games ? line(foe ? `${plural(games.length, 'game')} against ${foe} found.` : `You asked for ${limits().games} games. ${games.length} were found, and all of them are included.`, 'hint') : '',
  line('The report uses a quicker look than a full analysis, so single moves can be judged a little differently there.', 'hint'));

export function showTab(name) {
  tab = name;
  draw();
  scrollTo(0, 0);
}

export function initReport(actions) {
  app = actions;
  $('report-stop').onclick = () => {
    if (!run) { halt = true; return; } // still looking for games
    stop();
    draw();
  };
  $('report-versus').onsubmit = e => {
    e.preventDefault();
    const name = $('report-foe').value.trim().replace(/^@/, '');
    if (name) openReport('overview', name);
  };
  $('report-all').onclick = () => openReport('overview', '');
  document.querySelectorAll('[data-report]').forEach(b => { b.onclick = () => showTab(b.dataset.report); });
  $('report-speed').onchange = () => openReport();
  $('report-fresh').onclick = draw;
  $('share-totals').checked = sharesTotals();
  $('share-totals').onchange = e => shareTotals(e.target.checked);
  $('report-size').onchange = e => {
    const n = +e.target.value;
    if (n > FREE_GAMES) store.set('reportSize', n);
    isPremium() || n === FREE_GAMES ? openReport() : openPremium();
  };
}
