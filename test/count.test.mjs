import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestGet, onRequestPost } from '../functions/api/count.js';

/** The same table in memory, with the few D1 calls the counter uses. */
function site() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_uses.sql', import.meta.url), 'utf8'));
  const prepare = (sql, args = []) => ({ bind: (...a) => prepare(sql, a), run: () => db.prepare(sql).run(...args), all: async () => ({ results: db.prepare(sql).all(...args) }) });
  const env = { STATS_KEY: 'secret', DB: { prepare, batch: async list => list.map(s => s.run()) } };
  const url = 'https://chess.test/api/count';
  const post = async (body, headers = {}) => (await onRequestPost({ env, request: new Request(url, { method: 'POST', body, headers: { Origin: 'https://chess.test', 'Content-Length': String(body.length), ...headers } }) })).status;
  const read = key => onRequestGet({ env, request: new Request(url, { headers: key ? { Authorization: `Bearer ${key}` } : {} }) });
  const totals = async () => Object.fromEntries((await (await read('secret')).json()).uses.map(u => [u.id, u.n]));
  return { env, post, read, totals };
}

test('each use adds one to its own total for the day', async () => {
  const s = site();
  assert.equal(await s.post('review new active'), 204);
  assert.equal(await s.post('review'), 204);
  assert.equal(await s.post('puzzle puzzle'), 204);
  assert.deepEqual(await s.totals(), { active: 1, new: 1, puzzle: 1, review: 2 });
});

test('unknown words, long texts and other sites add nothing', async () => {
  const s = site();
  assert.equal(await s.post('review boogyman'), 400);
  assert.equal(await s.post(''), 400);
  assert.equal(await s.post('review '.repeat(20)), 413);
  assert.equal(await s.post('review', { Origin: 'https://other.test' }), 403);
  assert.deepEqual(await s.totals(), {});
});

test('the totals need the key, and stay closed when no key is set', async () => {
  const s = site();
  assert.equal((await s.read()).status, 401);
  assert.equal((await s.read('wrong')).status, 401);
  delete s.env.STATS_KEY;
  assert.equal((await s.read('undefined')).status, 401);
});
