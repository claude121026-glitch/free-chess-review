import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestDelete, onRequestGet, onRequestPost } from '../functions/api/people.js';

/** The same table in memory, with the few D1 calls the page uses. */
function site() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0002_people.sql', import.meta.url), 'utf8'));
  const prepare = (sql, args = []) => ({ bind: (...a) => prepare(sql, a), run: async () => db.prepare(sql).run(...args), all: async () => ({ results: db.prepare(sql).all(...args) }) });
  const env = { STATS_KEY: 'secret', DB: { prepare } }, url = 'https://chess.test/api/people';
  const ask = (handler, method) => async (body, headers = {}) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return (await handler({ env, request: new Request(url, { method, body: text, headers: { Origin: 'https://chess.test', 'Content-Length': String(text.length), ...headers } }) })).status;
  };
  const read = key => onRequestGet({ env, request: new Request(url, { headers: key ? { Authorization: `Bearer ${key}` } : {} }) });
  return { db, env, post: ask(onRequestPost, 'POST'), del: ask(onRequestDelete, 'DELETE'), read, list: async () => (await read('secret')).json() };
}
const token = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('a shared name is listed with its reports, and one person on two devices is one line', async () => {
  const s = site();
  assert.equal(await s.post({ token: token(1), site: 'chesscom', user: 'Test_Player' }), 204);
  assert.equal(await s.post({ token: token(2), site: 'chesscom', user: 'test_player' }), 204);
  await s.post({ token: token(1) });
  await s.post({ token: token(2) });
  await s.post({ token: token(9) }); // not shared: nothing to add to
  const list = await s.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].reports, 2);
  assert.equal('token' in list[0], false);
});

test('only the token takes a name back', async () => {
  const s = site();
  await s.post({ token: token(1), site: 'lichess', user: 'someone' });
  await s.del({ token: token(2) });
  assert.equal((await s.list()).length, 1);
  assert.equal(await s.del({ token: token(1) }), 204);
  assert.deepEqual(await s.list(), []);
});

test('bad messages and other sites save nothing', async () => {
  const s = site(), good = { token: token(1), site: 'lichess', user: 'someone' };
  for (const bad of [{ ...good, token: 'x' }, { ...good, user: '<img src=x>' }, { ...good, user: 5 }, { ...good, site: 'toString' }, { token: token(1), site: 'lichess' }, 'junk', 'null']) assert.equal(await s.post(bad), 400, JSON.stringify(bad));
  assert.equal(await s.post(good, { Origin: 'https://other.test' }), 403);
  assert.equal(await s.post({ ...good, more: 'x'.repeat(200) }), 413);
  assert.deepEqual(await s.list(), []);
});

test('the names need the key, old ones go, and a flood is stopped', async () => {
  const s = site();
  assert.equal((await s.read()).status, 401);
  assert.equal((await s.read('wrong')).status, 401);
  s.db.exec(`INSERT INTO people VALUES ('old', 'lichess', 'longgone', '2020-01-01', '2020-01-01', 3)`);
  for (let i = 0; i < 500; i++) await s.post({ token: token(i), site: 'lichess', user: `p${i}x` });
  assert.equal(await s.post({ token: token(999), site: 'lichess', user: 'late' }), 429);
  assert.equal((await s.list()).some(p => p.user === 'longgone'), false);
  delete s.env.STATS_KEY;
  assert.equal((await s.read('undefined')).status, 401);
});
