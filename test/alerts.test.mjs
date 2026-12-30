import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestDelete, onRequestGet, onRequestPost } from '../functions/api/alerts.js';
import { alertFor, look, newGames, run } from '../alerts/worker.js';
import { encrypt, fromB64, sign, toB64 } from '../alerts/webpush.js';

const HERE = 'https://chess.test', FCM = 'https://fcm.googleapis.com/fcm/send/abc:123', KEYS = { p256dh: 'B' + 'a'.repeat(86), auth: 'c'.repeat(22) };
function site() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0005_alerts.sql', import.meta.url), 'utf8'));
  const prepare = (sql, args = []) => ({ bind: (...a) => prepare(sql, a), run: () => db.prepare(sql).run(...args), all: async () => ({ results: db.prepare(sql).all(...args) }) });
  const env = { STATS_KEY: 'secret', VAPID_KEY: '{}', DB: { prepare, batch: async list => list.map(s => s.run()) } };
  const ask = (how, method) => async (body, headers = {}) => {
    const text = JSON.stringify(body);
    return (await how({ env, request: new Request(HERE + '/api/alerts', { method, body: text, headers: { Origin: HERE, 'Content-Length': String(text.length), ...headers } }) })).status;
  };
  return { env, db, on: ask(onRequestPost, 'POST'), off: ask(onRequestDelete, 'DELETE'), rows: () => db.prepare('SELECT * FROM alerts ORDER BY user').all() };
}
const NOW = 1800000000;
const game = (id, ago, { me = 'win', them = 'resigned', user = 'Ann', other = 'Bob', time = '180', type = 'blitz', pgn = '1. e4 e5 5. d4 d5' } = {}) =>
  ({ url: `https://www.chess.com/game/${type === 'daily' ? 'daily' : 'live'}/${id}`, pgn, time_control: time, end_time: NOW - ago, rules: 'chess', time_class: type, white: { username: user, result: me }, black: { username: other, result: them } });
const list = (...games) => JSON.stringify({ games: games.toReversed() }); // Chess.com lists the oldest first
const chesscom = (text, etag = 'W/"1"') => async (url, { headers }) => headers['If-None-Match'] === etag ? new Response(null, { status: 304 }) : new Response(text, { headers: { etag } });

test('alerts are kept for exactly the players asked for, and go when turned off', async () => {
  const s = site();
  assert.equal(await s.on({ endpoint: FCM, ...KEYS, users: ['Ann', 'Cid'] }), 204);
  s.db.exec("UPDATE alerts SET last = 5, etag = 'x' WHERE user = 'Ann'");
  assert.equal(await s.on({ endpoint: FCM, ...KEYS, users: ['ann', 'Dee'] }), 204);
  assert.deepEqual(s.rows().map(r => [r.user, r.last === 5]), [['Ann', true], ['Dee', false]]);
  assert.equal(await s.off({ endpoint: FCM + '4' }), 204);
  assert.equal(s.rows().length, 2);
  assert.equal(await s.off({ endpoint: FCM }), 204);
  assert.equal(s.rows().length, 0);
});

test('only the alert services of browsers are taken, and only from the site itself', async () => {
  const s = site(), good = { endpoint: FCM, ...KEYS, users: ['Ann'] };
  for (const endpoint of ['http://fcm.googleapis.com/a', 'https://evil.test/a', 'https://fcm.googleapis.com.evil.test/a', 'https://evil.test/fcm.googleapis.com', 'https://a@fcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a', 'x', 5, 'https://fcm.googleapis.com/' + 'a'.repeat(1300)])
    assert.equal(await s.on({ ...good, endpoint }), 400, String(endpoint));
  for (const bad of [{ users: [] }, { users: ['a b'] }, { users: 'Ann' }, { users: Array(6).fill('Ann') }, { auth: 'c' }, { p256dh: '' }]) assert.equal(await s.on({ ...good, ...bad }), 400, JSON.stringify(bad));
  assert.equal(await s.on(good, { Origin: 'https://other.test' }), 403);
  assert.equal(await s.on(good, { 'Content-Length': '5000' }), 413);
  assert.equal(s.rows().length, 0);
  for (const endpoint of ['https://updates.push.services.mozilla.com/wpush/v2/a', 'https://web.push.apple.com/a', 'https://wns2-pn1p.notify.windows.com/w/?token=a']) assert.equal(await s.on({ ...good, endpoint }), 204, endpoint);
});

test('the numbers need the key and name nobody', async () => {
  const s = site();
  await s.on({ endpoint: FCM, ...KEYS, users: ['Ann', 'Cid'] });
  const read = key => onRequestGet({ env: s.env, request: new Request(HERE, { headers: { Authorization: `Bearer ${key}` } }) });
  assert.equal((await read('wrong')).status, 401);
  assert.deepEqual(await (await read('secret')).json(), { browsers: 1, players: 2 });
});

test('only the new end of a long list is read', () => {
  const text = list(game(3, 100), game(2, 5000), game(1, 90000));
  assert.deepEqual(newGames(text, NOW - 6000).map(g => g.end_time), [NOW - 100, NOW - 5000]);
  assert.deepEqual(newGames(text, NOW), []);
  assert.equal(newGames(text, 0).length, 3);
  assert.deepEqual(newGames('{"games":[]}', 0), []);
});

test('the alert says what happened and opens the last loss', () => {
  const lost = { me: 'checkmated', them: 'win' };
  assert.deepEqual(alertFor([game(3, 100, lost)], 'ann'), { title: 'You lost to Bob', body: 'Tap to see what went wrong.', game: 'live/3' });
  assert.equal(alertFor([game(3, 100)], 'Ann').title, 'You beat Bob');
  assert.equal(alertFor([game(3, 100)], 'Bob').title, 'You lost to Ann');
  assert.equal(alertFor([game(3, 100, { me: 'stalemate', them: 'stalemate' })], 'Ann').title, 'You drew with Bob');
  assert.deepEqual(alertFor([game(5, 100), game(4, 500, { ...lost, other: 'Cid' }), game(3, 900)], 'Ann'), { title: '3 games: 2 won, 1 lost', body: 'Tap to see what went wrong against Cid.', game: 'live/4' });
});

test('one alert after the last game of a sitting, and none for daily or barely started games', async () => {
  const row = { user: 'Ann', last: NOW - 9000, etag: null };
  const just = await look(row, NOW, chesscom(list(game(3, 60), game(2, 700))));
  assert.equal(just.alert, null, 'perhaps still playing');
  assert.equal(just.last, row.last);
  assert.ok(just.due > NOW && just.due <= NOW + 600 && just.etag === null);
  const later = await look(row, just.due, chesscom(list(game(3, 60), game(2, 700))));
  assert.equal(later.alert.title, '2 games: 2 won');
  assert.equal(later.last, NOW - 60);
  assert.equal((await look({ ...row, ...later }, just.due + 300, chesscom(list(game(3, 60), game(2, 700))))).alert, null, 'told only once');
  const rapid = await look(row, NOW, chesscom(list(game(3, 700, { time: '600', type: 'rapid' }))));
  assert.equal(rapid.alert, null, 'a long game gets a longer pause');
  for (const quiet of [{ type: 'daily', time: '1/86400' }, { pgn: '1. e4 e5' }]) {
    const r = await look(row, NOW, chesscom(list(game(3, 3000, quiet))));
    assert.deepEqual([r.alert, r.last], [null, NOW - 3000]);
  }
});

test('a run tells each browser, forgets the ones that are gone, and stops when Chess.com says so', async () => {
  const s = site(), told = [];
  for (const [endpoint, user] of [[FCM, 'Ann'], [FCM + 'gone', 'Ann'], [FCM + 'cid', 'Cid']]) await s.on({ endpoint, ...KEYS, users: [user] });
  s.db.exec(`UPDATE alerts SET last = ${NOW - 9000}`);
  const text = list(game(3, 3000)), get = chesscom(text);
  const tell = async (row, alert) => { told.push(alert.title); return row.endpoint.endsWith('gone') ? 410 : 201; };
  assert.deepEqual(await run(s.env, NOW, { get, tell }), { looked: 3, sent: 2 });
  assert.deepEqual(told.sort(), ['You beat Bob', 'You beat Bob', 'You lost to Ann']);
  assert.deepEqual(s.rows().map(r => r.endpoint), [FCM, FCM + 'cid']);
  assert.deepEqual(await run(s.env, NOW + 10, { get, tell }), { looked: 0, sent: 0 }, 'nobody is due yet');
  assert.equal((await run(s.env, NOW + 400, { get, tell })).sent, 0);
  let asked = 0;
  await run(s.env, NOW + 5000, { get: async () => { asked++; return new Response('', { status: 429 }); }, tell });
  assert.equal(asked, 1);
});

test('messages are encrypted as in the example of RFC 8291', async () => {
  const [x, y] = [[1, 33], [33, 65]].map(([a, b]) => toB64(fromB64('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8').slice(a, b)));
  const jwk = { kty: 'EC', crv: 'P-256', x, y }, curve = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = { publicKey: await crypto.subtle.importKey('jwk', jwk, curve, true, []), privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, curve, true, ['deriveBits']) };
  const body = await encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, pair, fromB64('DGv6ra1nlYgDCS1FRnbzlw'));
  assert.equal(toB64(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('the signature belongs to the key it names', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const [, head, signature, k] = (await sign(FCM, await crypto.subtle.exportKey('jwk', pair.privateKey), HERE)).match(/^vapid t=(.+)\.([\w-]+), k=([\w-]+)$/);
  assert.equal(k, toB64(await crypto.subtle.exportKey('raw', pair.publicKey)));
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, fromB64(signature), new TextEncoder().encode(head)));
  assert.equal(JSON.parse(atob(head.split('.')[1])).aud, 'https://fcm.googleapis.com');
});
