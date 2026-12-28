// Turns the lichess chess-openings TSVs (CC0) into a position -> name lookup.
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from '../public/vendor/chess.js';
const out = {};
for (const f of 'abcde') {
  const rows = readFileSync(new URL(`./openings-tsv/${f}.tsv`, import.meta.url), 'utf8').trim().split(/\r?\n/).slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    const c = new Chess();
    const sans = pgn.replace(/\d+\.+\s*/g, '').split(/\s+/).filter(Boolean);
    sans.forEach((san, i) => {
      c.move(san);
      const key = c.fen().split(' ').slice(0, 4).join(' ');
      if (i === sans.length - 1) out[key] = `${eco} ${name}`;
      else out[key] ??= '';
    });
  }
}
writeFileSync(new URL('../public/js/openings.json', import.meta.url), JSON.stringify(out));
console.log(Object.keys(out).length, 'positions');
