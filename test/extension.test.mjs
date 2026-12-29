import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const at = p => new URL(`../extension/${p}`, import.meta.url);
const gameLink = new Function(readFileSync(at('link.js'), 'utf8') + ';return gameLink;')();
const SITE = 'https://free-chess-review.pages.dev/';

test('game pages become links to the site', () => {
  for (const [address, hash] of [
    ['/game/live/191159598424?username=someone', 'live/191159598424'],
    ['/game/191159598424', 'live/191159598424'],
    ['/game/daily/812?move=3', 'daily/812'],
    ['/live/game/191159598424', 'live/191159598424'],
    ['/daily/game/812', 'daily/812'],
    ['/analysis/game/live/12?flip=true', 'live/12'],
    ['/de/game/live/12', 'live/12'],
  ]) assert.equal(gameLink('https://www.chess.com' + address), `${SITE}#game=${hash}`);
});

test('other pages do not', () => {
  for (const address of ['https://www.chess.com/home', 'https://www.chess.com/play/online', 'https://www.chess.com/games/archive/x',
    'https://www.chess.com/game/computer/5', 'https://example.com/game/live/12', 'chrome://extensions/']) assert.equal(gameLink(address), null, address);
});

test('the manifest asks for little and its files exist', () => {
  const m = JSON.parse(readFileSync(at('manifest.json'), 'utf8'));
  assert.deepEqual(m.permissions, ['activeTab']);
  assert.equal(m.host_permissions, undefined);
  assert.ok(m.description.length <= 132);
  for (const f of [...Object.values(m.icons), m.background.service_worker, ...m.content_scripts[0].js]) assert.ok(existsSync(at(f)), f);
});
