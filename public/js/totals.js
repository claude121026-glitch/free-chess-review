// Adds what a report found to the site's totals: how often each kind of mistake happens at each level.
// No username, game, date or id for the visitor is sent. The player can turn it off under the report.
import { counted } from './count.js';
import { store } from './dom.js';
import { VERSION } from './report-core.js';

const MOST = 10; // games of one report, so a player with hundreds doesn't outweigh the rest

/** Rating groups of 200 points: 1259 is 1200. Null without a rating. */
export function levelOf(ratings) {
  const known = ratings.map(Number).filter(r => r > 0).sort((a, b) => a - b);
  return known.length ? Math.min(3000, Math.floor(known[known.length >> 1] / 200) * 200) : null;
}

/** Studied games as numbers to add: {id: n}. */
export function addsFor(records) {
  const add = {}, more = (id, n = 1) => { if (n > 0) add[id] = (add[id] ?? 0) + n; };
  for (const g of records) {
    more('games');
    more(g.result);
    if (g.flagged) more('flagged');
    for (const who of ['me', 'them']) for (const s of g[who].slips) more(`${who}:${s.cause}`);
    for (const [id, [mine, theirs]] of Object.entries(g.phases)) {
      if (mine == null || theirs == null) continue;
      more(`phase:${id}`);
      more(`mine:${id}`, Math.round(mine));
      more(`theirs:${id}`, Math.round(theirs));
    }
    for (const [id, [moves, slips]] of Object.entries(g.clock ?? {})) { more(`${id}:moves`, moves); more(`${id}:slips`, slips); }
    more(`played:${g.mine}:${g.opening}`);
    more(`points:${g.mine}:${g.opening}`, { won: 2, drew: 1, lost: 0 }[g.result]);
  }
  return add;
}

export const sharesTotals = () => store.get('totals', true);
export const shareTotals = on => store.set('totals', on);

/** `found` is [{site, rating, record}] of games studied for the first time, so no game is added twice. */
export function addTotals(found) {
  if (!counted() || !sharesTotals()) return;
  for (const site of new Set(found.map(f => f.site))) {
    const some = found.filter(f => f.site === site).slice(0, MOST), level = levelOf(some.map(f => f.rating));
    if (level == null) continue;
    const add = addsFor(some.map(f => f.record));
    if (!store.get('added', false)) add.people = 1;
    store.set('added', true);
    fetch(new URL('../api/totals', import.meta.url), { method: 'POST', body: JSON.stringify({ site, level, v: VERSION, add }), keepalive: true }).catch(() => {});
  }
}
