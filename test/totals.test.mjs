import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestGet, onRequestPost } from '../functions/api/totals.js';
import { addsFor, levelOf } from '../public/js/totals.js';

function site() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0003_totals.sql', import.meta.url), 'utf8'));
  const prepare = (sql, args = []) => ({ bind: (...a) => prepare(sql, a), run: async () => db.prepare(sql).run(...args), all: async () => ({ results: db.prepare(sql).all(...args) }) });
  const env = { STATS_KEY: 'secret', DB: { prepare } }, url = 'https://chess.test/api/totals';
  const post = async (body, headers = {}) => {
    const text = JSON.stringify(body);
    return (await onRequestPost({ env, request: new Request(url, { method: 'POST', body: text, headers: { Origin: 'https://chess.test', 'Content-Length': String(Buffer.byteLength(text)), ...headers } }) })).status;
  };
  const read = key => onRequestGet({ env, request: new Request(url, { headers: key ? { Authorization: `Bearer ${key}` } : {} }) });
  return { env, post, read, list: async () => (await read('secret')).json() };
}
const side = causes => ({ slips: causes.map(cause => ({ cause })) });
const game = (over = {}) => ({ id: 'g1', result: 'won', mine: 'w', opening: 'Sicilian Defense', me: side(['tactic', 'tactic', 'hung']), them: side(['mate']), flagged: false,
  phases: { opening: [80.4, 70], middlegame: [90, 60.6], endgame: [null, null] }, clock: { calm: [30, 2], low: [0, 0] }, ...over });

test('games become numbers, with nothing that points to a player or a game', () => {
  const add = addsFor([game(), game({ id: 'g2', result: 'lost', clock: null })]);
  assert.deepEqual(add, { games: 2, won: 1, lost: 1, 'me:tactic': 4, 'me:hung': 2, 'them:mate': 2, 'phase:opening': 2, 'mine:opening': 160, 'theirs:opening': 140,
    'phase:middlegame': 2, 'mine:middlegame': 180, 'theirs:middlegame': 122, 'calm:moves': 30, 'calm:slips': 2, 'played:w:Sicilian Defense': 2, 'points:w:Sicilian Defense': 2 });
});

test('the level is the middle rating, in groups of 200', () => {
  assert.equal(levelOf([1259, '1210', 1900]), 1200);
  assert.equal(levelOf([150]), 0);
  assert.equal(levelOf([4000]), 3000);
  assert.equal(levelOf([null, undefined, '?']), null);
});

test('reports at one level add up, and every opening name is accepted', async () => {
  const s = site(), add = addsFor([game()]);
  assert.equal(await s.post({ site: 'chesscom', level: 1200, add }), 204);
  assert.equal(await s.post({ site: 'chesscom', level: 1200, add }), 204);
  assert.equal(await s.post({ site: 'lichess', level: 1200, add }), 204);
  assert.equal((await s.list()).find(t => t.site === 'chesscom' && t.id === 'me:tactic').n, 4);
  const book = JSON.parse(readFileSync(new URL('../public/js/openings.json', import.meta.url), 'utf8'));
  const names = [...new Set(Object.values(book).filter(Boolean).map(n => n.split(':')[0].replace(/^[A-E]\d\d /, '')))];
  assert.ok(names.length > 100);
  for (const name of [...names, 'Other openings']) assert.equal(await s.post({ site: 'lichess', level: 0, add: { games: 1, [`played:b:${name}`]: 1 } }), 204, name);
});

test('reports that judge moves in a new way start their own totals', async () => {
  const s = site(), good = { site: 'chesscom', level: 1200, add: { games: 1 } };
  assert.equal(await s.post(good), 204, 'a page from before this change');
  assert.equal(await s.post({ ...good, v: 4, add: { games: 3 } }), 204);
  assert.equal(await s.post({ ...good, v: 4, add: { games: 2 } }), 204);
  assert.deepEqual((await s.list()).map(t => [t.site, t.n]).sort(), [['chesscom', 1], ['chesscom/4', 5]]);
  for (const v of [null, 0, -1, 1.5, 100, '4', "4' --", {}]) assert.equal(await s.post({ ...good, v }), 400, JSON.stringify(v));
});

test('anything else is turned away', async () => {
  const s = site(), good = { site: 'chesscom', level: 1200, add: { games: 1 } };
  const bad = [null, {}, { ...good, site: 'x' }, { ...good, level: 1259 }, { ...good, level: '1200' }, { ...good, level: 1e9 }, { ...good, add: {} }, { ...good, add: { won: 1 } },
    { ...good, add: { games: 11 } }, { ...good, add: { games: 1, user: 1 } }, { ...good, add: { games: 1, won: -1 } }, { ...good, add: { games: 1, won: 1.5 } },
    { ...good, add: { games: 1, won: '1' } }, { ...good, add: { games: 1, 'calm:moves': 1e6 } }, { ...good, add: { games: 1, 'played:w:<img src=x>': 1 } }];
  for (const b of bad) assert.equal(await s.post(b), 400, JSON.stringify(b));
  assert.equal(await s.post(good, { Origin: 'https://other.test' }), 403);
  assert.equal(await s.post({ ...good, more: 'x'.repeat(3000) }), 413);
  assert.deepEqual(await s.list(), []);
  assert.equal((await s.read()).status, 401);
  assert.equal((await s.read('wrong')).status, 401);
  delete s.env.STATS_KEY;
  assert.equal((await s.read('undefined')).status, 401);
});
