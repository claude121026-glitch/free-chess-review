// Minimal static server for running the app locally: node serve.mjs [--open]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { exec } from 'node:child_process';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./public', import.meta.url));
const port = Number(process.env.PORT) || 4173;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.txt': 'text/plain',
};
const url = `http://localhost:${port}`;
const open = () => process.argv.includes('--open') && exec(`start "" "${url}"`);

createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, url).pathname);
    const file = normalize(join(root, path.endsWith('/') ? path + 'index.html' : path));
    if (!file.startsWith(root + sep)) throw new Error('outside root');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).on('error', e => {
  if (e.code === 'EADDRINUSE') { console.log(`Already running at ${url}`); open(); } else throw e;
}).listen(port, '127.0.0.1', () => { console.log(`Rook and Regret: ${url}`); open(); });
