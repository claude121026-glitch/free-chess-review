import test from 'node:test';
import assert from 'node:assert/strict';
import { CAUSES } from '../public/js/report-core.js';
import { cardFor, stepFor } from '../public/js/share.js';

const phases = [{ id: 'opening', me: 79.7 }, { id: 'middlegame', me: 84 }, { id: 'endgame', me: null }];
const report = (id, me, them) => ({ games: 10, won: 6, lost: 2, leak: { id, me, them } });

test('the share picture says what the report found, without names', () => {
  const c = cardFor(report('tactic', 10, 2), phases);
  assert.equal(c.headline, 'I keep walking into tactics.');
  assert.deepEqual(c.rows.map(r => r.n), [10, 2]);
  assert.deepEqual(c.accuracy, [{ label: 'Opening', value: '80' }, { label: 'Middlegame', value: '84' }]);
  assert.match(c.text, /^I keep walking into tactics\. 10 times in my last 10 chess games\. My opponents: twice\./);
  assert.equal(cardFor(report('hung', 3, 0), phases, { speed: 'blitz', newest: false }).scope, '10 of my recent blitz chess games');
  assert.match(cardFor(report('hung', 3, 0), phases).text, /My opponents: never\./);
});

test('something that happened once or twice is not called a habit', () => {
  for (const id of Object.keys(CAUSES)) {
    assert.match(cardFor(report(id, 3, 1), phases).headline, /^I keep /);
    assert.match(cardFor(report(id, 1, 0), phases).headline, /^My weak spot: /);
  }
  assert.match(cardFor({ ...report(), leak: null }, phases).headline, /^No big mistakes in 10 games/);
});

test('a rank always has room for the longer row', () => {
  assert.deepEqual([0, 1, 12, 13, 25, 130, 900].map(stepFor), [1, 1, 1, 2, 5, 20, 100]);
  for (let n = 1; n < 3000; n += 7) assert.ok(Math.round(n / stepFor(n)) <= 12, String(n));
});
