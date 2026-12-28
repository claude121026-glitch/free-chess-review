// Plays every bundled puzzle to the end. Split into parts because node runs test files in parallel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Attempt, BANDS, fromRow } from '../public/js/puzzle-core.js';

export const PARTS = 3;
export function solveAll(part) {
  test(`every bundled puzzle can be solved (part ${part + 1} of ${PARTS})`, () => {
    for (const band of BANDS.filter((_, i) => i % PARTS === part)) {
      for (const p of JSON.parse(readFileSync(new URL(`../public/puzzles/${band}.json`, import.meta.url))).map(fromRow)) {
        const a = new Attempt(p);
        a.advance();
        assert.equal(a.chess.turn(), a.color, p.id);
        let result;
        while (!a.solved) {
          const u = a.expected;
          result = a.play({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
          if (result === 'right') a.advance();
        }
        assert.equal(result, 'solved', p.id);
      }
    }
  });
}
