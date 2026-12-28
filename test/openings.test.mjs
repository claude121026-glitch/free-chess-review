import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../public/vendor/chess.js';
import { LINES, OPENINGS, keyOf } from '../public/js/lines.js';
import { LEVELS, LineRun, ending, labelMove, nextLine, pickReply } from '../public/js/trainer-core.js';

const at = (line, key) => {
  const c = new Chess(), sans = line.moves.split(' ');
  let i = 0;
  while (keyOf(i) !== key && i < sans.length) c.move(sans[i++]);
  return { c, i, next: sans[i] };
};

test('every line is legal, ends on a trained move, and its notes and slips fit', () => {
  assert.equal(new Set(LINES.map(l => l.id)).size, LINES.length);
  for (const id of Object.keys(OPENINGS)) assert.ok(LINES.some(l => l.opening === id), id);
  for (const l of LINES) {
    const side = OPENINGS[l.opening].side, c = new Chess();
    for (const s of l.moves.split(' ')) assert.equal(c.move(s).san, s, l.id);
    assert.equal(c.history({ verbose: true }).at(-1).color, side, l.id);
    for (const key of Object.keys(l.notes)) assert.ok(key.endsWith(side) && at(l, key).next, `${l.id} note ${key}`);
    for (const [key, slips] of Object.entries(l.slips ?? {})) {
      const { c: pos, next } = at(l, key);
      assert.ok(key.endsWith(side) && next, `${l.id} slip ${key}`);
      for (const san of Object.keys(slips)) {
        assert.notEqual(san, next, l.id);
        assert.equal(pos.move(san).san, san, l.id);
        pos.undo();
      }
    }
  }
});

test('lines never teach two different moves in the same position, except the marked alternative', () => {
  const taught = new Map();
  for (const l of LINES) {
    const side = OPENINGS[l.opening].side, c = new Chess();
    for (const s of l.moves.split(' ')) {
      const fen = side + c.fen().split(' ').slice(0, 4).join(' ');
      if (c.turn() === side) taught.set(fen, (taught.get(fen) ?? new Map()).set(s, l.id));
      c.move(s);
    }
  }
  const clashes = [...taught.values()].filter(m => m.size > 1).map(m => [...m.keys()].sort().join(' '));
  assert.deepEqual(clashes, ['Nc6 exf4']); // the King's Gambit trap
});

test('a run plays both sides, refuses wrong moves and counts one mistake per position', () => {
  const line = LINES.find(l => l.id === 'bs-nc3'), run = new LineRun(line, 'b');
  while (run.key !== '4b') run.advance();
  assert.ok(run.mine);
  const fen = run.chess.fen();
  const wrong = run.play({ from: 'c6', to: 'd4' });
  assert.equal(wrong.ok, false);
  assert.match(wrong.text, /4\.\.\.Nf6/);
  assert.match(run.play({ from: 'a7', to: 'a6' }).text, /a6 isn't/);
  assert.equal(run.chess.fen(), fen);
  assert.equal(run.mistakes, 1);
  assert.equal(run.play({ from: 'g8', to: 'f6' }).ok, true);
  assert.match(run.note, /attacks e4/);
  while (!run.done) run.advance();
  assert.equal(run.mine, false);
  assert.equal(run.expected, null);
});

test('Stockfish plays the best move at full strength and worse ones more often at weaker levels', () => {
  const white = [{ cp: 50, pv: ['a'] }, { cp: 0, pv: ['b'] }, { cp: -150, pv: ['c'] }, { mate: -2, pv: ['d'] }];
  assert.equal(pickReply(white, 'w', 0), 'a');
  let last = 1;
  for (const { slack } of Object.values(LEVELS).reverse()) {
    let hits = 0;
    for (let i = 0; i < 1000; i++) if (pickReply(white, 'w', slack, () => i / 1000) === 'a') hits++;
    assert.ok(hits / 1000 <= last);
    last = hits / 1000;
  }
  assert.ok(last > .3 && last < .8);
  // It never walks into mate when it has something else.
  for (let i = 0; i < 1000; i++) assert.notEqual(pickReply(white, 'w', 160, () => i / 1000), 'd');
  // Black wants the low score.
  assert.equal(pickReply([{ cp: -80, pv: ['x'] }, { cp: 900, pv: ['y'] }], 'b', 12, () => .999), 'x');
});

test('practice goes to unseen lines, then unknown ones, then the oldest', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(nextLine(list, {}).id, 'a');
  assert.equal(nextLine(list, {}, 'a').id, 'b');
  assert.equal(nextLine(list, { a: { known: true, t: 1 }, b: { known: false, t: 9 }, c: { known: true, t: 2 } }).id, 'b');
  assert.equal(nextLine(list, { a: { known: true, t: 3 }, b: { known: true, t: 9 }, c: { known: true, t: 2 } }).id, 'c');
});

test('a bad move with an opening name is not called a book move', () => {
  const c = new Chess(), book = { any: 1 };
  c.move('f3'); c.move('e5');
  const m = c.move('g4'), key = m.after.split(' ').slice(0, 4).join(' ');
  const before = { lines: [{ cp: -80, pv: ['b1c3'] }, { cp: -90, pv: ['e2e4'] }] };
  book[key] = "Fool's Mate";
  assert.equal(labelMove(m, before, { lines: [{ mate: -1, pv: ['d8h4'] }] }, book).cls, 'blunder');
  assert.equal(labelMove(m, before, { lines: [{ cp: -85, pv: ['d8h4'] }] }, book).cls, 'book');
});

test('endings name the winner', () => {
  const c = new Chess();
  ['f3', 'e5', 'g4', 'Qh4#'].forEach(m => c.move(m));
  assert.deepEqual(ending(c, 'b'), { title: 'Checkmate. You won!', result: '0-1' });
  assert.equal(ending(c, 'w').title, 'Checkmate. Stockfish won.');
  const d = new Chess();
  ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'].forEach(m => d.move(m));
  assert.ok(d.isGameOver() && /three times/.test(ending(d, 'w').title));
});
