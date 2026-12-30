// Every text for the games in games.json, in every reader's words, claim by claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Chess } from '../public/vendor/chess.js';
import { emptyEvals } from '../public/js/review.js';
import { checkGame } from './claims.mjs';

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')), book = read('../public/js/openings.json');
/** "34 e2e4 e7e5|#3 d1h5~g8f6": the engine's lines with their scores, and what it would play if the other side passed. */
const line = text => { const [score, ...pv] = text.split(' '); return { [score[0] === '#' ? 'mate' : 'cp']: +score.replace('#', ''), pv, depth: 15 }; };
const games = read('games.json').map(g => {
  const c = new Chess(), moves = g.moves.split(' ').map(san => c.move(san)), ends = emptyEvals([moves[0].before, ...moves.map(m => m.after)]);
  return { moves, evals: g.evals.map((text, i) => { const [lines, idle] = text.split('~'); return ends[i] ?? { depth: 15, lines: lines.split('|').map(line), ...(idle && { idle: idle.split(' ') }) }; }) };
});

test('every sentence about these games is true on the board', () => {
  for (const { moves, evals } of games) {
    const { texts, sentences, bad } = checkGame(moves, evals, book);
    assert.deepEqual(bad, []);
    assert.ok(texts >= 3 * moves.length && sentences > texts, `${texts} texts, ${sentences} sentences`);
  }
});

test('the check notices a wrong piece or square', () => {
  const PIECES = ['pawn', 'knight', 'bishop', 'rook', 'queen'];
  let n = 0, changed = 0;
  const wrong = text => {
    const spots = [...text.matchAll(/\b(?:pawn|knight|bishop|rook|queen)\b|(?<= on )[a-h][1-8]\b/g)], spot = spots[n++ % (spots.length || 1)];
    if (!spot) return text;
    changed++;
    const [word] = spot, other = PIECES.includes(word) ? PIECES[(PIECES.indexOf(word) + 1 + n % 4) % 5] : 'abcdefgh'[('abcdefgh'.indexOf(word[0]) + 1 + n % 7) % 8] + word[1];
    return text.slice(0, spot.index) + other + text.slice(spot.index + word.length);
  };
  const { moves, evals } = games[0], { bad } = checkGame(moves, evals, book, wrong), noticed = new Set(bad.map(b => b.replace(/".*/, ''))).size;
  assert.ok(changed > 100 && bad.length > .9 * changed, `${bad.length} of ${changed} noticed, in ${noticed} places`);
});
