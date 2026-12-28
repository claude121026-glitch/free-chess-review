import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const at = p => new URL(`../public/${p}`, import.meta.url);
const js = readdirSync(at('js')).filter(f => f.endsWith('.js')).map(f => `js/${f}`);

test('every app file is kept by the service worker and preloaded by the page', () => {
  let kept;
  const self = { registration: { scope: 'https://x/' }, addEventListener() {} };
  new Function('self', 'give', readFileSync(at('sw.js'), 'utf8') + ';give(APP);')(self, a => { kept = a.map(u => u.slice(10)); });
  const page = readFileSync(at('index.html'), 'utf8');
  const preloaded = [...page.matchAll(/modulepreload" href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual([...preloaded].sort(), [...js, 'vendor/chess.js'].sort());
  for (const f of preloaded) assert.ok(kept.includes(f), f);
  for (const f of kept) assert.ok(existsSync(at(f)), f);
});
