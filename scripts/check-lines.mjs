// Checks lines.js with Stockfish: node scripts/check-lines.mjs [depth] [workers] [part of a line id]
// Prints every trained move that loses more than 0.35 pawns against the engine's choice.
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from '../public/vendor/chess.js';
import { LINES as ALL, OPENINGS, keyOf } from '../public/js/lines.js';

const depth = +process.argv[2] || 15, workers = +process.argv[3] || 4;
const LINES = ALL.filter(l => RegExp(process.argv[4] ?? '').test(l.id));
const vendor = f => fileURLToPath(new URL('../public/vendor/' + f, import.meta.url));
// The engine file needs a .cjs name to run in Node inside an ES module project.
const dir = mkdtempSync(join(tmpdir(), 'lines-'));
copyFileSync(vendor('stockfish-19-lite-single.js'), join(dir, 'sf.cjs'));
copyFileSync(vendor('stockfish-19-lite-single.wasm'), join(dir, 'sf.wasm'));

const scores = new Map(), queue = [];
const epd = f => f.split(' ').slice(0, 4).join(' ');
const games = LINES.map(line => {
  const c = new Chess(), moves = line.moves.split(' ').map(s => c.move(s));
  for (const f of [moves[0].before, ...moves.map(m => m.after)]) if (!scores.has(epd(f))) { scores.set(epd(f), null); queue.push(f); }
  return moves;
});

await Promise.all(Array.from({ length: workers }, () => new Promise((done, fail) => {
  const p = spawn(process.execPath, [join(dir, 'sf.cjs')], { stdio: ['pipe', 'pipe', 'inherit'] });
  let rest = '', fen, last;
  const next = () => {
    fen = queue.shift();
    last = '';
    p.stdin.write(fen ? `position fen ${fen}\ngo depth ${depth}\n` : 'quit\n');
    if (!fen) p.kill();
  };
  p.on('error', fail);
  p.on('exit', done);
  p.stdout.on('data', d => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const l of lines) {
      if (l.startsWith('uciok')) next();
      else if (/ score .* pv /.test(l) && !/bound/.test(l)) last = l;
      else if (l.startsWith('bestmove')) {
        const [, kind, v] = last.match(/score (cp|mate) (-?\d+)/), sign = fen.split(' ')[1] === 'w' ? 1 : -1;
        const best = new Chess(fen).move({ from: l.slice(9, 11), to: l.slice(11, 13), promotion: l[13]?.trim() || undefined }).san;
        scores.set(epd(fen), { v: sign * (kind === 'cp' ? +v : v > 0 ? 9999 : -9999), best });
        next();
      }
    }
  });
  p.stdin.write('uci\n');
})));

LINES.forEach((line, i) => {
  const side = OPENINGS[line.opening].side, sign = side === 'w' ? 1 : -1, at = f => scores.get(epd(f));
  const bad = games[i].flatMap((m, ply) => {
    const loss = m.color === side ? sign * (at(m.before).v - at(m.after).v) : 0;
    return loss > 35 ? [`${keyOf(ply)} ${m.san} loses ${(loss / 100).toFixed(2)}, best ${at(m.before).best}`] : [];
  });
  console.log(`${line.id.padEnd(13)} ends ${(sign * at(games[i].at(-1).after).v / 100).toFixed(2).padStart(6)}  ${bad.join('; ') || 'ok'}`);
});
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
