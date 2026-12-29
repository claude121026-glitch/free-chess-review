// Free and Premium: what each includes, today's counters, and the page that compares them.
import { $, button, el, store } from './dom.js';
import { dayNumber } from './puzzle-core.js';

/** How many games a report can cover. */
export const FREE_GAMES = 10, SIZES = [100, 200, 300, 500];

/** Premium isn't sold yet, so it is a switch in this browser. Selling it needs accounts and a check on a server. */
export const isPremium = () => store.get('premium', false) === true;
export const limits = () => isPremium() ? { games: store.get('reportSize', 100), choices: Infinity, finish: Infinity, repeats: Infinity } : { games: FREE_GAMES, choices: 5, finish: 1, repeats: 1 };

const ROWS = [
  ['Game analysis, engine lines and coach comments', 'Unlimited', 'Unlimited'],
  ['Puzzles, Puzzle Sprint, your own mistakes', 'Unlimited', 'Unlimited'],
  ['Opening lines and games against Stockfish', 'All', 'All'],
  ['My report', `Last ${FREE_GAMES} games`, 'Your choice of the last 100 to 500 games'],
  ['Which move? (choose between two moves from your games)', '5 a day', 'Unlimited'],
  ['Winning positions to play again', '1', 'All of them'],
  ['Opening mistakes you keep repeating', 'The costliest one', 'All of them'],
  ['Progress over time', '–', 'Yes'],
  ["Today's training, chosen from your report", '–', 'Yes'],
];

/** What the player has done today: {mine, theme, choice, line, finish}. */
export function doneToday() {
  const t = store.get('today', {});
  return t.day === dayNumber() ? t : { day: dayNumber() };
}
export function bump(id) {
  const t = doneToday();
  store.set('today', { ...t, [id]: (t[id] ?? 0) + 1 });
}

let show = () => {};
export const openPremium = () => show();
/** One line saying what Premium adds here, with the way to it. */
export const upsell = text => el('p', { className: 'upsell' }, `${text} `, button('See Premium', openPremium, 'link'));

export function drawPremium() {
  const on = isPremium();
  $('premium-rows').replaceChildren(...ROWS.map(([what, free, paid]) =>
    el('tr', {}, el('th', { scope: 'row', textContent: what }), el('td', { textContent: free }), el('td', { textContent: paid }))));
  $('premium-state').textContent = on ? 'Premium is on in this browser.' : "Premium isn't on sale yet. While it is being tested, you can switch it on for free.";
  $('premium-switch').textContent = on ? 'Switch Premium off' : 'Switch Premium on';
  $('premium-switch').className = on ? '' : 'primary';
}

export function initPlan(onShow) {
  show = onShow;
  $('premium-switch').onclick = () => { store.set('premium', !isPremium()); drawPremium(); };
}
