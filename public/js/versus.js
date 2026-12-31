// The parts of the report that only make sense against one opponent.
import { button, el } from './dom.js';
import { CAUSES } from './report-core.js';

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const colour = c => c === 'w' ? 'White' : 'Black';
const line = (text, className = '') => el('p', { textContent: text, className });

/** What to do about the opponent's own habit. */
const USE = {
  hung: 'After each of their moves, look at what you can take.', tactic: 'Look for forks, pins and captures on every move.', mate: 'Look at every check you have.',
  missed: 'So if you slip, play on: the punishment often does not come.', opening: 'Know your first moves well, and you can be ahead early.', endgame: 'So do not be afraid to trade pieces and play a long game.',
};

/** One piece of advice as {title, text, act: [label, action]}. */
export function tell(a, foe, go) {
  if (a.id === 'leak') return { title: CAUSES[a.cause].label, text: `This happened to you ${plural(a.times, 'time')} in these games. ${CAUSES[a.cause].tip}`, act: ['Practise it', () => go.theme(CAUSES[a.cause].theme)] };
  if (a.id === 'rushed') return { title: 'Use your clock', text: `In a typical loss to ${foe} you still had ${a.left}% of your time left. When a position gets sharp, or you are about to swap or attack something, stop and check it.` };
  if (a.id === 'finish') return { title: 'Finish the games you are winning',
    text: `You were clearly winning ${plural(a.ahead, 'game')} and did not win ${a.times} of them${a.lost ? ` (${a.lost} lost, ${a.times - a.lost} drawn)` : ''}. When you are ahead, trade pieces and look at every check ${foe} has.`, act: ['Play one again', go.finish] };
  if (a.id === 'opening') return { title: `Prepare the ${a.name} as ${colour(a.side)}`,
    text: `Your score is only ${a.score}% in ${plural(a.games, 'game')}.${a.after == null ? '' : a.after < 45 ? ' You are already worse after 10 moves, so learn the first moves better.' : ' The first 10 moves go fine, so the trouble starts after them.'}`, act: ['See the lines', go.openings] };
  return { title: `Use ${foe}'s weak spot`, text: `${foe} goes wrong most often by ${CAUSES[a.cause].label.toLowerCase()}: ${plural(a.times, 'time')} in these games. ${USE[a.cause]}` };
}

export function advice(report, foe, go) {
  if (!report.advice.length) return '';
  return el('section', { className: 'against' }, el('h2', { textContent: `How to do better against ${foe}` }), el('ol', { className: 'advice' }, ...report.advice.map(a => {
    const { title, text, act } = tell(a, foe, go);
    return el('li', {}, el('div', {}, el('b', { textContent: title }), el('span', { textContent: text })), act ? button(...act) : '');
  })));
}

export function sidesTable({ sides }) {
  return el('section', {}, el('h2', { textContent: 'With each colour' }), el('table', { className: 'facts' },
    el('thead', {}, el('tr', {}, ...['', 'Won', 'Drawn', 'Lost', 'Score'].map(t => el('th', { scope: 'col', textContent: t })))),
    el('tbody', {}, ...['w', 'b'].filter(c => sides[c].games).map(c => el('tr', {}, el('th', { scope: 'row', textContent: `As ${colour(c)}` }),
      ...[sides[c].won, sides[c].drew, sides[c].lost, `${sides[c].score}%`].map(t => el('td', { textContent: t }))))))
  , line('A draw counts as half a win.', 'hint'));
}

const TILE = { won: ['W', 'Won'], lost: ['L', 'Lost'], drew: ['D', 'Drawn'] };
const FIRST = 8;
export function gamesList(all, foe, go) {
  const item = ({ game, how, record }) => el('li', {}, el('span', { className: `result ${how}`, role: 'img', ariaLabel: TILE[how][1], textContent: TILE[how][0] }),
    el('div', {}, button(record?.opening ?? 'Open the game', () => go.open(game), 'link'),
      el('small', { textContent: [game.date?.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }), record?.mine && `as ${colour(record.mine)}`,
        record?.me && record.me.accuracy != null && `accuracy ${record.me.accuracy.toFixed(1)}`].filter(Boolean).join(', ') })));
  const list = el('ul', { className: 'met-games' }, ...all.slice(0, FIRST).map(item));
  const more = all.length > FIRST && button(`Show all ${all.length} games`, () => { list.append(...all.slice(FIRST).map(item)); more.remove(); }, 'link');
  return el('section', {}, el('h2', { textContent: `Your games against ${foe}` }), list, more);
}
