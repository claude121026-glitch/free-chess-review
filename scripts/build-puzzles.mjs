// Picks well-tested puzzles from the Lichess puzzle database (CC0) into public/puzzles/<rating band>.json.
// Usage: node scripts/build-puzzles.mjs <lichess_db_puzzle.csv.zst, or just the first part of it>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { zstdDecompressSync } from 'node:zlib';
import { Chess } from '../public/vendor/chess.js';
import { BANDS, THEMES, bandOf } from '../public/js/puzzle-core.js';

const PER_BAND = 800, PER_THEME = 30;
const bands = new Map(BANDS.map(b => [b, { pool: [], n: 0 }]));

/** The file is a run of zstd frames, each preceded by a 12-byte skippable frame giving its length. */
function* readLines(path) {
  const file = readFileSync(path);
  let at = 0, rest = '';
  while (at + 12 <= file.length) {
    if (file.readUInt32LE(at) !== 0x184D2A50) throw new Error('Unexpected file layout');
    const end = at + 12 + file.readUInt32LE(at + 8);
    if (end > file.length) break; // partial download: drop the unfinished frame
    const lines = (rest + zstdDecompressSync(file.subarray(at + 12, end)).toString()).split('\n');
    rest = lines.pop();
    yield* lines;
    at = end;
  }
}

let rows = 0;
for (const line of readLines(process.argv[2])) {
  const f = line.split(',');
  if (f.length < 9 || f[0] === 'PuzzleId') continue;
  rows++;
  const [id, fen, moves, rating, deviation, popularity, plays, themes] = f;
  if (+deviation > 85 || +popularity < 88 || +plays < 400) continue;
  const known = themes.split(' ').filter(t => THEMES[t]);
  bands.get(bandOf(+rating)).pool.push({ id, fen, moves, rating: +rating, known });
}

const legal = p => {
  try {
    const c = new Chess(p.fen);
    for (const u of p.moves.split(' ')) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    return true;
  } catch { return false; }
};

mkdirSync(new URL('../public/puzzles/', import.meta.url), { recursive: true });
let bad = 0, total = 0;
for (const [band, { pool }] of bands) {
  const picked = new Set();
  for (const t of Object.keys(THEMES)) pool.filter(p => p.known.includes(t)).slice(0, PER_THEME).forEach(p => picked.add(p));
  for (const p of pool) { if (picked.size >= PER_BAND) break; picked.add(p); }
  const good = [...picked].filter(p => legal(p) || (bad++, false));
  total += good.length;
  writeFileSync(new URL(`../public/puzzles/${band}.json`, import.meta.url),
    JSON.stringify(good.map(p => [p.id, p.fen, p.moves, p.rating, p.known.join(' ')])));
  console.log(band, 'available', pool.length, 'picked', good.length);
}
console.log({ rows, total, bad });
