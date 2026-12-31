// The report without any screen code: what one game says about a player, and what many games add up to.
import { weakMoves } from './explain.js';
import { owedAt } from './material.js';
import { STARTS } from './setup.js';
import { ERRORS, epd, phases, pvToSan, topScore, toUci, whatWentWrong, winChance } from './review.js';

export const VERSION = 4;      // of a studied game; older ones are studied again
export const BIG = 10;         // win chance a move has to lose to count as a big mistake
const EARLY = 24;              // half-moves that count as the opening for repeated mistakes
const EARLY_LOSS = 5;
const WINNING = 80;

export const CAUSES = {
  hung: { label: 'Leaving a piece to be taken', tip: 'Before you let go of a piece, check what your opponent can capture.', theme: 'hangingPiece' },
  mate: { label: 'Allowing checkmate', tip: "Look at every check your opponent has before you play.", theme: 'mateIn2' },
  tactic: { label: 'Walking into a tactic', tip: 'Before you move, look for forks, pins and captures your opponent would get in the next few moves.', theme: 'defensiveMove' },
  missed: { label: 'Missing a win of material or mate', tip: 'When your opponent moves, ask what that move stopped protecting.', theme: 'fork' },
  opening: { label: 'Going wrong in the opening', tip: 'Practise the positions you get most often until the moves come by themselves.', theme: 'opening' },
  endgame: { label: 'Slipping in the endgame', tip: 'With few pieces left, bring your king forward and count pawn races.', theme: 'endgame' },
  other: { label: 'Weak plans in the middlegame', tip: 'Nothing was lost at once, but the position got worse. Before a quiet move, find your least useful piece and improve it.', theme: 'quietMove' },
};
const KINDS = { mate: 'mate', hung: 'hung', tactic: 'tactic', missed: 'missed', missedMate: 'missed' };

/** What a big mistake comes down to. Losing or missing material within a few moves counts before the part of the game it happened in. */
const causeOf = (moves, i, phase, evals) => KINDS[whatWentWrong(moves[i], evals[i], evals[i + 1], owedAt(moves, i)).kind]
  ?? (i < 20 ? 'opening' : phase === 'endgame' ? 'endgame' : 'other');

const seconds = clock => clock?.split(':').reduce((t, x) => t * 60 + +x, 0);
const for_ = (win, color) => color === 'w' ? win : 100 - win;

/** Positions a quick look isn't enough for: both ends of any move that seems to lose something. */
export function doubtful(moves, evals, checked) {
  const wins = evals.map(e => winChance(topScore(e))), out = new Set();
  moves.forEach((m, i) => {
    const loss = for_(wins[i], m.color) - for_(wins[i + 1], m.color);
    if (loss < (i < EARLY ? EARLY_LOSS - 1 : BIG - 2) || toUci(m) === evals[i].lines[0]?.pv[0] && checked.has(i)) return;
    for (const p of [i, i + 1]) if (!checked.has(p) && !evals[p].over) out.add(p);
  });
  return [...out];
}

/** Boils a reviewed game down to the facts a report needs. */
export function studyGame(game, review, evals) {
  const { moves, mine } = game, wins = review.wins, at = phases(moves.map(m => m.before));
  const base = +(game.pgn.match(/\[TimeControl "(\d+)[+"]/)?.[1] ?? 0);
  const theirs = mine === 'w' ? 'b' : 'w', winner = { '1-0': 'w', '0-1': 'b' }[game.result];
  const sides = { [mine]: { slips: [], early: [] }, [theirs]: { slips: [] } };
  const clock = { calm: [0, 0], low: [0, 0] }; // [moves, big mistakes]

  moves.forEach((m, i) => {
    const r = review.moves[i], big = r.loss >= BIG && ERRORS.concat('inaccuracy').includes(r.cls);
    if (big) {
      const cause = causeOf(moves, i, at[i], evals);
      sides[m.color].slips.push({ i, cause, loss: Math.round(r.loss), san: m.san, best: r.bestSan });
    }
    if (m.color !== mine) return;
    if (i < EARLY && r.loss >= EARLY_LOSS) sides[mine].early.push({ i, key: epd(m.before), san: m.san, best: r.bestSan, loss: Math.round(r.loss) });
    const left = i < 2 ? base : seconds(game.clocks[i - 2]);
    if (base && left != null) {
      const c = clock[left < base / 10 ? 'low' : 'calm'];
      c[0]++;
      if (big) c[1]++;
    }
  });

  /** Was `color` clearly winning for two positions running, and where was their last such turn? */
  const winning = color => {
    const good = wins.map(w => for_(w, color) >= WINNING);
    if (!good.some((g, i) => g && good[i + 1])) return null;
    return { won: winner === color, last: moves.findLastIndex((m, i) => m.color === color && good[i]) };
  };
  const weak = weakMoves(game, review, evals), endAt = at.indexOf('endgame');
  const share = p => [mine, theirs].map(c => review.phases[p][c]);
  const starts = color => Object.fromEntries(Object.keys(STARTS).map(id => [id, weak.filter(e => e.c === color && e.o?.start === id).length]));
  const summary = color => ({ starts: starts(color), accuracy: review.accuracy[color], ahead: winning(color), slips: sides[color].slips });
  return {
    name: review.opening.replace(/^[A-E]\d\d /, '') || 'Other openings', sans: moves.slice(0, 24).map(m => m.san).join(' '),
    weak: weak.filter(e => e.c === mine).filter((e, n) => n < 16 || e.o), foe: weak.filter(e => e.c === theirs && e.p === 'opening').slice(0, 4),
    phases: { opening: share('opening'), middlegame: share('middlegame'), endgame: share('endgame') },
    end: endAt < 0 ? null : { i: endAt, type: endingType(moves[endAt].before), win: Math.round(for_(wins[endAt], mine)) },
    v: VERSION, id: game.id, mine, opening: review.opening.split(':')[0].replace(/^[A-E]\d\d /, '') || 'Other openings',
    result: !winner ? 'drew' : winner === mine ? 'won' : 'lost',
    me: summary(mine), them: summary(theirs), early: sides[mine].early,
    after: moves.length > 20 ? Math.round(for_(wins[20], mine)) : null,
    clock: base ? clock : null,
    flagged: winner === theirs && /\[Termination "[^"]*(on time|time forfeit)/i.test(game.pgn),
  };
}

const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
const mean = list => list.length ? sum(list, x => x) / list.length : null;
const groups = (list, key) => {
  const out = new Map();
  for (const x of list) {
    const k = key(x);
    out.has(k) ? out.get(k).push(x) : out.set(k, [x]);
  }
  return [...out.values()];
};

/** Adds up studied games, newest first. */
export function summarise(studied) {
  const side = who => ({
    accuracy: mean(studied.map(g => g[who].accuracy).filter(a => a != null)),
    ahead: studied.filter(g => g[who].ahead).length,
    kept: studied.filter(g => g[who].ahead?.won).length,
    slips: sum(studied, g => g[who].slips.length),
  });
  const causes = Object.keys(CAUSES).map(id => {
    const of = who => studied.flatMap(g => g[who].slips.filter(s => s.cause === id).map(s => ({ ...s, game: g.id })));
    const me = of('me'), them = of('them');
    return { id, me: me.length, them: them.length, cost: sum(me, s => s.loss), extra: me.length - them.length, examples: me.sort((a, b) => b.loss - a.loss) };
  }).sort((a, b) => b.me - a.me || b.cost - a.cost);
  // Everyone at a level shares some mistakes. The leak is what this player does most beyond that.
  const leak = causes.filter(c => c.me).sort((a, b) => Math.max(0, b.extra) - Math.max(0, a.extra) || b.cost - a.cost)[0] ?? null;

  const starts = Object.keys(STARTS).map(id => ({
    id, me: sum(studied, g => g.me.starts?.[id] ?? 0), them: sum(studied, g => g.them.starts?.[id] ?? 0),
    examples: studied.flatMap(g => (g.weak ?? []).filter(e => e.o?.start === id).map(e => ({ ...e, game: g.id }))).sort((a, b) => b.loss - a.loss),
  })).sort((a, b) => b.me - a.me || sum(b.examples, e => e.loss) - sum(a.examples, e => e.loss));

  const timed = studied.filter(g => g.clock);
  const clock = k => ({ moves: sum(timed, g => g.clock[k][0]), slips: sum(timed, g => g.clock[k][1]) });
  const openings = groups(studied, g => g.mine + g.opening).map(list => ({
    name: list[0].opening, side: list[0].mine, games: list.length,
    score: Math.round(100 * mean(list.map(g => ({ won: 1, drew: .5, lost: 0 })[g.result]))),
    after: mean(list.map(g => g.after).filter(x => x != null)),
  })).sort((a, b) => b.games - a.games || a.score - b.score);
  const repeats = groups(studied.flatMap(g => g.early.map(e => ({ ...e, game: g.id, opening: g.opening, side: g.mine }))), e => `${e.key} ${e.san}`)
    .map(list => ({ ...list[0], times: new Set(list.map(e => e.game)).size, loss: Math.round(mean(list.map(e => e.loss))) }))
    .filter(r => r.times > 1).sort((a, b) => b.times * b.loss - a.times * a.loss);
  const count = result => studied.filter(g => g.result === result).length;

  return {
    games: studied.length, won: count('won'), drew: count('drew'), lost: count('lost'),
    me: side('me'), them: side('them'), causes, starts, leak, repeats, openings,
    thrown: studied.filter(g => g.me.ahead && !g.me.ahead.won).map(g => ({ game: g.id, i: g.me.ahead.last, result: g.result })),
    clock: timed.length ? { games: timed.length, calm: clock('calm'), low: clock('low'), flagged: timed.filter(g => g.flagged).length } : null,
  };
}

/**
 * What one opponent's games say: the score with each colour, the opening that goes worst, what the opponent does wrong
 * most, and a few things to do about it, as {id, ...facts} for the screen to put in words. `leftOf(record)` gives the
 * share of the clock that was still there at the end, or null.
 */
export function headToHead(studied, leftOf = () => null) {
  const report = summarise(studied), few = 3;
  const side = c => {
    const list = studied.filter(g => g.mine === c), n = r => list.filter(g => g.result === r).length;
    return { games: list.length, won: n('won'), drew: n('drew'), lost: n('lost'), score: list.length ? scoreOf(list) : null };
  };
  const sides = { w: side('w'), b: side('b') };
  const often = report.openings.filter(o => o.games >= few), hard = [...often].sort((a, b) => a.score - b.score || b.games - a.games)[0];
  const theirs = report.causes.filter(c => c.them && c.id !== 'other').sort((a, b) => b.them - a.them)[0];
  const unused = studied.filter(g => g.result === 'lost').map(leftOf).filter(x => x != null).sort((a, b) => a - b), left = unused[unused.length >> 1];
  const lost = report.thrown.filter(t => t.result === 'lost').length;
  return { ...report, sides, advice: [
    report.leak && report.leak.me >= 2 && { id: 'leak', cause: report.leak.id, times: report.leak.me },
    unused.length >= few && left >= .4 && { id: 'rushed', games: unused.length, left: Math.round(100 * left) },
    report.thrown.length >= 2 && { id: 'finish', times: report.thrown.length, lost, ahead: report.me.ahead },
    hard && hard.score < 50 && { id: 'opening', name: hard.name, side: hard.side, games: hard.games, score: hard.score, after: hard.after },
    theirs && theirs.them >= 2 && { id: 'theirs', cause: theirs.id, times: theirs.them },
  ].filter(Boolean) };
}

/** Three short jobs for today, aimed at what costs the player most. `saved` is how many of their mistakes are left to fix. */
export function planFor(report, saved) {
  const worst = report.leak;
  return [
    saved && { id: 'mine', goal: Math.min(5, saved), text: 'Fix mistakes from your own games' },
    worst && { id: 'theme', goal: 8, theme: CAUSES[worst.id].theme, text: `Puzzles for your weakest spot: ${CAUSES[worst.id].label.toLowerCase()}` },
    report.thrown.length && { id: 'finish', goal: 1, text: 'Win a position you let slip' },
    { id: 'line', goal: 2, text: 'Practise opening lines' },
  ].filter(Boolean).slice(0, 3);
}

/* ---------- Opening, middlegame, endgame ---------- */

export const PHASES = ['opening', 'middlegame', 'endgame'];
export const ENDINGS = { pawn: 'King and pawns', rook: 'Rooks', minor: 'Knights and bishops', queen: 'Queens', mixed: 'Rooks with a knight or bishop' };
export function endingType(fen) {
  const p = fen.split(' ')[0];
  return /q/i.test(p) ? 'queen' : !/[nbr]/i.test(p) ? 'pawn' : !/[nb]/i.test(p) ? 'rook' : !/r/i.test(p) ? 'minor' : 'mixed';
}

/** The share of the starting time a player had left at the end of a game, or null when the PGN doesn't say. */
export function clockLeft(pgn, side) {
  const base = +(pgn.match(/\[TimeControl "(\d+)[+"]/)?.[1] ?? 0), clocks = [...pgn.matchAll(/%clk ([\d:.]+)/g)].map(m => m[1]);
  const last = clocks.filter((_, i) => i % 2 === (side === 'w' ? 0 : 1)).at(-1);
  return base && last ? Math.min(1, seconds(last) / base) : null;
}

const scoreOf = list => Math.round(100 * mean(list.map(g => ({ won: 1, drew: .5, lost: 0 })[g.result])));
const present = list => list.filter(x => x != null);

/** One entry per part of the game, with the player beside their opponents, and which part costs them most against those opponents. */
export function byPhase(records) {
  const all = PHASES.map(id => {
    const had = records.filter(g => g.phases[id][0] != null), weak = records.flatMap(g => g.weak.filter(e => e.p === id).map(e => ({ ...e, game: g.id })));
    return { id, games: had.length, me: mean(present(had.map(g => g.phases[id][0]))), them: mean(present(had.map(g => g.phases[id][1]))), weak };
  });
  const seen = all.filter(p => p.games >= 3 && p.me != null && p.them != null);
  const worst = seen.reduce((a, b) => !a || b.me - b.them < a.me - a.them ? b : a, null);
  return { all, worst: worst && worst.weak.length ? worst.id : null };
}

/** Mistakes of one part of the game by the habit behind them, costliest first. `times` counts every one; `list` has each position once. */
export const bySkill = weak => groups(weak, e => e.k).map(list => ({ id: list[0].k, times: list.length, cost: sum(list, e => e.loss), list: together(list) }))
  .sort((a, b) => b.cost - a.cost);

export const byEnding = records => groups(records.filter(g => g.end), g => g.end.type).map(list => ({
  type: list[0].end.type, games: list.length, score: scoreOf(list), start: Math.round(mean(list.map(g => g.end.win))),
  accuracy: mean(present(list.map(g => g.phases.endgame[0]))), list,
})).sort((a, b) => b.games - a.games);

/** The same mistake in the same position counts once, with the number of games it happened in. */
const together = list => groups(list, e => `${epd(e.fen)} ${e.san}`).map(l => ({ ...l[0], times: new Set(l.map(e => e.game)).size }))
  .sort((a, b) => b.times * b.loss - a.times * a.loss);

/** The openings played most, each with the lines met most and the mistakes made most. */
export function topOpenings(records, most = 5) {
  return groups(records, g => g.mine + g.opening).sort((a, b) => b.length - a.length).slice(0, most).map(list => {
    const early = who => list.flatMap(g => g[who].filter(e => e.p === 'opening').map(e => ({ ...e, game: g.id })));
    return {
      id: list[0].mine + list[0].opening, name: list[0].opening, side: list[0].mine, games: list.length, score: scoreOf(list),
      after: mean(present(list.map(g => g.after))), accuracy: mean(present(list.map(g => g.phases.opening[0]))),
      lines: groups(list, g => g.name).sort((a, b) => b.length - a.length).slice(0, most).map(l => ownLine(l, list[0].mine)),
      mistakes: together(early('weak')).slice(0, most), gifts: together(early('foe')).slice(0, 3),
    };
  });
}

/** A line from the player's own games: as played up to the first mistake, then the right way on. */
function ownLine(list, side) {
  const slips = list.map(g => ({ g, e: g.weak.find(e => e.p === 'opening' && e.i < 24) }));
  const wrong = slips.filter(x => x.e).sort((a, b) => b.e.loss - a.e.loss)[0], from = wrong?.g ?? list[0], sans = from.sans.split(' ');
  const out = { id: `my-${side}-${from.name}`, family: from.opening, name: from.name.split(': ')[1] ?? 'Main line', side, games: list.length, score: scoreOf(list), slips: {}, fix: null };
  let moves = sans.slice(0, 14);
  if (wrong) {
    const { e } = wrong;
    moves = [...sans.slice(0, e.i), ...pvToSan(e.fen, e.pv, 6)];
    out.fix = e;
  }
  while (moves.length > 1 && (moves.length % 2 === 1) !== (side === 'w')) moves.pop(); // end on the player's own move
  return { ...out, moves: moves.join(' ') };
}
